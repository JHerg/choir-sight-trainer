import { musicTree, readEnsemble, type XmlElement as Node } from './musicXmlParser'
import type { OmrQualityReport, ScoreAnnotation } from './types'

const {parse,children,text,field,lanes,build}=musicTree
export type Selection={track:string,measure:number,index:number}
export type Pitch={step:string,octave:number,alter:number}
export type Change={remove?:boolean,pitch?:Pitch|null,beats?:number,swap?:string}
export const durations = [
  [4,'whole','Ganze'],[2,'half','Halbe'],[1,'quarter','Viertel'],[.5,'eighth','Achtel'],[.25,'16th','Sechzehntel'],[.125,'32nd','Zweiunddreißigstel'],
] as const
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
  return p ? p.step+(['𝄫','♭','','♯','𝄪'][p.alter+2]??'')+p.octave : 'Pause'
}
function pitchOf(note:Node[]):Pitch|null {
  const pitch=children(note,'pitch')
  return pitch.length ? {step:text(pitch,'step'),octave:Number(text(pitch,'octave')),alter:Number(text(pitch,'alter'))} : null
}

function open(xml:string, at:Selection) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const tracks=lanes(score)
  const lane=tracks.find(t=>t.id===at.track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const measures=children([score.filter(n=>n.part)[lane.partIndex]!],'part').filter(n=>n.measure)
  const bar=children([measures[at.measure-1]!],'measure')
  const events=lane.events.get(at.measure-1)??[]
  return {root,tracks,lane,bar,events}
}
const format=(value:number)=>Number(value.toFixed(3)).toLocaleString('de-DE')

export function inspectBar(xml:string,at:Selection) {
  const {lane,events,tracks}=open(xml,at)
  let unit=4, expected=0
  for (const attrs of lane.attributes.slice(0,at.measure)) {
    const time=children(attrs,'time')
    if (time.length) {
      unit=Number(text(time,'beat-type'))||4
      expected=text(time,'beats').split('+').reduce((n,s)=>n+Number(s),0)
    }
  }
  const actual=events.reduce((end,e)=>Math.max(end,e.start+e.beats),0)*unit/4
  const mismatch=!!expected && Math.abs(actual-expected)>.001
  const message='Takt '+at.measure+' hat '+format(actual)+(mismatch?' statt '+format(expected):'')+' Schläge'
  // OSMD includes synthetic gap rests in its list of glyphs.
  let end=0, slot=0
  const items=events.map(e=>{
    if (e.start>end+1e-6) slot++
    end=e.start+e.beats
    const swaps=tracks.filter(t=>t!==lane && t.events.get(at.measure-1)?.some(n=>Math.abs(n.start-e.start)<1e-6))
    return {pitch:pitchOf(e.note),beats:e.beats,start:e.start,slot:slot++,swaps:swaps.map(t=>t.id)}
  })
  return {actual,expected,unit,items,message,mismatch,part:lane.part}
}

function replacePitch(note:Node[],pitch:Pitch|null) {
  const i=note.findIndex(n=>n.pitch||n.rest)
  if (i<0) throw Error('Dieser Notentyp kann nicht geändert werden.')
  const accidental=note.findIndex(n=>n.accidental)
  if (accidental>=0) note.splice(accidental,1)
  if (!pitch) {
    note[i]={rest:[]}
    for (let j=note.length-1;j>=0;j--) {
      const n=note[j]!
      // Keep stanzas in the source so restoring a pitch also restores its words.
      if (n.tie||n.notations||n.stem||n.notehead||n.beam) note.splice(j,1)
    }
    return
  }
  const midi=pitchMidi(pitch)
  if (!Number.isInteger(midi)||midi<0||midi>127||Math.abs(pitch.alter)>2) throw Error('Tonhöhe außerhalb des Bereichs.')
  note[i]={pitch:[field('step',pitch.step),field('alter',pitch.alter),field('octave',pitch.octave)]}
  const before=note.findIndex(n=>n['time-modification']||n.stem||n.staff||n.beam||n.notations||n.lyric)
  note.splice(before<0?note.length:before,0,field('accidental',['flat-flat','flat','natural','sharp','double-sharp'][2+pitch.alter]!))
}

// Keep integral MusicXML units when the source has e.g. one division per beat.
function rescale(nodes:Node[],factor:number) {
  for (const node of nodes) for (const [key,value] of Object.entries(node)) {
    if (!Array.isArray(value)) continue
    if (['duration','divisions','offset'].includes(key) && value[0]?.['#text']!==undefined)
      value[0]['#text']=String(Number(value[0]['#text'])*factor)
    else rescale(value,factor)
  }
}
function resize(note:Node[],beats:number,units:number) {
  const choice=durations.find(([span])=>span===beats || span*1.5===beats)
  if (!choice) throw Error('Unbekannter Notenwert.')
  for (let i=note.length-1;i>=0;i--) {
    const n=note[i]!
    if (n.dot||n.type||n['time-modification']||n.beam) note.splice(i,1)
  }
  note[note.findIndex(n=>n.duration)]=field('duration',units)
  const i=note.findIndex(n=>n.accidental||n.stem||n.staff||n.notations||n.lyric||n.notehead)
  note.splice(i<0?note.length:i,0,field('type',choice[1]),...(beats===choice[0]?[]:[{dot:[]}]))
  if (note.some(n=>n.rest)) note[note.findIndex(n=>n.rest)]={rest:[]}
}

export function correct(xml:string, at:Selection, change:Change) {
  const {root,tracks,bar,events}=open(xml,at)
  const event=events[at.index]
  if (!event) throw Error('Wähle eine vorhandene Note oder Pause.')
  const {note,beats,divisions}=event
  const position=bar.findIndex(n=>n.note===note)
  const chord=note.some(n=>n.chord)
  const following=children(bar.slice(position+1,position+2),'note')
  const leader=!chord && following.some(n=>n.chord)
  const next=change.remove?0:change.beats??beats
  const factor=Number.isInteger(next*divisions)?1:16
  if (factor>1) rescale(root,factor)
  if (change.remove) {
    if (leader) {
      following.splice(following.findIndex(n=>n.chord),1)
      if (!following.some(n=>n.lyric)) following.push(...note.filter(n=>n.lyric))
    }
    bar.splice(position,1)
  } else {
    if (change.pitch!==undefined) replacePitch(note,change.pitch)
    if (next!==beats) resize(note,next,Math.round(next*divisions*factor))
    if (change.swap) {
      const other=tracks.find(t=>t.id===change.swap)?.events.get(at.measure-1)?.find(n=>Math.abs(n.start-event.start)<1e-6)
      if (!other || other.note===note) throw Error('Kein gleichzeitiger Einsatz zum Tauschen.')
      // Exchange musical content, keeping both rhythmic slots and staff/voice IDs.
      const source=pitchOf(note)
      replacePitch(note,pitchOf(other.note))
      replacePitch(other.note,source)
    }
  }
  if (!chord && next!==beats) {
    const after=leader && change.remove ? Number(text(following,'duration')) : next*divisions*factor
    const backup=bar.slice(position).find(n=>n.backup)
    if (backup) {
      const units=Number(text(children([backup],'backup'),'duration'))+Math.round(after-beats*divisions*factor)
      if (units>0) backup.backup=[field('duration',units)]
      else bar.splice(bar.indexOf(backup),1)
    }
  }
  const result=build(root)
  readEnsemble(result)
  return result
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
