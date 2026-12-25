import { Scheduler } from 'smplr'
import {
  AUDIO_PROFILES,
  encodePcm16Wav,
  type AudioExportPlan,
  type AudioExportQuality,
} from '../core/audioExportPlan'
import { audibleGain } from '../core/loopController'
import type { MixerChannelState, VoiceTrack } from '../core/types'
import { ChoirMixer } from './multiTrackMixer'

export function createOfflineContext(totalSeconds: number, quality: AudioExportQuality): OfflineAudioContext {
  const profile = AUDIO_PROFILES[quality]
  const primaryLength = Math.max(1, Math.ceil(totalSeconds * profile.sampleRate))
  try {
    return new OfflineAudioContext(profile.channels, primaryLength, profile.sampleRate)
  } catch {
    if (quality === 'compact') {
      // Fallback when a browser rejects 22.05 kHz OfflineAudioContext.
      const fallbackRate = 44100
      return new OfflineAudioContext(1, Math.max(1, Math.ceil(totalSeconds * fallbackRate)), fallbackRate)
    }
    throw Error('Audio-Export wird von diesem Browser nicht unterstützt.')
  }
}

export async function renderPracticeWav(
  plan: AudioExportPlan,
  mix: MixerChannelState[],
  bpm: number,
  quality: AudioExportQuality,
  filename: string,
  signal?: { cancelled: boolean },
): Promise<File> {
  if (!plan.playable) {
    throw Error(plan.message ?? 'Audio kann nicht erstellt werden.')
  }
  const activePairs: { track: VoiceTrack, state: MixerChannelState }[] = []
  plan.phrase.tracks.forEach((track, i) => {
    const state = mix[i]!
    if (audibleGain(state, mix) > 0 && track.notes.some(n => n.midi !== null)) {
      activePairs.push({ track, state })
    }
  })
  if (!activePairs.length) {
    throw Error('Alle Stimmen sind im Mixer stummgeschaltet. Aktiviere mindestens eine Stimme.')
  }

  const offline = createOfflineContext(plan.totalSeconds, quality)
  const scheduler = Scheduler(offline, { lookaheadMs: Infinity })
  const tracks = activePairs.map(p => p.track)
  const effectiveMix = activePairs.map(p => ({ ...p.state, volume: audibleGain(p.state, mix), solo: false, muted: false }))
  const mixer = new ChoirMixer(offline, tracks, plan.phrase.active, effectiveMix, scheduler)

  try {
    await mixer.ready
    if (signal?.cancelled) throw new DOMException('Abgebrochen', 'AbortError')
    mixer.scheduleAll(0.05, bpm)
    const rendered = await offline.startRendering()
    if (signal?.cancelled) throw new DOMException('Abgebrochen', 'AbortError')
    const channels: Float32Array[] = []
    for (let c = 0; c < rendered.numberOfChannels; c++) {
      channels.push(rendered.getChannelData(c))
    }
    const wav = encodePcm16Wav(channels, rendered.sampleRate)
    return new File([wav], filename, { type: 'audio/wav' })
  } finally {
    mixer.dispose()
  }
}
