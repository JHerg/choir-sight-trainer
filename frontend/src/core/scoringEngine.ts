import type { NoteEvaluation, TargetNote } from './types'
import { singingWindows } from './legato'

export type Assessment = 'sing' | 'ta' | 'clap'
export const scoringLevels = {
  relaxed: {greenCents:50, yellowCents:75, greenMs:200, yellowMs:320, minHeld:55, releaseMs:150, maxReleaseMs:230},
  choir:   {greenCents:35, yellowCents:65, greenMs:150, yellowMs:260, minHeld:65, releaseMs:100, maxReleaseMs:180},
  precise: {greenCents:20, yellowCents:40, greenMs:100, yellowMs:180, minHeld:80, releaseMs:80,  maxReleaseMs:140},
}
export type Strictness = keyof typeof scoringLevels
export const defaultStrictness: Strictness = 'choir'
type Limits = typeof scoringLevels[Strictness]
// Times are relative to the first score beat, in audio seconds, before latency correction.
export interface Attack {
  start: number
  end: number
  pitch: {time: number, midi: number}[]
}
export interface Result extends NoteEvaluation {
  coverage: number | null
  feedback: string[]
}
export type Report = ReturnType<typeof evaluate>

function mean(values: number[]) {
  return values.reduce((sum,n) => sum + n,0) / Math.max(1,values.length)
}

function median(values: number[]) {
  const sorted = [...values].sort((a,b)=>a-b)
  const middle = Math.floor(sorted.length/2)
  return sorted.length%2 ? sorted[middle]! : (sorted[middle-1]! + sorted[middle]!)/2
}

function judgePitch(result: Result, frames: Attack['pitch'], midi: number, limits: Limits) {
  const cents = frames.map(p => Math.round((p.midi - midi) * 100))
  if (cents.length < 2) {
    result.status = 'missed'
    result.feedback.push('Tonhöhe nicht erkannt')
    return
  }
  const centre = median(cents)
  // Limit the influence of a single octave glitch on the stability estimate.
  const clipped = cents.map(n => Math.max(-100, Math.min(100,n-centre)))
  const average = mean(clipped)
  const deviation = Math.sqrt(mean(clipped.map(n => (n-average)**2)))
  const hits = cents.filter(n => Math.abs(n)<=limits.greenCents).length / cents.length
  result.avgCentDeviation = Math.round(centre)
  result.intonationScore = Math.round(hits*100)
  // Natural vibrato is compatible with a stable pitch centre.
  result.stabilityScore = Math.max(0,100-Math.round(Math.max(0,deviation-25)*1.25))
  const third = Math.ceil(cents.length/3)
  const tail = median(cents.slice(-third))
  const falling = tail < -Math.max(30,limits.greenCents) && median(cents.slice(0,third))-tail >= 40
  if (falling) result.feedback.push('Am Ende abgesackt')
  if (Math.abs(centre)>limits.greenCents) result.feedback.push(centre < 0 ? 'Zu tief' : 'Zu hoch')
  if (deviation>35 && !falling) result.feedback.push('Ton schwankt')
  if (Math.abs(centre)>limits.yellowCents || median(cents.map(Math.abs))>limits.yellowCents) result.status = 'red'
  else if (result.status==='green' && result.feedback.length) result.status = 'yellow'
}

