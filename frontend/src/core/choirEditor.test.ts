import {it,expect} from 'vitest'
import {appendBar,correct,createSheet,firstPosition,insertNote,inspectBar,pitchMidi,splitTriplet,staffPitch,staffStep} from './editor'
import {createChoirSheet,draftVoices,insertBar,removeBar,removeChoirBar,completeChoir,copyVerse,resizeReport,shiftLoop,shiftMarks} from './choirEditor'
import {editLyric,lyricLine} from './lyricEditor'
import {changeExpression,expressionAt} from './expression'
import {readEnsemble} from './musicXmlParser'
import {mixPreset} from './loopController'
import {planPerformance} from './performance'
import {scanResult} from './scan'
import type {OmrQualityReport,ScoreAnnotation} from './types'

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

it('fügt leeren Takt vor Takt 1 in SATB & einstimmig ein, übernimmt Attribute und nummeriert sauber neu',()=>{
  // SATB mit Bass (G2–C3), Sopran (C5–G5), Wiederholungszeichen auf Original-Takt 1 und Liedtext
  let satb=createChoirSheet('Auftaktprobe',-1,'3/4')
  satb=insertNote(satb,at(1,1,0),staffPitch(5,'treble',-1),1.5) // Sopran C5
  satb=insertNote(satb,at(1,1,1),staffPitch(9,'treble',-1),1.5) // Sopran G5
  satb=insertNote(satb,at(4,1,0),staffPitch(0,'bass',-1),1.5)   // Bass G2
  satb=insertNote(satb,at(4,1,1),staffPitch(3,'bass',-1),1.5)   // Bass C3
  satb=editLyric(satb,at(1,1,0),'1','Klang')
  satb=changeExpression(satb,at(1,1,0),'forward')

  const shifted=completeChoir(insertBar(satb,1))
  expect(parts(shifted).every(p=>p.match(/<measure /g)?.length===2)).toBe(true)
  for (const part of parts(shifted)) {
    expect([...part.matchAll(/<measure[^>]*number="(\d+)"/g)].map(m=>m[1])).toEqual(['1','2'])
  }
  // Schlüssel, Tonart und Taktart gelten ab neuem Takt 1; Fokus-Takt 1 ist direkt leer beschreibbar
  for (const [n,clef] of [[1,'treble'],[2,'treble'],[3,'treble_8vb'],[4,'bass']] as const) {
    expect(inspectBar(shifted,at(n,1))).toMatchObject({clef,fifths:-1,expected:3,unit:4,count:2})
    expect(inspectBar(shifted,at(n,1)).items).toHaveLength(0)
  }
  // Wiederholungszeichen und Text wandern mit Original-Takt 1 -> Takt 2
  expect(expressionAt(shifted,at(1,1)).forward).toBe(false)
  expect(expressionAt(shifted,at(1,2)).forward).toBe(true)
  expect(lyricLine(shifted,at(1).track,'1').notes[0]).toMatchObject({at:{measure:2,index:0},syllable:{text:'Klang'}})
  // OSMD/Playback & Export: Takt 1 ist gültige Ganztaktpause (3 Schläge), Takt 2 enthält Sopran C5–G5 & Bass G2–C3
  const view=readEnsemble(shifted,{active:'P4-V1',all:true})
  expect(view.bars.map(b=>b.beats)).toEqual([3,3])
  expect(view.tracks[0]!.notes.map(n=>[n.measure,n.midi,n.durationBeats])).toEqual([[1,null,3],[2,72,1.5],[2,79,1.5]])
  expect(view.tracks[3]!.notes.map(n=>[n.measure,n.midi,n.durationBeats])).toEqual([[1,null,3],[2,43,1.5],[2,48,1.5]])

  // Einstimmig (Bass G2–C3 und Sopran C5–G5) direkt ohne Noteneingabe speicherbar
  for (const [clef,lo,hi,midis] of [
    ['bass',0,3,[43,48]],
    ['treble',5,9,[72,79]],
  ] as const) {
    let solo=createSheet('Solo',clef,1,'6/8')
    solo=insertNote(solo,at(1,1,0),staffPitch(lo,clef,1),1.5)
    solo=insertNote(solo,at(1,1,1),staffPitch(hi,clef,1),1.5)
    const before=completeChoir(insertBar(solo,1))
    expect(inspectBar(before,at(1,1))).toMatchObject({clef,fifths:1,expected:6,unit:8,count:2})
    expect(inspectBar(before,at(1,1)).items).toHaveLength(0)
    const parsed=readEnsemble(before)
    expect(parsed.bars.map(b=>b.beats)).toEqual([3,3])
    expect(parsed.notes.map(n=>[n.measure,n.midi,n.durationBeats])).toEqual([[1,null,3],[2,midis[0],1.5],[2,midis[1],1.5]])
    // Auch Löschen funktioniert auf einstimmigen Blättern und erhält Attribute
    const deleted=removeBar(before,1)
    expect(inspectBar(deleted,at(1,1))).toMatchObject({clef,fifths:1,expected:6,unit:8,count:1})
    expect(readEnsemble(deleted).notes.map(n=>n.midi)).toEqual([...midis])
    expect(()=>removeBar(deleted,1)).toThrow()
  }
})

