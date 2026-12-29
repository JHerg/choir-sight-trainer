import type { SplendidGrandPiano } from 'smplr'
import type { PitchPipeSound } from '../core/pitchPipe'
import { loadPiano } from './multiTrackMixer'

const ARPEGGIO_STEP_MS = 180
const NOTE_DURATION_S = 1.75

interface ActivePipeVoice {
  oscs: OscillatorNode[]
  gain: GainNode
}

// Offline reference tone player for "Anstimmen". Never requests microphone access.
export class PitchPipeAudio {
  private context?: AudioContext
  private piano?: SplendidGrandPiano
  private pianoReady = false
  private pianoLoading = false
  private pianoFailed = false
  private activePipes: ActivePipeVoice[] = []
  private timers: number[] = []
  private token = 0

  private ensureContext(): AudioContext {
    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext({ latencyHint: 'interactive' })
      this.piano = undefined
      this.pianoReady = false
      this.pianoLoading = false
      this.pianoFailed = false
    }
    return this.context
  }

  private preloadPiano(context: AudioContext) {
    if (this.pianoReady || this.pianoLoading || this.pianoFailed) return
    this.pianoLoading = true
    try {
      const piano = loadPiano(context)
      this.piano = piano
      void piano.ready.then(() => {
        if (this.piano === piano) {
          this.pianoReady = true
          this.pianoLoading = false
        }
      }).catch(() => {
        if (this.piano === piano) {
          this.pianoLoading = false
          this.pianoFailed = true
        }
      })
    } catch {
      this.pianoLoading = false
      this.pianoFailed = true
    }
  }

  private playPipeTone(context: AudioContext, midi: number, duration: number, polyphony: number, startTime = context.currentTime) {
    const start = Math.max(context.currentTime, startTime)
    const freq = 440 * 2 ** ((midi - 69) / 12)
    const master = context.createGain()
    const peak = polyphony > 1 ? Math.min(0.14, 0.3 / Math.sqrt(polyphony)) : 0.2
    master.gain.setValueAtTime(0.0001, start)
    master.gain.linearRampToValueAtTime(peak, start + 0.03)
    master.gain.setValueAtTime(peak * 0.9, start + Math.max(0.08, duration - 0.45))
    master.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    master.connect(context.destination)

    // Warm vocal pitch-pipe timbre: clear fundamental + gentle octave & soft fifth overtone.
    const partials: Array<[number, number]> = [[1, 1], [2, 0.24], [3, 0.06]]
    const oscs: OscillatorNode[] = []
    for (const [mult, level] of partials) {
      const osc = context.createOscillator()
      const partGain = context.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * mult, start)
      partGain.gain.setValueAtTime(level, start)
      osc.connect(partGain).connect(master)
      osc.start(start)
      osc.stop(start + duration + 0.04)
      oscs.push(osc)
    }

    const entry: ActivePipeVoice = { oscs, gain: master }
    this.activePipes.push(entry)
    oscs[0]!.onended = () => {
      const idx = this.activePipes.indexOf(entry)
      if (idx >= 0) this.activePipes.splice(idx, 1)
      try { master.disconnect() } catch { /* Already disconnected. */ }
    }
  }

  private triggerSingle(context: AudioContext, midi: number, sound: PitchPipeSound, duration: number, polyphony: number, startTime = context.currentTime) {
    const start = Math.max(context.currentTime, startTime)
    if (sound === 'piano') {
      this.preloadPiano(context)
      if (this.pianoReady && this.piano) {
        try {
          this.piano.start({ note: midi, time: start, duration, velocity: polyphony > 1 ? 74 : 84 })
          return
        } catch {
          // Fall back cleanly to the pitch-pipe synthesizer.
        }
      }
    }
    this.playPipeTone(context, midi, duration, polyphony, start)
  }

  // Plays chord tones either simultaneously or fanned from lowest to highest, strictly on AudioContext.currentTime.
  async playChord(midis: number[], style: 'simultaneous' | 'arpeggio', sound: PitchPipeSound = 'piano'): Promise<number> {
    if (!midis.length) return 0
    this.stop()
    const run = ++this.token
    const context = this.ensureContext()
    if (sound === 'piano') this.preloadPiano(context)
    if (context.state !== 'running') {
      await context.resume()
    }
    if (run !== this.token || context.state !== 'running') return 0

    const stepSec = style === 'simultaneous' ? 0 : 0.22
    const baseTime = context.currentTime + 0.015
    const polyphony = midis.length
    const holdSec = style === 'simultaneous' ? 1.9 : 1.75
    const totalSec = (polyphony - 1) * stepSec + holdSec

    midis.forEach((midi, i) => {
      const offset = i * stepSec
      const duration = Math.max(1.0, totalSec - offset)
      this.triggerSingle(context, midi, sound, duration, polyphony, baseTime + offset)
    })

    return Math.round(totalSec * 1000)
  }

  // Plays a single tone or broken arpeggio (triad). Returns total playback duration in ms.
  async play(midis: number[], sound: PitchPipeSound): Promise<number> {
    if (!midis.length) return 0
    this.stop()
    const run = ++this.token
    const context = this.ensureContext()
    if (sound === 'piano') this.preloadPiano(context)
    if (context.state !== 'running') {
      await context.resume()
    }
    if (run !== this.token || context.state !== 'running') return 0

    const totalMs = (midis.length - 1) * ARPEGGIO_STEP_MS + Math.round(NOTE_DURATION_S * 1000)
    const polyphony = midis.length

    midis.forEach((midi, i) => {
      const duration = Math.max(1.1, NOTE_DURATION_S - i * (ARPEGGIO_STEP_MS / 1000) + (polyphony > 1 ? 0.35 : 0))
      if (i === 0) {
        this.triggerSingle(context, midi, sound, duration, polyphony)
      } else {
        const id = window.setTimeout(() => {
          if (run !== this.token || !this.context || this.context.state !== 'running') return
          this.triggerSingle(this.context, midi, sound, duration, polyphony)
        }, i * ARPEGGIO_STEP_MS)
        this.timers.push(id)
      }
    })

    return totalMs
  }

  stop() {
    this.token++
    for (const id of this.timers) window.clearTimeout(id)
    this.timers = []

    try { this.piano?.stop() } catch { /* Already silent. */ }

    const context = this.context
    const now = context?.currentTime ?? 0
    for (const voice of this.activePipes) {
      try {
        voice.gain.gain.cancelScheduledValues(now)
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.015)
        for (const osc of voice.oscs) osc.stop(now + 0.06)
      } catch { /* Already stopped. */ }
    }
    this.activePipes = []
  }

  close() {
    this.stop()
    try { this.piano?.dispose() } catch { /* Ignore dispose errors. */ }
    this.piano = undefined
    this.pianoReady = false
    this.pianoLoading = false
    if (this.context) {
      if (this.context.state !== 'closed') void this.context.close().catch(() => {})
      this.context = undefined
    }
  }
}
