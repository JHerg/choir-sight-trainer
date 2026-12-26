import { describe, expect, it } from 'vitest'
import { planAudioExport } from './audioExportPlan'
import { copyBarRange, createChoirSheet, insertBar, pasteBarRange, removeBar } from './choirEditor'
import { createSheet, insertNote } from './editor'
import { changeExpression, expressionAt } from './expression'
import { editLyric } from './lyricEditor'
import { readEnsemble, readMusicXml } from './musicXmlParser'
import { planPerformance, route } from './performance'
import { readClefAtMeasure, setClefFromMeasure } from './scoreSignature'
import { canUnrollScore, mapAnnotationsToUnrolled, unrollScoreXml } from './scoreUnroll'
import type { ScoreAnnotation } from './types'

function buildComboVoltaXml(options: { versesInVolta?: number; extraOutro?: boolean; withBoundarySlur?: boolean; barCount?: number } = {}) {
  const { versesInVolta = 2, extraOutro = true, withBoundarySlur = false } = options
  // Layout:
  // T1: Intro (treble_8vb, E3)
  // T2–T3: |: body part 1 (treble_8vb, E3..G3)
  // T4–T5: body part 2 (clef change to bass, G2..C3)
  // T6–T10: 1. Haus (5 bars, ending with :|, bass G2..C3)
  // T11: 2. Haus (1 bar, bass C3)
  // T12–T13: Outro (through-composed 3rd verse, bass C3..G2, final light-heavy)
  const lyricsFor = (m: number, count: number) => {
    if (count === 0) return ''
    let out = ''
    for (let v = 1; v <= count; v++) {
      out += `<lyric number="${v}"><text>S${v}T${m}</text></lyric>`
    }
    return out
  }
  const bars: string[] = []
  // T1 Intro
  bars.push(`<measure number="1">
    <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
      <clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>
    <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><text>In</text></lyric></note>
  </measure>`)
  // T2-T3 body treble_8vb
  bars.push(`<measure number="2">
    <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
    <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${lyricsFor(2, versesInVolta)}</note>
  </measure>`)
  bars.push(`<measure number="3">
    <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${lyricsFor(3, versesInVolta)}</note>
  </measure>`)
  // T4-T5 body bass clef change
  bars.push(`<measure number="4">
    <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
    <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${lyricsFor(4, versesInVolta)}</note>
  </measure>`)
  bars.push(`<measure number="5">
    ${withBoundarySlur ? '<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type></direction>' : ''}
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration>${withBoundarySlur ? '<tie type="start"/>' : ''}<voice>1</voice><type>whole</type>${withBoundarySlur ? '<notations><tied type="start"/><slur type="start" number="1"/></notations>' : ''}${lyricsFor(5, versesInVolta)}</note>
  </measure>`)
  // T6-T10: 5-bar 1. Haus ending with :|
  for (let m = 6; m <= 10; m++) {
    const left = m === 6 ? '<barline location="left"><ending number="1" type="start"/></barline>' : ''
    const right = m === 10
      ? '<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>'
      : ''
    const stopMark = m === 6 && withBoundarySlur
      ? '<tie type="stop"/>'
      : ''
    const stopNot = m === 6 && withBoundarySlur
      ? '<notations><tied type="stop"/><slur type="stop" number="1"/></notations>'
      : ''
    const stopWedge = m === 6 && withBoundarySlur
      ? '<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type></direction>'
      : ''
    bars.push(`<measure number="${m}">${left}${stopWedge}
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration>${stopMark}<voice>1</voice><type>whole</type>${stopNot}${lyricsFor(m, versesInVolta)}</note>
    ${right}</measure>`)
  }
  // T11: 1-bar 2. Haus
  bars.push(`<measure number="11">
    <barline location="left"><ending number="2" type="start"/></barline>
    <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${lyricsFor(11, versesInVolta)}</note>
    <barline location="right"><ending number="2" type="discontinue"/></barline>
  </measure>`)
  // T12-T13: Outro (single lyric line, e.g. through-composed 3rd verse)
  if (extraOutro) {
    bars.push(`<measure number="12">
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><text>Str3</text></lyric></note>
    </measure>`)
    bars.push(`<measure number="13">
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><text>Ende</text></lyric></note>
      <barline location="right"><bar-style>light-heavy</bar-style></barline>
    </measure>`)
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">${bars.join('')}</part>
</score-partwise>`
}

describe('Volta-Editor & Normalisierung (expression.ts, choirEditor.ts)', () => {
  it('setzt ein- und mehrtaktige 1./2.-Häuser synchron über SATB, erzwingt Ausschluss und normalisiert bei Takt-Edits', () => {
    let xml = createChoirSheet('Volta-Satz', 0, '4/4', ['Sopran', 'Bass'], 6)
    // Sopran C5–G5 & Bass G2–C3
    for (let m = 1; m <= 6; m++) {
      xml = insertNote(xml, { track: 'P1-V1', measure: m, index: 0 }, { step: m % 2 ? 'C' : 'G', octave: 5, alter: 0 }, 4)
      xml = insertNote(xml, { track: 'P2-V1', measure: m, index: 0 }, { step: m % 2 ? 'G' : 'C', octave: 2 + (m % 2 ? 0 : 1), alter: 0 }, 4)
    }
    // 3-taktiges 1. Haus auf T3–T5 + :| auf T5 + 2. Haus auf T6
    xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 0 }, 'ending1')
    xml = changeExpression(xml, { track: 'P1-V1', measure: 4, index: 0 }, 'ending1')
    xml = changeExpression(xml, { track: 'P1-V1', measure: 5, index: 0 }, 'ending1')
    expect(expressionAt(xml, { track: 'P1-V1', measure: 3, index: 0 }).ending1MissingRepeat).toBe(true)

    xml = changeExpression(xml, { track: 'P1-V1', measure: 5, index: 0 }, 'backward')
    expect(expressionAt(xml, { track: 'P1-V1', measure: 3, index: 0 }).ending1MissingRepeat).toBe(false)
    expect(expressionAt(xml, { track: 'P1-V1', measure: 4, index: 0 })).toMatchObject({ ending: 1, endingStart: false, endingEnd: false })
    expect(expressionAt(xml, { track: 'P2-V1', measure: 5, index: 0 })).toMatchObject({ ending: 1, endingStart: false, endingEnd: true, backward: true })

    // Gegenseitiger Ausschluss: T5 auf 2. Haus umschalten entfernt 1. Haus aus T5 und schließt 1. Haus sauber auf T4
    const switched = changeExpression(xml, { track: 'P1-V1', measure: 5, index: 0 }, 'ending2')
    expect(expressionAt(switched, { track: 'P1-V1', measure: 4, index: 0 })).toMatchObject({ ending: 1, endingEnd: true })
    expect(expressionAt(switched, { track: 'P1-V1', measure: 5, index: 0 })).toMatchObject({ ending: 2, endingStart: true, endingEnd: true })

    // 2. Haus auf T6 setzen
    xml = changeExpression(xml, { track: 'P1-V1', measure: 6, index: 0 }, 'ending2')

    // Löschen des Start-Takts T3 -> 1. Haus startet sauber neu an T3 (ehemals T4), kein verwaistes <ending>
    const afterRemoveStart = removeBar(xml, 3)
    expect(expressionAt(afterRemoveStart, { track: 'P1-V1', measure: 3, index: 0 })).toMatchObject({ ending: 1, endingStart: true, endingEnd: false })
    expect(expressionAt(afterRemoveStart, { track: 'P1-V1', measure: 4, index: 0 })).toMatchObject({ ending: 1, endingStart: false, endingEnd: true })

    // Takt mitten im 1. Haus einfügen (vor T4) -> 1. Haus wächst sauber auf 4 Takte (T3–T6)
    const afterInsertMid = insertBar(xml, 4)
    expect(expressionAt(afterInsertMid, { track: 'P1-V1', measure: 3, index: 0 })).toMatchObject({ ending: 1, endingStart: true })
    expect(expressionAt(afterInsertMid, { track: 'P1-V1', measure: 4, index: 0 })).toMatchObject({ ending: 1, endingStart: false, endingEnd: false })
    expect(expressionAt(afterInsertMid, { track: 'P1-V1', measure: 6, index: 0 })).toMatchObject({ ending: 1, endingEnd: true })

    // Bereich nach T1 einschieben -> 1. Haus wandert sauber von T3–T5 auf T4–T6
    const clip = copyBarRange(xml, { track: 'P1-V1', from: 1, to: 1 })
    const afterRange = pasteBarRange(xml, { track: 'P1-V1', targetMeasure: 1, mode: 'insert_after', clip })
    expect(expressionAt(afterRange, { track: 'P1-V1', measure: 4, index: 0 })).toMatchObject({ ending: 1, endingStart: true })
    expect(expressionAt(afterRange, { track: 'P1-V1', measure: 6, index: 0 })).toMatchObject({ ending: 1, endingEnd: true })
  })
})

describe('MusicXML-Parser & Volta-Routing (musicXmlParser.ts, performance.ts)', () => {
  it('parst einfache 1./2.-Endings (inkl. Punkt) und markiert "1, 2" / "3" als komplex', () => {
    const xml = buildComboVoltaXml({ versesInVolta: 1, extraOutro: true })
      .replace('number="1" type="start"', 'number="1." type="start"')
      .replace('number="2" type="start"', 'number="2." type="start"')
    const score = readMusicXml(xml)
    expect(score.bars[5]?.ending).toEqual({ number: 1, start: true })
    expect(score.bars[7]?.ending).toEqual({ number: 1 })
    expect(score.bars[9]?.ending).toEqual({ number: 1, stop: true })
    expect(score.bars[10]?.ending).toEqual({ number: 2, start: true, discontinue: true })
    // <ending> bleibt im Output-XML für OSMD erhalten
    expect(score.xml).toContain('<ending')

    const complexXml = xml.replace('number="1." type="start"', 'number="1, 2" type="start"')
    expect(readMusicXml(complexXml).bars[5]?.complexEnding).toBe(true)

    const thirdHouseXml = xml.replace('number="2." type="start"', 'number="3" type="start"')
    expect(readMusicXml(thirdHouseXml).bars[10]?.complexEnding).toBe(true)
  })

  it('routet explizites & implizites |:, ungleiche Häuser (5 vs. 1), Folgetakte, ignoreRepeats und unvollständige Volta sicher', () => {
    const xml = buildComboVoltaXml({ versesInVolta: 2, extraOutro: true })
    const ens = readEnsemble(xml)
    // T1 (Intro) + T2..T5 (Body) + T6..T10 (1. Haus) + T2..T5 (Body 2. Durchlauf) + T11 (2. Haus) + T12..T13 (Outro)
    const order = route(ens.bars, 1, 13)
    expect(order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 3, 4, 5, 11, 12, 13])

    // ignoreRepeats (Takt-Bereich) bleibt streng linear
    expect(route(ens.bars, 2, 11, true)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])

    // planPerformance & WAV-Export nutzen dasselbe Volta-Routing
    const perf = planPerformance(ens, true)
    expect(perf.bars).toHaveLength(17)
    const wavPlan = planAudioExport(
      ens,
      [{ trackId: ens.active, volume: 1, muted: false, solo: false, pan: 0, instrument: 'piano' }],
      120,
    )
    expect(wavPlan.playable).toBe(true)
    expect(wavPlan.phrase.bars).toHaveLength(17)

    // Implizites |: ab Takt 1
    let imp = createSheet('Implizit', 'treble', 0, '4/4', 4)
    for (let m = 1; m <= 4; m++) {
      imp = insertNote(imp, { track: 'P1-V1', measure: m, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)
    }
    imp = changeExpression(imp, { track: 'P1-V1', measure: 3, index: 0 }, 'ending1')
    imp = changeExpression(imp, { track: 'P1-V1', measure: 3, index: 0 }, 'backward')
    imp = changeExpression(imp, { track: 'P1-V1', measure: 4, index: 0 }, 'ending2')
    expect(route(readEnsemble(imp).bars, 1, 4)).toEqual([1, 2, 3, 1, 2, 4])

    // Unvollständige Volta (1. Haus OHNE :|) -> kein Absturz, keine Endlosschleife, sauber linear
    const broken = changeExpression(imp, { track: 'P1-V1', measure: 3, index: 0 }, 'backward')
    expect(route(readEnsemble(broken).bars, 1, 4)).toEqual([1, 2, 3, 4])
  })
})

describe('Volta-Ausrollen (scoreUnroll.ts)', () => {
  it('rollt Intro + Schlüsselwechsel (8vb -> Bass) + 5-taktiges 1. Haus + 1-taktiges 2. Haus + Outro inkl. Markierungen & Schnittkanten sauber aus', () => {
    const xml = buildComboVoltaXml({ versesInVolta: 2, extraOutro: true, withBoundarySlur: true })
    const cap = canUnrollScore(xml)
    expect(cap).toMatchObject({ supported: true, hasVolta: true, estimatedMeasures: 17 })

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 3, 4, 5, 11, 12, 13])
    expect(res.xml).not.toContain('<ending')
    expect(res.xml).not.toContain('<repeat')
    // Schluss-Doppelstrich nur noch am letzten Takt (17), nicht mehr an Takt 10 (ehem. 1. Haus)
    expect((res.xml.match(/light-heavy/g) ?? []).length).toBe(1)
    expect(res.xml).toContain('1. Strophe')
    expect(res.xml).toContain('2. Strophe')
    // Outro-Text bleibt vollständig erhalten
    expect(res.xml).toContain('Str3')
    expect(res.xml).toContain('Ende')

    // Schlüssel-Wiederherstellung: T1..T3 treble_8vb, T4..T10 bass, T11 (Start Durchlauf 2 = Orig T2!) wieder treble_8vb!,
    // T13 (Orig T4) wieder bass, T15 (Orig T11 = 2. Haus) bleibt bass!
    expect(readClefAtMeasure(res.xml, 'P1-V1', 2).clef).toBe('treble_8vb')
    expect(readClefAtMeasure(res.xml, 'P1-V1', 4).clef).toBe('bass')
    expect(readClefAtMeasure(res.xml, 'P1-V1', 11)).toMatchObject({ clef: 'treble_8vb', isExplicit: true })
    expect(readClefAtMeasure(res.xml, 'P1-V1', 13)).toMatchObject({ clef: 'bass', isExplicit: true })
    expect(readClefAtMeasure(res.xml, 'P1-V1', 15).clef).toBe('bass')

    // Schnittkanten-Bereinigung: offener Tie/Slur/Wedge in Durchlauf 2 an Orig T5 (ausgerollt T14) vor Sprung nach Orig T11 (T15) wurde entfernt!
    const unrolledScore = readMusicXml(res.xml)
    const bar14Note = unrolledScore.notes.find(n => n.measure === 14)
    expect(bar14Note?.tieStart).toBeFalsy()
    expect(bar14Note?.slurred).toBeFalsy()
    expect(bar14Note?.wedges).toBeUndefined()

    // Markierungen: Body (T2) 2x, 1. Haus (T7) nur Durchlauf 1 (T7), 2. Haus (T11) nur Durchlauf 2 (T15), Outro (T12) 1x (T16)
    const marks: ScoreAnnotation[] = [
      { id: 'body', measure: 2, noteId: 'P1-V1:0', type: 'note_stamp', stamp: 'up', label: '↑' },
      { id: 'e1', measure: 7, noteId: 'P1-V1:0', type: 'note_stamp', stamp: 'alert', label: '!' },
      { id: 'e2', measure: 11, noteId: 'P1-V1:0', type: 'pencil_note', label: 'Schluss-Übergang' },
      { id: 'out', measure: 12, type: 'pencil_note', label: '3. Strophe warm' },
    ]
    const mapped = mapAnnotationsToUnrolled(marks, res.measureMap)
    expect(mapped.filter(m => m.id.startsWith('body:')).map(m => m.measure)).toEqual([2, 11])
    expect(mapped.filter(m => m.id.startsWith('e1:')).map(m => m.measure)).toEqual([7])
    expect(mapped.filter(m => m.id.startsWith('e2:')).map(m => m.measure)).toEqual([15])
    expect(mapped.filter(m => m.id.startsWith('out:')).map(m => m.measure)).toEqual([16])
  })

  it('behandelt 1-strophige Volta (1./2. Durchlauf), 1-Strophe-Filter (nicht ausrollen) und >=3-Strophen-Volta (abgelehnt) korrekt', () => {
    // 1-strophige Volta -> supported: true mit "1. Durchlauf" / "2. Durchlauf"
    const oneVerse = buildComboVoltaXml({ versesInVolta: 1, extraOutro: false })
    expect(canUnrollScore(oneVerse)).toMatchObject({ supported: true, hasVolta: true })
    const oneRes = unrollScoreXml(oneVerse)
    expect(oneRes.unrolled).toBe(true)
    expect(oneRes.xml).toContain('1. Durchlauf')
    expect(oneRes.xml).toContain('2. Durchlauf')

    // 2-strophige Volta auf nur 1 Strophe gefiltert -> NICHT ausrollen
    const twoVerse = buildComboVoltaXml({ versesInVolta: 2, extraOutro: false })
    expect(canUnrollScore(twoVerse, [1])).toMatchObject({ supported: false, reason: 'too_few_verses' })

    // 3-strophige Volta -> abgelehnt (damit Strophe 3 nicht still wegfällt)
    const threeVerse = buildComboVoltaXml({ versesInVolta: 3, extraOutro: false })
    expect(canUnrollScore(threeVerse)).toMatchObject({ supported: false, reason: 'volta_ending' })

    // Weiterhin abgelehnt: D.C. / Coda / "1, 2" / "3"
    const withDc = oneVerse.replace('<measure number="11">', '<measure number="11"><direction><direction-type><words>D.C. al Fine</words></direction-type></direction>')
    expect(canUnrollScore(withDc)).toMatchObject({ supported: false, reason: 'jump_marker' })

    const multiNum = oneVerse.replace('number="1" type="start"', 'number="1, 2" type="start"')
    expect(canUnrollScore(multiNum)).toMatchObject({ supported: false, reason: 'volta_ending' })
  })

  it('funktioniert mit Sopran C5–G5, Bass G2–C3 und Schlüsselwechsel über editLyric + setClefFromMeasure', () => {
    let xml = createSheet('Sopran-Bass-Volta', 'treble', 0, '4/4', 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)
    xml = editLyric(xml, { track: 'P1-V1', measure: 1, index: 0 }, '1', 'Hoch')
    xml = setClefFromMeasure(xml, 'P1-V1', 2, 'bass')
    xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 3, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 4, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 4)
    xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 0 }, 'ending1')
    xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 0 }, 'backward')
    xml = changeExpression(xml, { track: 'P1-V1', measure: 4, index: 0 }, 'ending2')

    const res = unrollScoreXml(xml)
    expect(res.unrolled).toBe(true)
    expect(res.measureMap).toEqual([1, 2, 3, 1, 2, 4])
    expect(readClefAtMeasure(res.xml, 'P1-V1', 4)).toMatchObject({ clef: 'treble', isExplicit: true })
    expect(readClefAtMeasure(res.xml, 'P1-V1', 5)).toMatchObject({ clef: 'bass', isExplicit: true })
  })
})
