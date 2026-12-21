from unittest import TestCase
from unittest.mock import patch
from xml.etree import ElementTree as ET
from io import BytesIO

from fastapi.testclient import TestClient
from main import app
from validator import assemble, ScanError
from PIL import Image
from preprocess import remove_highlighter


class MarkerTests(TestCase):
    def test_bright_marker_and_dark_ink(self):
        marker = [(255,255,36), (246,151,35), (255,83,170), (142,255,75), (167,131,105)]
        ink = [(23,18,11), (88,48,15), (114,110,110), (24,119,255), (190,178,162)]
        source = Image.new("RGB",(len(marker+ink),1))
        source.putdata(marker+ink)
        result = remove_highlighter(source)
        self.assertEqual(list(result.get_flattened_data()), [(255,255,255)]*len(marker)+ink)
        self.assertEqual(list(source.get_flattened_data()),marker+ink)

    def test_grayscale(self):
        source=Image.new("L",(12,12),95)
        self.assertEqual(remove_highlighter(source).tobytes(),source.tobytes())

def note(name, length, stem="up", voice=6, chord=False, staff=1):
    sound = (f"<pitch><step>{name[0]}</step><octave>{name[1]}</octave></pitch>"
             if name else "<rest/>")
    return (f"<note>{'<chord/>' if chord else ''}{sound}<duration>{length}</duration>"
            f"<voice>{voice}</voice><stem>{stem}</stem><staff>{staff}</staff></note>")


def back(length):
    return f"<backup><duration>{length}</duration></backup>"


def choir(combined=False):
    # The scanner switches voice numbers between systems. Both clefs contain
    # a pickup, an independent moving line, a chord and a final unison.
    lower = 2 if combined else 1
    top = [note("G5",1) + back(1) + note("C5",1,"down",1),
           note("E5",4,voice=1) + back(4) + note("B4",4,"down",6),
           note("D5",4) + note("F5",4,chord=True), note("C5",3)]
    bottom = [note("G2",1,"down",1,staff=lower) + back(1) + note("D4",1,staff=lower),
              note("C4",4,voice=1,staff=lower) + back(4) +
              note("C3",2,"down",6,staff=lower) + note("B2",2,"down",6,staff=lower),
              note("E3",4,staff=lower) + note("G2",4,chord=True,staff=lower) +
              note("D4",4,chord=True,staff=lower), note("C3",3,staff=lower)]
    g = '<clef number="1"><sign>G</sign><line>2</line></clef>'
    f = f'<clef number="{lower}"><sign>F</sign><line>4</line></clef>'
    if combined:
        lines = [("<staves>2</staves>"+g+f,[a+back(n)+b for a,n,b in zip(top,[1,4,4,3],bottom)])]
    else:
        lines = [(g,top),(f,bottom)]
    names, parts = "", ""
    for i,(clefs,bars) in enumerate(lines):
        names += f'<score-part id="V{i}"><part-name>Voice</part-name></score-part>'
        attrs = ('<attributes><divisions>1</divisions><time><beats>4</beats>'
                 '<beat-type>4</beat-type></time>'+clefs+'</attributes>')
        parts += f'<part id="V{i}">' + ''.join(
            f'<measure number="{j}">{attrs if not j else ""}{bar}</measure>'
            for j,bar in enumerate(bars)) + '</part>'
    return f'<score-partwise version="4.0"><part-list>{names}</part-list>{parts}</score-partwise>'.encode()