export function evaluate(notes: TargetNote[], sounds: Attack[], bpm: number, latencyMs: number, mode: Assessment,
  strictness: Strictness = defaultStrictness) {
  const limits = scoringLevels[strictness]
  const seconds = 60/bpm
  const latency = latencyMs/1000
  const windowFor = mode==='sing' ? singingWindows(sounds) : undefined
  const results: Result[] = []
  let next = 0
  for (const [i,note] of notes.entries()) {
    if (note.midi === null) continue
    const start = note.beatStart * seconds + latency
    const length = note.durationBeats * seconds
    const end = start + length
    const following = notes[i+1]
    const beforeRest = following?.midi === null
    const result: Result = {
      noteId:note.id, measure:note.measure, status:'green', feedback:[], intonationScore:mode==='sing'?0:null,
      avgCentDeviation:0, stabilityScore:0, onsetDeltaMs:null, rhythmScore:0, coverage:null,
    }
    results.push(result)
    // Non-overlapping windows prevent a single clap from satisfying two notes.
    const left = Math.min(.4, (notes[i-1]?.durationBeats ?? 2) * seconds / 2)
    const right = Math.min(.4, beforeRest || !following ? length : length/2)
    while (next < sounds.length && sounds[next]!.start < start-left) next++
    const prior = notes[i-1]?.midi
    const interval = prior == null ? null : note.midi - prior
    const sung = windowFor?.(start,length,left,interval)
    const attack = sounds[next]
    const matched = attack && attack.start < start+right
    const sound = sung?.sound ?? (matched ? attack : undefined)
    if (!sound) {
      result.status = 'missed'
      result.feedback.push('Einsatz fehlt')
      continue
    }
    if (matched) next++
    const delta = Math.round((sound.start-start)*1000)
    result.onsetDeltaMs = sung?.onset===null ? null : delta
    let offset = Math.round((sound.end-end)*1000)
    if (following && !beforeRest) offset = Math.min(0,offset)
    const timing = Math.abs(delta)
    result.rhythmScore = Math.max(0,100-Math.round(Math.max(0,timing-limits.greenMs)/3))
    if (timing>limits.greenMs) {
      result.feedback.push(delta<0 ? 'Einsatz zu früh' : 'Einsatz zu spät')
      result.status = timing>limits.yellowMs ? 'red' : 'yellow'
    }
    if (mode !== 'clap') {
      // Separate a fresh syllable in a rest from an early attack on the following note.
      if (beforeRest && next < sounds.length) {
        const rest = following.durationBeats * seconds
        const extra = sounds[next]!
        // Reserve exactly the same early window as the next note's matching pass.
        const earlyWindow = notes[i+2]?.midi != null ? Math.min(.4,rest/2) : 0
        if (extra.start >= end && extra.start < end + rest - earlyWindow) {
          offset = Math.max(offset,Math.round((extra.end-end)*1000))
          next++
        }
      }
      // Short breaths reduce coverage, without an extra penalty for the same gap.
      const covered = Math.max(0,Math.min(end,sound.end)-Math.max(start,sound.start))/length
      result.coverage = Math.round(covered*100)
      result.rhythmScore = Math.min(result.rhythmScore,result.coverage,
        Math.max(0,100-Math.round(Math.max(0,offset-limits.releaseMs)/3)))
      const short = result.coverage < limits.minHeld
      if (short && offset<0) result.feedback.push('Zu früh abgesetzt')
      if (offset>limits.releaseMs) result.feedback.push(beforeRest ? 'In die Pause gesungen' : 'Zu lange gehalten')
      if (result.coverage < limits.minHeld*.8 || offset>limits.maxReleaseMs) result.status = 'red'
      else if (result.status==='green' && (short || offset>limits.releaseMs)) result.status = 'yellow'
    }
    if (mode==='sing') judgePitch(result,sung?.sound.pitch ?? [],note.midi,limits)
    if (!result.feedback.length && result.status!=='green') result.feedback.push('Etwas früher einsetzen')
  }
  const clean = results.filter(r => r.status==='green').length
  const close = results.filter(r => r.status==='yellow').length
  const ratio = (clean + close/2) / Math.max(1,results.length)
  const pitches = results.filter(r=>r.status!=='missed').map(r=>r.avgCentDeviation)
  const average = mean(pitches)
  const trend = pitches.length >= 2 && Math.abs(average)>=10
    ? 'Im Schnitt ' + Math.round(Math.abs(average)) + ' Cent zu ' + (average<0?'tief':'hoch') : ''
  return {notes:results, clean, close, rate:Math.round(ratio*100), passed:ratio>=.65, trend}
}
