import { describe, expect, it } from 'vitest'
import { readEnsemble } from './musicXmlParser'
import {
  canUnrollScore,
  countScoreMeasures,
  findUnrolledMeasure,
  mapAnnotationsToUnrolled,
  MAX_UNROLLED_MEASURES,
  originalMeasureFromUnrolled,
  unrollReasonLabel,
  unrollScoreXml,
} from './scoreUnroll'
import type { ScoreAnnotation } from './types'

function noteXml(step: string, octave: number, duration: number, lyrics: Array<[number, string]> = [], extra = ''): string {
  const lyricXml = lyrics.map(([n, text]) => `<lyric number="${n}"><text>${text}</text></lyric>`).join('')
  return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${duration === 4 ? 'whole' : duration === 2 ? 'half' : 'quarter'}</type>${lyricXml}${extra}</note>`
}

function wrapPart(id: string, measures: string[]): string {
  return `<part id="${id}">${measures.map((body, idx) => `<measure number="${idx + 1}">${body}</measure>`).join('')}</part>`
}

function wrapScore(parts: Array<{ id: string; name: string; measures: string[] }>): string {
  const list = parts.map(p => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`).join('')
  const body = parts.map(p => wrapPart(p.id, p.measures)).join('')
  return `<score-partwise version="4.0"><work><work-title>Testlied</work-title></work><part-list>${list}</part-list>${body}</score-partwise>`
}

function bassAttrs(fifths = 0, beats = 4, beatType = 4): string {
  return `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>`
}

