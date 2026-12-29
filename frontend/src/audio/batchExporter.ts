import { planAudioExport } from '../core/audioExportPlan'
import { buildBatchMusicXml, type BatchExportJob } from '../core/batchExportPlan'
import { mixPreset } from '../core/loopController'
import { readEnsemble } from '../core/musicXmlParser'
import { buildZipArchive, encodeUtf8, sanitizeZipArchiveName, type ZipEntry } from '../core/zipExport'
import { renderPracticeWav } from './audioExporter'

export interface BatchExportSkipped {
  filename: string
  pieceTitle: string
  reason: string
}

export interface BatchExportProgress {
  completed: number
  total: number
  currentLabel: string
}

export interface BatchExportResult {
  file?: File
  producedCount: number
  skipped: BatchExportSkipped[]
  cancelled: boolean
}

export type BatchJobRenderer = (
  job: BatchExportJob,
  signal: { cancelled: boolean },
) => Promise<Uint8Array>

function nextFrame(): Promise<void> {
  return new Promise(resolve => {
    window.setTimeout(resolve, 0)
  })
}

async function defaultRenderJob(
  job: BatchExportJob,
  signal: { cancelled: boolean },
): Promise<Uint8Array> {
  if (job.kind === 'musicxml') {
    const xml = buildBatchMusicXml(job)
    return encodeUtf8(xml)
  }

  const score = readEnsemble(job.xml, {
    all: true,
    active: job.trackId,
    transpose: job.transpose,
    verses: job.verses,
    showLyrics: true,
    octave: 'strict',
  })
  const mix = job.trackId
    ? mixPreset(score.tracks, job.trackId, 'focus')
    : score.tracks.map(t => ({
        trackId: t.id,
        volume: 0.85,
        muted: false,
        solo: false,
        pan: 0,
        instrument: 'piano' as const,
      }))
  const plan = planAudioExport(score, mix, job.bpm)
  const wavFile = await renderPracticeWav(plan, mix, job.bpm, job.wavQuality, job.filename, signal)
  const buf = await wavFile.arrayBuffer()
  return new Uint8Array(buf)
}

/**
 * Runs a batch export sequentially without blocking the UI thread.
 * Honors cancellation cleanly and reports per-file errors as skipped entries rather than failing silently.
 */
export async function runBatchZipExport(
  archiveBaseName: string,
  jobs: readonly BatchExportJob[],
  options: {
    signal: { cancelled: boolean }
    onProgress?: (progress: BatchExportProgress) => void
    renderJob?: BatchJobRenderer
  },
): Promise<BatchExportResult> {
  const entries: ZipEntry[] = []
  const skipped: BatchExportSkipped[] = []
  const render = options.renderJob ?? defaultRenderJob
  const total = jobs.length

  for (let i = 0; i < total; i++) {
    if (options.signal.cancelled) {
      return { producedCount: entries.length, skipped, cancelled: true }
    }
    const job = jobs[i]!
    options.onProgress?.({
      completed: i,
      total,
      currentLabel: `${job.pieceTitle} · ${job.voiceLabel}`,
    })
    await nextFrame()
    if (options.signal.cancelled) {
      return { producedCount: entries.length, skipped, cancelled: true }
    }

    try {
      const data = await render(job, options.signal)
      if (options.signal.cancelled) {
        return { producedCount: entries.length, skipped, cancelled: true }
      }
      entries.push({ name: job.filename, data })
    } catch (err) {
      if (options.signal.cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
        return { producedCount: entries.length, skipped, cancelled: true }
      }
      skipped.push({
        filename: job.filename,
        pieceTitle: job.pieceTitle,
        reason: err instanceof Error && err.message ? err.message : 'Datei konnte nicht erzeugt werden.',
      })
    }
  }

  options.onProgress?.({ completed: total, total, currentLabel: 'Paket wird zusammengestellt …' })
  if (!entries.length) {
    return { producedCount: 0, skipped, cancelled: false }
  }
  const zipBytes = buildZipArchive(entries)
  const file = new File([zipBytes], sanitizeZipArchiveName(archiveBaseName), { type: 'application/zip' })
  return { file, producedCount: entries.length, skipped, cancelled: false }
}
