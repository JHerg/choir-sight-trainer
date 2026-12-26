import { automaticRest, musicTree, scoreTicks, type XmlElement as Node } from './musicXmlParser'
import { appendChoirBar, completeChoir } from './choirEditor'
import { beamMeasureAt } from './beaming'
import { detachExpression } from './expression'
import type { ClefType, OmrQualityReport, ScoreAnnotation } from './types'

const {parse,children,text,field,lanes,build}=musicTree
export type Selection={track:string,measure:number,index:number}
export type Pitch={step:string,octave:number,alter:number}
export type Change={remove?:boolean,pitch?:Pitch|null,beats?:number,swap?:string,explicit?:boolean}
export const durations = [
  [4,'whole','Ganze'],[2,'half','Halbe'],[1,'quarter','Viertel'],[.5,'eighth','Achtel'],[.25,'16th','Sechzehntel'],[.125,'32nd','Zweiunddreißigstel'],
] as const
export type Dots = 0 | 1 | 2
const dotFactors = [1, 1.5, 1.75] as const
export function dottedBeats(base:number,dots:Dots) {
  return base*dotFactors[dots]
}
export function maxDotsFor(base:number):Dots {
  if (base===2 || base===1) return 2
  if (base===4 || base===.5 || base===.25) return 1
  return 0
}
export function noteValue(beats:number):{base:number,dots:Dots} {
  for (const [span] of durations) {
    if (beats===span) return {base:span,dots:0}
    if (beats===span*1.5) return {base:span,dots:1}
    if (beats===span*1.75) return {base:span,dots:2}
  }
  return {base:beats,dots:0}
}
export function nextDots(base:number,current:Dots,canFit:(beats:number)=>boolean):Dots {
  const max=maxDotsFor(base)
  if (current===0) return max>=1 && canFit(dottedBeats(base,1)) ? 1 : 0
  if (current===1) return max>=2 && canFit(dottedBeats(base,2)) ? 2 : 0
  return 0
}
export function fitBaseDots(base:number,desired:Dots,canFit:(beats:number)=>boolean):number|undefined {
  for (let d=Math.min(desired,maxDotsFor(base)) as Dots;d>=0;d--) {
    const beats=dottedBeats(base,d as Dots)
    if (canFit(beats)) return beats
  }
  return undefined
}
const letters='CDEFGAB'
const offsets=[0,2,4,5,7,9,11]
export function pitchMidi(p:Pitch) {
  return 12*(p.octave+1)+offsets[letters.indexOf(p.step)]!+p.alter
}
export function shiftPitch(p:Pitch,delta:number):Pitch {
  const midi=Math.min(127,Math.max(0,pitchMidi(p)+delta))
  const step='CCDDEFFGGAAB'[midi%12]!
  return {step,octave:Math.floor(midi/12)-1,alter:midi%12-offsets[letters.indexOf(step)]!}
}
export function pitchName(p:Pitch|null) {
  if (!p) return 'Pause'
  if (p.step==='B' && p.alter===-1) return 'B'+p.octave
  return (p.step==='B'?'H':p.step)+(['𝄫','♭','','♯','𝄪'][p.alter+2]??'')+p.octave
}

// Bottom staff line in diatonic steps from C0 (sounding pitch; MusicXML stores sounding pitch with clef-octave-change).
const bottom={bass:18,treble:30,treble_8vb:23} // G2 / E4 / E3
export function staffStep(p:Pitch,clef:ClefType) {
  return 7*p.octave+letters.indexOf(p.step)-bottom[clef]
}
export function signatureAlter(step:string,fifths:number) {
  return (fifths<0?'BEADGCF':'FCGDAEB').slice(0,Math.abs(fifths)).includes(step)?Math.sign(fifths):0
}
export function staffPitch(line:number,clef:ClefType,fifths:number):Pitch {
  const pos=bottom[clef]+line
  const step=letters[((pos%7)+7)%7]!
  return {step,octave:Math.floor(pos/7),alter:signatureAlter(step,fifths)}
}

