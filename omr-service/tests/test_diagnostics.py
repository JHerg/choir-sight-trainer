from io import BytesIO
from pathlib import Path
from subprocess import CompletedProcess, TimeoutExpired
from unittest.mock import patch
import json

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from main import app, prepare
from fastapi import UploadFile
from preprocess import remove_highlighter, shared_barlines
from test_scan import image, page

client = TestClient(app)


def logs(capsys):
    return [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.startswith("{")]


def test_timeout_not_reported_as_missing_export(capsys):
    with patch('main.run', side_effect=TimeoutExpired('audiveris',120,stderr=b'worker stuck')) as process:
        response = client.post('/scan',files={'pages':('scan.png',image())})
    assert process.call_args.kwargs['timeout'] >= 90
    assert response.status_code == 504
    assert response.json()['code'] == 'AUDIVERIS_TIMEOUT'
    events = logs(capsys)
    assert any(e.get('exit_code') == 'timeout' and 'worker stuck' in e['stderr'] for e in events)
    assert events[-1]['status'] == 504


def test_one_bilingual_pass_without_lyrics(capsys):
    def execute(args, **kwargs):
        constants = {args[i+1] for i, arg in enumerate(args) if arg == "-constant"}
        assert "org.audiveris.omr.text.Language.defaultSpecification=deu+eng" in constants
        assert "org.audiveris.omr.sheet.ProcessingSwitches.lyrics=true" in constants
        assert "org.audiveris.omr.text.tesseract.TesseractOCR.useOCR=true" in constants
        folder = Path(args[args.index("-output")+1])
        folder.mkdir(exist_ok=True)
        (folder / "page001.musicxml").write_bytes(page())
        # Audiveris can export valid notes even when the OCR engine failed.
        return CompletedProcess(args, 0, b'Could not initialize TessBaseAPI', b'')
    with patch('main.run', side_effect=execute) as process:
        response = client.post('/scan', files={'pages': ('scan.png', image())})
    assert response.status_code == 200
    process.assert_called_once()
    run = next(e for e in logs(capsys) if e["event"] == "audiveris")
    assert run["ocr_init_failed"] and run["lyric_entries"] == [0]


def test_large_exif_and_final_raster_bound(tmp_path,capsys):
    raw = Image.new("RGB",(4000,3000),"white")
    exif = Image.Exif()
    exif[274] = 6
    data = BytesIO()
    raw.save(data,format="JPEG",exif=exif)
    data.seek(0)
    with patch("main.preprocess",return_value=(Image.new("L",(2400,3200)),None)) as pre:
        paths,_,_ = prepare([UploadFile(data)],tmp_path,[True])
        assert pre.call_args.args[0].size == (1800,2400)
        with Image.open(paths[0]) as corrected:
            assert corrected.size == (1800,2400)
    event = next(e for e in logs(capsys) if e['event']=='page_prepared')
    assert event['source_size']==[4000,3000] and event['omr_size']==[1800,2400]
    assert event['bytes']==len(data.getvalue()) and event['duration_ms']>=0


@pytest.mark.parametrize("count,code",[(0,"NO_EXPORT"),(2,"MULTIPLE_EXPORTS")])
def test_distinct_export_failures_with_log_context(count,code,capsys):
    def execute(args,**kwargs):
        folder=Path(args[args.index("-output")+1])
        folder.mkdir(exist_ok=True)
        for i in range(count):
            (folder/f"page001.mvt{i+1}.mxl").write_bytes(b"test")
        return CompletedProcess(args,0 if count else 1,
                                b'WARN too low interline value of 6 pixels\n'+b'a'*5000,b'export problem')
    with patch("main.run",side_effect=execute):
        response=client.post("/scan",files={"pages":("image.png",image())},data={"contrast":"true"})
    assert response.status_code==422 and response.json()["code"]==code
    events=logs(capsys)
    assert len({e['scan_id'] for e in events})==1
    run=next(e for e in events if e['event']=='audiveris')
    assert run['exit_code']==(0 if count else 1) and run['duration_ms']>=0
    assert 'interline' in run['stdout'] and 'export problem' in run['stderr']
    assert len(run['stdout'])<4000
    assert any(e.get('code')==code and e.get('page')==1 for e in events)