class ChoirTests(TestCase):
    def test_tied_bass_does_not_repeat_tenor_syllable(self):
        tenor = note("C4",4,voice=1)
        bass = note("C3",2,"down",6)
        raw = choir().decode().replace(tenor,tenor.replace("</note>",'<lyric number="1"><text>La</text></lyric></note>'))
        tied = raw.replace(bass,bass.replace("<voice>",'<tie type="stop"/><voice>'))
        parts = ET.fromstring(assemble([tied])["musicXml"]).findall("part")
        self.assertEqual(parts[2].findtext(".//lyric/text"),"La")
        self.assertIsNone(parts[3].find(".//lyric"))

    def test_shared_lyrics_and_independent_verses_survive_split_and_append(self):
        def sung(event, word, kind):
            return event.replace("</note>", f'<lyric number="1"><syllabic>{kind}</syllabic>'
                                 f'<text>{word}</text></lyric></note>')

        # Only the middle note of this chord has the shared words.
        middle = note("E3",4)
        chord = sung(middle,"Klin","begin").replace("</note>",
            '<lyric number="2"><syllabic>single</syllabic><text>Schön</text></lyric></note>')
        raw = choir().decode().replace(middle,chord)
        for event, word, kind in [(note("C4",4,voice=1),"Ton","single"),
                                  (note("C3",2,"down",6),"Sin","begin"),
                                  (note("B2",2,"down",6),"gen","end"),
                                  (note("C3",3),"gen","end")]:
            raw = raw.replace(event,sung(event,word,kind))

        def lyrics(part):
            return [(v.get("number"),v.findtext("syllabic"),v.findtext("text"))
                    for v in part.findall("measure/note/lyric")]

        parts = ET.fromstring(assemble([raw])["musicXml"]).findall("part")
        shared = [("1","begin","Klin"),("2","single","Schön"),("1","end","gen")]
        bass = [("1","begin","Sin"),("1","end","gen"),*shared]
        self.assertEqual(lyrics(parts[2]),[("1","single","Ton"),*shared])
        self.assertEqual(lyrics(parts[3]),bass)
        self.assertFalse(lyrics(parts[0]) or lyrics(parts[1]))
        xml = assemble([raw],scope="target",target="bass")["musicXml"]
        added = assemble([raw],existing=xml,scope="target",target="bass")
        self.assertEqual(lyrics(ET.fromstring(added["musicXml"]).find("part")),bass*2)

    def test_split_both_encodings_through_final_bar(self):
        result = assemble([choir(),choir(True)], [(2,1),(2,1)])
        root = ET.fromstring(result["musicXml"])
        self.assertEqual([x.text for x in root.findall(".//part-name")],["Sopran","Alt","Tenor","Bass"])
        self.assertEqual(result["report"]["pages"][-1]["to"],8)
        self.assertEqual({x["measure"] for x in result["report"]["flaggedMeasures"]},{1,4,5,8})
        for part,pitches in zip(root.findall("part"),[
            ["G5","E5","F5","C5"],["C5","B4","D5","C5"],
            ["D4","C4","D4","C3"],["G2","C3","B2","G2","C3"]],strict=True):
            self.assertEqual(len(part.findall("measure")),8)
            self.assertEqual([p.findtext("step")+p.findtext("octave")
                              for p in part.findall(".//pitch")],pitches*2)
            self.assertIsNone(part.find(".//backup"))
            self.assertIsNone(part.find(".//chord"))

    def test_rejects_dots_in_lyrics_but_keeps_real_articulation(self):
        def dotted(n, y):
            return n.replace('</note>',f'<notations><articulations><staccato default-y="{y}"/>'
                             '</articulations></notations></note>')
        low = note("G2",1,"down",1)
        high = note("G5",1)
        xml = choir().decode().replace(low,dotted(low,-115)).replace(high,dotted(high,15))
        root = ET.fromstring(assemble([xml])["musicXml"])
        self.assertIsNone(root.findall("part")[-1].find(".//staccato"))
        self.assertIsNotNone(root.find("part/measure/note/notations/articulations/staccato"))

    def test_each_target_has_its_own_clef(self):
        for role, name, clef in [("soprano","Sopran","G"),("alto","Alt","G"),
                                ("tenor","Tenor","F"),("bass","Bass","F")]:
            result = assemble([choir(True)],target=role,scope="target")
            root = ET.fromstring(result["musicXml"])
            self.assertEqual(root.findtext(".//part-name"),name)
            self.assertEqual(root.findtext(".//clef/sign"),clef)
            self.assertEqual(len(root.findall("part")),1)

    def test_silent_lower_line_and_staggered_entry(self):
        xml = choir().decode().replace(note("C3",2,"down",6),note("",2,"down",6))
        root = ET.fromstring(assemble([xml])["musicXml"])
        bass = root.findall("part")[-1].findall("measure")[1]
        self.assertIsNotNone(bass.find("note/rest"))
        self.assertEqual([x.text for x in bass.findall(".//step")],["B"])

    def test_target_via_api_and_append(self):
        client = TestClient(app)
        data = BytesIO()
        Image.new("RGB",(40,40),(232,152,42)).save(data,format="PNG")
        def export(paths):
            with Image.open(paths[0]) as image:
                self.assertEqual(image.getpixel((10,10)),255)
            return [choir()]
        with patch("main.recognize",side_effect=export):
            response = client.post("/scan",files={"pages":("p.png",data.getvalue())},
                                   data={"target":"bass","scope":"target"})
        self.assertEqual(response.status_code,200,response.text)
        original = response.json()["musicXml"]
        root = ET.fromstring(original)
        self.assertEqual([n.text for n in root.findall(".//part-name")],["Bass"])
        self.assertEqual(root.findtext(".//octave"),"2")
        result = assemble([choir(True)],existing=original,target="bass",scope="target")
        self.assertEqual(len(ET.fromstring(result["musicXml"]).findall("part/measure")),8)
        with self.assertRaises(ScanError):
            assemble([choir()],existing=original,target="tenor",scope="target")


