import { ClapDetector, PitchAnalysis, type BufferSize, type ProcessorConfig, type ProcessorEvent } from './pitchAnalysis'

// AudioWorkletGlobalScope has its own audio clock and no DOM.
declare const currentTime: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof PitchProcessor): void

class PitchProcessor extends AudioWorkletProcessor {
  private analysis: PitchAnalysis
  private readonly claps = new ClapDetector()

  constructor({ processorOptions }: { processorOptions: ProcessorConfig }) {
    super()
    const { sampleRate, size } = processorOptions
    this.analysis = new PitchAnalysis(sampleRate, size)
    this.port.onmessage = ({ data }: MessageEvent<BufferSize>) => {
      this.analysis = new PitchAnalysis(sampleRate, data)
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    // An interrupted device can supply zero channels. Keep advancing with silence.
    const block = inputs[0]?.[0] ?? outputs[0]?.[0]
    if (!block) return true
    if (this.claps.detect(block, currentTime)) {
      this.port.postMessage({ type: 'clap', audioTime: currentTime } satisfies ProcessorEvent)
    }
    const reading = this.analysis.process(block, currentTime)
    if (reading) this.port.postMessage({ type: 'pitch', reading, level:this.analysis.level } satisfies ProcessorEvent)
    // The output remains silent. No microphone signal is routed to the speakers.
    return true
  }
}

registerProcessor('choir-pitch', PitchProcessor)
