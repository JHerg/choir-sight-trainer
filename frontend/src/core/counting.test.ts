import { expect, it } from 'vitest'
import { countGrid, activeCounts, ClickClock, hasCompoundSixEight } from './counting'
import { readEnsemble, readMusicXml, decodeScore } from './musicXmlParser'
import { unrollScoreXml } from './scoreUnroll'
import { readFileSync } from 'node:fs'

it('teilt punktierte Noten und Pausen weiter und beginnt jeden Takt auf der Eins', () => {
  const bars = [{start:0,beats:4},{start:4,beats:3}]
  expect(countGrid(bars,'off')).toEqual([])
  expect(countGrid(bars,'quarter').map(t=>t.label)).toEqual('1234123'.split(''))
  const grid = countGrid(bars,'eighth')
  expect(grid.map(t=>t.label).join('')).toBe('1+2+3+4+1+2+3+')
  expect(grid.filter(t=>t.accent).map(t=>t.beat)).toEqual([0,4])
  expect(activeCounts('eighth',true,1)).toBe('eighth')
  expect(activeCounts('eighth',true,2)).toBe('off')
  expect(activeCounts('quarter',false,2)).toBe('quarter')
  const clock = new ClickClock(grid,80,2)
  expect(clock.due(1.91)[0]).toMatchObject({time:2,accent:true})
  expect(clock.due(1.99)).toEqual([])
  expect(clock.due(2.31)[0]).toMatchObject({time:2.375,label:'+'})
  expect(clock.due(4.95)[0]).toMatchObject({time:5,accent:true})
  expect(clock.due(12)).toEqual([])
})
it('liest die Taktgrenzen unabhängig von der Länge der Einzeltöne', () => {
  const score = readMusicXml(decodeScore(readFileSync('public/exercises/6-C.mxl')))
  expect(score.bars[0]).toMatchObject({start:0,beats:4,time:{beats:4,beatType:4}})
  expect(score.bars[0]!.entries.map(e=>e.beat)).toEqual([0,1.5,2,3])
  expect(score.bars.at(-1)!.beats).toBe(4)
  expect(score.notes.some((n,i)=>n.durationBeats===3 && score.notes[i+1]?.midi===null)).toBe(true)
})

it('zählt 2/4, 3/4, 4/4, 6/8, 9/8, 12/8 und 2/2 in Grob & Alle musikalisch korrekt', () => {
  // 2/4 & 3/4 & 4/4
  expect(countGrid([{ start: 0, beats: 2, time: { beats: 2, beatType: 4 } }], 'quarter').map(p => p.label)).toEqual(['1', '2'])
  expect(countGrid([{ start: 0, beats: 2, time: { beats: 2, beatType: 4 } }], 'eighth').map(p => p.label)).toEqual(['1', '+', '2', '+'])
  expect(countGrid([{ start: 0, beats: 3, time: { beats: 3, beatType: 4 } }], 'quarter').map(p => p.label)).toEqual(['1', '2', '3'])
  expect(countGrid([{ start: 0, beats: 3, time: { beats: 3, beatType: 4 } }], 'eighth').map(p => p.label)).toEqual(['1', '+', '2', '+', '3', '+'])

  // 6/8: Grob = 2er-Puls (0, 1.5), Alle = 1 2 3 4 5 6
  const sixEight = [{ start: 0, beats: 3, time: { beats: 6, beatType: 8 } }]
  const coarse68 = countGrid(sixEight, 'quarter')
  expect(coarse68.map(p => p.label)).toEqual(['1', '2'])
  expect(coarse68.map(p => p.beat)).toEqual([0, 1.5])
  expect(coarse68.map(p => p.accent)).toEqual([true, false])
  const all68 = countGrid(sixEight, 'eighth')
  expect(all68.map(p => p.label)).toEqual(['1', '2', '3', '4', '5', '6'])
  expect(all68.map(p => p.beat)).toEqual([0, 0.5, 1, 1.5, 2, 2.5])
  expect(hasCompoundSixEight(sixEight)).toBe(true)

  // 9/8, 12/8, 2/2 ohne Absturz
  expect(countGrid([{ start: 0, beats: 4.5, time: { beats: 9, beatType: 8 } }], 'quarter').map(p => p.label)).toEqual(['1', '2', '3'])
  expect(countGrid([{ start: 0, beats: 4.5, time: { beats: 9, beatType: 8 } }], 'eighth').map(p => p.label)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
  expect(countGrid([{ start: 0, beats: 6, time: { beats: 12, beatType: 8 } }], 'quarter').map(p => p.label)).toEqual(['1', '2', '3', '4'])
  expect(countGrid([{ start: 0, beats: 4, time: { beats: 2, beatType: 2 } }], 'quarter').map(p => p.label)).toEqual(['1', '2'])
  expect(countGrid([{ start: 0, beats: 4, time: { beats: 2, beatType: 2 } }], 'eighth').map(p => p.label)).toEqual(['1', '+', '2', '+'])
})

it('vererbt Taktarten auf Folgetakte (Bass G2–C3 & Sopran C5–G5) und erhält Taktartwechsel beim Ausrollen', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <score-partwise version="4.0">
    <part-list>
      <score-part id="P1"><part-name>Sopran</part-name></score-part>
      <score-part id="P2"><part-name>Bass</part-name></score-part>
    </part-list>
    <part id="P1">
      <measure number="1">
        <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
        <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><lyric number="1"><text>1. Eins</text></lyric><lyric number="2"><text>2. Zwei</text></lyric></note>
        <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      </measure>
      <measure number="2">
        <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
      </measure>
      <measure number="3">
        <note><pitch><step>G</step><octave>5</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
        <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
      </measure>
    </part>
    <part id="P2">
      <measure number="1">
        <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
        <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
        <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><lyric number="1"><text>1. Eins</text></lyric><lyric number="2"><text>2. Zwei</text></lyric></note>
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      </measure>
      <measure number="2">
        <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
        <note><pitch><step>A</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
        <note><pitch><step>G</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
      </measure>
      <measure number="3">
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
        <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
      </measure>
    </part>
  </score-partwise>`

  const ensemble = readEnsemble(xml, { all: true })
  expect(ensemble.bars.map(b => b.time)).toEqual([
    { beats: 4, beatType: 4 },
    { beats: 6, beatType: 8 },
    { beats: 6, beatType: 8 },
  ])

  // Nach dem Ausrollen (2 Strophen -> 6 Takte): Takt 4 springt sauber zurück auf 4/4, Takt 5 & 6 wieder 6/8!
  const unrolled = unrollScoreXml(xml, null)
  expect(unrolled.unrolled).toBe(true)
  const unrolledEnsemble = readEnsemble(unrolled.xml, { all: true })
  expect(unrolledEnsemble.bars.map(b => b.time)).toEqual([
    { beats: 4, beatType: 4 },
    { beats: 6, beatType: 8 },
    { beats: 6, beatType: 8 },
    { beats: 4, beatType: 4 },
    { beats: 6, beatType: 8 },
    { beats: 6, beatType: 8 },
  ])

  // Fallback 4/4 wenn kein <time> im XML existiert
  const noTimeXml = `<score-partwise><part id="B"><measure number="1"><attributes><divisions>1</divisions><clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`
  expect(readMusicXml(noTimeXml).bars[0]!.time).toEqual({ beats: 4, beatType: 4 })
})
