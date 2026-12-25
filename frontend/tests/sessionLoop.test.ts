import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScoreSession } from '../src/audio/scoreSession'
import { readEnsemble } from '../src/core/musicXmlParser'
import { mixPreset } from '../src/core/loopController'

const audio = vi.hoisted(() => ({
  now: 0,
  queue: vi.fn(),
  stop: vi.fn(),
  signal: (_midi: number | null, _time: number) => {},
}))

vi.mock('../src/audio/audioEngine', () => ({
  AudioEngine: class {
    audioContext = {
      sampleRate: 44100,
      get currentTime() { return audio.now },
      createBuffer: () => ({ getChannelData: () => new Float32Array(10) }),
    }
    start = async () => {}
    stop = audio.stop
    record = vi.fn()
    constructor(_: unknown, cb: { onReading: (p: { midiFloat: number } | null, r: { audioTime: number }, level: number) => void }) {
      audio.signal = (midi, time) => cb.onReading(midi === null ? null : { midiFloat: midi }, { audioTime: time }, 0.08)
    }
  },
}))

vi.mock('../src/audio/multiTrackMixer', () => ({
  ChoirMixer: class {
    ready = Promise.resolve()
    queue = audio.queue
    dispose = vi.fn()
  },
  MultiTrackMixer: class {
    tick = vi.fn()
    dispose = vi.fn()
  },
}))

const bassXml = `<score-partwise><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list><part id="P1">
  <measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
    <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
  </measure>
</part></score-partwise>`

afterEach(() => {
  vi.unstubAllGlobals()
  audio.queue.mockClear()
  audio.stop.mockClear()
})

describe('ScoreSession Loop-Verhalten', () => {
  it('schleift in „Im Takt“ (listen) nahtlos auf AudioContext.currentTime ohne Einzähler', async () => {
    audio.now = 0
    let draw = () => {}
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { draw = fn; return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('AudioContext', class {
      state = 'running'
      get currentTime() { return audio.now }
      resume = async () => {}
      close = async () => {}
      onstatechange: (() => void) | null = null
    })

    const score = readEnsemble(bassXml)
    const finish = vi.fn(), stage = vi.fn()
    const session = new ScoreSession({
      notes: score.notes, bars: score.bars, tracks: score.tracks, focus: score.active,
      mix: mixPreset(score.tracks, score.active, 'solo'), voice: 'bass',
      bpm: 60, wait: false, loop: true, live: false, assessment: null, strictness: 'choir',
      record: false, click: false, subdivision: false, latency: 60,
      stage, finish, pulse: vi.fn(), trace: vi.fn(), move: vi.fn(), sing: vi.fn(),
    })

    await session.start()
    // 1. Durchlauf startet bei 0.1 s (kein Einzähler)
    expect(audio.queue).toHaveBeenCalledTimes(1)
    expect(audio.queue.mock.calls[0]![0]).toBeCloseTo(0.1, 4)

    // Kurz vor Ende (4 Schläge bei 60 BPM = 4.0 s -> passEnd = 4.1 s)
    audio.now = 4.08
    draw()
    expect(finish).not.toHaveBeenCalled()
    expect(audio.queue).toHaveBeenCalledTimes(2)
    // 2. Durchlauf startet exakt auf passEnd = 4.1 s (nahtlos ohne Pause/Einzähler)
    expect(audio.queue.mock.calls[1]![0]).toBeCloseTo(4.1, 4)
    expect(stage).toHaveBeenLastCalledWith(false, 2, 60, undefined)

    session.stop()
  })

  it('setzt in „Warten“ (wait) mit loop:true sauber auf den ersten Ton zurück statt zu beenden', async () => {
    audio.now = 0
    let draw = () => {}
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { draw = fn; return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const score = readEnsemble(bassXml)
    const finish = vi.fn(), move = vi.fn()
    const session = new ScoreSession({
      notes: score.notes, bars: score.bars, tracks: [], focus: score.active,
      mix: [], voice: 'bass', bpm: 80, wait: true, loop: true, live: false,
      assessment: null, strictness: 'choir', record: false, click: false, subdivision: false,
      latency: 60, stage: vi.fn(), finish, pulse: vi.fn(), trace: vi.fn(), move, sing: vi.fn(),
    })

    await session.start()
    // Beide Töne (G2 = MIDI 43, C3 = MIDI 48) jeweils > 0.3 s treffen
    for (const midi of [43, 48]) {
      for (let step = 0; step < 12; step++) {
        audio.now += 0.04
        audio.signal(midi, audio.now)
        draw()
      }
    }
    expect(finish).not.toHaveBeenCalled()
    expect(move).toHaveBeenLastCalledWith(0)

    session.stop()
  })

  it('zählt in „Singen“ (sing) mit loop:true vor jedem weiteren Durchlauf neu ein und beendet erst bei finishPass', async () => {
    audio.now = 0
    let draw = () => {}
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { draw = fn; return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const score = readEnsemble(bassXml)
    const finish = vi.fn(), stage = vi.fn()
    const session = new ScoreSession({
      notes: score.notes, bars: score.bars, tracks: score.tracks, focus: score.active,
      mix: mixPreset(score.tracks, score.active, 'solo'), voice: 'bass',
      bpm: 60, wait: false, loop: true, live: false, assessment: 'sing', strictness: 'choir',
      record: false, click: false, subdivision: false, latency: 60,
      stage, finish, pulse: vi.fn(), trace: vi.fn(), move: vi.fn(), sing: vi.fn(),
    })

    await session.start()
    // 1. Durchlauf: origin = 0.1 + 4 s Einzähler = 4.1 s
    expect(audio.queue.mock.calls[0]![0]).toBeCloseTo(4.1, 4)
    // Ende von Durchlauf 1 (4.1 + 4.0 + tail ~0.34 = 8.44 s)
    audio.now = 8.6
    draw()
    expect(finish).not.toHaveBeenCalled()
    expect(stage).toHaveBeenLastCalledWith(false, 2, 60, expect.any(Number))
    // 2. Durchlauf hat wieder 4 s Einzähler: 8.6 + 0.1 + 4.0 = 12.7 s
    expect(audio.queue.mock.calls[1]![0]).toBeCloseTo(12.7, 4)

    session.finishPass()
    expect(finish).toHaveBeenCalledTimes(1)
  })
})
