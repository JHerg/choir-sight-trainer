import json
import os
from contextvars import ContextVar
from io import BytesIO
from pathlib import Path
from subprocess import run, TimeoutExpired
from tempfile import TemporaryDirectory
from threading import Lock
from time import perf_counter
from typing import Literal
from uuid import uuid4
from zipfile import ZipFile

import pypdfium2 as pdfium
from defusedxml.ElementTree import fromstring
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps

from preprocess import preprocess, remove_highlighter
from validator import assemble, ScanError

app = FastAPI()
busy = Lock()
LIMIT = 12
MAX_BYTES = 48 * 1024 * 1024
MAX_EDGE = 2400
scan_id = ContextVar("scan_id", default=None)
process_output = ContextVar("process_output", default=None)


def elapsed(start):
    return round((perf_counter()-start)*1000)


def log(event, **details):
    print(json.dumps({"scan_id":scan_id.get(), "event":event, **details},
                     ensure_ascii=False), flush=True)


class ScanFailure(ScanError):
    def __init__(self, code, message, page=None):
        super().__init__(message)
        self.code = code
        self.page = page


def failure(status, code, detail, **context):
    log("scan_error", status=status, code=code, reason=detail, **context)
    return JSONResponse({"code":code, "detail":detail, "scan_id":scan_id.get()}, status_code=status)


@app.exception_handler(RequestValidationError)
async def invalid_scan(request: Request, error: RequestValidationError):
    # Avoid logging file contents or untrusted form values.
    issues = [{"field":".".join(map(str,e["loc"])), "type":e["type"]} for e in error.errors()]
    return failure(422,"INVALID_REQUEST","Bitte Dateien und Scan-Einstellungen prüfen.",issues=issues)


@app.middleware("http")
async def limit_upload(request: Request, call_next):
    if request.url.path != "/scan" or request.method != "POST":
        return await call_next(request)
    token = scan_id.set(uuid4().hex[:12])
    start = perf_counter()
    status = 500
    try:
        length = request.headers.get("content-length", "")
        log("scan_start", bytes=int(length) if length.isdecimal() else None)
        if not length.isdecimal() or int(length) > MAX_BYTES + 65536:
            response = failure(413,"UPLOAD_SIZE","Bitte weniger Seiten zusammen scannen.")
        else:
            response = await call_next(request)
        status = response.status_code
        return response
    finally:
        log("scan_end",status=status,duration_ms=elapsed(start))
        scan_id.reset(token)


def read_export(path):
    if path.suffix != ".mxl":
        return path.read_bytes()
    with ZipFile(path) as archive:
        manifest = fromstring(archive.read("META-INF/container.xml"))
        entry = manifest.find(".//{*}rootfile")
        return archive.read(entry.attrib["full-path"])


def excerpt(data):
    if not isinstance(data,(bytes,str)):
        return ""
    text = data.decode(errors="replace") if isinstance(data,bytes) else data
    lines = text.splitlines()
    # Scale errors are often followed by dozens of generic Java stack frames.
    important = [s[:350] for s in lines if any(word in s.lower() for word in
                 ("interline","warn","error","exception","caused by","export","failure"))]
    return ("\n".join(important[:5])+"\n"+text[-1200:]).strip() if len(text)>3000 else text.strip()


def recognize(paths):
    output = paths[0].parent / "out"
    timeout = 120 + 35 * (len(paths)-1)
    start = perf_counter()
    try:
        # One transcription for both languages. A score without lyrics is valid.
        result = run([os.environ["OMR_BIN"], "-batch", "-export",
                      "-constant", "org.audiveris.omr.text.tesseract.TesseractOCR.useOCR=true",
                      "-constant", "org.audiveris.omr.text.Language.defaultSpecification=deu+eng",
                      "-constant", "org.audiveris.omr.sheet.ProcessingSwitches.lyrics=true",
                      "-output", str(output),
                      "--", *map(str, paths)], cwd=paths[0].parent, timeout=timeout, capture_output=True)
    except TimeoutExpired as exc:
        log("audiveris",duration_ms=elapsed(start),exit_code="timeout",timeout_s=timeout,
            stdout=excerpt(exc.stdout),stderr=excerpt(exc.stderr))
        raise
    duration = elapsed(start)
    streams = {"stdout":excerpt(result.stdout), "stderr":excerpt(result.stderr)}
    process_output.set(streams)
    exports = []
    files_by_page = []
    for path in paths:
        files_by_page.append(sorted(item for item in output.rglob(path.stem+"*")
                                    if item.is_file() and item.suffix.lower() in (".mxl",".musicxml",".xml")))
    try:
        for i, files in enumerate(files_by_page,1):
            if not files:
                raise ScanFailure("NO_EXPORT",f"Seite {i} – Audiveris hat keine Partitur erzeugt. Bitte die Notenzeilen größer aufnehmen.",i)
            if len(files)>1:
                raise ScanFailure("MULTIPLE_EXPORTS",f"Seite {i} – Audiveris hat die Seite in {len(files)} Partituren geteilt. Bitte die Seitenränder prüfen.",i)
            try:
                exports.append(read_export(files[0]))
            except Exception as error:
                raise ScanFailure("INVALID_EXPORT",f"Seite {i} – der Notenexport ist unlesbar.",i) from error
        if result.returncode:
            raise ScanFailure("AUDIVERIS_EXIT","Erkennung unvollständig. Bitte die Seiten prüfen.")
    finally:
        failed = result.returncode or len(exports)!=len(paths)
        log("audiveris",duration_ms=duration,timeout_s=timeout,exit_code=int(result.returncode),
            ocr_init_failed=any(b"Could not initialize TessBaseAPI" in (stream or b"")
                                for stream in (result.stdout,result.stderr)),
            lyric_entries=[data.count(b"<lyric ") + data.count(b"<lyric>") for data in exports],
            exports=[[item.name for item in files] for files in files_by_page],
            **(streams if failed else {}))
    return exports


