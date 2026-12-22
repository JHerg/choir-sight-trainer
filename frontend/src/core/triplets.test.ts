import { expect, it } from 'vitest'
import { appendBar, correct, createSheet, firstPosition, insertNote, inspectBar, splitTriplet, staffPitch } from './editor'
import { changeExpression, expressionAt } from './expression'
import { readEnsemble } from './musicXmlParser'
import { planPerformance } from './performance'
import { countGrid } from './counting'

const at=(index:number,measure=1)=>({...firstPosition,index,measure})
const bass=staffPitch(0,'bass',0)
function bar(...values:number[]) {
  return values.reduce((xml,b,i)=>insertNote(xml,at(i),b<0?null:bass,Math.abs(b)),createSheet('Triolen','bass',0,'4/4'))
}

it('teilt Viertel und Halbe exakt, neben Achtel, Sechzehntel und punktierter Pause',()=>{
  const xml=splitTriplet(splitTriplet(bar(1,2,.5,-.375,.125),at(0)),at(3))
  const result=inspectBar(xml,at(0))
  expect(result).toMatchObject({actual:4,mismatch:false})
  expect(result.items.map(n=>n.beats)).toEqual([1/3,1/3,1/3,2/3,2/3,2/3,.5,.375,.125])
  expect(result.items.map(n=>n.triplet?.start)).toEqual([0,0,0,3,3,3,undefined,undefined,undefined])
  expect(xml).toContain('<divisions>24</divisions>')
  expect(xml.match(/<time-modification><actual-notes>3<\/actual-notes><normal-notes>2<\/normal-notes>/g)).toHaveLength(6)
  for(const type of ['start','stop']) expect(xml.split('<tuplet type="'+type+'" bracket="yes" show-number="actual"')).toHaveLength(3)
  expect(inspectBar(readEnsemble(xml).xml,at(0)).items[4]?.triplet?.base).toBe(1)
  expect(()=>insertNote(xml,at(9),bass,.25)).toThrow(/passt/)
})

it('erhält Strophen, Bögen, Gabel, Dynamik, Fermate, Wiederholung und nachfolgende Takte',()=>{
  const original=bar(1,1,1,1).replace('</note>','<lyric number="2"><text>La</text></lyric></note>')
  let xml=insertNote(appendBar(original),at(0,2),null,.25)
  for (const kind of ['tie','slur','fermata','pp','forward','backward','crescendo'] as const)
    xml=changeExpression(xml,at(0),kind,3)
  xml=splitTriplet(xml,at(0))
  expect(xml).toContain('<divisions>12</divisions>')
  expect(xml.match(/<lyric number="2"><text>La/g)).toHaveLength(1)
  expect(expressionAt(xml,at(0))).toMatchObject({slur:true,fermata:true,dynamic:'pp',forward:true,backward:true,wedge:'crescendo',end:5})
  expect(expressionAt(xml,at(2)).tie).toBe(true)
  expect(inspectBar(xml,at(0,2)).items[0]?.beats).toBe(.25)
  expect(readEnsemble(xml).notes[2]?.segments).toHaveLength(2)
})

it.each([0,1,2])('löst beim Löschen von Position %i die Gruppe ohne verwaiste Zeichen auf',index=>{
  const xml=splitTriplet(bar(-1,1,2),at(0))
  expect(inspectBar(xml,at(0)).items.slice(0,3).every(n=>!n.pitch)).toBe(true)
  const updated=correct(xml,at(1),{pitch:bass})
  expect(updated.match(/<tuplet /g)).toHaveLength(2)
  const result=correct(updated,at(index),{remove:true})
  expect(result).not.toMatch(/<tuplet|time-modification/)
  expect(inspectBar(result,at(0)).items.map(n=>n.beats)).toEqual([.5,.5,1,2])
  expect(inspectBar(result,at(0)).mismatch).toBe(false)
})

it('löscht bei anliegender Dynamik die richtige Note und behält die nächste Fermate',()=>{
  let xml=splitTriplet(bar(1,1,2),at(0))
  xml=changeExpression(correct(xml,at(1),{pitch:null}),at(2),'fermata')
  xml=correct(changeExpression(xml,at(0),'ff'),at(0),{remove:true})
  expect(inspectBar(xml,at(0)).items[0]?.pitch).toBeNull()
  expect(expressionAt(xml,at(1)).fermata).toBe(true)
})

it('behält beim Ergänzen fehlender Attribute im ersten Takt die Reihenfolge',()=>{
  const xml='<score-partwise><part id="P1"><measure><note><rest/><duration>1</duration><lyric><text>La</text></lyric></note></measure></part></score-partwise>'
  const updated=splitTriplet(xml,at(0))
  expect(updated.split('</note>')[0]).toContain('<text>La</text>')
  expect(inspectBar(updated,at(0)).items[0]?.triplet?.base).toBe(.5)
})

it('ändert den Wert als ganze Gruppe und schützt vor Überfüllung und Einschüben',()=>{
  const xml=splitTriplet(bar(1,1),at(0))
  const longer=correct(xml,at(1),{beats:1})
  expect(inspectBar(longer,at(0)).items.map(n=>n.beats)).toEqual([2/3,2/3,2/3,1])
  expect(correct(longer,at(2),{beats:.5}).match(/<tuplet /g)).toHaveLength(2)
  expect(()=>insertNote(xml,at(1),bass,1)).toThrow(/Triole/)
  expect(()=>splitTriplet(xml,at(0))).toThrow()
  expect(()=>correct(splitTriplet(bar(1,1,2),at(0)),at(0),{beats:1})).toThrow(/passt/)
})

it('hält Klicks, Cursor und Gesang über zwölf Triolen-Achtel auf demselben Raster',()=>{
  let xml=bar(1,1,1,1)
  for (let i=3;i>=0;i--) xml=splitTriplet(xml,at(i))
  xml=insertNote(appendBar(xml),at(0,2),bass,1)
  const score=planPerformance(readEnsemble(xml),false)
  expect(score.bars.map(b=>b.beats)).toEqual([4,1])
  expect(score.notes.map(n=>n.beatStart)).toEqual(Array.from({length:13},(_,i)=>i/3))
  expect(score.notes.slice(0,3).reduce((s,n)=>s+n.durationBeats,0)).toBe(1)
  expect(score.bars[0]?.entries.map(e=>e.beat)).toEqual(score.notes.slice(0,12).map(n=>n.beatStart))
  expect(countGrid(score.bars,'quarter').map(p=>p.beat)).toEqual([0,1,2,3,4])
})

it('skaliert fehlende divisions, Vorschübe, Rücksprünge und Versätze exakt',()=>{
  const xml=bar(1,1).replace('<divisions>4</divisions>','').replaceAll('<duration>4','<duration>1')
    .replace('</measure>','<direction><direction-type><words>A</words></direction-type><offset>1</offset></direction><backup><duration>2</duration></backup><forward><duration>1</duration></forward></measure>')
  const result=splitTriplet(xml,at(1))
  expect(result).toContain('<divisions>12</divisions>')
  expect(result).toContain('<backup><duration>24</duration>')
  expect(result).toContain('<forward><duration>12</duration>')
  expect(result).toContain('<offset>12</offset>')
})
