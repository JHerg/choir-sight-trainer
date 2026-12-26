import { describe, expect, it } from 'vitest'
import {
  clearBarRangeNoteMarks,
  copyBarRange,
  createChoirSheet,
  pasteBarRange,
  shiftLoopRange,
  shiftMarksRange,
} from './choirEditor'
import {
  clampInitialBars,
  createSheet,
  firstPosition,
  inspectBar,
  insertNote,
  isDraft,
  MAX_INITIAL_BARS,
  MIN_INITIAL_BARS,
  pitchMidi,
  staffPitch,
} from './editor'
import { changeExpression } from './expression'
import { editLyric } from './lyricEditor'
import { readEnsemble, readMusicXml } from './musicXmlParser'
import { readClefAtMeasure, setClefFromMeasure } from './scoreSignature'
import type { ScoreAnnotation } from './types'

describe('Neues Blatt mit Start-Taktzahl & treble_8vb', () => {
  it('klemmt clampInitialBars sauber auf 1–128 und erstellt Einzel- und SATB-Blätter', () => {
    expect(clampInitialBars(undefined)).toBe(MIN_INITIAL_BARS)
    expect(clampInitialBars(0)).toBe(1)
    expect(clampInitialBars(-5)).toBe(1)
    expect(clampInitialBars(4.9)).toBe(4)
    expect(clampInitialBars(999)).toBe(MAX_INITIAL_BARS)
    expect(clampInitialBars(Number.NaN)).toBe(1)

    // Einzelstimme mit Violinschlüssel 8↓ und 4 Takten
    const tenor = createSheet('Tenor-Skizze', 'treble_8vb', -1, '4/4', 4)
    expect(isDraft(tenor)).toBe(true)
    expect(tenor).toContain('<clef-octave-change>-1</clef-octave-change>')
    const tBar1 = inspectBar(tenor, firstPosition)
    expect(tBar1.clef).toBe('treble_8vb')
    expect(tBar1.count).toBe(4)
    expect(tBar1.items).toHaveLength(0)
    expect(inspectBar(tenor, { track: 'P1-V1', measure: 4, index: 0 }).clef).toBe('treble_8vb')

    // Max 128 Takte
    const big = createSheet('Lang', 'bass', 0, '3/4', 128)
    expect(inspectBar(big, firstPosition).count).toBe(128)
    expect(inspectBar(big, firstPosition).clef).toBe('bass')

    // SATB mit 8 Takten: alle 4 Stimmen synchron
    const satb = createChoirSheet('Chorsatz', 1, '4/4', ['Sopran', 'Alt', 'Tenor', 'Bass'], 8)
    expect(isDraft(satb)).toBe(true)
    for (const track of ['P1-V1', 'P2-V1', 'P3-V1', 'P4-V1']) {
      expect(inspectBar(satb, { track, measure: 8, index: 0 }).count).toBe(8)
    }
    expect(inspectBar(satb, { track: 'P3-V1', measure: 1, index: 0 }).clef).toBe('treble_8vb')
    expect(inspectBar(satb, { track: 'P4-V1', measure: 1, index: 0 }).clef).toBe('bass')
  })
})

