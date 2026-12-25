import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import {
  audioExportFilename,
  estimateWavBytes,
  formatAudioDuration,
  formatAudioSize,
  planAudioExport,
  type AudioExportQuality,
} from '../core/audioExportPlan'
import type { Ensemble } from '../core/musicXmlParser'
import type { MixerChannelState } from '../core/types'
import { renderPracticeWav } from '../audio/audioExporter'
import { shareOrDownload, tryShareOrDownload } from './libraryFiles'

export interface AudioExportConfig {
  title: string
  score: Ensemble
  mix: MixerChannelState[]
  bpm: number
  transpose: number
  voiceLabel?: string
  mixSummary: string
  loop?: { from: number, to: number }
  preferLoop?: boolean
  stopPlayback?: () => void
}

interface Props {
  config: AudioExportConfig
  onCancel: () => void
}

export function AudioExportForm({ config, onCancel }: Props) {
  const [quality, setQuality] = useState<AudioExportQuality>('compact')
  const [scope, setScope] = useState<'whole' | 'loop'>(config.loop && config.preferLoop ? 'loop' : 'whole')
  const [rendering, setRendering] = useState(false)
  const [readyFile, setReadyFile] = useState<File>()
  const [downloadUrl, setDownloadUrl] = useState<string>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const tokenRef = useRef<{ cancelled: boolean }>({ cancelled: false })

  useEffect(() => {
    const token = tokenRef.current
    return () => { token.cancelled = true }
  }, [])

  useEffect(() => {
    if (!readyFile) {
      setDownloadUrl(undefined)
      return
    }
    const url = URL.createObjectURL(readyFile)
    setDownloadUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [readyFile])

  const activeRange = scope === 'loop' && config.loop ? config.loop : undefined
  const plan = useMemo(
    () => planAudioExport(config.score, config.mix, config.bpm, activeRange),
    [config.score, config.mix, config.bpm, activeRange],
  )
  const estimatedBytes = estimateWavBytes(plan.totalSeconds, quality)

  function clearReady() {
    tokenRef.current.cancelled = true
    setReadyFile(undefined)
    setStatus('')
    setError('')
  }

  async function createAudio() {
    if (rendering || !plan.playable) return
    config.stopPlayback?.()
    tokenRef.current.cancelled = true
    const token = { cancelled: false }
    tokenRef.current = token

    setRendering(true)
    setReadyFile(undefined)
    setError('')
    setStatus('Audio wird erstellt …')
    try {
      const filename = audioExportFilename({
        title: config.title,
        voiceLabel: config.voiceLabel,
        bpm: config.bpm,
        transpose: config.transpose,
        range: activeRange,
      })
      const file = await renderPracticeWav(plan, config.mix, config.bpm, quality, filename, token)
      if (token.cancelled) return
      setReadyFile(file)
      setRendering(false)
      setStatus('Audio bereit.')
      const outcome = await tryShareOrDownload(file)
      if (token.cancelled) return
      if (outcome === 'needs-gesture') {
        setStatus('Audio fertig. Tippe auf „Audio teilen / speichern“.')
      } else if (outcome === 'shared') {
        setStatus('Audio geteilt.')
      } else if (outcome === 'downloaded') {
        setStatus('Audio heruntergeladen.')
      } else {
        setStatus('Audio bereit.')
      }
    } catch (reason) {
      if (token.cancelled) return
      if (reason && typeof reason === 'object' && 'name' in reason && reason.name === 'AbortError') {
        setStatus('')
      } else {
        setStatus('')
        setError(reason instanceof Error ? reason.message : 'Audio konnte nicht erstellt werden.')
      }
    } finally {
      if (!token.cancelled) setRendering(false)
    }
  }

  async function shareReady() {
    if (!readyFile) return
    setError('')
    try {
      const outcome = await shareOrDownload(readyFile)
      if (outcome === 'shared') setStatus('Audio geteilt.')
      else if (outcome === 'downloaded') setStatus('Audio heruntergeladen.')
    } catch {
      setError('Die Audiodatei konnte nicht gespeichert werden.')
    }
  }

  return (
    <div className="audio-export">
      <dl className="audio-summary">
        <div><dt>Mischung</dt><dd>{config.mixSummary}</dd></div>
        <div><dt>Tempo</dt><dd>{config.bpm} BPM{config.transpose ? ' · ' + (config.transpose > 0 ? '+' : '') + config.transpose + ' HT' : ''}</dd></div>
        {plan.beats > 0 && (
          <div><dt>Dauer & Größe</dt><dd>ca. {formatAudioDuration(plan.totalSeconds)} · ca. {formatAudioSize(estimatedBytes)}</dd></div>
        )}
      </dl>

      {config.loop && (
        <div className="signature-group">
          <span className="signature-label" id="audio-scope-label">Bereich</span>
          <div className="wizard-options" role="group" aria-labelledby="audio-scope-label">
            <button type="button" disabled={rendering} aria-pressed={scope === 'whole'}
              onClick={() => { setScope('whole'); clearReady() }}>
              Ganzes Stück
            </button>
            <button type="button" disabled={rendering} aria-pressed={scope === 'loop'}
              onClick={() => { setScope('loop'); clearReady() }}>
              Abschnitt (Takt {config.loop.from}–{config.loop.to})
            </button>
          </div>
        </div>
      )}

      <div className="signature-group">
        <span className="signature-label" id="audio-quality-label">Qualität (WAV)</span>
        <div className="signature-clefs" role="group" aria-labelledby="audio-quality-label">
          <button type="button" disabled={rendering} aria-pressed={quality === 'compact'}
            onClick={() => { setQuality('compact'); clearReady() }}>
            <span>Kompakt</span>
            <small>Mono · ~2,5 MB/Min. · Messenger</small>
          </button>
          <button type="button" disabled={rendering} aria-pressed={quality === 'high'}
            onClick={() => { setQuality('high'); clearReady() }}>
            <span>Hoch</span>
            <small>Stereo · ~10 MB/Min. · Raumklang</small>
          </button>
        </div>
      </div>

      {!plan.playable && plan.message && <p role="alert" className="signature-error">{plan.message}</p>}
      {error && <p role="alert" className="signature-error">{error}</p>}
      {status && <p role="status" className="audio-status">{status}</p>}

      {readyFile ? (
        <div className="audio-ready-actions">
          <button type="button" className="primary" onClick={() => void shareReady()}>
            <Share2 size={18} />Audio teilen / speichern
          </button>
          {downloadUrl && (
            <a className="file-action audio-download-link" href={downloadUrl} download={readyFile.name}>
              <Download size={18} />Direkt herunterladen
            </a>
          )}
          <button type="button" className="export-back" onClick={onCancel}>Fertig</button>
        </div>
      ) : (
        <div className="signature-actions">
          <button type="button" onClick={() => { tokenRef.current.cancelled = true; onCancel() }}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!plan.playable || rendering}
            onClick={() => void createAudio()}>
            {rendering ? 'Wird erstellt …' : 'Audio erstellen'}
          </button>
        </div>
      )}
    </div>
  )
}
