from io import BytesIO
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from preprocess import preprocess

from main import app, read_export
from validator import assemble, ScanError


def page(step="C", beats=4, sign="G", alter=0, parts=1):
    names = "".join(f'<score-part id="P{i}"><part-name>Stimme {i}</part-name></score-part>' for i in range(parts))
    body = "".join(f"""<part id="P{i}"><measure number="1"><attributes><divisions>1</divisions>
    <key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
    <clef><sign>{sign}</sign><line>{4 if sign == 'F' else 2}</line></clef></attributes>
    <note><pitch><step>{step}</step><alter>{alter}</alter><octave>4</octave></pitch>
    <duration>{beats}</duration><type>{'whole' if beats == 4 else 'half'}</type></note>
    </measure></part>""" for i in range(parts))
    return f'<score-partwise version="4.0"><part-list>{names}</part-list>{body}</score-partwise>'.encode()


def image(fmt="PNG"):
    data = BytesIO()
    Image.new("RGB", (700, 900), "white").save(data, format=fmt)
    return data.getvalue()


class ScanTests(TestCase):
    def test_connected_choir_systems(self):
        for size in (3, 6):
            sheet = Image.new("L", (680, 2 * size * 50 + 120), 230)
            pencil = ImageDraw.Draw(sheet)
            for system in range(2):
                start = 40 + system * (size * 50 + 28)
                pencil.line((50, start, 50, start + (size - 1) * 50 + 20), 0, 2)
                for staff in range(size):
                    y = start + staff * 50
                    for line in range(5):
                        pencil.line((56, y + 5*line, 620, y + 5*line), 80)
                    for x in (56, 320, 620):
                        pencil.line((x, y, x, y + 20), 20)
            prepared, layout = preprocess(sheet)
            self.assertEqual(layout, (size, 2))
            self.assertGreater(prepared.width, sheet.width)
            pencil.rectangle((0, 0, 53, sheet.height), 230)
            self.assertIsNone(preprocess(sheet)[1])

    def test_detects_mixed_systems_and_wrong_number_of_staves(self):
        with self.assertRaisesRegex(ScanError, "Seite 1"):
            assemble([page(parts=3)], [(6, 2)])
        with self.assertRaisesRegex(ScanError, "Seite 1"):
            assemble([page(parts=6)], [(6, 2)])
        self.assertEqual(len(assemble([page(parts=6)], [(6, 1)])["report"]["pages"]), 1)

    def test_join(self):
        result = assemble([page("G", parts=2), page("C", parts=2)])
        root = ET.fromstring(result["musicXml"])
        self.assertEqual(len(root.findall("part")), 2)
        for part in root.findall("part"):
            self.assertEqual([m.get("number") for m in part], ["1", "2"])
            self.assertEqual([n.text for n in part.findall(".//step")], ["G", "C"])
        self.assertEqual(result["report"]["flaggedMeasures"], [])
        self.assertEqual(result["report"]["pages"][1], {"page": 2, "from": 2, "to": 2})

    def test_meter_clef_accidental(self):
        report = assemble([page(), page("D", 2, "F", 2)])["report"]
        self.assertFalse(report["manuallyVerified"])
        issues = report["flaggedMeasures"]
        self.assertTrue(all(i["page"] == 2 and i["measure"] == 2 and i["pageMeasure"] == 1 for i in issues))
        for reason in ("Taktsumme", "Schlüssel", "Vorzeichen"):
            self.assertTrue(any(reason in i["reason"] for i in issues))

    def test_incomplete(self):
        for inputs in ([page(), page(parts=2)], [page(), b"broken"], [b"<score-partwise/>"]):
            with self.assertRaises(ScanError):
                assemble(inputs)

    def test_short_opening_can_be_a_pickup_or_a_missing_note(self):
        opening = page(beats=2).replace(b'<measure number="1"', b'<measure number="0" implicit="yes"')
        flags = assemble([opening])["report"]["flaggedMeasures"]
        self.assertIn("Auftakt", flags[0]["reason"])
        self.assertEqual(flags[0]["measure"], 1)

    def test_two_staves_share_a_part_and_continue_on_the_second_page(self):
        sheet = page().replace(b"<clef>", b'<staves>2</staves><clef number="1">')
        sheet = sheet.replace(b"</attributes>", b'<clef number="2"><sign>F</sign><line>4</line></clef></attributes>')
        sheet = sheet.replace(b"</note>", b"""<staff>1</staff></note>
            <backup><duration>4</duration></backup>
            <note><pitch><step>G</step><octave>2</octave></pitch>
            <duration>4</duration><type>whole</type><staff>2</staff></note>""")
        second = sheet.replace(b"<time><beats>4</beats><beat-type>4</beat-type></time>", b"")
        result = assemble([sheet, second])
        self.assertEqual(result["report"]["flaggedMeasures"], [])
        self.assertEqual(result["report"]["pages"][-1]["to"], 2)

    def test_missing_export_identifies_page(self):
        from main import recognize
        import tempfile
        with tempfile.TemporaryDirectory() as folder, patch("main.run"):
            out = Path(folder) / "out"
            out.mkdir()
            (out / "page001.musicxml").write_bytes(page())
            with self.assertRaisesRegex(ScanError, "Seite 2"):
                recognize([Path(folder) / f"page{i:03}.png" for i in [1, 2]])

    def test_mxl(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "sheet.mxl"
            with ZipFile(path, "w") as archive:
                archive.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="sheet.xml"/></rootfiles></container>')
                archive.writestr("sheet.xml", page())
            self.assertEqual(read_export(path), page())

    def test_append_corrected_piece(self):
        client = TestClient(app)
        existing = page("G").replace(b'number="1"', b'number="42"').replace(b'P0', b'Choir')
        with patch("main.recognize", return_value=[page("A"), page("B", 2)]) as run:
            response = client.post("/scan", files=[
                ("existing", ("piece.musicxml", existing)),
                ("pages", ("a.jpg", image("JPEG"))), ("pages", ("b.jpg", image("JPEG")))])
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(len(run.call_args.args[0]), 2)
            result = response.json()
            root = ET.fromstring(result["musicXml"])
            self.assertEqual(root.find("part").get("id"), "Choir")
            self.assertEqual(root.find("part/measure").get("number"), "42")
            self.assertEqual([x.text for x in root.findall(".//step")], ["G","A","B"])
            issue = result["report"]["flaggedMeasures"][-1]
            self.assertEqual((issue["measure"], issue["page"], issue["voiceId"]), (3,3,"Choir"))
            self.assertIn("2 statt 4 Schläge",issue["reason"])
            failed = client.post("/scan", files={"existing": ("old.xml",page(parts=2)), "pages": ("a.jpg",image())})
            self.assertEqual(failed.status_code, 422)

    def test_fractional_meter_reason(self):
        data = page().replace(b"<divisions>1", b"<divisions>2").replace(b"<duration>4", b"<duration>9")
        reason = assemble([data])["report"]["flaggedMeasures"][0]["reason"]
        self.assertIn("4,5 statt 4 Schläge", reason)

    def test_api(self):
        client = TestClient(app)
        with patch("main.recognize", return_value=[page("A"), page("B")]) as run:
            response = client.post("/scan", files=[("pages", ("a.jpg", image("JPEG"))), ("pages", ("b.pdf", image("PDF")))])
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(len(run.call_args.args[0]), 2)
            self.assertFalse(run.call_args.args[0][0].exists())
            self.assertEqual(len(response.json()["report"]["pages"]), 2)
            response = client.post("/scan", files={"pages": ("x.png", b"invalid")})
            self.assertEqual(response.status_code, 422)
            self.assertEqual(run.call_count, 1)
        self.assertEqual(client.post("/scan").status_code, 422)
        self.assertEqual(client.post("/scan", files=[("pages", ("x", b"x"))]*13).status_code, 413)