describe('Schlüsselwechsel ab Takt X & adapt_to_voice-Guard', () => {
  it('wechselt den Schlüssel ab Takt X ohne <pitch>-Änderung und bereinigt redundante Folge-Clefs (Sopran C5–G5 & Bass G2–C3)', () => {
    let xml = createSheet('Wechsel', 'treble', 0, '4/4', 6)
    // Takt 1–2: Sopran C5, G5; Takt 3–4: Bass G2, C3; Takt 5–6: Sopran E5
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 5, alter: 0 }, 4)
    xml = setClefFromMeasure(xml, 'P1-V1', 3, 'bass')
    xml = insertNote(xml, { track: 'P1-V1', measure: 3, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 4, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)
    xml = setClefFromMeasure(xml, 'P1-V1', 5, 'treble')
    xml = insertNote(xml, { track: 'P1-V1', measure: 5, index: 0 }, { step: 'E', octave: 5, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 6, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)

    expect(readClefAtMeasure(xml, 'P1-V1', 1)).toEqual({ clef: 'treble', isExplicit: true, hasLaterClefChange: true })
    expect(readClefAtMeasure(xml, 'P1-V1', 3)).toEqual({ clef: 'bass', isExplicit: true, hasLaterClefChange: true })
    expect(readClefAtMeasure(xml, 'P1-V1', 5)).toEqual({ clef: 'treble', isExplicit: true, hasLaterClefChange: false })

    // Klingende MIDI-Werte bleiben auch bei adapt_to_voice exakt (kein Oktavsprung bei Schlüsselwechsel!)
    const parsedBassVoice = readMusicXml(xml, { voice: 'bass', octave: 'adapt_to_voice' })
    expect(parsedBassVoice.notes.map(n => n.midi)).toEqual([72, 79, 43, 48, 76, 72]) // C5, G5, G2, C3, E5, C5

    const parsedSopranoVoice = readEnsemble(xml, { voice: 'soprano', octave: 'adapt_to_voice' })
    expect(parsedSopranoVoice.notes.map(n => n.midi)).toEqual([72, 79, 43, 48, 76, 72])

    // Takt 3 auf treble_8vb setzen: Takt 5 bleibt explizit treble (abweichend), <pitch> bleibt G2 (43) & C3 (48)
    const with8vb = setClefFromMeasure(xml, 'P1-V1', 3, 'treble_8vb')
    expect(readClefAtMeasure(with8vb, 'P1-V1', 3).clef).toBe('treble_8vb')
    expect(readClefAtMeasure(with8vb, 'P1-V1', 5).clef).toBe('treble')
    expect(readMusicXml(with8vb, { voice: 'tenor', octave: 'adapt_to_voice' }).notes.map(n => n.midi)).toEqual([72, 79, 43, 48, 76, 72])

    // Takt 3 zurück auf treble setzen: Takt 3 verliert explizites <clef>, und redundantes Takt-5-treble wird mitbereinigt!
    const cleaned = setClefFromMeasure(xml, 'P1-V1', 3, 'treble')
    expect(readClefAtMeasure(cleaned, 'P1-V1', 3).isExplicit).toBe(false)
    expect(readClefAtMeasure(cleaned, 'P1-V1', 5).isExplicit).toBe(false)
    expect(readClefAtMeasure(cleaned, 'P1-V1', 1).hasLaterClefChange).toBe(false)
  })

  it('behält adapt_to_voice bei einstimmigen Stücken OHNE Schlüsselwechsel unverändert bei', () => {
    let singleTreble = createSheet('Nur Violin', 'treble', 0, '4/4', 2)
    singleTreble = insertNote(singleTreble, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)
    singleTreble = insertNote(singleTreble, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 5, alter: 0 }, 4)
    // Für Bass-Sänger schiebt adapt_to_voice eine reine Violin-Stimme weiterhin um -12 Halbtöne herunter
    const adapted = readMusicXml(singleTreble, { voice: 'bass', octave: 'adapt_to_voice' })
    expect(adapted.notes.map(n => n.midi)).toEqual([60, 67])
  })
})

