import type { PitchFrame, SingerProfile, VoiceRole } from './types'

export type SingingVoice = Extract<VoiceRole, 'bass' | 'tenor' | 'alto' | 'soprano'>
export type Reading = Omit<PitchFrame, 'midiFloat'>

const ranges = {
  bass: [70, 380],
  tenor: [115, 480],
  alto: [160, 740],
  soprano: [240, 1150],
} as const

export function singerProfile(voiceRole: SingingVoice, calibratedLatencyMs = 60): SingerProfile {
  const [minFreqHz, maxFreqHz] = ranges[voiceRole]
  return { voiceRole, minFreqHz, maxFreqHz, calibratedLatencyMs,
    workletBufferSize: voiceRole === 'bass' ? 4096 : 2048 }
}

export function noteName(midiFloat: number) {
  const midi = Math.round(midiFloat)
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'H']
  return names[midi % 12] + String(Math.floor(midi / 12) - 1)
}

export const minimumVolume = 0.003
export const pitchHopSeconds = .012

function medianSize(voice: VoiceRole) {
  return voice === 'bass' ? 5 : 3
}

// Pitch describes the centre of the analysis window and the median history.
// The independent level envelope and the calibrated device latency stay unchanged.
export function pitchDelaySeconds(profile: SingerProfile, sampleRate: number) {
  const hop = Math.round(sampleRate * pitchHopSeconds)
  return (profile.workletBufferSize/2 + Math.floor(medianSize(profile.voiceRole)/2)*hop)/sampleRate
}

export class PitchSmoother {
  private readonly profile: SingerProfile
  private readonly recent: number[] = []

  constructor(profile: SingerProfile) {
    this.profile = profile
  }

  push(reading: Reading): PitchFrame | null {
    const { frequencyHz: hz, clarity, rmsVolume } = reading
    const { minFreqHz, maxFreqHz, voiceRole } = this.profile
    if (!(hz >= minFreqHz && hz <= maxFreqHz && clarity >= 0.88 && clarity <= 1
      && Number.isFinite(rmsVolume) && rmsVolume >= minimumVolume)) {
      this.recent.length = 0
      return null
    }

    this.recent.push(hz)
    if (this.recent.length > medianSize(voiceRole)) this.recent.shift()
    if (this.recent.length < 3) return null
    const sorted = [...this.recent].sort((a, b) => a - b)
    const frequencyHz = sorted[Math.floor(sorted.length / 2)]!
    return { ...reading, frequencyHz, midiFloat: 69 + 12 * Math.log2(frequencyHz / 440) }
  }
}
