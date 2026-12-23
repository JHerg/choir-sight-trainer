import { expect, it } from 'vitest'
import { appendBar, correct, firstPosition, insertNote, inspectBar, staffPitch } from './editor'
import { completeChoir, createChoirSheet } from './choirEditor'
import { changeExpression as edit, expressionAt } from './expression'
import { readEnsemble } from './musicXmlParser'
import { planPerformance, visualNotes } from './performance'
import { countGrid } from './counting'

const at=(measure:number,index=0)=>({...firstPosition,measure,index})
const tone=(name:string)=>'<note><pitch><step>'+name+'</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type>'+
  '<lyric number="1"><syllabic>single</syllabic><text>La</text></lyric><lyric number="2"><text>Nu</text></lyric></note>'
const rest='<note><rest/><duration>1</duration></note>'
const part='<part id="P1">'+['GGA','AGG','GAG'].map((bar,i)=>'<measure number="'+(i+1)+'">'+
  (i?'':'<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>')+
  rest+bar.split('').map(tone).join('')+'</measure>').join('')+'</part>'
const xml='<score-partwise>'+part+'</score-partwise>'
const a=at(1,1),b=at(1,2),c=at(1,3)
const cross=xml.replace('</measure><measure number="2">'+rest,'</measure><measure number="2">')
const play=(source:string,expressive=true)=>planPerformance(readEnsemble(source),expressive)

it('skaliert Noten, Pausen und punktierte Sechzehntel ohne Rundungsfehler',()=>{
  let s=correct(xml,a,{beats:.25})
  s=insertNote(s,a,null,.375)
  s=insertNote(s,a,{step:'G',octave:2,alter:0},.375)
  expect(Number(s.match(/<divisions>(\d+)/)?.[1])).toBeGreaterThanOrEqual(8)
  expect(inspectBar(s,a)).toMatchObject({actual:4,mismatch:false})
  expect(inspectBar(s,a).items.map(n=>n.beats)).toEqual([1,.375,.375,.25,1,1])
  expect(s.match(/<type>16th<\/type>/g)).toHaveLength(3)
  expect(s.match(/<lyric /g)).toHaveLength(18)
  expect(inspectBar(s,at(2)).actual).toBe(4)
  expect(()=>insertNote(s,a,null,.25)).toThrow(/passt/)
})

it('ergänzt fehlende divisions vor einer Skalierung und behält die ursprüngliche Dauer bei',()=>{
  const s=correct(xml.replace('<divisions>1</divisions>',''),a,{beats:.25})
  expect(inspectBar(s,a).items.map(n=>n.beats)).toEqual([1,.25,1,1])
  expect(inspectBar(s,at(2)).actual).toBe(4)
})

it('bindet nur gleich hohe Nachbartöne, auch über die Taktgrenze',()=>{
  expect(()=>edit(xml,b,'tie')).toThrow(/Tonhöhe/)
  expect(()=>edit(xml,c,'tie')).toThrow(/Pause/)
  const s=edit(cross,c,'tie')
  expect(s).toContain('<tie type="start"')
  expect(s).toContain('<tied type="stop"')
  expect(expressionAt(s,c).tie).toBe(true)
  expect(play(s).notes[3]).toMatchObject({midi:45,durationBeats:2})
  expect(edit(s,c,'tie')).not.toContain('<tie')
  for (const pos of [c,at(2)]) for (const op of [{remove:true},{pitch:null},{pitch:{step:'C',octave:3,alter:0}}])
    expect(correct(s,pos,op)).not.toContain('<tie')
})

it('hält eine Kette durch, bewegt den Cursor und schneidet gebundene Töne im Ausschnitt korrekt',()=>{
  const s=edit(edit(xml.replace('<step>A</step>','<step>G</step>'),a,'tie'),b,'tie')
  const result=play(s)
  expect(result.notes[1]).toMatchObject({durationBeats:3})
  expect(result.tracks[0]!.notes.filter(n=>n.midi!==null && n.measure===1)).toHaveLength(1)
  expect(visualNotes(result.notes).slice(1,4).map(n=>n.cursor)).toEqual([1,2,3])
  expect(correct(s,b,{remove:true})).not.toContain('<tie')
  const section=planPerformance(readEnsemble(edit(cross,c,'tie')),false,2,2)
  expect(section.notes[0]).toMatchObject({measure:2,durationBeats:1,cursor:4})
})

