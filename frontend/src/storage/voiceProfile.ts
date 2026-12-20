import { get, set } from 'idb-keyval'
import type { SingingVoice } from '../core/pitchSmoothing'

export interface VoiceSettings {
  voice: SingingVoice
  offset?: number
}

const key = 'choir-voice-v1'

export async function readVoice(): Promise<VoiceSettings | undefined> {
  const saved = await get<VoiceSettings>(key)
  if (!saved || !['soprano', 'alto', 'tenor', 'bass'].includes(saved.voice)) return
  if (saved.offset !== undefined && (!Number.isFinite(saved.offset) || saved.offset < 0 || saved.offset > 400)) return
  return saved
}

export function saveVoice(settings: VoiceSettings) {
  return set(key, settings)
}