export const MIN_INITIAL_BARS = 1
export const MAX_INITIAL_BARS = 128
export const DEFAULT_INITIAL_BARS = 4

export function clampInitialBars(count?: number): number {
  if (count === undefined || !Number.isFinite(count)) return MIN_INITIAL_BARS
  return Math.min(MAX_INITIAL_BARS, Math.max(MIN_INITIAL_BARS, Math.floor(count)))
}

export function createSheet(title:string,clef:ClefType,fifths:number,meter:string,initialBars=1) {
  const [beats,unit]=meter.split('/')
  const bass=clef==='bass'
  const count=clampInitialBars(initialBars)
  const clefBody:Node[]=[
    field('sign',bass?'F':'G'),
    field('line',bass?4:2),
    ...(clef==='treble_8vb'?[field('clef-octave-change',-1)]:[]),
  ]
  const bars:Node[]=[{measure:[{attributes:[
    field('divisions',4),{key:[field('fifths',fifths)]},
    {time:[field('beats',beats!),field('beat-type',unit!)]},
    {clef:clefBody}
  ]}],':@':{'@_number':'1'}}]
  for (let m=2;m<=count;m++) {
    bars.push({measure:[],':@':{'@_number':String(m),'@_id':'chorraum-bar-0-'+(m-1)}})
  }
  const xml=build([{'score-partwise':[
    {work:[field('work-title',title.trim())]},
    {identification:[{encoding:[field('software','Chorraum')]}]},
    {'part-list':[{'score-part':[field('part-name','Stimme')],':@':{'@_id':'P1'}}]},
    {part:bars,':@':{'@_id':'P1'}}
  ],':@':{'@_version':'4.0'}}])
  return count>1?completeChoir(xml):xml
}

export function renameScoreXml(xml:string,rawTitle:string) {
  const title=rawTitle.trim()
  if (!title) throw Error('Bitte gib einen Titel ein.')
  const root=parse(xml)
  const score=children(root,'score-partwise')
  if (!score.length) throw Error('Partitur konnte nicht umbenannt werden.')
  const workNode=score.find(n=>n.work)
  if (workNode) {
    const work=children([workNode],'work')
    const idx=work.findIndex(n=>'work-title' in n)
    if (idx>=0) work.splice(idx,1,field('work-title',title))
    else work.unshift(field('work-title',title))
  } else {
    score.unshift({work:[field('work-title',title)]})
  }
  const movementIdx=score.findIndex(n=>'movement-title' in n)
  if (movementIdx>=0) score.splice(movementIdx,1,field('movement-title',title))
  return build(root)
}

export function copyTitle(title:string,existingTitles:readonly string[]=[]) {
  const clean=title.trim()||'Ohne Titel'
  const base=clean.replace(/\s+\(Kopie(?:\s+\d+)?\)$/,'')||clean
  const taken=new Set(existingTitles.map(t=>t.trim().toLocaleLowerCase('de')))
  const first=base+' (Kopie)'
  if (!taken.has(first.toLocaleLowerCase('de'))) return first
  for (let n=2;;n++) {
    const candidate=base+' (Kopie '+n+')'
    if (!taken.has(candidate.toLocaleLowerCase('de'))) return candidate
  }
}

export const firstPosition={track:'P1-V1',measure:1,index:0}
export const isDraft=(xml:string)=>xml.includes('<software>Chorraum</software>') && !/<pitch[\s>]/.test(xml)

export function appendBar(xml:string) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const part=children(score,'part')
  if (score.filter(n=>n.part).length>1) return appendChoirBar(xml)
  const number=part.filter(n=>n.measure).length+1
  part.push({measure:[],':@':{'@_number':String(number)}})
  return build(root)
}
function pitchOf(note:Node[]):Pitch|null {
  const pitch=children(note,'pitch')
  return pitch.length ? {step:text(pitch,'step'),octave:Number(text(pitch,'octave')),alter:Number(text(pitch,'alter'))} : null
}

