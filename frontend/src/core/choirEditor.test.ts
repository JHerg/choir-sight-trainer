import {it,expect} from 'vitest'
import {appendBar,correct,createSheet,firstPosition,insertNote,inspectBar,pitchMidi,splitTriplet,staffPitch,staffStep} from './editor'
import {createChoirSheet,draftVoices,removeChoirBar,completeChoir,copyVerse} from './choirEditor'
import {editLyric,lyricLine} from './lyricEditor'
import {changeExpression} from './expression'
import {readEnsemble} from './musicXmlParser'
import {mixPreset} from './loopController'

const at=(n:number,measure=1,index=0)=>({track:'P'+n+'-V1',measure,index})
const pitch=(n:number)=>staffPitch(3,n===4?'bass':n===3?'treble_8vb':'treble',0)
const sheet=()=>createChoirSheet('Chor',0,'4/4')
const parts=(xml:string)=>xml.match(/<part id="[^"]+">[\s\S]*?<\/part>/g)!
const full=()=>[1,2,3,4].reduce((xml,n)=>insertNote(xml,at(n),pitch(n),4),sheet())

it('legt vier eigenständige Stimmen mit exakten Schlüsseln an und erhält die Pausenstimmen beim Speichern',()=>{
  const xml=sheet()
  expect(draftVoices(xml).map(t=>t.label)).toEqual(['Sopran','Alt','Tenor','Bass'])
  expect([1,2,3,4].map(n=>inspectBar(xml,at(n)).clef)).toEqual(['treble','treble','treble_8vb','bass'])
  const saved=completeChoir(insertNote(xml,at(4),pitch(4),1))
  const score=readEnsemble(saved,{active:'P4-V1',all:true})
  expect(parts(score.xml)).toHaveLength(4)
  expect(score.tracks.map(t=>t.notes[0]?.midi)).toEqual([null,null,null,48])
  expect(score.tracks.map(t=>t.notes.reduce((s,n)=>s+n.durationBeats,0))).toEqual([4,4,4,4])
  expect(inspectBar(saved,at(4)).remaining).toBe(3)
  expect(inspectBar(saved,at(1)).items).toHaveLength(0)
  expect(readEnsemble(full()).tracks.map(t=>t.notes[0]?.midi)).toEqual([69,69,57,48])
  expect(mixPreset(score.tracks,score.active,'solo').map(c=>c.volume)).toEqual([0,0,0,1])
})

it('erhält andere importierte Parts beim Bearbeiten mit lokaler divisions-Skalierung vollständig',()=>{
  const xml=full().replace('Chorraum','Import').replaceAll('<duration>96','<duration>4').replaceAll('<divisions>24','<divisions>1')
  let edited=correct(xml,at(4),{beats:1})
  edited=splitTriplet(edited,at(4))
  edited=changeExpression(edited,at(4),'fermata')
  edited=editLyric(edited,at(4),'2','Bass')
  expect(parts(completeChoir(edited)).slice(0,3)).toEqual(parts(xml).slice(0,3))
  expect(parts(edited)[3]).toContain('<divisions>12</divisions>')
  const after=readEnsemble(edited,{active:'P4-V1',all:true})
  expect(after.tracks).toHaveLength(4)
  expect(after.notes[0]).toMatchObject({durationBeats:1/3,fermata:true,lyric:'Bass'})
  expect(after.xml).toContain('<tuplet ')
})

it('ergänzt und entfernt Takte synchron, erhält die Anfangsattribute und bindet Pausen an die Taktart',()=>{
  let xml=appendBar(createChoirSheet('Chor',-2,'6/8'))
  xml=insertNote(xml,at(3,2),pitch(3),3)
  xml=appendBar(xml)
  expect(parts(xml).every(p=>p.match(/<measure /g)?.length===3)).toBe(true)
  expect(readEnsemble(xml).bars.map(b=>b.beats)).toEqual([3,3,3])
  xml=removeChoirBar(xml,1)
  for(const n of [1,2,3,4]) expect(inspectBar(xml,at(n))).toMatchObject({count:2,fifths:-2,expected:6,unit:8})
  expect(readEnsemble(xml).tracks[2]?.notes[0]?.midi).toBe(57)
  expect(()=>removeChoirBar(removeChoirBar(xml,2),1)).toThrow()
})

