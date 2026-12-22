import { expect, it } from 'vitest'
import { editLyric, lyricLine, removeVerse } from './lyricEditor'
import { readEnsemble } from './musicXmlParser'

const pitch='<pitch><step>G</step><alter>1</alter><octave>2</octave></pitch>'
const note='<note>'+pitch+'<duration>1</duration><voice>1</voice></note>'
const rest='<note><rest/><duration>1</duration></note>'
const xml='<score-partwise><part id="B"><measure number="1">'+note+rest+note+'</measure>'+
  '<measure number="2">'+rest+'</measure><measure number="3">'+rest+note+note+'</measure></part></score-partwise>'
const track='B-V1'
const line=(source:string,verse='1')=>lyricLine(source,track,verse).notes
const positions=line(xml).map(n=>n.at)
const write=(source:string,i:number,value:string,delimiter?:' '|'-'|'_',verse='1')=>
  editLyric(source,positions[i]!,verse,value,delimiter)
const three=()=>write(write(write(xml,0,'A','-'),1,'ben','-'),2,'de',' ')
const types=(source:string)=>line(source).map(n=>n.syllable?.syllabic)

it('überspringt einzelne Pausen und reine Pausentakte in derselben Stimme',()=>{
  expect(positions.map(at=>[at.measure,at.index])).toEqual([[1,0],[1,2],[3,1],[3,2]])
  expect(line(xml.replaceAll(note,rest))).toEqual([])
  expect(line(xml.replaceAll(note,'').replaceAll(rest,''))).toEqual([])
  expect(()=>editLyric(xml,{track,measure:1,index:1},'1','Test')).toThrow()
})
it('schreibt Wortgrenzen über Taktgrenzen und erhält Noten, Vorzeichen und Pausen',()=>{
  const edited=write(three(),3,'Licht',' ')
  expect(types(edited)).toEqual(['begin','middle','end','single'])
  const saved=readEnsemble(edited)
  expect(saved.notes.map(n=>n.midi)).toEqual(readEnsemble(xml).notes.map(n=>n.midi))
  expect(saved.xml).toContain('<lyric number="1"><syllabic>middle</syllabic><text>ben</text></lyric>')
  expect(edited.split(pitch)).toHaveLength(5)
})
it('repariert Anfang, Mitte und Ende beim lokalen Korrigieren, Trennen und Löschen',()=>{
  const source=three()
  expect(types(write(source,1,'bei'))).toEqual(types(source))
  expect(types(write(source,1,'bend',' '))).toEqual(['begin','end','single',undefined])
  expect(types(write(source,1,''))).toEqual(['begin',undefined,'end',undefined])
  expect(types(write(write(source,1,''),1,'ben'))).toEqual(types(source))
  expect(types(write(source,0,''))).toEqual([undefined,'begin','end',undefined])
  expect(types(write(source,2,''))).toEqual(['begin','end',undefined,undefined])
  expect(types(write(write(source,1,''),2,''))).toEqual(['single',undefined,undefined,undefined])
  expect(types(write(write(source,1,'bend',' '),1,'ben','-'))).toEqual(types(source))
})
it('erhält Melismen und andere Strophen bei Bearbeitung und Löschung',()=>{
  const held=write(three(),0,'Blüh','_','4')
  expect(held).toMatch(/<text>Blüh<\/text><extend(?:\s*\/|><\/extend)>/)
  const extra=write(held,1,'Licht & Luft',' ','5')
  expect(lyricLine(extra,track,'4').verses).toEqual(['1','4','5'])
  expect(line(extra,'4')[0]?.syllable?.extend).toBe(true)
  expect(line(extra,'5')[1]?.syllable?.text).toBe('Licht & Luft')
  const after=removeVerse(extra,track,'4')
  expect(after).not.toContain('Blüh')
  expect(line(after,'5')).toEqual(line(extra,'5'))
  expect(line(after)).toEqual(line(three()))
})
it('erkennt eine gemeinsam notierte Silbe im Bass und lässt unabhängige Stimmen unberührt',()=>{
  const shared=xml.replace(rest+note+'</measure>','<backup><duration>1</duration></backup>'+note.replace('>1</voice>','>2</voice>')+'</measure>')
  const source=write(shared,0,'Klang',' ')
  const bass=lyricLine(source,'B-V2','1').notes[0]!
  expect(bass.syllable?.text).toBe('Klang')
  const edited=editLyric(source,bass.at,'1','Ton')
  expect(readEnsemble(edited,{active:'B-V2'}).notes[0]?.lyric).toBe('Ton')
  expect(readEnsemble(edited,{active:'B-V1'}).notes[0]?.lyric).toBe('Klang')
  expect(removeVerse(source,'B-V2','1')).toContain('<text>Klang</text>')
  expect(edited).toContain('<backup><duration>1</duration></backup>')
  const own=source.replace('<voice>2</voice>','<voice>2</voice><lyric><text>Eigen</text></lyric>')
  expect(editLyric(own,bass.at,'1','Neu')).toContain('<text>Klang</text>')
})
