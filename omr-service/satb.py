"""Resolve two shared choir staves before assigning page and measure numbers."""
from copy import deepcopy
from dataclasses import dataclass
from xml.etree import ElementTree as ET

from music21.pitch import Pitch

ROLES = {"soprano": "Sopran", "alto": "Alt", "tenor": "Tenor", "bass": "Bass"}


class ScanError(ValueError):
    pass


@dataclass
class Event:
    start: int
    end: int
    note: ET.Element
    pitch: float | None
    stem: str


def events(bar, staff):
    # Audiveris can reassign voice numbers even within a system. Only the
    # MusicXML time cursor is shared, including across staves in one part.
    cursor = start = 0
    for item in bar:
        if item.tag not in ("note", "forward", "backup") or item.find("grace") is not None:
            continue
        length = int(item.findtext("duration", "0"))
        if item.tag == "backup":
            cursor = max(0, cursor - length)
            continue
        if item.find("chord") is None:
            start = cursor
            cursor += length
        if item.tag == "forward" or length <= 0 or item.findtext("staff", "1") != staff:
            continue
        tone = item.find("pitch")
        pitch = None
        if tone is not None:
            pitch = Pitch(step=tone.findtext("step"), octave=int(tone.findtext("octave")),
                          accidental=float(tone.findtext("alter", "0"))).ps
        yield Event(start, start + length, item, pitch, item.findtext("stem", ""))


def pair(active):
    tones = [e for e in active if e.pitch is not None]
    if not tones:
        rest = active[0] if active else None
        return rest, rest
    if len(tones) == 1:
        tone = tones[0]
        rest = next((e for e in active if e.pitch is None), None)
        if rest:
            return (rest, tone) if tone.stem == "down" else (tone, rest)
        return tone, tone
    # Simultaneous chord extremes, with stem direction disambiguating unisons.
    upper = max(tones, key=lambda e: (e.pitch, e.stem == "up"))
    lower = min(tones, key=lambda e: (e.pitch, e.stem != "down"))
    return upper, lower


def split_bar(bar, staff):
    notes = list(events(bar, staff))
    # A shared syllable can sit on any chord member, including an inner
    # pitch we drop. Only share an unambiguous source on this staff/attack.
    sung = {}
    for event in notes:
        if event.pitch is not None and event.note.find("lyric") is not None:
            sung.setdefault(event.start, []).append(event.note)
    for event in notes:
        sources = sung.get(event.start, [])
        if (event.pitch is not None and len(sources) == 1 and event.note is not sources[0]
                and event.note.find("tie[@type='stop']") is None):
            event.note = deepcopy(event.note)
            event.note.extend(sources[0].findall("lyric"))
    points = sorted({0, *(n.start for n in notes), *(n.end for n in notes)})
    lines = ([], [])
    for start, end in zip(points, points[1:]):
        sounding = [n for n in notes if n.start <= start < n.end]
        for line, event in zip(lines, pair(sounding)):
            if line and line[-1][0] is event:
                # A held note must not restart at every change in the other line.
                line[-1][1] += end - start
            else:
                line.append([event, end - start])
    return lines


def remove_distant_dots(note, sign):
    # Audiveris can attach dots of lyric letters to stems. Coordinates are
    # MusicXML tenths relative to the top staff line (F5 or A3).
    tone = note.find("pitch")
    stem = note.find("stem")
    if tone is None or sign is None:
        return
    top = Pitch("F5" if sign == "G" else "A3").diatonicNoteNum
    head = (Pitch(tone.findtext("step")+tone.findtext("octave")).diatonicNoteNum-top)*5
    tip = head
    if stem is not None:
        tip = float(stem.get("default-y", head + {"up":35,"down":-35}.get(stem.text,0)))
    for group in note.findall("notations/articulations"):
        for dot in group.findall("staccato[@default-y]"):
            y = float(dot.get("default-y"))
            if y < min(head, tip)-19 or y > max(head, tip)+19:
                group.remove(dot)


def single_note(event, duration, sign=None):
    if event is None:
        note = ET.Element("note")
        ET.SubElement(note, "rest")
        ET.SubElement(note, "duration").text = str(duration)
        return note
    note = deepcopy(event.note)
    note.attrib.pop("id", None)
    if note.find(".//staccato") is not None:
        remove_distant_dots(note, sign)
    skip = {"chord", "staff", "voice", "stem", "beam", "instrument"}
    if duration != event.end - event.start:
        skip.update(("type", "dot", "time-modification"))
        note.find("duration").text = str(duration)
    note[:] = [child for child in note if child.tag not in skip]
    return note


