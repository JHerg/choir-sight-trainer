import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PitchAnalysis } from '../src/audio/pitchAnalysis'
import { decodeScore, readMusicXml } from '../src/core/musicXmlParser'
import { pitchDelaySeconds, PitchSmoother, singerProfile } from '../src/core/pitchSmoothing'
import { ScoreClock } from '../src/core/reading'
import { evaluate, type Attack } from '../src/core/scoringEngine'
import { VocalTake } from '../src/core/vocalTake'
import type { TargetNote } from '../src/core/types'

const source = decodeScore(readFileSync('public/exercises/6-C.mxl'))
const { notes } = readMusicXml(source, { layout:'bass', voice:'bass', octave:'adapt_to_voice' })
const opening = notes.slice(0,7) // First five notes, quarter rest, then the first note in bar 3.
const seconds = 60/80
const latency = .137

function phrase(start: number, end: number, pitchAt: (t:number) => number): Attack {
  const pitch = []
  for (let i=0; start+i*.012 < end; i++) {
    const time = start+i*.012
    pitch.push({time,midi:pitchAt(time)})
  }
  return {start,end,pitch}
}

function note(midi: number | null, beatStart: number, durationBeats=1): TargetNote {
  return {id:String(beatStart),beatStart,durationBeats,measure:1,midi}
}

function melody(time: number) {
  const beat = (time-latency)/seconds
  const index = opening.filter(n => n.beatStart <= beat + 1e-8).length - 1
  const target = opening[index]!
  const previous = opening[index-1]?.midi ?? target.midi!
  const glide = Math.min(1,(beat-target.beatStart)*seconds/.075)
  return previous + glide*(target.midi!-previous) + .15*Math.sin(2*Math.PI*5.2*time)
}

describe('Punktierter Tanz · Legato im Bassschlüssel', () => {
  it('wertet die ersten fünf Töne eines einzigen Atembogens, die Pause und Ton 6 separat', () => {
    expect(opening.map(n=>n.midi)).toEqual([48,50,52,53,55,null,52])
    expect(opening[1]!.durationBeats).toBe(.5)
    const sounds = [
      phrase(latency,7*seconds+latency,melody),
      phrase(8*seconds+latency,9.5*seconds+latency,melody),
    ]
    const report = evaluate(opening,sounds,80,137,'sing')
    expect(report.notes.map(n=>n.status)).toEqual(Array(6).fill('green'))
    for (const result of report.notes) {
      expect(result.feedback).toEqual([])
      expect(result.coverage).toBeGreaterThanOrEqual(90)
      expect(result.stabilityScore).toBeGreaterThanOrEqual(90)
    }
  })

  it('erkennt den Durchlauf auch nach Bass-Ringpuffer und Tonhöhenglättung', () => {
    const profile = singerProfile('bass',137)
    const rate = 44100
    const analysis = new PitchAnalysis(rate,profile.workletBufferSize)
    const delay = pitchDelaySeconds(profile,rate)
    const filter = new PitchSmoother(profile)
    const take = new VocalTake(true)
    const clock = new ScoreClock(opening,80,0)
    const block = new Float32Array(128)
    let phase = 0
    for (let base=0; base<(9.5*seconds+latency+.5)*rate; base+=block.length) {
      for (let i=0; i<block.length; i++) {
        const time = (base+i)/rate-.2
        const beat = (time-latency)/seconds
        if (beat<0 || (beat>=7 && beat<8) || beat>=9.5) {
          block[i] = 0
          continue
        }
        phase += 2*Math.PI*440*2**((melody(time)-69)/12)/rate
        block[i] = .11*Math.sin(phase)+.015*Math.sin(2*phase)
      }
      const reading = analysis.process(block,base/rate-.2)
      if (!reading) continue
      const pitch = filter.push(reading)
      const adjusted = reading.audioTime-latency
      const index = clock.indexAt(adjusted)
      const target = opening[index]
      const nearChange = index>0 && !!target && adjusted-target.beatStart*seconds<.17
      take.push(reading.audioTime,analysis.level,pitch?.midiFloat ?? null,nearChange,reading.audioTime-delay)
    }
    const report = evaluate(opening,take.attacks,80,profile.calibratedLatencyMs,'sing')
    expect(report.notes).toHaveLength(6)
    for (const result of report.notes) {
      expect(result.status).toBe('green')
      expect(result.stabilityScore).toBeGreaterThanOrEqual(90)
      expect(result.feedback).not.toContain('Zu lange gehalten')
      expect(result.feedback).not.toContain('In die Pause gesungen')
    }
  })

  it('erkennt den Durchlauf auch mit geglätteten Übergängen, leisem Re und 12-ms-Frames', () => {
    const take = new VocalTake(true)
    for (let i=0;i<9.5*seconds/.012;i++) {
      const t = i*.012
      const beat = t/seconds
      const rest = beat>=7 && beat<8
      const volume = beat>=1.5 && beat<2 ? .006 : .10
      const transition = opening.some(n=>Math.abs(t-n.beatStart*seconds)<.17)
      take.push(t+latency,rest?0:volume,rest?null:melody(t+latency),transition)
    }
    const report = evaluate(opening,take.attacks,80,137,'sing')
    expect(report.notes).toHaveLength(6)
    for (const result of report.notes) {
      expect(['green','yellow']).toContain(result.status)
      expect(result.feedback).not.toContain('Zu lange gehalten')
      expect(result.feedback).not.toContain('In die Pause gesungen')
    }
  })
})

