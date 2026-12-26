import { readEnsemble, type Ensemble, type ReadingNote } from './musicXmlParser'
import type { Bar } from './counting'
import type { MixerChannelState, VoiceTrack } from './types'
import { excerpt } from './loopController'
import { completeChoir } from './choirEditor'

export function visualNotes(notes:ReadingNote[]) {
  return notes.flatMap(n=>n.segments??[n])
}

export interface MeasureRange {
  from: number
  to: number
  isPartial: boolean
}

export function clampMeasureRange(from: number, to: number | undefined, barCount: number): MeasureRange {
  const max = Math.max(1, Math.floor(barCount))
  const safeFrom = Number.isFinite(from) ? Math.min(max, Math.max(1, Math.floor(from))) : 1
  const rawTo = to === undefined || !Number.isFinite(to) ? max : Math.floor(to)
  const safeTo = Math.min(max, Math.max(safeFrom, rawTo))
  return { from: safeFrom, to: safeTo, isPartial: safeFrom > 1 || safeTo < max }
}

interface SimpleVolta {
  e1Start: number
  e1End: number
  e2Start: number
  e2End: number
}

function matchSimpleVolta(bars: Bar[], m: number, to: number): SimpleVolta | undefined {
  const first = bars[m - 1]
  if (!first?.ending || first.ending.number !== 1 || !first.ending.start) return undefined
  let e1End = m
  while (e1End + 1 <= to) {
    const next = bars[e1End]!
    if (next.ending?.number !== 1 || next.ending.start) break
    e1End++
  }
  if (!bars[e1End - 1]!.backward) return undefined
  for (let k = m; k <= e1End; k++) {
    if (bars[k - 1]!.forward) return undefined
    if (k < e1End && bars[k - 1]!.backward) return undefined
  }
  const e2Start = e1End + 1
  if (e2Start > to) return undefined
  const second = bars[e2Start - 1]
  if (!second?.ending || second.ending.number !== 2 || !second.ending.start) return undefined
  let e2End = e2Start
  while (e2End + 1 <= to) {
    const next = bars[e2End]!
    if (next.ending?.number !== 2 || next.ending.start) break
    e2End++
  }
  for (let k = e2Start; k <= e2End; k++) {
    if (bars[k - 1]!.forward || bars[k - 1]!.backward) return undefined
  }
  return { e1Start: m, e1End, e2Start, e2End }
}

// Every closing bar contributes one copy of its written section. Never
// interpret a repeat in an already copied section or trust a file's times.
export function route(bars:Bar[],from:number,to:number,ignoreRepeats=false) {
  const order:number[]=[]
  if (ignoreRepeats) {
    for (let m=from;m<=to;m++) order.push(m)
    return order
  }
  const hasComplex = bars.slice(from - 1, to).some(b => b.complexEnding)
  let start=from
  for (let m=from;m<=to;m++) {
    const bar=bars[m-1]!
    if (bar.forward) start=m
    if (!hasComplex) {
      const volta = matchSimpleVolta(bars, m, to)
      if (volta && start <= volta.e1Start) {
        // Pass 1 finishes with ending 1, then Pass 2 replays body (skipping ending 1) into ending 2.
        for (let k = volta.e1Start; k <= volta.e1End; k++) order.push(k)
        for (let k = start; k < volta.e1Start; k++) order.push(k)
        for (let k = volta.e2Start; k <= volta.e2End; k++) order.push(k)
        m = volta.e2End
        start = volta.e2End + 1
        continue
      }
    }
    order.push(m)
    if (bar.backward) {
      for (let again=start;again<=m;again++) order.push(again)
      start=m+1
    }
  }
  return order
}

const levels:Record<string,number>={pp:.28,p:.4,mp:.54,mf:.68,f:.83,ff:1}
type Envelope=NonNullable<VoiceTrack['envelope']>
function dynamics(notes:ReadingNote[]) {
  const points:Envelope=[]
  let gain=1,direction=0
  for (const n of notes) {
    const beat=n.beatStart
    const level=n.dynamic && Object.hasOwn(levels,n.dynamic)?levels[n.dynamic]:undefined
    const stop=direction && n.wedges?.includes('stop')
    if (stop || level!==undefined) {
      gain=level??Math.min(1,Math.max(.16,gain+direction*.28))
      points.push({beat,gain,ramp:!!direction})
      if (stop) direction=0
    }
    const start=n.wedges?.find(w=>w==='crescendo'||w==='diminuendo')
    if (start) {
      direction=start==='crescendo'?1:-1
      if (!points.length) gain=levels.mf!
      if (points.at(-1)?.beat!==beat) points.push({beat,gain,ramp:false})
    }
  }
  return points
}

