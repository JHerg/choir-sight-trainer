import workletUrl from './pitch-processor.ts?worker&url'
import { PitchSmoother, type Reading } from '../core/pitchSmoothing'
import type { PitchFrame, SingerProfile } from '../core/types'
import type { ProcessorConfig, ProcessorEvent } from './pitchAnalysis'
import { LatencyCalibrator } from './latencyCalibrator'

type Callbacks = {
  onReading: (frame: PitchFrame | null, raw: Reading, level: number) => void
  onClap?: (time: number) => void
  onSamples?: (time:number, samples:Float32Array)=>void
  onBeat: (beat: number) => void
  onCalibration: (offset: number | null) => void
  onError: (message: string) => void
}

export class AudioEngine {
  private context?: AudioContext
  private stream?: MediaStream
  private source?: MediaStreamAudioSourceNode
  private processor?: AudioWorkletNode
  private profile: SingerProfile
  private filter: PitchSmoother
  private calibration?: LatencyCalibrator
  private readonly callbacks: Callbacks
  private disposed = false
  private lastBeat = 0

  constructor(profile: SingerProfile, callbacks: Callbacks) {
    this.profile = profile
    this.filter = new PitchSmoother(profile)
    this.callbacks = callbacks
  }

  get audioContext() { return this.context }

  // Called directly from the start button so Safari still has user activation.
  async start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Öffne Chorraum über eine sichere Verbindung mit Mikrofonzugriff.')
    }
    const context = new AudioContext({ latencyHint: 'interactive' })
    this.context = context
    const config: ProcessorConfig = { size: this.profile.workletBufferSize, sampleRate: context.sampleRate }
    await Promise.all([
      context.resume(),
      context.audioWorklet.addModule(workletUrl),
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      }).then(stream => {
        if (this.disposed) stream.getTracks().forEach(track => track.stop())
        else this.stream = stream
      }),
    ])
    if (this.disposed || !this.stream) return

    const processor = new AudioWorkletNode(context, 'choir-pitch', {
      processorOptions: config, channelCount: 1, channelCountMode: 'explicit',
      outputChannelCount: [1],
    })
    this.processor = processor
    processor.port.onmessage = ({ data }: MessageEvent<ProcessorEvent>) => this.receive(data)
    processor.onprocessorerror = () => this.fail('Die Tonerkennung wurde unterbrochen. Bitte starte erneut.')
    this.source = context.createMediaStreamSource(this.stream)
    this.source.connect(processor).connect(context.destination)
    this.stream.getAudioTracks().forEach(track => {
      track.onended = () => this.fail('Das Mikrofon wurde getrennt. Bitte starte erneut.')
      track.onunmute = this.resume
    })
    document.addEventListener('visibilitychange', this.resume)
    window.addEventListener('pageshow', this.resume)
    context.onstatechange = this.resume
    this.resume()
  }

  private resume = () => {
    const context = this.context
    if (!context || this.disposed || document.hidden || context.state === 'running') return
    if (context.state === 'closed') {
      this.fail('Die Audioverbindung wurde beendet. Bitte starte erneut.')
      return
    }
    void context.resume().catch(() => this.fail('Bitte starte das Mikrofon nach der Pause erneut.'))
  }

  private receive(event: ProcessorEvent) {
    if (this.disposed) return
    if (event.type==='samples') {
      this.callbacks.onSamples?.(event.audioTime,event.samples)
      return
    }
    if (event.type === 'clap') {
      this.calibration?.clap(event.audioTime)
      this.callbacks.onClap?.(event.audioTime)
      return
    }
    if (this.calibration) {
      const progress = this.calibration.progress(event.reading.audioTime)
      if (progress.done) {
        this.calibration = undefined
        this.callbacks.onCalibration(progress.offset)
      } else if (progress.beat !== this.lastBeat) {
        this.lastBeat = progress.beat
        this.callbacks.onBeat(this.lastBeat)
      }
      return
    }
    this.callbacks.onReading(this.filter.push(event.reading), event.reading, event.level)
  }

  record(from:number,to:number) {
    this.processor?.port.postMessage({from,to})
  }

  setProfile(profile: SingerProfile) {
    this.profile = profile
    this.filter = new PitchSmoother(profile)
    this.processor?.port.postMessage(profile.workletBufferSize)
  }

  calibrate() {
    if (!this.context || this.disposed || this.calibration) return
    this.lastBeat = 0
    this.filter = new PitchSmoother(this.profile)
    this.calibration = new LatencyCalibrator(this.context)
  }

  private fail(message: string) {
    if (this.disposed) return
    this.stop()
    this.callbacks.onError(message)
  }

  stop() {
    if (this.disposed) return
    this.disposed = true
    document.removeEventListener('visibilitychange', this.resume)
    window.removeEventListener('pageshow', this.resume)
    this.stream?.getTracks().forEach(track => {
      track.onended = null
      track.onunmute = null
      track.stop()
    })
    this.source?.disconnect()
    if (this.processor) {
      this.processor.port.close()
      this.processor.disconnect()
    }
    if (this.context) {
      this.context.onstatechange = null
      if (this.context.state !== 'closed') void this.context.close().catch(() => {})
    }
  }
}