function open(xml:string, at:Selection) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const tracks=lanes(score,at.track)
  const lane=tracks.find(t=>t.id===at.track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const measures=children([score.filter(n=>n.part)[lane.partIndex]!],'part').filter(n=>n.measure)
  if (!measures[at.measure-1]) throw Error('Takt nicht gefunden.')
  const bar=children([measures[at.measure-1]!],'measure')
  const events=lane.events.get(at.measure-1)??[]
  let fifths=0, clef:ClefType='treble'
  for (const attrs of lane.attributes.slice(0,at.measure)) {
    for (const attr of attrs) {
      const staff=musicTree.attr(attr,'number')
      if (staff && staff!==lane.staff) continue
      if (attr.key) fifths=Number(text(children([attr],'key'),'fifths'))
      if (attr.clef) {
        const c=children([attr],'clef')
        clef=text(c,'sign')==='F'?'bass':text(c,'clef-octave-change')==='-1'?'treble_8vb':'treble'
      }
    }
  }
  return {root,tracks,lane,bar,events,fifths,clef,measures}
}
const format=(value:number)=>Number(value.toFixed(3)).toLocaleString('de-DE')

export function inspectBar(xml:string,at:Selection) {
  const {lane,events,tracks,clef,fifths,measures}=open(xml,at)
  let unit=4, expected=0
  for (const attrs of lane.attributes.slice(0,at.measure)) {
    const time=children(attrs,'time')
    if (time.length) {
      unit=Number(text(time,'beat-type'))||4
      expected=text(time,'beats').split('+').reduce((n,s)=>n+Number(s),0)
    }
  }
  const rate=scoreTicks(measures)
  const total=events.reduce((end,e)=>Math.max(end,Math.round(e.start*rate)+Number(text(e.note,'duration'))*(rate/e.divisions)),0)
  const actual=total*unit/(4*rate)
  const remaining=expected?(expected*4*rate-total*unit)/(unit*rate):Infinity
  const mismatch=!!expected && total*unit!==expected*4*rate
  const groups=triplets(events)
  const message='Takt '+at.measure+' hat '+format(actual)+(mismatch?' statt '+format(expected):'')+' Schläge'
  // OSMD includes synthetic gap rests in its list of glyphs.
  let end=0, slot=0
  const items=events.map((e,i)=>{
    if (e.start>end+1e-6) slot++
    end=e.start+e.beats
    const swaps=tracks.filter(t=>t!==lane && t.events.get(at.measure-1)?.some(n=>Math.abs(n.start-e.start)<1e-6))
    const pitch=pitchOf(e.note)
    const explicit=!!pitch && (e.note.some(n=>n.accidental)||pitch.alter!==signatureAlter(pitch.step,fifths))
    return {pitch,explicit,beats:e.beats,start:e.start,slot:slot++,swaps:swaps.map(t=>t.id),triplet:groups.get(i)}
  })
  return {clef,fifths,count:measures.length,actual,expected,unit,items,message,mismatch,remaining,part:lane.part}
}

function replacePitch(note:Node[],pitch:Pitch|null,fifths:number,explicit=false) {
  const i=note.findIndex(n=>n.pitch||n.rest)
  if (i<0) throw Error('Dieser Notentyp kann nicht geändert werden.')
  const accidental=note.findIndex(n=>n.accidental)
  if (accidental>=0) note.splice(accidental,1)
  if (!pitch) {
    note[i]={rest:[]}
    for (let j=note.length-1;j>=0;j--) {
      const n=note[j]!
      // Keep stanzas in the source so restoring a pitch also restores its words.
      if (n.tie||n.stem||n.notehead||n.beam) note.splice(j,1)
    }
    return
  }
  const midi=pitchMidi(pitch)
  if (!Number.isInteger(midi)||midi<0||midi>127||Math.abs(pitch.alter)>2) throw Error('Tonhöhe außerhalb des Bereichs.')
  note[i]={pitch:[field('step',pitch.step),field('alter',pitch.alter),field('octave',pitch.octave)]}
  if (!explicit && pitch.alter===signatureAlter(pitch.step,fifths)) return
  const before=note.findIndex(n=>n['time-modification']||n.stem||n.staff||n.beam||n.notations||n.lyric)
  note.splice(before<0?note.length:before,0,field('accidental',['flat-flat','flat','natural','sharp','double-sharp'][2+pitch.alter]!))
}

