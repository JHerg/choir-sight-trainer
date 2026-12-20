"""Join page exports without re-engraving or changing the recognized pitches."""
from xml.etree import ElementTree as ET

from defusedxml.ElementTree import fromstring
from music21 import converter, stream

from satb import extract, repair_systems, ScanError, ROLES


def verify_layout(parts, layout, page):
    """Reject missing or serialised choir rows before assigning global bar IDs."""
    expected_staves, expected_systems = layout
    staves = sum(int(part.findtext("measure/attributes/staves", "1")) for part in parts)
    breaks = {index for part in parts for index, bar in enumerate(part.findall("measure"))
              if index and bar.find("print[@new-system='yes']") is not None}
    if staves != expected_staves or len(breaks) + 1 != expected_systems:
        raise ScanError(f"Seite {page} – die Stimmen passen nicht zu den Notenzeilen. "
                        "Bitte alle Stimmen mit dem linken Rand so gerade wie möglich aufnehmen.")


def join_pages(exports, layouts=None, preserve_first=False, target="bass", scope="all"):
    score, parts, pages = None, [], []
    diagnostics = []
    offset = 0
    for number, data in enumerate(exports, 1):
        try:
            root = fromstring(data)
        except Exception as error:
            raise ScanError(f"Seite {number} ist unlesbar. Bitte erneut aufnehmen.") from error
        for element in root.iter():
            element.tag = element.tag.split("}")[-1]
        incoming = root.findall("part")
        if root.tag != "score-partwise" or not incoming or root.find(".//pitch") is None:
            raise ScanError(f"Seite {number} enthält keine erkennbaren Noten.")
        layout = layouts[number-1] if layouts else None
        if not (number == 1 and preserve_first):
            for local, reason in repair_systems(root, layout):
                diagnostics.append({"measure":offset+local, "page":number, "pageMeasure":local, "reason":reason})
            incoming = root.findall("part")
        if layout:
            verify_layout(incoming, layout, number)
        if number == 1 and preserve_first:
            if scope == "target" and (len(incoming) != 1 or
                                      root.findtext("part-list/score-part/part-name") != ROLES[target]):
                raise ScanError("Bitte dieselbe Ziel-Stimme wie im bisherigen Stück wählen.")
        else:
            try:
                extract(root, target, scope)
            except ScanError:
                raise
            except Exception as error:
                raise ScanError(f"Seite {number} – Stimmen konnten nicht getrennt werden.") from error
            incoming = root.findall("part")
        if score is None:
            score, parts = root, incoming
        if len(incoming) != len(parts):
            raise ScanError(f"Seite {number} hat eine andere Stimmenzahl. Bitte den Ausschnitt prüfen.")
        count = len(incoming[0].findall("measure"))
        for destination, source in zip(parts, incoming):
            bars = source.findall("measure")
            if not count or len(bars) != count:
                raise ScanError(f"Auf Seite {number} stimmen die Taktzahlen der Stimmen nicht überein.")
            if offset or not preserve_first:
                for index, bar in enumerate(bars, offset + 1):
                    bar.set("number", str(index))
            if offset and destination.findtext("measure/attributes/staves", "1") != source.findtext("measure/attributes/staves", "1"):
                raise ScanError(f"Seite {number} hat eine andere Systemaufteilung.")
            if offset:
                # Audiveris numbers each independent page from one, in staff order.
                layout = bars[0].find("print")
                if layout is None:
                    layout = ET.Element("print")
                    bars[0].insert(0, layout)
                layout.set("new-page", "yes")
                destination.extend(bars)
        pages.append({"page": number, "from": offset + 1, "to": offset + count})
        offset += count
    if score is None:
        raise ScanError("Bitte mindestens eine Seite wählen.")
    return score, pages, diagnostics


def inspect(score, pages, xml):
    parsed = converter.parseData(xml, format="musicxml")
    flags = []
    origins = [page for page in pages for _ in range(page["from"], page["to"] + 1)]
    # music21 expands a multi-staff MusicXML part into separate PartStaff streams.
    # Keep one global bar index and the original voice ID for the entire group.
    offset = 0
    for raw in score.findall("part"):
        size = 1
        if isinstance(parsed.parts[offset], stream.PartStaff):
            size = max(int(n.text) for n in raw.findall("measure/attributes/staves"))
        staves = [list(part.getElementsByClass("Measure")) for part in parsed.parts[offset:offset+size]]
        offset += size
        meter, key, clefs = None, None, {}
        for number, (source, *bars) in enumerate(zip(raw.findall("measure"), *staves, strict=True), 1):
            page = origins[number - 1]

            def flag(reason):
                flags.append({"measure": number, "page": page["page"],
                              "pageMeasure": number - page["from"] + 1,
                              "voiceId": raw.get("id"), "reason": reason})

            meter = bars[0].timeSignature or meter
            if meter is None:
                flag("Taktsumme unklar – Taktart fehlt")
            else:
                expected = meter.barDuration.quarterLength
                if number == 1 and all(bar.highestTime < expected - 0.01 for bar in bars):
                    flag("Verkürzter erster Takt – Auftakt prüfen")
                elif any(abs(bar.highestTime - expected) > 0.01 for bar in bars):
                    actual = max((b.highestTime for b in bars), key=lambda beats: abs(beats - expected))
                    beats = format(float(actual * meter.denominator / 4), ".4g").replace(".", ",")
                    flag(f"Taktsumme – Takt {number} hat {beats} statt {meter.numerator} Schläge")

            for clef in source.findall("attributes/clef"):
                staff = clef.get("number", "1")
                value = (clef.findtext("sign"), clef.findtext("line"), clef.findtext("clef-octave-change", "0"))
                if value[:2] not in (("G", "2"), ("F", "4")) or clefs.get(staff, value) != value:
                    flag("Schlüssel oder Schlüsselwechsel prüfen")
                clefs[staff] = value
            if number == 1 and not clefs:
                flag("Schlüssel fehlt")
            signature = bars[0].keySignature
            if signature is not None:
                if abs(signature.sharps) > 5 or (key is not None and key != signature.sharps):
                    flag("Vorzeichen der Tonart prüfen")
                key = signature.sharps
            if any(p.accidental and abs(p.accidental.alter) > 1 for bar in bars for p in bar.pitches):
                flag("Ungewöhnliches Vorzeichen prüfen")
    if offset != len(parsed.parts):
        raise ScanError("Bitte die Anzahl der Notensysteme auf den Seiten prüfen.")
    return flags


def assemble(exports, layouts=None, existing=None, target="bass", scope="all"):
    if existing is not None:
        exports = [existing, *exports]
        layouts = [None, *(layouts or [None] * (len(exports) - 1))]
    score, pages, diagnostics = join_pages(exports, layouts, preserve_first=existing is not None, target=target, scope=scope)
    xml = ET.tostring(score, encoding="unicode")
    if len(xml.encode()) > 5 * 1024 * 1024:
        raise ScanError("Die Partitur ist zu groß. Bitte weniger Seiten wählen.")
    try:
        flags = diagnostics + inspect(score, pages, xml)
    except ScanError:
        raise
    except Exception as error:
        raise ScanError("Die Stimmen konnten nicht gelesen werden. Bitte die Seiten prüfen.") from error
    return {"musicXml": xml, "report": {"pages": pages, "flaggedMeasures": flags,
                                         "manuallyVerified": False, "sourceFilename": "Scan"}}
