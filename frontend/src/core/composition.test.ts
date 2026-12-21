import { expect, it } from 'vitest'
import { appendBar, correct, createSheet, inspectBar, insertNote, pitchName, staffPitch, staffStep } from './editor'
import { readEnsemble } from './musicXmlParser'

const at={track:'P1-V1',measure:1,index:0}
const empty=createSheet('Licht & Luft <1>', 'bass', -1, '4/4')
const g=staffPitch(0,'bass',-1)
const b=staffPitch(2,'bass',-1)

it('setzt H/B nach Tonart, auch auf Hilfslinien und im Violinschlüssel',()=>{
  expect(pitchName(b)).toBe('B2')
  expect(pitchName(staffPitch(2,'bass',0))).toBe('H2')
  expect(pitchName(staffPitch(1,'treble',1))).toBe('F♯4')
  for(const step of [-4,0,1,7,10,12]) expect(staffStep(staffPitch(step,'treble',3),'treble')).toBe(step)
})
it('schreibt ein leeres Blatt, fügt mittig ein und erbt Tonart und Taktart',()=>{
  expect(inspectBar(empty,at)).toMatchObject({actual:0,fifths:-1,clef:'bass'})
  let xml=insertNote(empty,at,b,1.5)
  expect(xml).not.toContain('<accidental>')
  xml=insertNote(xml,{...at,index:1},null,.5)
  xml=insertNote(xml,{...at,index:1},g,1)
  xml=insertNote(xml,{...at,index:2},b,1)
  expect(readEnsemble(xml).notes.map(n=>n.midi)).toEqual([46,43,46,null])
  expect(readEnsemble(xml).title).toBe('Licht & Luft <1>')
  expect(inspectBar(xml,at)).toMatchObject({actual:4,expected:4,mismatch:false})
  expect(()=>insertNote(xml,at,g,.5)).toThrow()
  const second={...at,measure:2}
  const longer=insertNote(appendBar(xml),second,g,2)
  expect(inspectBar(longer,second)).toMatchObject({actual:2,expected:4,fifths:-1,clef:'bass'})
  expect(readEnsemble(longer).bars).toHaveLength(2)
})
it('zählt 6/8 in Achteln und erlaubt Löschen bis zum leeren Blatt',()=>{
  const xml=insertNote(createSheet('Lied','treble',0,'6/8'),at,staffPitch(5,'treble',0),3)
  expect(inspectBar(xml,at)).toMatchObject({actual:6,expected:6})
  expect(inspectBar(correct(xml,at,{remove:true}),at).items).toHaveLength(0)
})
it.each(['<note><rest/><duration>2</duration><type>eighth</type></note>','<forward><duration>2</duration></forward>'])(
  'zählt die abschließende Achtelpause auch ohne eigene Voice-ID mit (%s)',tail=>{
    const xml=empty.replace('</measure>',[6,4,4].map(d=>'<note><pitch><step>G</step><octave>2</octave></pitch><duration>'+d+'</duration><voice>6</voice><type>quarter</type>'+(d===6?'<dot/>':'')+'</note>').join('')+tail+'</measure>')
    expect(inspectBar(xml,{...at,track:'P1-V6'})).toMatchObject({actual:4,mismatch:false})
  })
it('erhält mehrere Strophen beim Verschieben, Einfügen und Speichern',()=>{
  const words='<lyric number="1"><syllabic>begin</syllabic><text>Son</text></lyric><lyric number="2"><syllabic>single</syllabic><text>Tag</text></lyric>'
  const xml=insertNote(empty,at,g,1).replace('</note>',words+'</note>')
  const next=correct(xml,at,{pitch:b,beats:1.5})
  expect(insertNote(next,at,g,.5)).toContain(words)
  expect(next).not.toContain('<accidental>')
  expect(correct(next,at,{pitch:{...b,alter:0}})).toContain('<accidental>natural</accidental>')
})