// Keep integral MusicXML units when the source has e.g. one division per beat.
function ensureDivisions(root:Node[],divisions:number,beats:number,partIndex:number) {
  const factor=[1,2,4,8,16].find(f=>Number.isInteger(beats*divisions*f))
  if (!factor) throw Error('Dieser Notenwert lässt sich nicht genau darstellen.')
  return scaleDivisions(root,factor,partIndex)
}

function scaleDivisions(root:Node[],factor:number,partIndex:number) {
  if (factor===1) return factor
  const part=children(root,'score-partwise').filter(n=>n.part)[partIndex]!
  const first=children(children([part],'part'),'measure')
  if (!first.some(n=>n.attributes)) first.unshift({attributes:[]})
  const attrs=children(first,'attributes')
  if (!text(attrs,'divisions')) attrs.unshift(field('divisions',1))
  rescale([part],factor)
  return factor
}

function rescale(nodes:Node[],factor:number) {
  for (const node of nodes) for (const [key,value] of Object.entries(node)) {
    if (!Array.isArray(value)) continue
    if (['duration','divisions','offset'].includes(key) && value[0]?.['#text']!==undefined)
      value[0]['#text']=String(Number(value[0]['#text'])*factor)
    else rescale(value,factor)
  }
}
function resize(note:Node[],beats:number,units:number) {
  const parsed=noteValue(beats)
  const choice=durations.find(([span])=>span===parsed.base)
  if (!choice || dottedBeats(choice[0],parsed.dots)!==beats) throw Error('Unbekannter Notenwert.')
  for (let i=note.length-1;i>=0;i--) {
    const n=note[i]!
    if (n.dot||n.type||n['time-modification']||n.beam) note.splice(i,1)
  }
  note[note.findIndex(n=>n.duration)]=field('duration',units)
  const i=note.findIndex(n=>n.accidental||n.stem||n.staff||n.notations||n.lyric||n.notehead)
  const dots=Array.from({length:parsed.dots},()=>({dot:[]}))
  note.splice(i<0?note.length:i,0,field('type',choice[1]),...dots)
  if (note.some(n=>n.rest)) note[note.findIndex(n=>n.rest)]={rest:[]}
}

type Events=ReturnType<typeof open>['events']
type Triplet={start:number,base:.5|1}

function triplets(events:Events) {
  const groups=new Map<number,Triplet>()
  const marker=(i:number,type:string)=>children(events[i]!.note,'notations')
    .some(n=>n.tuplet && musicTree.attr(n,'type')===type)
  for (let i=0;i+2<events.length;i++) {
    if (!marker(i,'start') || !marker(i+2,'stop')) continue
    const base=text(events[i]!.note,'type')==='eighth'?.5:1
    if (!events.slice(i,i+3).every(({note,divisions})=>{
      const mod=children(note,'time-modification')
      return text(mod,'actual-notes')==='3' && text(mod,'normal-notes')==='2' &&
        text(note,'type')===(base===1?'quarter':'eighth') && Number(text(note,'duration'))*3===2*base*divisions
    })) continue
    for (let j=i;j<i+3;j++) groups.set(j,{start:i,base})
    i+=2
  }
  return groups
}

function notations(note:Node[]) {
  if (!note.some(n=>n.notations)) {
    const i=note.findIndex(n=>n.lyric||n.play||n.listen)
    note.splice(i<0?note.length:i,0,{notations:[]})
  }
  return children(note,'notations')
}