it('fügt Takte dazwischen & am Ende ein und verschiebt Markierungen, Loop-Grenzen und Scan-Hinweise synchron',()=>{
  let xml=appendBar(createChoirSheet('Zwischentakt',0,'4/4'))
  xml=insertNote(xml,at(4,1,0),staffPitch(0,'bass',0),4) // Bass G2 in T1
  xml=insertNote(xml,at(4,2,0),staffPitch(3,'bass',0),4) // Bass C3 in T2
  xml=insertNote(xml,at(1,1,0),staffPitch(5,'treble',0),4) // Sopran C5 in T1
  xml=insertNote(xml,at(1,2,0),staffPitch(9,'treble',0),4) // Sopran G5 in T2
  // Bindebogen & Crescendo über die Grenze T1 -> T2 bleiben intakt
  xml=changeExpression(xml,at(1,1,0),'slur')
  xml=changeExpression(xml,at(1,1,0),'crescendo',1)

  const mid=completeChoir(insertBar(xml,2))
  expect(parts(mid).every(p=>[...p.matchAll(/<measure[^>]*number="(\d+)"/g)].map(m=>m[1]).join(',')==='1,2,3')).toBe(true)
  expect(readEnsemble(mid,{active:'P4-V1',all:true}).tracks[3]!.notes.map(n=>[n.measure,n.midi])).toEqual([[1,43],[2,null],[3,48]])
  expect(expressionAt(mid,at(1,1,0))).toMatchObject({slur:true,wedge:'crescendo'})
  expect(expressionAt(mid,at(1,2,-1)).spans.map(s=>s.kind).sort()).toEqual(['crescendo','slur'])

  // Nach letztem Takt (Takt 4) einfügen
  const end=completeChoir(insertBar(mid,4))
  expect(readEnsemble(end,{active:'P1-V1',all:true}).bars.map(b=>b.beats)).toEqual([4,4,4,4])

  // Pure Shift-Helper: Marks
  const marks:ScoreAnnotation[]=[
    {id:'m1',measure:1,type:'bookmark',label:'Start'},
    {id:'m2',measure:2,noteId:'P4-V1:0',type:'breath_mark',label:'V'},
    {id:'m3',measure:3,type:'pencil_note',label:'Leise'},
  ]
  const shiftedMarks=shiftMarks(marks,2,'insert')
  expect(shiftedMarks.map(m=>[m.id,m.measure,m.noteId])).toEqual([['m1',1,undefined],['m2',3,'P4-V1:0'],['m3',4,undefined]])
  expect(shiftMarks(shiftedMarks,2,'remove').map(m=>[m.id,m.measure])).toEqual([['m1',1],['m2',2],['m3',3]])

  // Pure Shift-Helper: Phrasen-Loop
  expect(shiftLoop({from:1,to:3},1,'insert',4)).toEqual({from:2,to:4})
  expect(shiftLoop({from:2,to:4},3,'insert',5)).toEqual({from:2,to:5}) // wächst um 1 Takt mit
  expect(shiftLoop({from:2,to:4},5,'insert',5)).toEqual({from:2,to:4})
  expect(shiftLoop({from:1},1,'insert',4)).toEqual({from:1}) // ungesetzter Standard bleibt 1..Ende
  expect(shiftLoop({from:2,to:5},3,'remove',4)).toEqual({from:2,to:4})

  // Pure Shift-Helper: Scan-Report inkl. scanResult-Invariante
  const report:OmrQualityReport={
    sourceFilename:'Scan.pdf',manuallyVerified:false,
    pages:[{page:1,from:1,to:2},{page:2,from:3,to:4}],
    flaggedMeasures:[
      {page:1,pageMeasure:1,measure:1,reason:'Auftakt prüfen'},
      {page:1,pageMeasure:2,measure:2,reason:'Taktsumme prüfen'},
      {page:2,pageMeasure:1,measure:3,voiceId:'P4',reason:'Vorzeichen prüfen'},
    ],
  }
  const repInserted=resizeReport(report,2,'insert')!
  expect(scanResult({report:repInserted},2,5)).toEqual(repInserted)
  expect(repInserted.pages).toEqual([{page:1,from:1,to:3},{page:2,from:4,to:5}])
  expect(repInserted.flaggedMeasures).toEqual([
    {page:1,pageMeasure:1,measure:1,reason:'Auftakt prüfen'},
    {page:1,pageMeasure:3,measure:3,reason:'Taktsumme prüfen'},
    {page:2,pageMeasure:1,measure:4,voiceId:'P4',reason:'Vorzeichen prüfen'},
  ])
})