def test_failed_filtered_scan_retries_cleanly(capsys):
    def execute(args,**kwargs):
        path=Path(args[-1])
        folder=Path(args[args.index("-output")+1])
        folder.mkdir(exist_ok=True)
        with Image.open(path) as bitmap:
            if bitmap.getpixel((1,1))==255:
                (folder/"page001.mvt1.mxl").write_bytes(b"bad")
                (folder/"page001.mvt2.mxl").write_bytes(b"bad")
            else:
                (folder/"page001.musicxml").write_bytes(page())
        return CompletedProcess(args,0,b'',b'')
    data=BytesIO()
    Image.new("RGB",(60,60),(255,158,30)).save(data,format="PNG")
    with patch("main.run",side_effect=execute) as run:
        result=client.post("/scan",files={"pages":("image.png",data.getvalue())},
                           data={"contrast":"true","target":"bass","scope":"all"})
    assert result.status_code==200 and run.call_count==2
    assert any(e["event"]=="retry_unfiltered" for e in logs(capsys))


def test_invalid_payload_and_image_logged(capsys):
    response=client.post("/scan",files={"pages":("image.png",image())},data={"contrast":"abc"})
    assert response.status_code==422 and response.json()['code']=='INVALID_REQUEST'
    assert 'contrast' in str(logs(capsys))
    response=client.post("/scan",files={"pages":("image.png",b"bad")})
    assert response.status_code==422 and response.json()['code']=='INVALID_IMAGE'
    assert 'UnidentifiedImageError' in str(logs(capsys))


def test_high_resolution_marker_preserves_thin_ink():
    source=Image.new("RGB",(1800,2400),(220,210,200))
    pen=ImageDraw.Draw(source)
    pen.rectangle((0,100,1799,160),fill=(245,159,61))
    for y in range(110,151,10):
        pen.line((0,y,1799,y),fill=(152,102,57))
    pen.ellipse((70,115,85,130),fill=(42,29,18))
    result=remove_highlighter(source)
    assert result.getpixel((400,123))==(255,255,255)
    assert result.getpixel((75,120))==(42,29,18)
    for y in range(110,151,10):
        assert result.getpixel((500,y))==(152,102,57)


def test_reinforce_only_shared_bar_lines():
    # The second system is tilted. A pair of aligned note stems extends
    # beyond the staff and a third isolated vertical belongs to one row.
    ink = np.zeros((280,440),dtype=np.uint8)
    for y,offset in ((60,0),(210,3)):
        for dy in (-20,-10,0,10,20):
            ink[y+dy,30:420]=200
        for x in (130,350):
            ink[y-20:y+21,x+offset:x+offset+3]=240
        ink[y-30:y+31,250:253]=255
    ink[40:81,300:303]=255
    bars=shared_barlines(ink,[60,210],[10,10],30,420)
    assert len(bars)==4
    assert abs(bars[1]-130)<5 and abs(bars[2]-350)<5


@pytest.mark.parametrize('boost',[True,False])
def test_contrast_and_marker_do_not_erase_staff(tmp_path,boost):
    sheet=Image.new("RGB",(1800,2400),"white")
    pen=ImageDraw.Draw(sheet)
    pen.rectangle((0,100,1799,160),fill=(245,159,61))
    for y in range(110,151,10):
        pen.line((0,y,1799,y),fill=(152,102,57))
    data=BytesIO()
    sheet.save(data,format="PNG")
    with patch("main.preprocess",side_effect=lambda gray,marked:(gray,None)):
        paths,_,_=prepare([UploadFile(data)],tmp_path,[boost])
    with Image.open(paths[0]) as bitmap:
        assert bitmap.getpixel((500,123))==255
        assert all(bitmap.getpixel((500,y))<125 for y in range(110,151,10))
