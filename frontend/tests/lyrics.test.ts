import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { correct } from '../src/core/editor'
import { decodeScore, readEnsemble } from '../src/core/musicXmlParser'
import { musicFile } from '../src/ui/libraryFiles'

const lyric=(number:number,kind:string,word:string)=>
  '<lyric number="'+number+'"><syllabic>'+kind+'</syllabic><text>'+word+'</text></lyric>'
const verses=lyric(1,'begin','Klin')+lyric(2,'single','Schön')
const end=lyric(1,'end','gen')
function tone(octave:number,voice:number,words='') {
  return '<note><pitch><step>C</step><octave>'+octave+'</octave></pitch><duration>1</duration><voice>'+voice+'</voice>'+words+'</note>'
}
const xml='<score-partwise><part id="TB"><measure number="1"><attributes><divisions>1</divisions>'+
  '<clef><sign>F</sign><line>4</line></clef></attributes>'+tone(4,1,verses)+tone(4,1,end)+
  '<backup><duration>2</duration></backup>'+tone(3,2)+tone(3,2)+'</measure></part></score-partwise>'
const active='TB-V2'

it('zeigt gemeinsame Strophen im Bass aus MusicXML und MXL mit einer eigenen Zeile für Stufen',()=>{
  const mxl=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="part.xml"/></rootfiles></container>'),
    'part.xml':strToU8(xml)})
  for (const source of [strToU8(xml),mxl]) {
    const score=readEnsemble(decodeScore(source),{active,hints:'numbers_1_7',transpose:2})
    expect(score.notes.map(n=>n.lyric)).toEqual(['Klin','gen'])
    expect(score.xml).toContain(verses)
    expect(score.xml).toContain(end)
    expect(score.xml.match(/<lyric number="3">/g)).toHaveLength(2)
    expect(score.xml.match(/<lyric number="2">/g)).toHaveLength(1)
  }
})

it('lässt eigene Basssilben stehen und blendet nur Liedtext aus, auch bei allen Stimmen',()=>{
  const source=xml.replace(tone(3,2),tone(3,2,lyric(1,'middle','la')))
  const score=readEnsemble(source,{active,scan:true})
  expect(score.xml).toContain(lyric(1,'middle','la'))
  expect(score.xml).not.toContain('Klin')
  const hidden=readEnsemble(source,{active,all:true,showLyrics:false,hints:'solfege_do_re_mi'})
  expect(hidden.xml).not.toMatch(/Klin|Schön|gen|>la</)
  expect(hidden.xml.match(/<text>Do<\/text>/g)).toHaveLength(2)
  expect(readEnsemble(source,{active,showLyrics:false}).xml).not.toContain('<lyric')
})

it('kopiert keine fremde Silbe auf eine angebundene Bassnote',()=>{
  const tied=xml.replace(tone(3,2)+tone(3,2),['start','stop'].map(type=>
    tone(3,2).replace('<voice>','<tie type="'+type+'"/><voice>')).join(''))
  const score=readEnsemble(tied,{active})
  expect(score.xml).toContain(verses)
  expect(score.xml).not.toContain(end)
  expect(score.notes).toHaveLength(1)
})

it('behält beim Entfernen des ersten Akkordtons den gemeinsamen Text am verbleibenden Ton',()=>{
  const source=xml.replace(tone(4,1,verses),tone(4,1,verses)+tone(3,1).replace('<note>','<note><chord/>'))
  const saved=correct(source,{track:'TB-V1',measure:1,index:0},{remove:true})
  expect(saved).toContain(verses)
  expect(readEnsemble(saved).notes[0]).toMatchObject({midi:48,lyric:'Klin'})
})

it('erhält Strophen beim Korrigieren, bei einer zwischenzeitlichen Pause und im Export',async()=>{
  const at={track:active,measure:1,index:0}
  const source=xml.replace(tone(3,2),tone(3,2,verses))
  const rest=correct(source,at,{pitch:null})
  const saved=correct(rest,at,{pitch:{step:'G',octave:2,alter:0},beats:.5})
  const file=musicFile({xml:saved,builtIn:false,title:'Probe'})
  const result=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(reader.error)
    reader.readAsText(file)
  })
  expect(result.split(verses)).toHaveLength(3)
  expect(readEnsemble(result,{active}).notes[0]).toMatchObject({midi:43,lyric:'Klin'})
})