function writeTriplet(notes:Node[][],base:.5|1,divisions:number) {
  const units=2*base*divisions/3
  if (!Number.isSafeInteger(units)) throw Error('Dieser Wert lässt sich nicht genau dritteln.')
  notes.forEach((note,i)=>{
    resize(note,base,units)
    const before=note.findIndex(n=>n.stem||n.notehead||n.staff||n.notations||n.lyric||n.play||n.listen)
    note.splice(before<0?note.length:before,0,{'time-modification':[field('actual-notes',3),field('normal-notes',2)]})
    if (i!==1) notations(note).push({tuplet:[],':@':{'@_type':i===0?'start':'stop','@_bracket':'yes','@_show-number':'actual'}})
  })
}

// Split a single slot without moving the next onset. Lyrics, fermatas and
// directions stay at the original onset. An outgoing tie must still touch its target.
export function splitTriplet(xml:string,at:Selection) {
  const {root,bar,events,lane}=open(xml,at)
  const event=events[at.index]
  if (!event || (event.beats!==1 && event.beats!==2) || event.note.some(n=>n['time-modification']))
    throw Error('Bitte eine Viertel oder Halbe auswählen.')
  const {note,divisions}=event
  const position=bar.findIndex(n=>n.note===note)
  if (note.some(n=>n.chord) || children(bar.slice(position+1,position+2),'note').some(n=>n.chord))
    throw Error('Bitte eine einzelne Note oder Pause auswählen.')
  const factor=[1,2,3,4,6,12].find(f=>Number.isSafeInteger(divisions*f) && divisions*f%12===0)
  if (!factor) throw Error('Dieser Wert lässt sich nicht genau dritteln.')
  scaleDivisions(root,factor,lane.partIndex)
  const copy=()=>structuredClone(note.filter(n=>n.pitch||n.rest||n.duration||n.voice||n.staff||n.instrument))
  const middle=copy(),last=copy()
  for (const tag of ['tie','tied']) {
    const source=tag==='tie'?note:children(note,'notations')
    const index=source.findIndex(n=>n[tag] && musicTree.attr(n,'type')==='start')
    if (index<0) continue
    const [outgoing]=source.splice(index,1)
    if (tag==='tie') last.splice(last.findIndex(n=>n.duration)+1,0,outgoing!)
    else notations(last).push(outgoing!)
  }
  writeTriplet([note,middle,last],event.beats===1?.5:1,divisions*factor)
  bar.splice(bar.findIndex(n=>n.note===note)+1,0,{note:middle},{note:last})
  beamMeasureAt(root,lane.partIndex,at.measure-1,lane.voice,lane.staff)
  return build(root)
}

function adjustBackup(bar:Node[],position:number,delta:number) {
  if (!delta) return
  const backup=bar.slice(position).find(n=>n.backup)
  if (!backup) return
  const units=Number(text(children([backup],'backup'),'duration'))+delta
  if (units>0) backup.backup=[field('duration',units)]
  else bar.splice(bar.indexOf(backup),1)
}

function editTriplet(xml:string,at:Selection,info:ReturnType<typeof open>,group:Triplet,change:Change) {
  const {root,lane,bar,events}=info
  const members=events.slice(group.start,group.start+3)
  const notes=members.map(n=>n.note)
  const divisions=members[0]!.divisions
  if (members.some(n=>n.divisions!==divisions || n.note.some(item=>item.chord)))
    throw Error('Diese Gruppierung kann nicht geändert werden.')
  const note=events[at.index]!.note
  for (const member of notes) {
    const list=children(member,'notations')
    const i=list.findIndex(n=>n.tuplet)
    if (i>=0) {
      list.splice(i,1)
      if (!list.length) member.splice(member.findIndex(n=>n.notations===list),1)
    }
  }
  if (change.remove) {
    // The two survivors now fill exactly the same interval as the original three.
    detachExpression(root,lane,note,'delete')
    bar.splice(bar.findIndex(n=>n.note===note),1)
    const factor=ensureDivisions(root,divisions,group.base,lane.partIndex)
    for (const member of notes) if (member!==note) resize(member,group.base,group.base*divisions*factor)
  } else {
    const base=change.beats
    if (base!==.5 && base!==1) throw Error('Bitte Achtel oder Viertel auswählen.')
    const delta=2*(base-group.base)
    if (delta>0 && delta>inspectBar(xml,at).remaining) throw Error('Diese Triole passt nicht mehr in den Takt.')
    writeTriplet(notes,base,divisions)
    adjustBackup(bar,bar.findIndex(n=>n.note===note),delta*divisions)
  }
  beamMeasureAt(root,lane.partIndex,at.measure-1,lane.voice,lane.staff)
  return build(root)
}