// The engraving stays in written order. Give every part, the metronome,
// the assessment and the display the same finite, expanded time axis.
export function planPerformance(
  score:Ensemble,
  expressive:boolean,
  from=1,
  to=score.bars.length,
  options?:{ignoreRepeats?:boolean},
):Ensemble {
  const range=clampMeasureRange(from,to,score.bars.length)
  const skipRepeats=options?.ignoreRepeats ?? range.isPartial
  const written=score.tracks.map(track=>visualNotes(track.notes))
  const repeats=!skipRepeats && score.bars.some(b=>b.backward || b.ending)
  const marked=written.some(notes=>notes.some(n=>n.dynamic||n.wedges||n.fermata||n.tieStart))
  if (!repeats && !marked) return !range.isPartial?score:excerpt(score,range.from,range.to)
  // Simultaneous fermatas in different parts stretch the ensemble only once.
  const holds=new Map<number,number>()
  if (expressive) for (const notes of written) for (const n of notes) if (n.fermata) {
    const end=n.beatStart+n.durationBeats
    holds.set(end,Math.max(holds.get(end)??0,n.durationBeats*.5))
  }
  const order=route(score.bars,range.from,range.to,skipRepeats)
  let time=0
  const bars=order.map(m=>{
    const bar=score.bars[m-1]!
    const pauses=[...holds].filter(([end])=>end>bar.start && end<=bar.start+bar.beats+1e-7)
      .map(([end,extra])=>({at:end-bar.start,extra}))
    const beats=bar.beats+pauses.reduce((sum,h)=>sum+h.extra,0)
    const result={...bar,start:time,beats,...(pauses.length?{pauses,writtenBeats:bar.beats}:{})}
    time+=beats
    return result
  })

  const tracks=score.tracks.map((track,i)=>{
    const original=written[i]!
    const curve=dynamics(original)
    const grouped=new Map<number,ReadingNote[]>()
    for (const n of original) {
      const row=grouped.get(n.measure)??[]
      row.push(n)
      grouped.set(n.measure,row)
    }
    const notes:ReadingNote[]=[],envelope:Envelope=[]
    let previous:ReadingNote|undefined
    order.forEach((m,j)=>{
      const source=score.bars[m-1]!,bar=bars[j]!
      const jump=j===0 || order[j-1]!==m-1
      if (jump) previous=undefined
      const clock=(beat:number)=>{
        const local=beat-source.start
        return bar.start+local+(bar.pauses??[]).reduce((sum,h)=>sum+(h.at<=local+1e-7?h.extra:0),0)
      }
      if (curve.length) {
        if (jump && (j>0 || range.from>1)) {
          const prior=curve.filter(p=>p.beat<source.start).at(-1)
          envelope.push({beat:bar.start,gain:prior?.gain??1,ramp:false})
        }
        for (const p of curve) if (p.beat>=source.start && p.beat<source.start+source.beats)
          envelope.push({...p,beat:clock(p.beat)})
      }
      for (const n of grouped.get(m)??[]) {
        const beatStart=clock(n.beatStart)
        const segment={...n,beatStart,durationBeats:clock(n.beatStart+n.durationBeats)-beatStart}
        const last=notes.at(-1)
        if (last && previous?.tieStart && segment.tieStop && segment.midi!==null && previous.midi===segment.midi) {
          last.segments??=[{...last}]
          last.segments.push(segment)
          last.durationBeats+=segment.durationBeats
          last.slurred=segment.slurred
        } else notes.push(segment)
        previous=segment
      }
    })
    return {...track,notes,...(envelope.length?{envelope}:{})}
  })
  return {...score,bars,tracks,notes:tracks.find(t=>t.id===score.active)!.notes}
}

export interface BarPreviewPlan {
  tracks:VoiceTrack[]
  focus:string
  mix:MixerChannelState[]
  beats:number
}

export function editorPreviewMix(tracks:VoiceTrack[],active:string):MixerChannelState[] {
  return tracks.map(({id,role},i)=>({
    trackId:id,
    volume:id===active?1:.45,
    muted:false,
    solo:false,
    pan:tracks.length===1?0:(i/(tracks.length-1)-.5)*.8,
    instrument:id===active?'piano':role==='bass'?'cello':'soft_pad',
  }))
}

export function barPreviewPlan(xml:string,track:string,measure:number,options:{choir?:boolean,scan?:boolean}={}):BarPreviewPlan|undefined {
  if (!/<pitch[\s>]/.test(xml)) return undefined
  try {
    const normalized=completeChoir(xml)
    const score=readEnsemble(normalized,{active:track,all:false,scan:options.scan,editing:true,octave:'strict'})
    if (measure<1 || measure>score.bars.length) return undefined
    const straight={...score,bars:score.bars.map(b=>({...b,forward:false,backward:false,ending:undefined}))}
    const phrase=planPerformance(straight,true,measure,measure)
    const tracks=options.choir && phrase.tracks.length>1
      ? phrase.tracks
      : [phrase.tracks.find(t=>t.id===phrase.active)??phrase.tracks[0]!]
    if (!tracks.some(t=>t.notes.some(n=>n.midi!==null))) return undefined
    const barBeats=phrase.bars[0]?.beats??0
    const noteEnd=tracks.reduce((max,t)=>Math.max(max,...t.notes.map(n=>n.beatStart+n.durationBeats)),0)
    const beats=Math.max(barBeats,noteEnd)
    if (beats<=0) return undefined
    return {tracks,focus:phrase.active,mix:editorPreviewMix(tracks,phrase.active),beats}
  } catch {
    return undefined
  }
}