it.each(['slur','crescendo','diminuendo'] as const)('setzt und entfernt %s an beiden Enden',kind=>{
  const s=edit(xml,a,kind,3)
  const tag=kind==='slur'?'<slur':'<wedge'
  expect(s.split(tag)).toHaveLength(3)
  expect(s).toContain('type="stop"')
  expect(s).toContain('number="1"')
  expect(edit(s,a,kind,3)).not.toContain(tag)
  for (const pos of [a,at(2,1)]) expect(correct(s,pos,{remove:true})).not.toContain(tag)
  expect(readEnsemble(s).xml).toContain(tag)
})

it('erhält Strophen, Vortragszeichen und die Position im Stimmenauszug',()=>{
  let s=edit(edit(edit(edit(xml,a,'slur'),a,'fermata'),a,'mf'),a,'crescendo',2)
  s=edit(edit(s,at(1),'forward'),at(2),'backward')
  expect(s).toContain('bar-style>heavy-light')
  expect(s).toContain('bar-style>light-heavy')
  expect(s.match(/<lyric /g)).toHaveLength(18)
  for (const source of [s,s.replace('</score-partwise>',part.replace('P1','P2')+'</score-partwise>')]) {
    const score=readEnsemble(source,{all:true})
    for (const tag of ['slur','fermata','dynamics','wedge','barline','repeat','lyric']) expect(score.xml).toContain('<'+tag)
    expect(readEnsemble(score.xml).xml).toContain('<wedge')
  }
  expect(edit(s,a,'fermata')).not.toContain('<fermata')
  expect(edit(edit(s,at(1),'forward'),at(2),'backward')).not.toContain('<repeat')
})

it('liefert für die Vorschau alle Zeichen der Stimme unabhängig von der Auswahl',()=>{
  const music=edit(edit(edit(edit(cross,c,'tie'),c,'slur'),c,'diminuendo'),a,'pp')
  const first=expressionAt(music,a)
  expect(first.symbols[1]?.dynamic).toBe('pp')
  expect(first.tie).toBe(false)
  expect(first.spans.map(s=>s.kind).sort()).toEqual(['diminuendo','slur','tie'])
  expect(first.spans.every(s=>s.from===3 && s.to===null)).toBe(true)
  const next=expressionAt(music,at(2,-1))
  expect(next.spans).toHaveLength(3)
  expect(next.spans.every(s=>s.from===null && s.to===0)).toBe(true)
})

it('spielt die Wiederholung genau zweimal und springt danach zum Folgetakt',()=>{
  const end=edit(xml,at(2),'backward')
  for(const [s,order] of [[end,[1,2,1,2,3]],[edit(end,at(2),'forward'),[1,2,2,3]]] as const) {
    const result=play(s)
    expect(result.notes.filter(n=>!n.midi).map(n=>n.measure)).toEqual(order)
    expect(result.bars.map(n=>n.start)).toEqual(order.map((_,i)=>4*i))
    expect(result.notes.map(n=>n.beatStart)).toEqual(result.notes.map((_,i)=>i))
    expect(result.tracks[0]!.notes).toEqual(result.notes)
  }
  expect(play(edit(end,at(3),'backward')).bars.length).toBeLessThanOrEqual(6)
})