export function correct(xml:string, at:Selection, change:Change) {
  const info=open(xml,at)
  const {root,tracks,bar,events,fifths,lane}=info
  const event=events[at.index]
  if (!event) throw Error('Wähle eine vorhandene Note oder Pause.')
  const {note,beats,divisions}=event
  if (change.remove || change.beats!==undefined) {
    const group=triplets(events).get(at.index)
    if (group) return editTriplet(xml,at,info,group,change)
    if (note.some(n=>n['time-modification'])) throw Error('Diese Gruppierung kann nicht geändert werden.')
  }
  const before=pitchOf(note)
  if (change.remove) detachExpression(root,lane,note,'delete')
  else if (change.pitch===null) detachExpression(root,lane,note,'rest')
  else if (change.swap || (change.pitch && before && pitchMidi(before)!==pitchMidi(change.pitch)))
    detachExpression(root,lane,note,'pitch')
  const position=bar.findIndex(n=>n.note===note)
  const chord=note.some(n=>n.chord)
  const following=children(bar.slice(position+1,position+2),'note')
  const leader=!chord && following.some(n=>n.chord)
  const next=change.remove?0:change.beats??beats
  const factor=next===beats?1:ensureDivisions(root,divisions,next,lane.partIndex)
  if (change.remove) {
    if (leader) {
      following.splice(following.findIndex(n=>n.chord),1)
      if (!following.some(n=>n.lyric)) following.push(...note.filter(n=>n.lyric))
    }
    bar.splice(position,1)
  } else {
    if (change.pitch!==undefined) replacePitch(note,change.pitch,fifths,change.explicit)
    if (next!==beats) resize(note,next,Math.round(next*divisions*factor))
    if (change.swap) {
      const partner=tracks.find(t=>t.id===change.swap)
      const other=partner?.events.get(at.measure-1)?.find(n=>Math.abs(n.start-event.start)<1e-6)
      if (!partner || !other || other.note===note) throw Error('Kein gleichzeitiger Einsatz zum Tauschen.')
      detachExpression(root,partner,other.note,'pitch')
      // Exchange musical content, keeping both rhythmic slots and staff/voice IDs.
      const source=pitchOf(note)
      replacePitch(note,pitchOf(other.note),fifths)
      replacePitch(other.note,source,open(xml,{...at,track:change.swap}).fifths)
      beamMeasureAt(root,partner.partIndex,at.measure-1,partner.voice,partner.staff)
    }
  }
  if (!chord && next!==beats) {
    const after=leader && change.remove ? Number(text(following,'duration')) : next*divisions*factor
    adjustBackup(bar,position,Math.round(after-beats*divisions*factor))
  }
  beamMeasureAt(root,lane.partIndex,at.measure-1,lane.voice,lane.staff)
  return build(root)
}