describe('Takt-Bereich kopieren & einfügen (copyBarRange / pasteBarRange)', () => {
  it('kopiert Bereich mit Schlüsselwechsel (Violin -> Bass), internen Bögen, ohne Text, und überlappt fehlerfrei', () => {
    let xml = createSheet('Bereich', 'treble', 0, '4/4', 8)
    // Takte 1..2 Violin (C5–G5), Takte 3..4 Bass (G2–C3), Takte 5..8 Violin (E5)
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 2)
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 1 }, { step: 'G', octave: 5, alter: 0 }, 2)
    xml = editLyric(xml, { track: 'P1-V1', measure: 1, index: 0 }, '1', 'Wach')
    xml = editLyric(xml, { track: 'P1-V1', measure: 1, index: 1 }, '1', 'auf')
    xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 5, alter: 0 }, 4)
    // Interner Haltebogen Takt 1 Note 2 -> Takt 2 Note 1 (beide G5)
    xml = changeExpression(xml, { track: 'P1-V1', measure: 1, index: 1 }, 'tie')
    // Takt 3 auf Bass wechseln
    xml = setClefFromMeasure(xml, 'P1-V1', 3, 'bass')
    xml = insertNote(xml, { track: 'P1-V1', measure: 3, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 2)
    xml = insertNote(xml, { track: 'P1-V1', measure: 3, index: 1 }, { step: 'C', octave: 3, alter: 0 }, 2)
    xml = editLyric(xml, { track: 'P1-V1', measure: 3, index: 0 }, '1', 'Tief')
    xml = insertNote(xml, { track: 'P1-V1', measure: 4, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)
    // Haltebogen über äußere Schnittkante Takt 3 Note 2 -> Takt 4 Note 1 (beide C3)
    xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 1 }, 'tie')
    xml = setClefFromMeasure(xml, 'P1-V1', 5, 'treble')
    for (let m = 5; m <= 8; m++) {
      xml = insertNote(xml, { track: 'P1-V1', measure: m, index: 0 }, { step: 'E', octave: 5, alter: 0 }, 4)
    }

    // Kopiere Takte 1–3 OHNE Liedtext (enthält internen Tie T1->T2, schneidet äußeren Tie T3->T4 ab!)
    const clip = copyBarRange(xml, { track: 'P1-V1', from: 1, to: 3, includeLyrics: false })
    expect(clip.startClef).toBe('treble')
    expect(clip.endClef).toBe('bass')
    expect(clip.measures).toHaveLength(3)

    // Überschreiben ab Takt 5 (Takte 5..7 werden Violin -> Violin -> Bass; Takt 8 MUSS Violin wiederherstellen!)
    const overwritten = pasteBarRange(xml, { track: 'P1-V1', targetMeasure: 5, mode: 'overwrite', clip })
    expect(readClefAtMeasure(overwritten, 'P1-V1', 5).clef).toBe('treble')
    expect(readClefAtMeasure(overwritten, 'P1-V1', 7).clef).toBe('bass')
    expect(readClefAtMeasure(overwritten, 'P1-V1', 8).clef).toBe('treble')
    expect(readClefAtMeasure(overwritten, 'P1-V1', 8).isExplicit).toBe(true)

    // Interne Haltebögen in T5->T6 erhalten, keine Texte in T5..T7
    const score = readMusicXml(overwritten)
    const bar5Notes = score.notes.filter(n => n.measure === 5)
    expect(bar5Notes[0]?.lyric).toBeUndefined()
    // Note 2 in Takt 5 (G5) ist per Tie an Takt 6 (G5) gebunden -> Dauer 2 + 4 = 6 Schläge
    expect(bar5Notes[1]?.durationBeats).toBe(6)
    expect(bar5Notes[1]?.midi).toBe(pitchMidi({ step: 'G', octave: 5, alter: 0 }))
    // Takt 7 hat Bass G2 + C3 ohne abgeschnittenen Tie
    const bar7Notes = score.notes.filter(n => n.measure === 7)
    expect(bar7Notes.map(n => n.midi)).toEqual([43, 48])
    expect(bar7Notes[1]?.tieStart).toBeFalsy()

    // Überlappendes Ziel (Takte 1–3 ab Takt 2 überschreiben)
    const overlapping = pasteBarRange(xml, { track: 'P1-V1', targetMeasure: 2, mode: 'overwrite', clip })
    expect(inspectBar(overlapping, { track: 'P1-V1', measure: 2, index: 0 }).items[0]?.pitch).toEqual({ step: 'C', octave: 5, alter: 0 })
    expect(inspectBar(overlapping, { track: 'P1-V1', measure: 4, index: 0 }).clef).toBe('bass')
    expect(inspectBar(overlapping, { track: 'P1-V1', measure: 5, index: 0 }).clef).toBe('treble')
  })

  it('hält SATB beim Einschieben und Überschreiben über das Stückende synchron und verschiebt Markierungen/Loop', () => {
    let xml = createChoirSheet('SATB-Test', 0, '4/4', ['Sopran', 'Alt', 'Tenor', 'Bass'], 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, staffPitch(5, 'treble', 0), 4) // C5
    xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, staffPitch(9, 'treble', 0), 4) // G5
    xml = insertNote(xml, { track: 'P2-V1', measure: 1, index: 0 }, { step: 'A', octave: 4, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P3-V1', measure: 1, index: 0 }, { step: 'E', octave: 3, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P4-V1', measure: 1, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P4-V1', measure: 2, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)

    const clip = copyBarRange(xml, { track: 'P4-V1', from: 1, to: 2, includeLyrics: true })

    // 1) Nach Takt 2 neu einfügen -> 6 Takte in ALLEN 4 Stimmen, Sopran/Alt/Tenor erhalten Ganztaktpausen in T3–T4
    const inserted = pasteBarRange(xml, { track: 'P4-V1', targetMeasure: 2, mode: 'insert_after', clip })
    const ensInserted = readEnsemble(inserted, { all: true })
    expect(ensInserted.bars).toHaveLength(6)
    expect(ensInserted.tracks).toHaveLength(4)
    const bassInserted = ensInserted.tracks.find(t => t.role === 'bass')!
    expect(bassInserted.notes.filter(n => n.measure === 3 || n.measure === 4).map(n => n.midi)).toEqual([43, 48])

    // 2) Überschreiben ab Takt 4 (reicht über Stückende 4 -> erweitert alle 4 Stimmen sauber auf 5 Takte!)
    const extended = pasteBarRange(xml, { track: 'P4-V1', targetMeasure: 4, mode: 'overwrite', clip })
    const ensExtended = readEnsemble(extended, { all: true })
    expect(ensExtended.bars).toHaveLength(5)
    expect(ensExtended.tracks.find(t => t.role === 'bass')!.notes.filter(n => n.measure === 5)[0]?.midi).toBe(48)

    // 3) Markierungen & Loop-Grenzen atomar verschieben / bereinigen
    const marks: ScoreAnnotation[] = [
      { id: 'm1', measure: 1, noteId: 'P1-V1:0', type: 'note_stamp', stamp: 'up', label: '↑' },
      { id: 'm2', measure: 3, noteId: 'P4-V1:0', type: 'note_stamp', stamp: 'down', label: '↓' },
      { id: 'm3', measure: 3, noteId: 'P4-V1:0', type: 'pencil_note', label: 'warm' },
      { id: 'm4', measure: 4, type: 'bookmark', label: 'Schluss' },
    ]
    const shifted = shiftMarksRange(marks, 3, 2)
    expect(shifted.map(m => [m.id, m.measure])).toEqual([['m1', 1], ['m2', 5], ['m3', 5], ['m4', 6]])
    expect(shiftLoopRange({ from: 2, to: 4 }, 3, 2)).toEqual({ from: 2, to: 6 })
    expect(shiftLoopRange({ from: 1 }, 3, 2)).toEqual({ from: 1 })

    const cleared = clearBarRangeNoteMarks(marks, 'P4-V1', 3, 4)
    expect(cleared.find(m => m.id === 'm1')).toBeTruthy()
    expect(cleared.find(m => m.id === 'm2')).toBeUndefined()
    // Noten-Kurztext in Takt 3 wird sicher auf Taktebene herabgestuft
    expect(cleared.find(m => m.id === 'm3')).toMatchObject({ measure: 3, label: 'warm' })
    expect(cleared.find(m => m.id === 'm3')?.noteId).toBeUndefined()
  })
})