def prepare(files, folder, contrast=None, *, unfiltered=False):
    paths, layouts, enhanced = [], [], []

    def store(image):
        if len(paths) >= LIMIT:
            raise HTTPException(413, "Bitte höchstens zwölf Seiten zusammen scannen.")
        path = folder / f"page{len(paths) + 1:03}.png"
        start = perf_counter()
        source_size = image.size
        image = ImageOps.exif_transpose(image)
        image.thumbnail((MAX_EDGE,MAX_EDGE),Image.Resampling.LANCZOS)
        filtered = image if unfiltered else remove_highlighter(image)
        gray = filtered.convert("L")
        boost = bool(contrast and contrast[index] and not unfiltered)
        if boost:
            gray = gray.point(lambda v: round((v - 128) * 1.45 + 128))
        enhanced.append(boost or filtered is not image)
        prepared, layout = preprocess(gray, marked=filtered is not image)
        prepared.thumbnail((MAX_EDGE,MAX_EDGE),Image.Resampling.LANCZOS)
        prepared.save(path)
        log("page_prepared",page=len(paths)+1,bytes=len(data),source_size=source_size,
            oriented_size=image.size,omr_size=prepared.size,omr_bytes=path.stat().st_size,
            contrast=boost,marker_filtered=filtered is not image,layout=layout,duration_ms=elapsed(start))
        layouts.append(layout)
        paths.append(path)

    if len(files) > LIMIT or sum(f.size or 0 for f in files) > MAX_BYTES:
        raise HTTPException(413, "Bitte weniger Seiten zusammen scannen.")
    if contrast and len(contrast) != len(files):
        raise ScanError("Bitte den Kontrast für jede Seite angeben.")
    for index, upload in enumerate(files):
        upload.file.seek(0)
        data = upload.file.read()
        try:
            if data.startswith(b"%PDF-"):
                document = pdfium.PdfDocument(data)
                try:
                    if not len(document):
                        raise ValueError()
                    for page in document:
                        bitmap = page.render(scale=MAX_EDGE / max(page.get_size()))
                        store(bitmap.to_pil())
                        bitmap.close()
                        page.close()
                finally:
                    document.close()
            else:
                with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as image:
                    if image.width * image.height > 25_000_000:
                        raise ScanFailure("IMAGE_SIZE",f"Seite {len(paths)+1} ist größer als 25 Megapixel.",len(paths)+1)
                    store(image)
        except (HTTPException,ScanError):
            raise
        except Exception as error:
            raise ScanFailure("INVALID_IMAGE",f"Seite {len(paths) + 1} ist kein lesbares Bild oder PDF.",len(paths)+1) from error
    return paths, layouts, enhanced


@app.get("/health")
def health():
    return {"ready": True}


@app.post("/scan")
def scan(pages: list[UploadFile] = File(...), existing: UploadFile | None = File(None),
         target: Literal["soprano", "alto", "tenor", "bass"] = Form("bass"),
         scope: Literal["all", "target"] = Form("all"),
         contrast: list[bool] | None = Form(None)):
    if not busy.acquire(blocking=False):
        raise HTTPException(409, "Ein Scan läuft noch. Bitte gleich erneut versuchen.")
    try:
        with TemporaryDirectory() as folder:
            if existing and (existing.size or 0) > 5 * 1024 * 1024:
                raise HTTPException(413, "Die bisherige Partitur ist zu groß.")
            base = existing.file.read() if existing else None
            process_output.set(None)
            log("scan_options",files=len(pages),contrast=contrast,target=target,scope=scope)
            for attempt in range(2):
                directory = Path(folder)/str(attempt)
                directory.mkdir()
                start = perf_counter()
                try:
                    paths, layouts, enhanced = prepare(pages, directory, contrast, unfiltered=bool(attempt))
                finally:
                    log("preprocessing",attempt=attempt+1,duration_ms=elapsed(start))
                try:
                    exports = recognize(paths)
                    break
                except ScanFailure as error:
                    if (attempt or error.code not in ("NO_EXPORT","MULTIPLE_EXPORTS")
                            or not enhanced[error.page-1]):
                        raise
                    log("retry_unfiltered",code=error.code,page=error.page,reason=str(error))
            result = assemble(exports, layouts, existing=base, target=target, scope=scope)
            result["report"]["sourceFilename"] = pages[0].filename or "Scan"
            return result
    except TimeoutExpired:
        return failure(504,"AUDIVERIS_TIMEOUT","Die Erkennung dauert zu lange. Bitte weniger Seiten wählen.")
    except ScanError as error:
        cause = error.__cause__
        if not isinstance(error, ScanFailure) and process_output.get():
            log("validation_failed",**process_output.get())
        return failure(422,getattr(error,"code","SCORE_INVALID"),str(error),page=getattr(error,"page",None),
                       cause=f"{type(cause).__name__}: {str(cause)[:350]}" if cause else None)
    finally:
        busy.release()