// Insert before index, including items.length for the next free position.
export function insertNote(xml:string,at:Selection,pitch:Pitch|null,beats:number,explicit=false) {
  const info=inspectBar(xml,at)
  if (beats>info.remaining) throw Error('Dieser Wert passt nicht mehr in den Takt.')
  const group=info.items[at.index]?.triplet
  if (group && group.start!==at.index) throw Error('Bitte außerhalb der Triole einfügen.')
  const {root,bar,events,lane,fifths,measures}=open(xml,at)
  const fill=bar.findIndex(automaticRest)
  if (fill>=0) bar.splice(fill,1)
  const next=events[at.index], previous=events[at.index-1]
  if (next) detachExpression(root,lane,next.note,'insert')
  const attached=next?.directions?.find(n=>bar.includes(n))
  let position=attached?bar.indexOf(attached):next?bar.findIndex(n=>n.note===next.note):previous?bar.findIndex(n=>n.note===previous.note)+1:bar.length
  if (previous && !next) while (children(bar.slice(position,position+1),'note').some(n=>n.chord)) position++
  if (!previous && !next) {
    if (bar.some(n=>n.note||n.backup||n.forward)) throw Error('Hier ist keine eigenständige Stimme vorhanden.')
    if (bar.at(-1)?.barline) position--
  }
  if (next?.note.some(n=>n.chord)||previous?.note.some(n=>n.chord)) throw Error('Akkorde können nicht erweitert werden.')
  let divisions=next?.divisions??previous?.divisions
  if (!divisions) {
    divisions=1
    for (const m of measures.slice(0,at.measure)) for (const n of children([m],'measure'))
      divisions=Number(text(children([n],'attributes'),'divisions'))||divisions
  }
  const factor=ensureDivisions(root,divisions,beats,lane.partIndex)
  const units=Math.round(divisions*beats*factor)
  const note:Node[]=[{rest:[]},field('duration',units),field('voice',lane.voice)]
  if (lane.staff!=='1'||(next??previous)?.note.some(n=>n.staff)) note.push(field('staff',lane.staff))
  resize(note,beats,units)
  replacePitch(note,pitch,fifths,explicit)
  bar.splice(position,0,{note})
  adjustBackup(bar,position,units)
  beamMeasureAt(root,lane.partIndex,at.measure-1,lane.voice,lane.staff)
  return build(root)
}

export function checkReport(report:OmrQualityReport, xml:string, at:Selection, verify:boolean):OmrQualityReport {
  const bar=inspectBar(xml,at)
  const belongs=(i:OmrQualityReport['flaggedMeasures'][number])=>i.measure===at.measure && (!i.voiceId||i.voiceId===bar.part)
  const flaggedMeasures=report.flaggedMeasures.filter(i=>!belongs(i) || (!verify&&!/Taktsumme|Auftakt|statt .*Schläge/.test(i.reason)))
  const page=report.pages.find(p=>p.from<=at.measure&&p.to>=at.measure)!
  if (bar.mismatch) flaggedMeasures.push({measure:at.measure,voiceId:bar.part,page:page.page,pageMeasure:at.measure-page.from+1,reason:bar.message})
  return {...report,flaggedMeasures,manuallyVerified:verify && !flaggedMeasures.length}
}

export function mergeScan(previous:OmrQualityReport|undefined, combined:OmrQualityReport, count:number):OmrQualityReport {
  // The backend treats the entire previous score as one block. Restore the
  // original page map and any previously confirmed warnings for that block.
  const [base,...extra]=combined.pages
  if (!base || base.from!==1 || base.to!==count || !extra.length || extra[0]!.from!==count+1)
    throw Error('Die neuen Seiten passen nicht zum bisherigen Stück.')
  const pages=previous?.pages??[base]
  const offset=pages.length-1
  const prior=previous?.flaggedMeasures??combined.flaggedMeasures.filter(f=>f.measure<=count)
  return {...combined,manuallyVerified:false,sourceFilename:previous?.sourceFilename??combined.sourceFilename,
    pages:[...pages,...extra.map(p=>({...p,page:p.page+offset}))],
    flaggedMeasures:[...prior,...combined.flaggedMeasures.filter(f=>f.measure>count).map(f=>({...f,page:f.page+offset}))]}
}

export function annotationAfterDelete(items:ScoreAnnotation[],at:Selection) {
  return items.flatMap(item=>{
    if (item.measure!==at.measure || !item.noteId?.startsWith(at.track+':')) return [item]
    const n=Number(item.noteId.slice(at.track.length+1))
    if (n===at.index) return []
    return n>at.index?[{...item,noteId:at.track+':'+(n-1)}]:[item]
  })
}