it('trennt Haltebögen über die Einfügegrenze sauber auf und stellt den Zustand per Undo wieder her',()=>{
  let xml=appendBar(createChoirSheet('Haltebogen',0,'4/4'))
  // Bass G2 in T1 gebunden an G2 in T2 (plus interner Haltebogen G2->G2 in T2); Sopran C5 in T1 gebunden an C5 in T2
  xml=insertNote(xml,at(4,1,0),staffPitch(0,'bass',0),4)
  xml=insertNote(xml,at(4,2,0),staffPitch(0,'bass',0),2)
  xml=insertNote(xml,at(4,2,1),staffPitch(0,'bass',0),2)
  xml=insertNote(xml,at(1,1,0),staffPitch(5,'treble',0),4)
  xml=insertNote(xml,at(1,2,0),staffPitch(5,'treble',0),4)
  xml=changeExpression(xml,at(4,1,0),'tie')
  xml=changeExpression(xml,at(4,2,0),'tie')
  xml=changeExpression(xml,at(1,1,0),'tie')

  const snapshot={xml,marks:[{id:'b',measure:2,type:'bookmark' as const,label:'Refrain'}],loop:{from:1,to:2}}
  const insertedXml=insertBar(snapshot.xml,2)
  const insertedLoop=shiftLoop(snapshot.loop,2,'insert',3)
  const insertedMarks=shiftMarks(snapshot.marks,2,'insert')

  // Grenzüberschreitende Ties in Bass und Sopran sind sauber getrennt
  expect(expressionAt(insertedXml,at(4,1,0)).tie).toBe(false)
  expect(expressionAt(insertedXml,at(1,1,0)).tie).toBe(false)
  // Interner Haltebogen innerhalb des verschobenen Takts 3 (ehemals Takt 2) bleibt erhalten
  expect(expressionAt(insertedXml,at(4,3,0)).tie).toBe(true)
  // Keine losen <tie> / <tied> im Sopran, nur das interne Paar im Bass
  const sopranPart=parts(insertedXml)[0]!
  expect(sopranPart).not.toContain('<tie')
  expect(sopranPart).not.toContain('<tied')
  // Wiedergabe trennt T1 und T3 sauber mit 4-Schläge-Pause in T2
  const perf=planPerformance(readEnsemble(insertedXml,{active:'P4-V1',all:true}),true)
  expect(perf.tracks[3]!.notes.map(n=>[n.measure,n.midi,n.durationBeats])).toEqual([[1,43,4],[2,null,4],[3,43,4]])
  expect(insertedLoop).toEqual({from:1,to:3})
  expect(insertedMarks[0]!.measure).toBe(3)

  // Atomarer Undo-Snapshot stellt exakten Ausgangszustand inkl. Haltebogen & Loop wieder her
  expect(expressionAt(snapshot.xml,at(4,1,0)).tie).toBe(true)
  expect(expressionAt(snapshot.xml,at(1,1,0)).tie).toBe(true)
  expect(snapshot.loop).toEqual({from:1,to:2})
  expect(snapshot.marks[0]!.measure).toBe(2)
})
