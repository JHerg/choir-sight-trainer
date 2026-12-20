import type { MixerChannelState, NoteEvaluation, VoiceTrack } from './types'
import { readEnsemble, type Ensemble, type ReadingNote } from './musicXmlParser'

const presets = {solo:[1,0],focus:[1,.25],support:[.35,.75],karaoke:[0,.8]} as const
export type Preset = keyof typeof presets
export type ChoirMode = 'phrase_loop'|'guided_fadeout'|'exam_run'|'friction_hold'

export function mixPreset(tracks:VoiceTrack[],active:string,preset:Preset): MixerChannelState[] {
  return tracks.map(({id,role},i)=>({
    trackId:id,volume:presets[preset][id===active?0:1],muted:false,solo:false,
    pan:tracks.length===1 ? 0 : (i/(tracks.length-1)-.5)*.8,
    instrument:id===active?'piano':role==='bass'?'cello':'soft_pad',
  }))
}

export function audibleGain(channel:MixerChannelState,mix:MixerChannelState[]) {
  return channel.muted || (!channel.solo && mix.some(c=>c.solo)) ? 0 : channel.volume
}

export function excerpt(score:Ensemble,from:number,to:number) {
  const start=score.bars[from-1]!.start
  const last=score.bars[to-1]!
  const end=last.start+last.beats
  const bars=score.bars.slice(from-1,to).map(b=>({...b,start:b.start-start}))
  function cut(notes:ReadingNote[]) {
    return notes.filter(n=>n.beatStart<end && n.beatStart+n.durationBeats>start+1e-7).map(n=>{
      const at=Math.max(start,n.beatStart)
      return {...n,measure:Math.max(from,n.measure),beatStart:at-start,durationBeats:Math.min(end,n.beatStart+n.durationBeats)-at}
    })
  }
  return {...score,bars,notes:cut(score.notes),tracks:score.tracks.map(t=>({...t,notes:cut(t.notes)}))}
}

export function advance(mode:ChoirMode,pass:number,bpm:number,rate:number,target?:number) {
  if (mode==='guided_fadeout') return {again:pass<3,bpm}
  if (mode!=='phrase_loop') return {again:false,bpm}
  if (!target || rate<85) return {again:true,bpm}
  return {again:bpm<target,bpm:Math.min(bpm+5,target)}
}

export function heatmap(notes:Pick<NoteEvaluation,'measure'|'status'>[]) {
  const measures=new Map<number,number[]>()
  for (const {measure,status} of notes) {
    const scores=measures.get(measure)??[]
    scores.push(status==='green'?100:status==='yellow'?50:0)
    measures.set(measure,scores)
  }
  return [...measures].map(([measure,scores])=>({measure,rate:Math.round(scores.reduce((a,b)=>a+b)/scores.length)}))
}

export function holdDrill(midi:number):Ensemble {
  const names=['C','C','D','D','E','F','F','G','G','A','A','B']
  const alter=names[midi%12]===names[midi%12-1]?1:0
  const bass=midi<60
  const pitch='<pitch><step>'+names[midi%12]+'</step><alter>'+alter+'</alter><octave>'+(Math.floor(midi/12)-1)+'</octave></pitch>'
  const attrs='<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>'+(bass?'F':'G')+'</sign><line>'+(bass?4:2)+'</line></clef></attributes>'
  const measures=['start','stop'].map((tie,i)=>'<measure number="'+(i+1)+'">'+(i?'':attrs)+'<note>'+pitch+'<duration>4</duration><tie type="'+tie+'"/><type>whole</type><notations><tied type="'+tie+'"/></notations></note></measure>')
  const score=readEnsemble('<score-partwise><part id="H">'+measures.join('')+'</part></score-partwise>')
  score.tracks.push({id:'counter',label:'Gegenstimme',role:'custom',clef:score.tracks[0]!.clef,
    notes:[7,4,2,1,-1,2,7].map((step,i)=>({id:'c'+i,cursor:i,measure:i<3?1:2,beatStart:i+1,durationBeats:1,midi:midi+step}))})
  return score
}

export function guideLevel(mode:ChoirMode|undefined,pass:number) {
  if (mode==='guided_fadeout') return [1,.35,0][pass-1]
  if (mode==='exam_run' || mode==='friction_hold') return 0
  return undefined
}