def split_staff(source, staff, parts, sign):
    for bar in source.findall("measure"):
        for part, line in zip(parts, split_bar(bar, staff)):
            output = ET.SubElement(part, "measure", dict(bar.attrib))
            for child in bar:
                if child.tag == "attributes":
                    attrs = ET.Element("attributes")
                    for attr in child:
                        if attr.tag in ("staves", "part-symbol", "staff-details") or attr.get("number", staff) != staff:
                            continue
                        value = deepcopy(attr)
                        value.attrib.pop("number", None)
                        attrs.append(value)
                    output.append(attrs)
                elif child.tag == "print":
                    output.append(ET.Element("print", dict(child.attrib)))
                elif child.tag == "barline" and child.get("location") == "left":
                    output.append(deepcopy(child))
            offset = 0
            for event, duration in line:
                note = single_note(event, duration, sign)
                if event and event.start != offset:
                    # A held pitch crossing into the other line is not a new syllable.
                    for lyric in note.findall("lyric"):
                        note.remove(lyric)
                output.append(note)
                offset += duration
            for child in bar.findall("barline"):
                if child.get("location") != "left":
                    output.append(deepcopy(child))


def replace_parts(root, parts, labels):
    listing = root.find("part-list")
    listing[:] = []
    for old in root.findall("part"):
        root.remove(old)
    for part, label in zip(parts, labels, strict=True):
        entry = ET.SubElement(listing, "score-part", id=part.get("id"))
        ET.SubElement(entry, "part-name").text = label
        root.append(part)


def shared_staves(parts):
    rows = [(part, str(i + 1)) for part in parts
            for i in range(int(part.findtext("measure/attributes/staves", "1")))]
    if len(rows) != 2:
        return None
    for (part, staff), sign in zip(rows, ("G", "F")):
        clef = next((c for c in part.findall("measure/attributes/clef")
                     if c.get("number", "1") == staff), None)
        if clef is None or clef.findtext("sign") != sign:
            return None
    return rows


def clef_blocks(part):
    """Split only at measure boundaries. A courtesy clef after the notes
    belongs to the next bar, even when it precedes the system break."""
    blocks = []
    sign = None
    state = {}
    for bar in part.findall("measure"):
        current = sign
        for child in bar:
            if child.tag == "note":
                break
            if child.tag == "attributes":
                current = child.findtext("clef/sign", current)
                for key in ("divisions","key","time"):
                    if child.find(key) is not None:
                        state[key] = child.find(key)
        boundary = bar.find("print[@new-system='yes']") is not None
        if not blocks or boundary or current != blocks[-1][0]:
            blocks.append((current, []))
        for clef in bar.findall("attributes/clef"):
            sign = clef.findtext("sign")
        # Carry the effective meter into either stream, including when
        # Audiveris emits it only at the beginning of a serialized page.
        blocks[-1][1].append((bar, state.copy()))
    return blocks


def parallel_bar(entry, sign, first, system, silent):
    source, state = entry
    bar = ET.Element("measure", number=source.get("number", "1"))
    if first and system:
        ET.SubElement(bar, "print", {"new-system":"yes"})
    attrs = ET.SubElement(bar, "attributes")
    for key in ("divisions", "key", "time"):
        if key in state and (first or source.find("attributes/"+key) is not None):
            attrs.append(deepcopy(state[key]))
    if first:
        clef = ET.SubElement(attrs, "clef")
        ET.SubElement(clef, "sign").text = sign
        ET.SubElement(clef, "line").text = "2" if sign == "G" else "4"
    if silent:
        duration = max((n.end for n in events(source, "1")), default=1)
        bar.append(single_note(None, duration))
    else:
        bar.extend(child for child in source if child.tag not in ("print","attributes"))
    return bar