it('ändert alle Dynamikstufen und plant begrenzte, lineare Gabeln',()=>{
  let s=xml
  const levels=['pp','p','mp','mf','f','ff'].map(d=>{
    s=edit(s,a,d as 'pp')
    expect(s.match(/<dynamics>/g)).toHaveLength(1)
    return play(s).tracks[0]!.envelope!.at(-1)!.gain
  })
  expect(levels).toEqual([...new Set(levels)].sort((a,b)=>a-b))
  expect(Math.max(...levels)).toBeLessThanOrEqual(1)
  expect(edit(s,a,'ff')).not.toContain('<dynamics>')
  const up=edit(edit(xml,a,'p'),a,'crescendo',2)
  const down=edit(up,a,'diminuendo',2)
  for (const music of [up,down]) {
    const points=play(music).tracks[0]!.envelope!
    expect(points.at(-1)).toMatchObject({beat:3,ramp:true})
    expect(points.at(-1)!.gain>points.at(-2)!.gain).toBe(music===up)
  }
})

it('dehnt Fermaten an Ton und Pause nur im Vorspiel und synchronisiert die Folgetakte',()=>{
  const s=edit(edit(xml,at(1),'fermata'),a,'fermata')
  expect(play(s).notes.slice(0,3).map(n=>n.beatStart)).toEqual([0,1.5,3])
  expect(play(s).bars[1]!.start).toBe(5)
  expect(countGrid(play(s).bars,'quarter').slice(0,5).map(p=>p.beat)).toEqual([0,1.5,3,4,5])
  expect(play(s,false).bars[1]!.start).toBe(4)
  const plain=readEnsemble(xml)
  expect(planPerformance(plain,true)).toBe(plain)
})

it('erhält Bindebogen, Dynamik, Gabel und Fermate im SATB-Roundtrip über Editor, Speicher und Ensemble-Ansicht',()=>{
  let score=appendBar(createChoirSheet('Abendprobe',0,'4/4'))
  const voices=[
    ['P1-V1','treble',[5,7,9,7]],     // Sopran C5-E5-G5-E5
    ['P2-V1','treble',[3,4,3,2]],     // Alt A4-H4-A4-G4
    ['P3-V1','treble_8vb',[2,5,4,2]], // Tenor G3-C4-H3-G3
    ['P4-V1','bass',[0,1,2,3]],       // Bass G2-A2-H2-C3
  ] as const
  for (const [track,clef,lines] of voices) {
    lines.forEach((line,index)=>{score=insertNote(score,{track,measure:1,index},staffPitch(line,clef,0),1)})
    score=insertNote(score,{track,measure:2,index:0},staffPitch(lines[0],clef,0),4)
  }
  const t1={track:'P3-V1',measure:1,index:0}
  const t3={track:'P3-V1',measure:1,index:2}
  const t4={track:'P3-V1',measure:1,index:3}
  const t5={track:'P3-V1',measure:2,index:0}
  score=edit(score,t1,'slur')
  score=edit(score,t1,'p')
  score=edit(score,t1,'crescendo',2)
  score=edit(score,t3,'f')
  score=edit(score,t4,'slur') // Bindebogen über Taktgrenze
  score=edit(score,t5,'fermata')
  const saved=completeChoir(score)
  expect(expressionAt(saved,t1)).toMatchObject({slur:true,dynamic:'p',wedge:'crescendo',end:2})
  expect(expressionAt(saved,t3)).toMatchObject({dynamic:'f'})
  expect(expressionAt(saved,t4)).toMatchObject({slur:true})
  expect(expressionAt(saved,t5)).toMatchObject({fermata:true})
  for (const all of [false,true]) {
    const view=readEnsemble(saved,{active:'P3-V1',all})
    expect(view.xml).toContain('<slur type="start" number="1"')
    expect(view.xml).toContain('<slur type="stop" number="1"')
    expect(view.xml).toContain('<p')
    expect(view.xml).toContain('<f')
    expect(view.xml).toContain('<wedge type="crescendo" number="1"')
    expect(view.xml).toContain('<wedge type="stop" number="1"')
    expect(view.xml).toContain('<fermata type="upright"')
    const performed=planPerformance(view,true)
    expect(performed.notes.slice(0,4).map(n=>n.midi)).toEqual([55,60,59,55])
    expect(performed.tracks[2]!.notes[4]).toMatchObject({fermata:true,durationBeats:6})
  }
})
