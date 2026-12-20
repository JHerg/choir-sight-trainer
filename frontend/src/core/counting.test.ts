import { expect, it } from 'vitest'
import { countGrid, activeCounts, ClickClock } from './counting'
import { readMusicXml } from './musicXmlParser'
import { decodeScore } from './musicXmlParser'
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
  expect(score.bars[0]).toMatchObject({start:0,beats:4})
  expect(score.bars[0]!.entries.map(e=>e.beat)).toEqual([0,1.5,2,3])
  expect(score.bars.at(-1)!.beats).toBe(4)
  expect(score.notes.some((n,i)=>n.durationBeats===3 && score.notes[i+1]?.midi===null)).toBe(true)
})