describe('Tonwechsel, Dauer und Gesamtwertung', () => {
  it('verschiebt die geglättete Tonhöhe, lässt die kurze Pegelmessung aber am Aufnahmezeitpunkt', () => {
    const delay = pitchDelaySeconds(singerProfile('soprano'),44100)
    expect(delay).toBeCloseTo(1024/44100+.012,4)
    const take = new VocalTake(true)
    for (let i=0;i<105;i++) {
      const time = i/100
      take.push(time,time<1 ? .06 : 0,time<delay || time>=1+delay ? null : 72,false,time-delay)
    }
    expect(take.attacks[0]!.end).toBeCloseTo(1,2)
    expect(take.attacks[0]!.pitch.at(-1)!.time).toBeLessThan(1)
  })
  it.each([-.17,.17])('erkennt einen verschobenen Tonwechsel (%s s) auch ohne neuen Pegelanstieg', delta => {
    const report = evaluate([note(43,0),note(45,1)],
      [phrase(0,2,t=>t<1+delta?43:45)],60,0,'sing')
    expect(report.notes[0]!.feedback).not.toContain('Zu lange gehalten')
    expect(report.notes[1]!.feedback).toContain(delta<0?'Einsatz zu früh':'Einsatz zu spät')
    expect(Math.abs(report.notes[1]!.onsetDeltaMs!-delta*1000)).toBeLessThan(15)
  })
  it.each([-12,12])('verwirft einen einzelnen Oktavfehler (%s) vor dem Legato-Wechsel', spike => {
    const sound = phrase(0,2,t=>t<1 ? 43 : 45)
    sound.pitch[72]!.midi += spike
    const second = evaluate([note(43,0),note(45,1)],[sound],60,0,'sing').notes[1]!
    expect(second.status).toBe('green')
    expect(second.onsetDeltaMs).toBe(8)
  })
  it('wertet auch gebundene gleiche oder falsche Töne, ohne einen neuen Einsatz zu erfinden', () => {
    const {notes} = evaluate([note(43,0),note(43,1),note(48,2)],
      [phrase(0,3,()=>43)],60,0,'sing')
    expect(notes.map(r=>r.status)).toEqual(['green','green','red'])
    expect(notes[1]!.onsetDeltaMs).toBeNull()
    expect(notes[2]!.feedback).toContain('Zu tief')
  })
  it('hält Achtel im Sopran bei 160 BPM und natürlichem Vibrato stabil', () => {
    const targets = [note(72,0,.5),note(74,.5,.5),note(79,1,.5)]
    const eighth = 30/160
    const sound = phrase(.06,.06+3*eighth,t => {
      const midi = targets[Math.floor((t-.06)/eighth)]!.midi!
      return midi + .30*Math.sin(2*Math.PI*5*t)
    })
    for (const r of evaluate(targets,[sound],160,60,'sing').notes) {
      expect(r.status).toBe('green')
      expect(r.stabilityScore).toBeGreaterThanOrEqual(90)
    }
  })
  it('begrenzt Übergänge, meldet Überziehen vor einer Pause und am Ende', () => {
    const targets = [note(43,0),note(45,1),note(null,2),note(48,3)]
    const sounds = [phrase(0,2.25,t=>t<1?43:45),phrase(3,4.2,()=>48)]
    const result = evaluate(targets,sounds,60,0,'sing')
    expect(result.notes.map(r=>r.feedback)).toEqual([[],['In die Pause gesungen'],['Zu lange gehalten']])
    expect(evaluate(targets,sounds,60,0,'ta').notes[0]!.feedback).toEqual([])
  })
  it('gibt Gelb halbe Punkte und zählt fehlende Töne weiter mit null', () => {
    const targets = [note(72,0),note(74,1),note(76,2),note(79,3)]
    const sounds = [phrase(0,1,()=>72),phrase(1,2,()=>74.5),phrase(2,3,()=>75.5)]
    expect(evaluate(targets,sounds,60,0,'sing')).toMatchObject({clean:1,close:2,rate:50,passed:false})
    expect(evaluate(targets.slice(0,3),sounds,60,0,'sing')).toMatchObject({rate:67,passed:true})
    expect(evaluate([note(72,0)],[phrase(0,1,()=>72.5)],60,0,'sing').rate).toBe(50)
  })
})
