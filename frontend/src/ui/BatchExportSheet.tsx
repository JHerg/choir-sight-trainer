import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, Download, X } from 'lucide-react'
import { runBatchZipExport, type BatchExportProgress, type BatchExportSkipped } from '../audio/batchExporter'
import {
  formatAudioDuration,
  formatAudioSize,
  type AudioExportQuality,
} from '../core/audioExportPlan'
import {
  collectAvailableVoices,
  planBatchExport,
  type BatchExportPieceInput,
} from '../core/batchExportPlan'
import { BottomSheet } from './BottomSheet'
import { download, tryShareOrDownload } from './libraryFiles'

interface BatchExportSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  archiveTitle: string
  pieces: readonly BatchExportPieceInput[]
  defaultBpm?: number
  onBeforeExport?: () => void
}

export function BatchExportSheet({
  open,
  onOpenChange,
  archiveTitle,
  pieces,
  defaultBpm = 80,
  onBeforeExport,
}: BatchExportSheetProps) {
  const availableVoices = useMemo(() => collectAvailableVoices(pieces), [pieces])
  const [includeWav, setIncludeWav] = useState(true)
  const [includeMusicXml, setIncludeMusicXml] = useState(true)
  const [wavQuality, setWavQuality] = useState<AudioExportQuality>('compact')
  const [selectedVoices, setSelectedVoices] = useState<string[]>(['all'])
  const [applyTranspose, setApplyTranspose] = useState(true)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<BatchExportProgress>()
  const [readyFile, setReadyFile] = useState<File>()
  const [status, setStatus] = useState('')
  const [skipped, setSkipped] = useState<BatchExportSkipped[]>([])
  const signalRef = useRef<{ cancelled: boolean }>({ cancelled: false })

  useEffect(() => {
    if (!open) {
      signalRef.current.cancelled = true
      setRunning(false)
      setProgress(undefined)
      setReadyFile(undefined)
      setStatus('')
      setSkipped([])
    } else {
      // Pre-select all individual voices + Alle Stimmen sensibly (default: individual voices if multi-voice, else Alle).
      const individual = availableVoices.filter(v => v.key !== 'all').map(v => v.key)
      setSelectedVoices(individual.length >= 2 ? ['all', ...individual] : ['all'])
      setApplyTranspose(true)
    }
  }, [open, availableVoices])

  useEffect(() => {
    return () => { signalRef.current.cancelled = true }
  }, [])

  const plan = useMemo(
    () => planBatchExport(pieces, {
      includeWav,
      includeMusicXml,
      wavQuality,
      selectedVoices,
      applyTranspose,
      bpm: defaultBpm,
    }),
    [pieces, includeWav, includeMusicXml, wavQuality, selectedVoices, applyTranspose, defaultBpm],
  )

  function toggleVoice(key: string) {
    setSelectedVoices(prev => {
      if (prev.includes(key)) {
        const next = prev.filter(k => k !== key)
        return next.length ? next : prev
      }
      return [...prev, key]
    })
    setReadyFile(undefined)
    setStatus('')
    setSkipped([])
  }

  function handleCancelRun() {
    signalRef.current.cancelled = true
    setRunning(false)
    setProgress(undefined)
    setStatus('Erstellung abgebrochen.')
  }

  async function handleStart() {
    if (running || !plan.jobs.length) return
    onBeforeExport?.()
    const signal = { cancelled: false }
    signalRef.current = signal
    setRunning(true)
    setReadyFile(undefined)
    setStatus('')
    setSkipped([])
    setProgress({ completed: 0, total: plan.jobs.length, currentLabel: 'Wird vorbereitet …' })

    try {
      const result = await runBatchZipExport(archiveTitle, plan.jobs, {
        signal,
        onProgress: next => setProgress(next),
      })
      if (result.cancelled) {
        setStatus('Erstellung abgebrochen.')
        return
      }
      setSkipped(result.skipped)
      if (!result.file) {
        setStatus('Es konnte keine Datei erzeugt werden.')
        return
      }
      setReadyFile(result.file)
      const delivery = await tryShareOrDownload(result.file)
      if (delivery === 'needs-gesture') {
        setStatus(`Paket mit ${result.producedCount} Dateien bereit – tippe zum Speichern oder Teilen.`)
      } else if (delivery === 'cancelled') {
        setStatus(`Paket mit ${result.producedCount} Dateien bereit.`)
      } else {
        setStatus(
          `Paket mit ${result.producedCount} ${result.producedCount === 1 ? 'Datei' : 'Dateien'} ` +
          (delivery === 'shared' ? 'geteilt.' : 'gespeichert.'),
        )
      }
    } catch {
      setStatus('Das Übe-Paket konnte nicht erstellt werden.')
    } finally {
      setRunning(false)
      setProgress(undefined)
    }
  }

  async function handleDeliverReady() {
    if (!readyFile) return
    const res = await tryShareOrDownload(readyFile)
    if (res === 'needs-gesture') {
      download(readyFile)
      setStatus('Paket gespeichert.')
    } else if (res === 'shared') {
      setStatus('Paket geteilt.')
    } else if (res === 'downloaded') {
      setStatus('Paket gespeichert.')
    }
  }

  const fileCount = plan.jobs.length
  const pct = progress && progress.total > 0
    ? Math.round((progress.completed / progress.total) * 100)
    : 0

  return (
    <BottomSheet
      title="Übe-Dateien als Paket (ZIP)"
      open={open}
      onOpenChange={next => { if (!next) { signalRef.current.cancelled = true; onOpenChange(false) } }}
    >
      <div className="conductor-sheet batch-export-sheet">
        <p className="conductor-note">
          Packt ausgewählte Stimmen und Formate in eine gemeinsame ZIP-Datei für deine Chorgruppe. Alles wird direkt auf deinem Gerät erzeugt.
        </p>

        <div className="conductor-box">
          <span className="conductor-box-title">Formate</span>
          <div className="batch-format-row" role="group" aria-label="Exportformate wählen">
            <button
              type="button"
              className="batch-chip"
              aria-pressed={includeWav}
              disabled={running}
              onClick={() => { setIncludeWav(v => !v); setReadyFile(undefined) }}
            >
              {includeWav && <Check size={15} aria-hidden="true" />}
              <span>Übe-Audio (WAV)</span>
            </button>
            <button
              type="button"
              className="batch-chip"
              aria-pressed={includeMusicXml}
              disabled={running}
              onClick={() => { setIncludeMusicXml(v => !v); setReadyFile(undefined) }}
            >
              {includeMusicXml && <Check size={15} aria-hidden="true" />}
              <span>Noten (MusicXML)</span>
            </button>
          </div>
          {includeWav && (
            <div className="conductor-box-head batch-quality-row">
              <span className="conductor-box-title">Audio-Größe</span>
              <div className="verse-pills" role="group" aria-label="Audio-Qualität">
                <button
                  type="button"
                  aria-pressed={wavQuality === 'compact'}
                  disabled={running}
                  onClick={() => setWavQuality('compact')}
                >
                  Kompakt
                </button>
                <button
                  type="button"
                  aria-pressed={wavQuality === 'high'}
                  disabled={running}
                  onClick={() => setWavQuality('high')}
                >
                  Hoch
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="conductor-box">
          <span className="conductor-box-title">Stimmen</span>
          <div className="batch-voice-chips" role="group" aria-label="Stimmen für Paket wählen">
            {availableVoices.map(v => (
              <button
                key={v.key}
                type="button"
                className="batch-chip"
                aria-pressed={selectedVoices.includes(v.key)}
                disabled={running}
                onClick={() => toggleVoice(v.key)}
              >
                {selectedVoices.includes(v.key) && <Check size={15} aria-hidden="true" />}
                <span>{v.label}</span>
              </button>
            ))}
          </div>
        </div>

        {plan.hasAnyTranspose && (
          <button
            type="button"
            className="stand-unroll-row batch-switch-row"
            role="switch"
            aria-checked={applyTranspose}
            disabled={running}
            onClick={() => { setApplyTranspose(v => !v); setReadyFile(undefined) }}
          >
            <span>Mappen-Transposition einrechnen</span>
            <span className="switch" />
          </button>
        )}

        <div className="batch-summary" role="status">
          {fileCount === 0 ? (
            <span>Wähle mindestens ein Format und eine Stimme aus.</span>
          ) : (
            <span>
              <strong>{fileCount} {fileCount === 1 ? 'Datei' : 'Dateien'}</strong>
              {' · '}ca. {formatAudioSize(plan.estimatedBytes)}
              {plan.estimatedAudioSeconds > 0 && ` · ${formatAudioDuration(plan.estimatedAudioSeconds)} Audio`}
            </span>
          )}
          {plan.estimatedBytes > 40 * 1024 * 1024 && (
            <small>Großes Paket – für Messenger empfiehlt sich „Kompakt“ oder eine Auswahl einzelner Stimmen.</small>
          )}
        </div>

        {running && progress && (
          <div className="batch-progress" role="status" aria-live="polite">
            <div className="batch-progress-text">
              <span>Erzeuge {Math.min(progress.completed + 1, progress.total)} von {progress.total} …</span>
              <small>{progress.currentLabel}</small>
            </div>
            <div className="batch-progress-track" aria-hidden="true">
              <div className="batch-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {status && <p className="batch-status" role="status">{status}</p>}

        {skipped.length > 0 && (
          <div className="batch-skipped" role="alert">
            <strong>{skipped.length} {skipped.length === 1 ? 'Datei übersprungen' : 'Dateien übersprungen'}:</strong>
            <ul>
              {skipped.map((item, idx) => (
                <li key={`${item.filename}-${idx}`}>
                  {item.pieceTitle}: {item.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="batch-actions">
          {running ? (
            <button type="button" className="version-cancel" onClick={handleCancelRun}>
              <X size={17} aria-hidden="true" />
              <span>Abbrechen</span>
            </button>
          ) : (
            <>
              {readyFile && (
                <button type="button" className="conductor-apply-btn" onClick={() => void handleDeliverReady()}>
                  <Download size={17} aria-hidden="true" />
                  <span>Paket speichern / teilen</span>
                </button>
              )}
              <button
                type="button"
                className="primary batch-start-btn"
                disabled={fileCount === 0}
                onClick={() => void handleStart()}
              >
                <Archive size={18} aria-hidden="true" />
                <span>Paket erstellen</span>
              </button>
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  )
}