function sopranoAttrs(fifths = 0, beats = 4, beatType = 4): string {
  return `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
}

describe('scoreUnroll', () => {
  it('rollt 2- und 3-strophiges Bass-Lied (G2-C3) mit |: :| und Filter [1, 3] sauber aus inkl. Refrain-Erhalt', () => {
    // 3-strophiges Bass-Lied: Takt 1 (Strophe 1/2/3), Takt 2 (gemeinsamer Refrain nur Strophe 1)
    const xml = wrapScore([{
      id: 'P1',
      name: 'Bass',
      measures: [
        `<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>` +
          bassAttrs(1) +
          noteXml('G', 2, 2, [[1, 'Eins'], [2, 'Zwei'], [3, 'Drei']]) +
          noteXml('C', 3, 2, [[1, 'Tag'], [2, 'Nacht'], [3, 'Licht']]),
        noteXml('B', 2, 2, [[1, 'Hal-']]) +
          noteXml('G', 2, 2, [[1, 'le!']]) +
          `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>`,
      ],
    }])

    const capAll = canUnrollScore(xml, null)
    expect(capAll.supported).toBe(true)
    expect(capAll.verses).toEqual([1, 2, 3])
    expect(capAll.estimatedMeasures).toBe(6)
    expect(capAll.hasRepeats).toBe(true)

    // Filter [1, 3]: 2 Durchläufe à 2 Takte = 4 Takte
    const filtered = unrollScoreXml(xml, [1, 3])
    expect(filtered.unrolled).toBe(true)
    expect(filtered.measureMap).toEqual([1, 2, 1, 2])
    expect(filtered.passStarts).toEqual([
      { measure: 1, verse: 1, originalMeasure: 1 },
      { measure: 3, verse: 3, originalMeasure: 1 },
    ])
    // Keine Repeat-Zeichen mehr vorhanden
    expect(filtered.xml).not.toContain('<repeat')
    expect(filtered.xml).not.toContain('heavy-light')
    // Schluss-Doppelstrich nur im letzten Takt (4), nicht im Zwischentakt (2)
    expect((filtered.xml.match(/light-heavy/g) ?? []).length).toBe(1)
    // Überschriften 1. Strophe und 3. Strophe vorhanden
    expect(filtered.xml).toContain('1. Strophe')
    expect(filtered.xml).toContain('3. Strophe')
    // Strophe 2 wurde herausgefiltert, gemeinsamer Refrain bleibt in beiden Durchläufen erhalten
    expect(filtered.xml).not.toContain('Zwei')
    expect(filtered.xml).toContain('Eins')
    expect(filtered.xml).toContain('Drei')
    expect((filtered.xml.match(/Hal-/g) ?? []).length).toBe(2)
    // <attributes> im 2. Durchlauf nicht doppelt gedruckt (keine zweite Taktart/Vorzeichen)
    expect((filtered.xml.match(/<time>/g) ?? []).length).toBe(1)
    expect((filtered.xml.match(/<key>/g) ?? []).length).toBe(1)

    // readEnsemble + Stufenhilfen: erst NACH dem Ausrollen eingehängt (Zeile 2)
    const ensemble = readEnsemble(filtered.xml, { showLyrics: true, verses: null, hints: 'numbers_1_7', voice: 'bass', octave: 'strict' })
    expect(ensemble.bars.length).toBe(4)
    expect(ensemble.xml).toContain('1. Strophe')
    expect(ensemble.xml).toContain('3. Strophe')
    expect(ensemble.xml).toContain('number="2"') // Stufenhilfe unter Zeile 1
  })

  it('unterstützt implizites |: ab Takt 1 (nur schließendes :|)', () => {
    const xml = wrapScore([{
      id: 'P1',
      name: 'Sopran',
      measures: [
        sopranoAttrs() + noteXml('C', 5, 4, [[1, 'Son-'], [2, 'Mon-']]),
        noteXml('G', 5, 4, [[1, 'ne'], [2, 'de']]) +
          `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>`,
      ],
    }])

    expect(canUnrollScore(xml).supported).toBe(true)
    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 1, 2])
    expect(res.xml).not.toContain('<repeat')
    expect(res.xml).toContain('1. Strophe')
    expect(res.xml).toContain('2. Strophe')
  })

  it('rollt Mehrstrophen-Lied komplett ohne |: :| aus und entfernt light-heavy an Zwischendurchläufen', () => {
    const xml = wrapScore([{
      id: 'P1',
      name: 'Sopran',
      measures: [
        sopranoAttrs() + noteXml('C', 5, 4, [[1, 'A'], [2, 'B'], [3, 'C']]),
        noteXml('E', 5, 4, [[1, '1'], [2, '2'], [3, '3']]) +
          `<barline location="right"><bar-style>light-heavy</bar-style></barline>`,
      ],
    }])

    const cap = canUnrollScore(xml)
    expect(cap.supported).toBe(true)
    expect(cap.hasRepeats).toBe(false)
    expect(cap.estimatedMeasures).toBe(6)

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 1, 2, 1, 2])
    // light-heavy darf NUR am allerletzten Takt stehen
    expect((res.xml.match(/light-heavy/g) ?? []).length).toBe(1)
    expect(res.xml.endsWith('</score-partwise>')).toBe(true)
  })

  it('erhält Vorspiel, Nachspiel sowie rein 1-strophige Repeat-Blöcke unvervielfacht', () => {
    const xml = wrapScore([{
      id: 'P1',
      name: 'Bass',
      measures: [
        // Takt 1: Vorspiel (kein Repeat)
        bassAttrs() + noteXml('G', 2, 4, [[1, 'Vor']]),
        // Takt 2: Strophenblock (2 Strophen)
        `<barline location="left"><repeat direction="forward"/></barline>` +
          noteXml('A', 2, 4, [[1, 'St1'], [2, 'St2']]) +
          `<barline location="right"><repeat direction="backward"/></barline>`,
        // Takt 3: rein 1-strophiger Refrain-Repeat (bleibt un-ausgerollt mit Repeat)
        `<barline location="left"><repeat direction="forward"/></barline>` +
          noteXml('B', 2, 4, [[1, 'Ref']]) +
          `<barline location="right"><repeat direction="backward"/></barline>`,
        // Takt 4: Nachspiel
        noteXml('C', 3, 4, [[1, 'End']]),
      ],
    }])

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 2, 3, 4])
    expect(res.passStarts).toEqual([
      { measure: 2, verse: 1, originalMeasure: 2 },
      { measure: 3, verse: 2, originalMeasure: 2 },
    ])
    // Vorspiel und Nachspiel je genau einmal
    expect((res.xml.match(/>Vor</g) ?? []).length).toBe(1)
    expect((res.xml.match(/>End</g) ?? []).length).toBe(1)
    // Der 1-strophige Refrain-Block behält seine Wiederholungszeichen
    expect((res.xml.match(/<repeat/g) ?? []).length).toBe(2)
  })

  it('setzt Tonart bei interner Modulation im 2. Durchlauf automatisch zurück', () => {
    const xml = wrapScore([{
      id: 'P1',
      name: 'Sopran',
      measures: [
        // Takt 1: Intro in G-Dur (1#)
        sopranoAttrs(1) + noteXml('G', 5, 4),
        // Takt 2: Start Repeat (erbt G-Dur ohne eigenes <key>)
        `<barline location="left"><repeat direction="forward"/></barline>` +
          noteXml('F', 5, 4, [[1, 'L1'], [2, 'L2']]),
        // Takt 3: Modulation nach D-Dur (2#)
        `<attributes><key><fifths>2</fifths></key></attributes>` +
          noteXml('D', 5, 4, [[1, 'R1'], [2, 'R2']]) +
          `<barline location="right"><repeat direction="backward"/></barline>`,
      ],
    }])

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 3, 2, 3])
    // Erwartete Key-Folge: Takt 1 (1#), Takt 3 (2#), Takt 4 / Start Pass 2 (zurück auf 1#!), Takt 5 (2#)
    const fifths = [...res.xml.matchAll(/<fifths>(-?\d+)<\/fifths>/g)].map(m => Number(m[1]))
    expect(fifths).toEqual([1, 2, 1, 2])
  })

  it('bereinigt offene Haltebögen, Bindebögen und Dynamikgabeln an Blockgrenzen', () => {
    const xml = wrapScore([{
      id: 'P1',
      name: 'Bass',
      measures: [
        bassAttrs() +
          `<direction><direction-type><wedge type="crescendo" number="1"/></direction-type></direction>` +
          noteXml('C', 3, 4, [[1, 'A'], [2, 'B']], `<tie type="stop"/><tie type="start"/><notations><tied type="stop"/><tied type="start"/><slur type="stop" number="1"/><slur type="start" number="1"/></notations>`) +
          `<barline location="right"><repeat direction="backward"/></barline>`,
      ],
    }])

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    // Im 2. Durchlauf kein hängender incoming stop, und an beiden Pass-Enden kein offener outgoing start/wedge
    expect(res.xml).not.toContain('type="start"')
    expect(res.xml).not.toContain('<wedge')
  })

  it('behandelt Auftakt (implicit="yes") und verkürzten Schlusstakt OSMD-sicher', () => {
    const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list><part id="P1">` +
      `<measure number="0" implicit="yes">${sopranoAttrs(0, 4, 4)}${noteXml('C', 5, 1, [[1, 'Auf'], [2, 'Und']])}</measure>` +
      `<measure number="1">${noteXml('D', 5, 2, [[1, 'mit'], [2, 'neu']])}${noteXml('E', 5, 1, [[1, 'Mut'], [2, 'Kraft']])}<barline location="right"><repeat direction="backward"/></barline></measure>` +
      `</part></score-partwise>`

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 1, 2])
    // Sequenzielle Taktnummern 1..4 und implicit nur auf erstem Takt
    const nums = [...res.xml.matchAll(/<measure[^>]*number="(\d+)"/g)].map(m => Number(m[1]))
    expect(nums).toEqual([1, 2, 3, 4])
    expect((res.xml.match(/implicit="yes"/g) ?? []).length).toBe(1)
    const ensemble = readEnsemble(res.xml, { showLyrics: true, verses: null, voice: 'soprano', octave: 'strict' })
    expect(ensemble.bars.map(b => b.beats)).toEqual([1, 3, 1, 3])
  })

  it('lehnt Volta (<ending>), D.C./D.S., times >= 3, verschachtelte/offene Repeats und Part-Konflikte strikt ab', () => {
    const base = (extraBar1 = '', extraBar2 = '') => wrapScore([{
      id: 'P1',
      name: 'Sopran',
      measures: [
        sopranoAttrs() + extraBar1 + noteXml('C', 5, 4, [[1, 'A'], [2, 'B']]),
        noteXml('D', 5, 4, [[1, 'C'], [2, 'D']]) + extraBar2,
      ],
    }])

    expect(canUnrollScore(base('', '<barline location="right"><ending number="1" type="start"/><repeat direction="backward"/></barline>'))).toMatchObject({ supported: false, reason: 'volta_ending' })
    expect(canUnrollScore(base('<sound dacapo="yes"/>'))).toMatchObject({ supported: false, reason: 'jump_marker' })
    expect(canUnrollScore(base('<direction><direction-type><words>D.S. al Fine</words></direction-type></direction>'))).toMatchObject({ supported: false, reason: 'jump_marker' })
    expect(canUnrollScore(base('<direction><direction-type><coda/></direction-type></direction>'))).toMatchObject({ supported: false, reason: 'jump_marker' })
    expect(canUnrollScore(base('', '<barline location="right"><repeat direction="backward" times="3"/></barline>'))).toMatchObject({ supported: false, reason: 'repeat_times' })
    expect(canUnrollScore(base('<barline location="left"><repeat direction="forward"/></barline>'))).toMatchObject({ supported: false, reason: 'unclosed_repeat' })
    expect(canUnrollScore(base('<barline location="left"><repeat direction="forward"/></barline>', '<barline location="left"><repeat direction="forward"/></barline>'))).toMatchObject({ supported: false, reason: 'nested_repeat' })
    // Nur 1 gewählte Strophe
    expect(canUnrollScore(base(), [1])).toMatchObject({ supported: false, reason: 'too_few_verses' })

    // Widersprüchliche Repeats zwischen zwei Parts
    const conflictSatb = wrapScore([
      {
        id: 'P1',
        name: 'Sopran',
        measures: [
          sopranoAttrs() + noteXml('C', 5, 4, [[1, 'A'], [2, 'B']]) + '<barline location="right"><repeat direction="backward"/></barline>',
          noteXml('D', 5, 4, [[1, 'C'], [2, 'D']]),
        ],
      },
      {
        id: 'P2',
        name: 'Bass',
        measures: [
          bassAttrs() + noteXml('C', 3, 4, [[1, 'A'], [2, 'B']]),
          noteXml('G', 2, 4, [[1, 'C'], [2, 'D']]) + '<barline location="right"><repeat direction="backward"/></barline>',
        ],
      },
    ])
    expect(canUnrollScore(conflictSatb)).toMatchObject({ supported: false, reason: 'part_mismatch' })
    expect(unrollReasonLabel('volta_ending')).toContain('Sprungzeichen')
    expect(unrollReasonLabel('too_few_verses')).toContain('2 gewählten Strophen')
  })

  it('hält SATB synchron und zeigt <rehearsal> bei all=true nur auf dem obersten System, bei Einzelstimme auf dieser Stimme', () => {
    const satb = wrapScore([
      {
        id: 'P1',
        name: 'Sopran',
        measures: [
          sopranoAttrs() + noteXml('E', 5, 4, [[1, 'S1'], [2, 'S2']]) + '<barline location="right"><repeat direction="backward"/></barline>',
        ],
      },
      {
        id: 'P4',
        name: 'Bass',
        measures: [
          // Repeat bewusst nur in Part 1 -> Part 2 übernimmt synchron
          bassAttrs() + noteXml('G', 2, 4, [[1, 'B1'], [2, 'B2']]),
        ],
      },
    ])

    const res = unrollScoreXml(satb)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 1])

    const allView = readEnsemble(res.xml, { all: true, showLyrics: true, verses: null, hints: 'numbers_1_7' })
    expect(allView.bars.length).toBe(2)
    // Bei all:true darf <rehearsal> nur im ersten Part vorkommen (2× statt 4×)
    expect((allView.xml.match(/<rehearsal/g) ?? []).length).toBe(2)

    const bassOnly = readEnsemble(res.xml, { active: 'P4-V1', all: false, showLyrics: true, verses: null, voice: 'bass', octave: 'strict' })
    expect(bassOnly.bars.length).toBe(2)
    expect((bassOnly.xml.match(/<rehearsal/g) ?? []).length).toBe(2)
    expect(bassOnly.xml).toContain('B1')
    expect(bassOnly.xml).toContain('B2')
  })

  it('greift bei MAX_UNROLLED_MEASURES sauber als Schutzgrenze', () => {
    const barCount = Math.floor(MAX_UNROLLED_MEASURES / 2) + 5
    const measures = Array.from({ length: barCount }, (_, i) =>
      (i === 0 ? sopranoAttrs() : '') + noteXml('C', 5, 4, [[1, 'a'], [2, 'b']]),
    )
    const huge = wrapScore([{ id: 'P1', name: 'Sopran', measures }])
    const cap = canUnrollScore(huge)
    expect(cap.supported).toBe(false)
    expect(cap.reason).toBe('too_long')
    expect(unrollReasonLabel('too_long')).toContain('zu lang')
  })

  it('projiziert Proben-Notizen und Takt-Anker sauber über measureMap', () => {
    const map = [1, 2, 3, 2, 3, 4]
    const marks: ScoreAnnotation[] = [
      { id: 'mk1', measure: 2, type: 'pencil_note', label: 'nicht schleppen' },
      { id: 'mk2', measure: 3, noteId: 'P4-V1:1', type: 'breath_mark', label: 'V' },
      { id: 'mk3', measure: 4, type: 'bookmark', label: 'Schluss' },
    ]
    const projected = mapAnnotationsToUnrolled(marks, map)
    expect(projected).toEqual([
      { id: 'mk1:u2', measure: 2, type: 'pencil_note', label: 'nicht schleppen' },
      { id: 'mk2:u3', measure: 3, noteId: 'P4-V1:1', type: 'breath_mark', label: 'V' },
      { id: 'mk1:u4', measure: 4, type: 'pencil_note', label: 'nicht schleppen' },
      { id: 'mk2:u5', measure: 5, noteId: 'P4-V1:1', type: 'breath_mark', label: 'V' },
      { id: 'mk3:u6', measure: 6, type: 'bookmark', label: 'Schluss' },
    ])
    // Original bleibt unverändert
    expect(marks[0]!.measure).toBe(2)
    expect(marks[0]!.id).toBe('mk1')

    // Takt-Anker hin & zurück
    expect(findUnrolledMeasure(map, 2)).toBe(2)
    expect(findUnrolledMeasure(map, 4)).toBe(6)
    expect(originalMeasureFromUnrolled(map, 4)).toBe(2)
    expect(originalMeasureFromUnrolled(map, 5)).toBe(3)
    expect(originalMeasureFromUnrolled(map, 6)).toBe(4)
  })

  it('übernimmt mit fillEmptyRepeatLyrics fehlenden Text aus Strophe 1 im Bass (G2–C3) und Sopran (C5–G5), ohne vorhandene Strophen zu überschreiben', () => {
    // Bass-Lied (G2–C3): Note 1 hat Strophe 1 & 2, Note 2 hat nur Strophe 1 (Strophe 2 fehlt),
    // Note 3 hat Strophe 1 & leeres <lyric number="2"><text/></lyric>, Note 4 hat Strophe 1 & 2 (muss erhalten bleiben).
    const bassXml = wrapScore([{
      id: 'P1',
      name: 'Bass',
      measures: [
        bassAttrs(0) +
          noteXml('G', 2, 1, [[1, 'Still'], [2, 'Warm']]) +
          noteXml('A', 2, 1, [[1, 'ruht']]) +
          `<note><pitch><step>B</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>das</text></lyric><lyric number="2"><text></text></lyric></note>` +
          noteXml('C', 3, 1, [[1, 'Tal'], [2, 'Meer']]),
      ],
    }])
    expect(countScoreMeasures(bassXml)).toBe(1)

    // Standard (fillEmptyRepeatLyrics omitted / false): unverändert -> Note 2 & 3 bleiben im 2. Durchlauf leer
    const defRes = unrollScoreXml(bassXml)
    expect(defRes.unrolled).toBe(true)
    const defParsed = readEnsemble(defRes.xml, { showLyrics: true })
    const defPass2 = defParsed.tracks[0]!.notes.filter(n => n.measure === 2).map(n => n.lyric ?? '')
    expect(defPass2).toEqual(['Warm', '', '', 'Meer'])

    // Mit fillEmptyRepeatLyrics: true -> Note 2 ("ruht") & Note 3 ("das") übernehmen Strophe 1, Note 1 ("Warm") & Note 4 ("Meer") bleiben unangetastet!
    const filledRes = unrollScoreXml(bassXml, null, { fillEmptyRepeatLyrics: true })
    expect(filledRes.unrolled).toBe(true)
    expect(countScoreMeasures(filledRes.xml)).toBe(2)
    const filledParsed = readEnsemble(filledRes.xml, { showLyrics: true })
    const pass1 = filledParsed.tracks[0]!.notes.filter(n => n.measure === 1).map(n => n.lyric ?? '')
    const pass2 = filledParsed.tracks[0]!.notes.filter(n => n.measure === 2).map(n => n.lyric ?? '')
    expect(pass1).toEqual(['Still', 'ruht', 'das', 'Tal'])
    expect(pass2).toEqual(['Warm', 'ruht', 'das', 'Meer'])

    // Sopran-Lied (C5–G5) mit 3 Strophen: Takt 1 hat Strophe 1, 2, 3; Takt 2 hat Strophe 1 & 2, aber keine Strophe 3.
    const sopranoXml = wrapScore([{
      id: 'P1',
      name: 'Sopran',
      measures: [
        sopranoAttrs(0) +
          noteXml('C', 5, 2, [[1, 'Eins'], [2, 'Zwei'], [3, 'Drei']]) +
          noteXml('E', 5, 2, [[1, 'hell'], [2, 'klar'], [3, 'weit']]),
        noteXml('G', 5, 2, [[1, 'singt'], [2, 'klingt']]) +
          noteXml('C', 5, 2, [[1, 'fort'], [2, 'hier']]),
      ],
    }])
    const sopDefault = readEnsemble(unrollScoreXml(sopranoXml).xml, { showLyrics: true })
    // Takt 6 = 3. Strophe, Original-Takt 2 -> ohne Option leer
    expect(sopDefault.tracks[0]!.notes.filter(n => n.measure === 6).map(n => n.lyric ?? '')).toEqual(['', ''])

    const sopFilled = readEnsemble(unrollScoreXml(sopranoXml, null, { fillEmptyRepeatLyrics: true }).xml, { showLyrics: true })
    // Takt 4 = 2. Strophe, Original-Takt 2 -> bestehende Strophe 2 bleibt erhalten!
    expect(sopFilled.tracks[0]!.notes.filter(n => n.measure === 4).map(n => n.lyric ?? '')).toEqual(['klingt', 'hier'])
    // Takt 6 = 3. Strophe, Original-Takt 2 -> übernimmt fehlenden Text aus Strophe 1!
    expect(sopFilled.tracks[0]!.notes.filter(n => n.measure === 6).map(n => n.lyric ?? '')).toEqual(['singt', 'fort'])
  })
})
