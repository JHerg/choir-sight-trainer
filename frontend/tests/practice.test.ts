import { describe, expect, it } from 'vitest'
import { Midi } from 'tonal'
import { cadence, majorKeys } from '../src/core/theoryHelpers'
import { createPractice, type PracticeOptions } from '../src/core/drillGenerator'
import { singerProfile } from '../src/core/pitchSmoothing'
import { PracticeClock } from '../src/core/practiceClock'

const base: PracticeOptions = { mode: 'warmup', voice: 'bass', key: 'G', bpm: 80, prelude: true, click: true }

describe('Kadenz und Einsingen', () => {
  it('bildet I–IV–V–I mit kurzen Stimmwegen in C- und F-Dur', () => {
    expect(cadence('C')).toEqual([[60,64,67],[60,65,69],[59,62,67],[60,64,67]])
    expect(cadence('F').map(chord => chord.map(n => n % 12).sort((a,b) => a-b)))
      .toEqual([[0,5,9],[2,5,10],[0,4,7],[0,5,9]])
  })

  it('spielt die vier Akkorde, dann G2 allein und danach die Bassübung', () => {
    const plan = createPractice(base)
    expect(plan.beats.slice(0,4).map(b => b.piano)).toEqual(cadence('G'))
    expect(plan.beats[4]!.piano).toEqual([43])
    expect(plan.beats[4]!.bass).toBeNull()
    expect(plan.beats[4]!.pad).toEqual([])
    expect(plan.leadBeats).toBe(8)
    expect(plan.beats.slice(8,16).map(b => b.pitch)).toEqual([43,47,50,47,43,43,44,null])
    expect(plan.beats[13]!.piano).toEqual([])
    expect(plan.beats[12]!.length).toBe(2)
  })

  it('erreicht im Sopran C5 bis G5 und kehrt zum Einsatzton zurück', () => {
    const { beats, leadBeats } = createPractice({ ...base, voice: 'soprano', prelude: false })
    expect(beats.slice(leadBeats + 40, leadBeats + 45).map(b => b.pitch)).toEqual([72,76,79,76,72])
    expect(beats.at(-4)?.pitch).toBe(beats[0]?.pitch)
  })

  it.each(['bass','tenor','alto','soprano'] as const)('bleibt in allen Tonarten im Profil %s', voice => {
    const profile = singerProfile(voice)
    for (const key of majorKeys) {
      for (const bpm of [60,80,96,120]) {
        const { beats, leadBeats } = createPractice({ ...base, voice, key, bpm })
        expect((beats.length-leadBeats)*60/bpm).toBe(120)
        const notes = beats.flatMap(b => b.pitch === null ? [] : [b.pitch])
        expect(Midi.midiToFreq(Math.min(...notes))).toBeGreaterThanOrEqual(profile.minFreqHz)
        expect(Midi.midiToFreq(Math.max(...notes))).toBeLessThanOrEqual(profile.maxFreqHz)
        expect(beats.at(-4)?.pitch).toBe(beats[4]!.pitch)
      }
    }
  })

  it('lässt Kadenz und Klick abschalten, behält den Einsatzton und trennt das reine Metronom', () => {
    const warmup = createPractice({ ...base, prelude: false, click: false })
    expect(warmup.leadBeats).toBe(4)
    expect(warmup.beats.slice(0,4).map(b => b.piano)).toEqual([[43], [], [], []])
    expect(warmup.beats.every(b => !b.click)).toBe(true)
    const solo = createPractice({ ...base, mode: 'metronome', click: false })
    expect(solo.beats).toHaveLength(160)
    expect(solo.beats.every(b => b.click && !b.piano.length && !b.pad.length && b.bass === null)).toBe(true)
    expect(() => createPractice({ ...base, bpm: 0 })).toThrow()
  })
})

describe('Audiouhr', () => {
  const plan = createPractice({ ...base, mode: 'ensemble' })
  it('plant bei 80 BPM in 120 Sekunden 160 Schläge ohne Versatz oder Duplikate', () => {
    const clock = new PracticeClock(plan, 3.125)
    const times: number[] = []
    for (let t = 3.05; t < 124; t += 0.023 + 0.014 * Math.sin(t)) {
      for (const { time, beat } of clock.due(t)) {
        expect(time).toBeGreaterThanOrEqual(t)
        expect(time).toBeLessThanOrEqual(t + 0.1)
        expect(beat.click).toBe(true)
        expect(beat.piano.length).toBe(1)
        if (times.length % 4 === 0) {
          expect(beat.bass).not.toBeNull()
          expect(beat.pad).toHaveLength(3)
        }
        times.push(time)
      }
    }
    expect(times).toEqual(Array.from({ length: 160 }, (_,i) => 3.125 + i * 0.75))
    expect(clock.indexAt(3.124)).toBe(-1)
    expect(clock.indexAt(3.125)).toBe(0)
    expect(clock.indexAt(123.124)).toBe(159)
    expect(clock.indexAt(123.125)).toBe(160)
  })
  it('überspringt überfällige Schläge ohne die folgenden zu verschieben', () => {
    const clock = new PracticeClock(plan, 1)
    expect(clock.due(0.95)[0]?.time).toBe(1)
    expect(clock.due(0.95)).toEqual([])
    expect(clock.due(3.2).map(b => b.time)).toEqual([3.25])
    expect(clock.due(122)).toEqual([])
  })
})
