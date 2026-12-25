import { describe, expect, it } from 'vitest'
import {
  clearNoteAnnotations,
  isBarNote,
  isNoteText,
  isPrintAppendixMark,
  isValidStampId,
  makeNoteId,
  MAX_NOTE_TEXT,
  noteAnnotationsAt,
  noteCountsFromEnsemble,
  PALETTE_STAMPS,
  parseNoteId,
  sanitizeNoteText,
  setNoteText,
  stampById,
  toggleBreathMark,
  toggleNoteStamp,
} from './annotations'
import { clearBarNoteMarks } from './choirEditor'
import { annotationAfterDelete } from './editor'
import { readEnsemble } from './musicXmlParser'
import { reconcileMarks } from './scoreAccess'
import { mapAnnotationsToUnrolled } from './scoreUnroll'
import type { ScoreAnnotation } from './types'

const bassSopranoXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Sopran</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`

describe('Notengenaue Stempel & Kurz-Notizen (Pure Core)', () => {
  it('stellt die 8 monochromen Chor-Stempel in der Praxis-Reihenfolge bereit', () => {
    expect(PALETTE_STAMPS.map(s => s.symbol)).toEqual(['↑', '↓', 'V', '—', '//', '!', '*', '◎'])
    expect(isValidStampId('up')).toBe(true)
    expect(isValidStampId('look')).toBe(true)
    expect(isValidStampId('breath')).toBe(false)
    expect(stampById('caesura').symbol).toBe('//')
  })

  it('verwaltet max. 1 Stempel + 1 Kurz-Notiz + optionales V pro Note (Bass G2–C3 & Sopran C5–G5)', () => {
    const score = readEnsemble(bassSopranoXml)
    const sopranoTrack = score.tracks.find(t => t.role === 'soprano')!
    const bassTrack = score.tracks.find(t => t.role === 'bass')!
    // Sopran G5 (entry 1) & Bass G2 (entry 0)
    const sopranoNoteId = makeNoteId(sopranoTrack.id, 1)
    const bassNoteId = makeNoteId(bassTrack.id, 0)
    expect(parseNoteId(sopranoNoteId)).toEqual({ trackId: sopranoTrack.id, entryIndex: 1 })
    expect(parseNoteId(bassNoteId)).toEqual({ trackId: bassTrack.id, entryIndex: 0 })
    expect(parseNoteId('ungueltig')).toBeUndefined()

    let marks: ScoreAnnotation[] = []
    // Stempel auf Sopran G5 setzen
    marks = toggleNoteStamp(marks, 1, sopranoNoteId, 'up', 's1')
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).stamp).toMatchObject({
      type: 'note_stamp',
      stamp: 'up',
      label: '↑',
      noteId: sopranoNoteId,
    })

    // Zweiter Stempel ersetzt den ersten mit 1 Tipp (max. 1 Stempel)
    marks = toggleNoteStamp(marks, 1, sopranoNoteId, 'alert', 's2')
    expect(marks.filter(m => m.type === 'note_stamp')).toHaveLength(1)
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).stamp?.stamp).toBe('alert')

    // V (breath_mark) & Kurz-Notiz bleiben unabhängig kombinierbar
    marks = toggleBreathMark(marks, 1, sopranoNoteId, 'b1')
    marks = setNoteText(marks, 1, sopranoNoteId, '  hell & weich ansetzen über 20 Zeichen  ', 't1')
    const state = noteAnnotationsAt(marks, 1, sopranoNoteId)
    expect(state.stamp?.stamp).toBe('alert')
    expect(state.breath?.label).toBe('V')
    expect(state.noteText?.label).toBe(sanitizeNoteText('  hell & weich ansetzen über 20 Zeichen  '))
    expect(state.noteText!.label.length).toBeLessThanOrEqual(MAX_NOTE_TEXT)

    // Bass G2 parallel markieren ohne Sopran zu beeinflussen
    marks = toggleNoteStamp(marks, 1, bassNoteId, 'down', 's-bass')
    marks = setNoteText(marks, 1, bassNoteId, 'warm tragen', 't-bass')
    expect(noteAnnotationsAt(marks, 1, bassNoteId).stamp?.label).toBe('↓')
    expect(noteAnnotationsAt(marks, 1, bassNoteId).noteText?.label).toBe('warm tragen')

    // Erneutes Tippen auf aktiven Stempel entfernt nur diesen Stempel
    marks = toggleNoteStamp(marks, 1, sopranoNoteId, 'alert', 's3')
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).stamp).toBeUndefined()
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).breath?.label).toBe('V')
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).noteText?.label).toBeTruthy()

    // Leerer Text entfernt Kurz-Notiz
    marks = setNoteText(marks, 1, sopranoNoteId, '   ', 't2')
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId).noteText).toBeUndefined()

    // clearNoteAnnotations entfernt nur diese Note, Bass bleibt unberührt
    marks = clearNoteAnnotations(marks, 1, sopranoNoteId)
    expect(noteAnnotationsAt(marks, 1, sopranoNoteId)).toEqual({ stamp: undefined, breath: undefined, noteText: undefined })
    expect(noteAnnotationsAt(marks, 1, bassNoteId).stamp?.stamp).toBe('down')
  })

  it('trennt Takt-Notizen (!noteId), Noten-Kurztexte (noteId) und Druckanhang-Filter sauber', () => {
    const barNote: ScoreAnnotation = { id: '1', measure: 1, type: 'pencil_note', label: 'Ruhig' }
    const noteText: ScoreAnnotation = { id: '2', measure: 1, noteId: 'P1-V1:0', type: 'pencil_note', label: 'leise' }
    const stamp: ScoreAnnotation = { id: '3', measure: 1, noteId: 'P1-V1:0', type: 'note_stamp', stamp: 'up', label: '↑' }
    const breath: ScoreAnnotation = { id: '4', measure: 1, noteId: 'P1-V1:0', type: 'breath_mark', label: 'V' }
    const bookmark: ScoreAnnotation = { id: '5', measure: 2, type: 'bookmark', label: 'Refrain' }

    expect(isBarNote(barNote)).toBe(true)
    expect(isNoteText(barNote)).toBe(false)
    expect(isBarNote(noteText)).toBe(false)
    expect(isNoteText(noteText)).toBe(true)

    expect(isPrintAppendixMark(barNote)).toBe(true)
    expect(isPrintAppendixMark(noteText)).toBe(true)
    expect(isPrintAppendixMark(bookmark)).toBe(true)
    expect(isPrintAppendixMark(stamp)).toBe(false)
    expect(isPrintAppendixMark(breath)).toBe(false)
  })

  it('stuft bei replacePieceVersion verwaiste Noten-Kurztexte auf Taktebene herab und räumt verwaiste Stempel auf', () => {
    const score = readEnsemble(bassSopranoXml)
    const counts = noteCountsFromEnsemble(score)
    // Takt 1 hat 2 Noten in Sopran & Bass, Takt 2 hat 1 Note
    expect(counts.get('P1-V1:1')).toBe(2)
    expect(counts.get('P2-V1:1')).toBe(2)
    expect(counts.get('P1-V1:2')).toBe(1)

    const marks: ScoreAnnotation[] = [
      // Gültig auf Note 1 in Takt 1 (Sopran G5) -> bleibt erhalten
      { id: 'ok-stamp', measure: 1, noteId: 'P1-V1:1', type: 'note_stamp', stamp: 'up', label: '↑' },
      // Verwaist auf Note 3 in Takt 2 (nur 1 Note vorhanden) -> Stempel & V werden verworfen, Kurztext auf Takt 2 herabgestuft
      { id: 'orphan-stamp', measure: 2, noteId: 'P1-V1:3', type: 'note_stamp', stamp: 'alert', label: '!' },
      { id: 'orphan-breath', measure: 2, noteId: 'P1-V1:3', type: 'breath_mark', label: 'V' },
      { id: 'bar-2', measure: 2, type: 'pencil_note', label: 'Warm' },
      { id: 'orphan-text', measure: 2, noteId: 'P1-V1:3', type: 'pencil_note', label: 'stummes h' },
      // Takt 3 existiert nicht mehr -> komplett entfernt
      { id: 'out-bar', measure: 3, type: 'pencil_note', label: 'Weg' },
    ]

    const { kept, removedCount } = reconcileMarks(marks, 2, counts)
    expect(removedCount).toBe(3) // orphan-stamp, orphan-breath, out-bar
    expect(kept.find(m => m.id === 'ok-stamp')?.noteId).toBe('P1-V1:1')
    expect(kept.find(m => m.id === 'orphan-stamp')).toBeUndefined()
    expect(kept.find(m => m.id === 'orphan-breath')).toBeUndefined()
    // Bestehende Taktnotiz in Takt 2 hat den herabgestuften Noten-Kurztext sauber angehängt
    const merged = kept.find(m => m.id === 'bar-2')
    expect(merged?.noteId).toBeUndefined()
    expect(merged?.label).toBe('Warm · stummes h')
  })

  it('verschiebt note_stamp, breath_mark und Noten-Kurztext beim Löschen einer Note und räumt beim Takt-Einfügen auf', () => {
    const marks: ScoreAnnotation[] = [
      { id: 's0', measure: 1, noteId: 'P2-V1:0', type: 'note_stamp', stamp: 'down', label: '↓' },
      { id: 's1', measure: 1, noteId: 'P2-V1:1', type: 'note_stamp', stamp: 'accent', label: '*' },
      { id: 't1', measure: 1, noteId: 'P2-V1:1', type: 'pencil_note', label: 'weich' },
      { id: 'b1', measure: 1, noteId: 'P2-V1:1', type: 'breath_mark', label: 'V' },
      { id: 'bar', measure: 1, type: 'pencil_note', label: 'Ruhig' },
    ]
    const afterDel = annotationAfterDelete(marks, { track: 'P2-V1', measure: 1, index: 0 })
    expect(afterDel.find(m => m.id === 's0')).toBeUndefined()
    expect(afterDel.find(m => m.id === 's1')?.noteId).toBe('P2-V1:0')
    expect(afterDel.find(m => m.id === 't1')?.noteId).toBe('P2-V1:0')
    expect(afterDel.find(m => m.id === 'b1')?.noteId).toBe('P2-V1:0')

    const afterPaste = clearBarNoteMarks(afterDel, 'P2-V1', 1)
    expect(afterPaste.find(m => m.id === 's1')).toBeUndefined()
    expect(afterPaste.find(m => m.id === 'b1')).toBeUndefined()
    expect(afterPaste.find(m => m.id === 'bar')?.label).toBe('Ruhig · weich')
  })

  it('überträgt Stempel, Atemzeichen und Kurz-Notizen beim Ausrollen von Strophen', () => {
    const marks: ScoreAnnotation[] = [
      { id: 's1', measure: 1, noteId: 'P1-V1:1', type: 'note_stamp', stamp: 'up', label: '↑' },
      { id: 't1', measure: 1, noteId: 'P1-V1:1', type: 'pencil_note', label: 'hell' },
      { id: 'v1', measure: 2, noteId: 'P2-V1:0', type: 'breath_mark', label: 'V' },
    ]
    // 2 Strophen ausgerollt: Takte [1, 2, 1, 2]
    const mapped = mapAnnotationsToUnrolled(marks, [1, 2, 1, 2])
    expect(mapped).toHaveLength(6)
    expect(mapped.filter(m => m.type === 'note_stamp').map(m => m.measure)).toEqual([1, 3])
    expect(mapped.filter(m => isNoteText(m)).map(m => m.measure)).toEqual([1, 3])
    expect(mapped.filter(m => m.type === 'breath_mark').map(m => m.measure)).toEqual([2, 4])
  })
})