it('kopiert nur die gewählte Strophe auf gleiche Einsätze, alle Texte bleiben unabhängig',()=>{
  let xml=editLyric(full(),at(2),'2','Alt')
  xml=editLyric(xml,at(4),'1','Licht')
  const result=copyVerse(xml,at(4).track,'1')
  for(const n of [1,2,3,4]) expect(lyricLine(result,at(n).track,'1').notes[0]?.syllable?.text).toBe('Licht')
  expect(lyricLine(result,at(2).track,'2').notes[0]?.syllable?.text).toBe('Alt')
  expect(lyricLine(editLyric(result,at(2),'1','Neu'),at(4).track,'1').notes[0]?.syllable?.text).toBe('Licht')
})

it('lässt Zeitlücken und fremde Stimmnummern im Import unangetastet',()=>{
  const xml=full().replace('Chorraum','Import').replace('<duration>96','<duration>72')
    .replace('</measure>','<forward><duration>24</duration></forward></measure>')
    .replaceAll('<voice>1','<voice>5')
  const edited=correct(xml,{...at(4),track:'P4-V5'},{pitch:staffPitch(4,'bass',0)})
  expect(parts(edited)[0]).toBe(parts(xml)[0])
  const more=appendBar(edited)
  expect(more).not.toContain('<voice>1</voice>')
  expect(readEnsemble(more).tracks.map(t=>t.notes.at(-1)?.beatStart)).toEqual([4,4,4,4])
})

it('lässt einstimmige Entwürfe und die freie Takteingabe unverändert',()=>{
  const xml=createSheet('Solo','bass',0,'4/4')
  expect(draftVoices(xml)).toEqual([{id:firstPosition.track,label:'Stimme'}])
  expect(completeChoir(xml)).toBe(xml)
  expect(appendBar(xml)).not.toContain('<rest')
})

it('speichert Tenor-Noten als klingende Tonhöhe im oktavierten Violinschlüssel ohne doppelte Oktavierung',()=>{
  let xml=sheet()
  // Bass G2-C3, Sopran C5-G5, Tenor auf 2. Linie (G4 notiert -> G3 klingend), 3. Zwischenraum (C5 -> C4), 3. Linie (H4 -> H3)
  xml=insertNote(xml,at(4,1,0),staffPitch(0,'bass',0),2)
  xml=insertNote(xml,at(4,1,1),staffPitch(3,'bass',0),2)
  xml=insertNote(xml,at(1,1,0),staffPitch(5,'treble',0),2)
  xml=insertNote(xml,at(1,1,1),staffPitch(9,'treble',0),2)
  xml=insertNote(xml,at(2,1,0),staffPitch(3,'treble',0),4)
  for (const [index,line] of [2,5,4].entries()) {
    xml=insertNote(xml,at(3,1,index),staffPitch(line,'treble_8vb',0),1)
  }
  const saved=completeChoir(xml)
  const tenorBar=inspectBar(saved,at(3))
  expect(tenorBar.clef).toBe('treble_8vb')
  expect(tenorBar.items.map(n=>n.pitch && [n.pitch.step,n.pitch.octave,staffStep(n.pitch,'treble_8vb'),pitchMidi(n.pitch)])).toEqual([
    ['G',3,2,55],['C',4,5,60],['B',3,4,59],
  ])
  const all=readEnsemble(saved,{active:'P3-V1',all:true})
  expect(all.tracks[0]!.notes.map(n=>n.midi)).toEqual([72,79]) // Sopran C5–G5
  expect(all.tracks[2]!.notes.slice(0,3).map(n=>n.midi)).toEqual([55,60,59]) // Tenor klingend G3–C4–H3
  expect(all.tracks[3]!.notes.map(n=>n.midi)).toEqual([43,48]) // Bass G2–C3
  expect(all.xml).toContain('<clef-octave-change>-1</clef-octave-change>')
  // OSMD addiert +1 Oktave bei clef-octave-change=-1 -> <octave>3/4</octave> erscheint visuell auf G4-C5-H4
  const tenorPart=all.xml.match(/<part id="P3">[\s\S]*?<\/part>/)?.[0]??''
  expect(tenorPart).toContain('<step>G</step><alter>0</alter><octave>3</octave>')
  expect(tenorPart).toContain('<step>C</step><alter>0</alter><octave>4</octave>')
  expect(tenorPart).toContain('<step>B</step><alter>0</alter><octave>3</octave>')
  expect(readEnsemble(saved,{active:'P3-V1',all:false}).notes.slice(0,3).map(n=>n.midi)).toEqual([55,60,59])
})
