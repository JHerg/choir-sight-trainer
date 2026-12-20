import os
from io import BytesIO
from pathlib import Path
from subprocess import run, TimeoutExpired
from tempfile import TemporaryDirectory
from threading import Lock
from zipfile import ZipFile

import pypdfium2 as pdfium
from defusedxml.ElementTree import fromstring
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps

from preprocess import preprocess
from validator import assemble, ScanError

app = FastAPI()
busy = Lock()
LIMIT = 12
MAX_BYTES = 48 * 1024 * 1024


@app.middleware("http")
async def limit_upload(request: Request, call_next):
    # Allow for multipart boundaries, then check the exact file total in prepare.
    if request.url.path == "/scan" and request.method == "POST":
        length = request.headers.get("content-length", "")
        if not length.isdecimal() or int(length) > MAX_BYTES + 65536:
            return JSONResponse({"detail": "Bitte weniger Seiten zusammen scannen."}, status_code=413)
    return await call_next(request)


def read_export(path):
    if path.suffix != ".mxl":
        return path.read_bytes()
    with ZipFile(path) as archive:
        manifest = fromstring(archive.read("META-INF/container.xml"))
        entry = manifest.find(".//{*}rootfile")
        return archive.read(entry.attrib["full-path"])


def recognize(paths):
    output = paths[0].parent / "out"
    result = run([os.environ["OMR_BIN"], "-batch", "-export", "-output", str(output),
                  "--", *map(str, paths)], cwd=paths[0].parent, timeout=60 + 35 * len(paths),
                 capture_output=True)
    exports = []
    for i, path in enumerate(paths, 1):
        files = [item for item in output.rglob(path.stem + "*")
                 if item.suffix in (".mxl", ".musicxml", ".xml")]
        if len(files) != 1:
            raise ScanError(f"Seite {i} konnte nicht eindeutig erkannt werden. Bitte erneut aufnehmen.")
        try:
            exports.append(read_export(files[0]))
        except Exception as error:
            raise ScanError(f"Seite {i} konnte nicht gelesen werden.") from error
    if result.returncode:
        raise ScanError("Erkennung unvollständig. Bitte die Seiten prüfen.")
    return exports


def prepare(files, folder):
    paths, layouts = [], []

    def store(image):
        if len(paths) >= LIMIT:
            raise HTTPException(413, "Bitte höchstens zwölf Seiten zusammen scannen.")
        path = folder / f"page{len(paths) + 1:03}.png"
        prepared, layout = preprocess(image.convert("L"))
        prepared.save(path)
        layouts.append(layout)
        paths.append(path)

    if len(files) > LIMIT or sum(f.size or 0 for f in files) > MAX_BYTES:
        raise HTTPException(413, "Bitte weniger Seiten zusammen scannen.")
    for upload in files:
        data = upload.file.read()
        try:
            if data.startswith(b"%PDF-"):
                document = pdfium.PdfDocument(data)
                try:
                    if not len(document):
                        raise ValueError()
                    for page in document:
                        bitmap = page.render(scale=2800 / max(page.get_size()))
                        store(bitmap.to_pil())
                        bitmap.close()
                        page.close()
                finally:
                    document.close()
            else:
                with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as image:
                    if image.width * image.height > 25_000_000:
                        raise ValueError()
                    image.thumbnail((3000, 3000))
                    store(ImageOps.exif_transpose(image))
        except HTTPException:
            raise
        except Exception as error:
            raise ScanError(f"Seite {len(paths) + 1} ist kein lesbares Bild oder PDF.") from error
    return paths, layouts


@app.get("/health")
def health():
    return {"ready": True}


@app.post("/scan")
def scan(pages: list[UploadFile] = File(...)):
    if not busy.acquire(blocking=False):
        raise HTTPException(409, "Ein Scan läuft noch. Bitte gleich erneut versuchen.")
    try:
        with TemporaryDirectory() as folder:
            paths, layouts = prepare(pages, Path(folder))
            result = assemble(recognize(paths), layouts)
            result["report"]["sourceFilename"] = pages[0].filename or "Scan"
            return result
    except TimeoutExpired as error:
        raise HTTPException(504, "Die Erkennung dauert zu lange. Bitte weniger Seiten wählen.") from error
    except ScanError as error:
        raise HTTPException(422, str(error)) from error
    finally:
        busy.release()
