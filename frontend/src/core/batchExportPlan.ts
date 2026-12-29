import {
  estimateWavBytes,
  planAudioExport,
  type AudioExportQuality,
} from './audioExportPlan'
import { mixPreset } from './loopController'
import { readEnsemble, type ChoirTrack, type Ensemble } from './musicXmlParser'
import { setScoreReadOnly } from './scoreAccess'
import { makeUniqueZipFilename, sanitizeZipSegment } from './zipExport'

// Pure batch export planner for choir practice ZIP archives.
// Reuses only real Chorraum formats: MusicXML (.musicxml) and Practice Audio (.wav).

export interface BatchExportPieceInput {
  id: string
  title: string
  xml: string
  readOnly?: boolean
  transposeSemitones?: number
  verses?: number[] | null
}

export interface BatchExportOptions {
  includeWav: boolean
  includeMusicXml: boolean
  wavQuality: AudioExportQuality
  /**
   * Selected voice filter keys:
   * - 'all': full ensemble / all voices together
   * - 'soprano' | 'alto' | 'tenor' | 'bass' | 'custom' | 'piano' or track.label
   */
  selectedVoices: readonly string[]
  applyTranspose: boolean
  bpm: number
}

export interface BatchExportJob {
  id: string
  kind: 'wav' | 'musicxml'
  pieceId: string
  pieceTitle: string
  filename: string
  voiceLabel: string
  trackId?: string
  transpose: number
  verses: number[] | null
  wavQuality: AudioExportQuality
  bpm: number
  estimatedBytes: number
  estimatedSeconds: number
  xml: string
  readOnly?: boolean
}

export interface BatchExportVoiceOption {
  key: string
  label: string
}

export interface BatchExportPlan {
  jobs: BatchExportJob[]
  availableVoices: BatchExportVoiceOption[]
  hasAnyTranspose: boolean
  wavJobCount: number
  musicXmlJobCount: number
  estimatedBytes: number
  estimatedAudioSeconds: number
}

const VOICE_ORDER = ['soprano', 'alto', 'tenor', 'bass', 'piano', 'custom'] as const

function voiceKey(track: ChoirTrack): string {
  if (track.role !== 'custom') return track.role
  return 'label:' + track.label.trim().toLowerCase()
}

export function collectAvailableVoices(pieces: readonly BatchExportPieceInput[]): BatchExportVoiceOption[] {
  const map = new Map<string, { label: string; rank: number }>()
  for (const piece of pieces) {
    try {
      const score = readEnsemble(piece.xml, { all: true, showLyrics: false })
      for (const track of score.tracks) {
        if (!track.notes.some(n => n.midi !== null)) continue
        const key = voiceKey(track)
        if (!map.has(key)) {
          const rank = VOICE_ORDER.indexOf(track.role)
          map.set(key, { label: track.label, rank: rank < 0 ? 99 : rank })
        }
      }
    } catch {
      // Skip malformed pieces during option discovery; individual job execution reports issues cleanly.
    }
  }
  const sorted = [...map.entries()]
    .sort((a, b) => a[1].rank - b[1].rank || a[1].label.localeCompare(b[1].label, 'de'))
    .map(([key, info]) => ({ key, label: info.label }))
  return [{ key: 'all', label: 'Alle Stimmen' }, ...sorted]
}

function buildStem(
  indexPrefix: string,
  title: string,
  voiceSuffix: string,
  transpose: number,
): string {
  const parts = [indexPrefix, sanitizeZipSegment(title, 'Lied', 42), sanitizeZipSegment(voiceSuffix, 'Alle', 18)]
  if (transpose !== 0) {
    parts.push((transpose > 0 ? 'plus' : 'minus') + Math.abs(transpose) + 'HT')
  }
  return parts.filter(Boolean).join('_')
}

