import type { Ensemble } from './musicXmlParser'
import { audibleGain } from './loopController'
import { planPerformance } from './performance'
import type { MixerChannelState } from './types'

export type AudioExportQuality = 'compact' | 'high'

export const AUDIO_EXPORT_TAIL_SECONDS = 1.8
export const AUDIO_EXPORT_MAX_SECONDS = 600 // 10 min memory guard for mobile browsers

export const AUDIO_PROFILES: Record<AudioExportQuality, { sampleRate: number, channels: 1 | 2 }> = {
  compact: { sampleRate: 22050, channels: 1 },
  high: { sampleRate: 44100, channels: 2 },
}

export interface AudioExportPlan {
  phrase: Ensemble
  beats: number
  musicSeconds: number
  totalSeconds: number
  tooLong: boolean
  playable: boolean
  reason?: 'empty' | 'muted' | 'too_long'
  message?: string
}

export function planAudioExport(
  score: Ensemble,
  mix: MixerChannelState[],
  bpm: number,
  range?: { from: number, to: number },
): AudioExportPlan {
  const from = range ? Math.max(1, Math.min(score.bars.length, range.from)) : 1
  const to = range ? Math.max(from, Math.min(score.bars.length, range.to)) : score.bars.length
  const phrase = planPerformance(score, true, from, to)

  const hasAnyNotes = phrase.tracks.some(t => t.notes.some(n => n.midi !== null))
  const hasAudibleNotes = phrase.tracks.some((t, i) => {
    const channel = mix[i]
    const gain = channel ? audibleGain(channel, mix) : 1
    return gain > 0 && t.notes.some(n => n.midi !== null)
  })

  const lastBar = phrase.bars.at(-1)
  const barEnd = lastBar ? lastBar.start + lastBar.beats : 0
  const noteEnd = phrase.tracks.reduce(
    (max, t) => Math.max(max, ...t.notes.map(n => n.beatStart + n.durationBeats)),
    0,
  )
  const beats = Math.max(barEnd, noteEnd)
  const musicSeconds = bpm > 0 ? beats * 60 / bpm : 0
  const totalSeconds = musicSeconds > 0 ? musicSeconds + AUDIO_EXPORT_TAIL_SECONDS : 0
  const tooLong = totalSeconds > AUDIO_EXPORT_MAX_SECONDS

  if (!hasAnyNotes || beats <= 0) {
    return {
      phrase,
      beats,
      musicSeconds,
      totalSeconds,
      tooLong: false,
      playable: false,
      reason: 'empty',
      message: 'Der gewählte Abschnitt enthält keine klingenden Noten.',
    }
  }
  if (!hasAudibleNotes) {
    return {
      phrase,
      beats,
      musicSeconds,
      totalSeconds,
      tooLong: false,
      playable: false,
      reason: 'muted',
      message: 'Alle Stimmen sind im Mixer stummgeschaltet. Aktiviere mindestens eine Stimme.',
    }
  }
  if (tooLong) {
    return {
      phrase,
      beats,
      musicSeconds,
      totalSeconds,
      tooLong: true,
      playable: false,
      reason: 'too_long',
      message: 'Dieser Abschnitt ist länger als 10 Minuten. Nutze einen Phrasen-Loop im Mixer, um einen kürzeren Abschnitt zu exportieren.',
    }
  }
  return { phrase, beats, musicSeconds, totalSeconds, tooLong: false, playable: true }
}

export function estimateWavBytes(totalSeconds: number, quality: AudioExportQuality): number {
  if (!(totalSeconds > 0)) return 44
  const { sampleRate, channels } = AUDIO_PROFILES[quality]
  return 44 + Math.ceil(totalSeconds * sampleRate) * channels * 2
}

export function formatAudioDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return mins + ':' + String(secs).padStart(2, '0') + ' Min.'
}

export function formatAudioSize(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB'
}

export function audioExportFilename(options: {
  title: string
  voiceLabel?: string
  bpm: number
  transpose: number
  range?: { from: number, to: number }
}): string {
  const clean = (value: string) => value
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.(wav|mp3|musicxml|mxl|xml)$/i, '')
    .replace(/^[. ]+|[. ]+$/g, '')
  const stem = Array.from(clean(options.title)).slice(0, 60).join('') || 'Partitur'
  const parts = [stem]
  if (options.voiceLabel) {
    const voice = clean(options.voiceLabel)
    if (voice) parts.push(voice)
  }
  parts.push(Math.round(options.bpm) + ' BPM')
  if (options.transpose) {
    parts.push((options.transpose > 0 ? '+' : '') + options.transpose + ' HT')
  }
  if (options.range) {
    parts.push('Takt ' + options.range.from + '-' + options.range.to)
  }
  return parts.join(' - ') + '.wav'
}

// Lossless peak-limiting 16-bit PCM WAV encoder. Never boosts quiet signals (gain <= 1).
export function encodePcm16Wav(
  channels: readonly Float32Array[],
  sampleRate: number,
  peakCeiling = 0.95,
): Uint8Array<ArrayBuffer> {
  const channelCount = channels.length
  if (channelCount < 1) throw Error('Keine Audiokanäle vorhanden.')
  const frameCount = channels[0]!.length
  let peak = 0
  for (let c = 0; c < channelCount; c++) {
    const data = channels[c]!
    for (let i = 0; i < frameCount; i++) {
      const sample = data[i]!
      if (!Number.isFinite(sample)) continue
      const abs = Math.abs(sample)
      if (abs > peak) peak = abs
    }
  }
  const gain = peak > peakCeiling ? peakCeiling / peak : 1
  const dataBytes = frameCount * channelCount * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true)  // PCM format
  view.setUint16(22, channelCount, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channelCount * 2, true) // byteRate
  view.setUint16(32, channelCount * 2, true)              // blockAlign
  view.setUint16(34, 16, true)                            // bitsPerSample
  writeAscii(36, 'data')
  view.setUint32(40, dataBytes, true)

  let offset = 44
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < channelCount; c++) {
      const raw = channels[c]![i]!
      const scaled = Number.isFinite(raw) ? raw * gain : 0
      const clamped = Math.max(-1, Math.min(1, scaled))
      const pcm = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
      view.setInt16(offset, pcm, true)
      offset += 2
    }
  }
  return new Uint8Array(buffer)
}