def repair_systems(root, layout):
    """Pair alternating G/F blocks locally so an incomplete system cannot
    move any subsequent system. Return page-local diagnostics."""
    parts = root.findall("part")
    if len(parts) > 2 or any(p.findtext("measure/attributes/staves","1") != "1" for p in parts):
        return []
    streams = [clef_blocks(p) for p in parts]
    # Full parallel staves can have one incorrectly recognized clef. A
    # serialized block, in contrast, has no simultaneous sounding partner.
    if len(parts) == 2 and len(parts[0]) == len(parts[1]) and shared_staves(parts):
        if all(any(bar.find(".//pitch") is not None for bar,_ in bars)
               for blocks in streams for _,bars in blocks):
            suspect = []
            for part, sign in zip(parts, ("G","F")):
                for i, bar in enumerate(part.findall("measure"), 1):
                    for clef in bar.findall("attributes/clef"):
                        if clef.findtext("sign") in ("G","F") and clef.findtext("sign") != sign:
                            clef.find("sign").text = sign
                            if clef.find("line") is None:
                                ET.SubElement(clef,"line")
                            clef.find("line").text = "2" if sign == "G" else "4"
                            suspect.append((i,"Widersprüchlicher Schlüssel – Tonhöhen im System prüfen."))
            return suspect
    primary = max(streams, key=len)
    signs = [sign for sign, _ in primary]
    if set(signs) != {"G","F"}:
        return []
    changes = sum(a != b for a,b in zip(signs, signs[1:]))
    if changes < 2 and not (layout and layout[0]==2) and len(signs) == 2:
        # Distinguish an ordinary solo clef change from a shared choir staff.
        if not any(p.find(".//backup") is not None or p.find(".//chord") is not None
                   or p.find(".//print[@new-system='yes']") is not None for p in parts):
            return []
    other = next((b for b in streams if b is not primary), [])
    systems = []
    for index,(sign, bars) in enumerate(primary):
        pair = {sign:bars}
        if index < len(other):
            second, parallel = other[index]
            if second != sign and second in ("G","F") and any(b.find(".//pitch") is not None for b,_ in parallel):
                pair[second] = parallel
            elif any(b.find(".//pitch") is not None for b,_ in parallel):
                raise ScanError("Mehrdeutige parallele Notenzeilen. Bitte den linken Rand mit aufnehmen.")
        if len(pair)==1 and systems and len(systems[-1])==1 and sign not in systems[-1]:
            systems[-1].update(pair)
        else:
            systems.append(pair)
    rows = [ET.Element("part", id="Upper"), ET.Element("part", id="Lower")]
    warnings = []
    for i, pair in enumerate(systems):
        count = max(map(len, pair.values()))
        for j in range(count):
            for row, sign in zip(rows, ("G","F")):
                bars = pair.get(sign, [])
                silent = j >= len(bars)
                if silent:
                    name = "Oberstimme" if sign == "G" else "Unterstimme"
                    reason = f"{name} fehlt" if not bars else f"Taktversatz – {name} unvollständig"
                    warnings.append((len(row)+1, f"System {i+1} – {reason}. Platzhalterpause prüfen."))
                    bars = pair["F" if sign=="G" else "G"]
                row.append(parallel_bar(bars[j],sign,j==0,i,silent))
    replace_parts(root,rows,["Sopran / Alt","Tenor / Bass"])
    return warnings


def extract(root, target, scope):
    parts = root.findall("part")
    rows = shared_staves(parts)
    if rows:
        parts = [ET.Element("part", id="P"+str(i+1)) for i in range(4)]
        for i, (part, staff) in enumerate(rows):
            split_staff(part, staff, parts[2*i:2*i+2], "G" if i == 0 else "F")
        replace_parts(root, parts, ROLES.values())
    if scope == "all":
        return
    names = {node.get("id"): node.findtext("part-name", "").strip().casefold()
             for node in root.findall("part-list/score-part")}
    matches = [p for p in parts if names[p.get("id")] in (target, ROLES[target].casefold(), target[0])]
    if not matches and len(parts) == 4:
        matches = [parts[list(ROLES).index(target)]]
    if not matches and target == "bass":
        matches = [p for p in parts if p.findtext("measure/attributes/clef/sign") == "F"]
    if len(parts) == 1 and names[parts[0].get("id")] in ("voice", "stimme", "part", ""):
        matches = parts
    if len(matches) != 1:
        raise ScanError("Ziel-Stimme nicht eindeutig erkannt. Bitte alle Stimmen scannen.")
    replace_parts(root, matches, [ROLES[target]])