export function planBatchExport(
  pieces: readonly BatchExportPieceInput[],
  options: BatchExportOptions,
): BatchExportPlan {
  const availableVoices = collectAvailableVoices(pieces)
  const hasAnyTranspose = pieces.some(p => !!p.transposeSemitones)
  const chosen = new Set(options.selectedVoices)
  const usedNames = new Set<string>()
  const jobs: BatchExportJob[] = []
  let estimatedBytes = 0
  let estimatedAudioSeconds = 0
  let wavJobCount = 0
  let musicXmlJobCount = 0
  const multiPiece = pieces.length > 1

  pieces.forEach((piece, idx) => {
    const prefix = multiPiece ? String(idx + 1).padStart(2, '0') : ''
    const transpose = options.applyTranspose ? (piece.transposeSemitones ?? 0) : 0
    const verses = piece.verses ?? null

    let score: Ensemble
    try {
      score = readEnsemble(piece.xml, { all: true, transpose, verses, showLyrics: true })
    } catch {
      return
    }

    const soundingTracks = score.tracks.filter(t => t.notes.some(n => n.midi !== null))
    if (!soundingTracks.length) return

    const targets: Array<{ trackId?: string; voiceLabel: string; suffix: string }> = []
    if (chosen.has('all')) {
      targets.push({ voiceLabel: 'Alle Stimmen', suffix: soundingTracks.length > 1 ? 'Alle' : soundingTracks[0]!.label })
    }
    for (const track of soundingTracks) {
      if (soundingTracks.length === 1 && chosen.has('all')) continue
      if (chosen.has(voiceKey(track))) {
        targets.push({ trackId: track.id, voiceLabel: track.label, suffix: track.label })
      }
    }

    for (const target of targets) {
      if (options.includeWav) {
        const focusId = target.trackId ?? score.active
        const mix = target.trackId
          ? mixPreset(score.tracks, focusId, 'focus')
          : score.tracks.map(t => ({ trackId: t.id, volume: 0.85, muted: false, solo: false, pan: 0, instrument: 'piano' as const }))
        const plan = planAudioExport(score, mix, options.bpm)
        if (plan.playable) {
          const bytes = estimateWavBytes(plan.totalSeconds, options.wavQuality)
          const stem = buildStem(prefix, piece.title, target.suffix, transpose)
          const filename = makeUniqueZipFilename(stem, '.wav', usedNames)
          jobs.push({
            id: `${piece.id}:wav:${target.trackId ?? 'all'}:${jobs.length}`,
            kind: 'wav',
            pieceId: piece.id,
            pieceTitle: piece.title,
            filename,
            voiceLabel: target.voiceLabel,
            trackId: target.trackId,
            transpose,
            verses,
            wavQuality: options.wavQuality,
            bpm: options.bpm,
            estimatedBytes: bytes,
            estimatedSeconds: plan.totalSeconds,
            xml: piece.xml,
            readOnly: piece.readOnly,
          })
          estimatedBytes += bytes
          estimatedAudioSeconds += plan.totalSeconds
          wavJobCount++
        }
      }

      if (options.includeMusicXml) {
        const stem = buildStem(prefix, piece.title, target.suffix, transpose)
        const filename = makeUniqueZipFilename(stem, '.musicxml', usedNames)
        const xmlApprox = Math.max(512, piece.xml.length)
        jobs.push({
          id: `${piece.id}:xml:${target.trackId ?? 'all'}:${jobs.length}`,
          kind: 'musicxml',
          pieceId: piece.id,
          pieceTitle: piece.title,
          filename,
          voiceLabel: target.voiceLabel,
          trackId: target.trackId,
          transpose,
          verses,
          wavQuality: options.wavQuality,
          bpm: options.bpm,
          estimatedBytes: xmlApprox,
          estimatedSeconds: 0,
          xml: piece.xml,
          readOnly: piece.readOnly,
        })
        estimatedBytes += xmlApprox
        musicXmlJobCount++
      }
    }
  })

  return {
    jobs,
    availableVoices,
    hasAnyTranspose,
    wavJobCount,
    musicXmlJobCount,
    estimatedBytes,
    estimatedAudioSeconds,
  }
}

/**
 * Produces the MusicXML string for a single batch job (non-destructive copy with optional
 * transposition, single-voice isolation, and verse filter).
 */
export function buildBatchMusicXml(job: BatchExportJob): string {
  const all = !job.trackId
  // When exporting the unchanged full score without transposition/verses, keep original XML intact.
  if (all && job.transpose === 0 && !job.verses?.length) {
    return job.readOnly ? setScoreReadOnly(job.xml, true) : job.xml
  }
  const rendered = readEnsemble(job.xml, {
    all,
    active: job.trackId,
    transpose: job.transpose,
    verses: job.verses,
    showLyrics: true,
    octave: 'strict',
  })
  return job.readOnly ? setScoreReadOnly(rendered.xml, true) : rendered.xml
}