def serial(blocks):
    bars = []
    for sign, length in blocks:
        for i in range(length):
            k = len(bars)
            attrs = ""
            if i == 0:
                stamp = '<print new-system="yes"/>' if k else ''
                meter = '' if k else ('<divisions>1</divisions><time><beats>4</beats>'
                                       '<beat-type>4</beat-type></time>')
                attrs = (stamp+f'<attributes>{meter}<clef><sign>{sign}</sign>'
                         f'<line>{2 if sign=="G" else 4}</line></clef></attributes>')
            upper, lower = ("C5","G4") if sign == "G" else ("D4","C3")
            music = note(lower,4,"down",k%8+1)+back(4)+note(upper,4,"up",(k+4)%8+1)
            bars.append(f'<measure number="{k+1}">{attrs}{music}</measure>')
    return ('<score-partwise version="4.0"><part-list><score-part id="V">'
            '<part-name>Voice</part-name></score-part></part-list><part id="V">'
            + ''.join(bars) + '</part></score-partwise>')


class SerializedTests(TestCase):
    def test_three_pairs_with_eight_changing_voice_numbers(self):
        for first, second in [("G","F"),("F","G")]:
            source = serial([(first,3),(second,3)]*3)
            result = assemble([source],[(2,3)])
            score = ET.fromstring(result["musicXml"])
            self.assertEqual(result["report"]["flaggedMeasures"],[])
            self.assertEqual(result["report"]["pages"][0]["to"],9)
            self.assertEqual([x.text for x in score.findall(".//part-name")],
                             ["Sopran","Alt","Tenor","Bass"])
            for p,sign,tone in zip(score.findall("part"),"GGFF",["C5","G4","D4","C3"],strict=True):
                self.assertEqual(len(p.findall("measure")),9)
                self.assertEqual({x.text for x in p.findall(".//clef/sign")},{sign})
                self.assertEqual([x.findtext("step")+x.findtext("octave")
                                  for x in p.findall(".//pitch")],[tone]*9)

    def test_missing_bar_and_unpaired_system_are_flagged_without_drift(self):
        source = serial([("G",3),("F",3),("G",2),("F",3),("G",3)])
        result = assemble([source],scope="target",target="bass")
        part = ET.fromstring(result["musicXml"]).find("part")
        self.assertEqual(len(part.findall("measure")),9)
        self.assertEqual(len(part.findall(".//pitch")),6)
        issues = result["report"]["flaggedMeasures"]
        self.assertTrue(any("Taktversatz" in x["reason"] and x["measure"] == 6 for x in issues))
        self.assertTrue(any("fehlt" in x["reason"] and x["measure"] == 7 for x in issues))
        self.assertEqual([x["page"] for x in issues],[1]*len(issues))

    def test_fourteen_measures_with_first_pair_in_parallel(self):
        root = ET.fromstring(serial([("F",3),("G",3),("F",3),("G",2),("F",3)]))
        first = ET.fromstring(serial([("G",3)])).find("part")
        first.set("id","S")
        root.insert(1,first)
        ET.SubElement(ET.SubElement(root.find("part-list"),"score-part",id="S"),"part-name").text="Voice"
        result = assemble([ET.tostring(root)],[(2,3)])
        self.assertEqual(result["report"]["pages"][0]["to"],9)
        self.assertTrue(any("Taktversatz" in x["reason"] for x in result["report"]["flaggedMeasures"]))
        bass = ET.fromstring(result["musicXml"]).findall("part")[-1]
        self.assertEqual([x.text for x in bass.findall(".//step")],["C"]*9)

    def test_isolated_wrong_clef_on_parallel_staves_is_flagged(self):
        top = ET.fromstring(serial([("G",3),("F",3),("G",3)]))
        low = ET.fromstring(serial([("F",3)]*3)).find("part")
        low.set("id","L")
        top.append(low)
        ET.SubElement(ET.SubElement(top.find("part-list"),"score-part",id="L"),"part-name").text="Voice"
        result = assemble([ET.tostring(top)],[(2,3)])
        parts = ET.fromstring(result["musicXml"]).findall("part")
        self.assertEqual(len(parts),4)
        self.assertEqual({n.text for n in parts[0].findall(".//clef/sign")},{"G"})
        self.assertTrue(any("Schlüssel" in x["reason"] and x["measure"]==4
                            for x in result["report"]["flaggedMeasures"]))

    def test_repair_diagnostics_are_page_relative(self):
        page = serial([("G",3),("F",3),("G",3),("F",2)])
        result = assemble([choir(),page])
        warning = next(x for x in result["report"]["flaggedMeasures"] if "Taktversatz" in x["reason"])
        self.assertEqual((warning["measure"],warning["page"],warning["pageMeasure"]),(10,2,6))
