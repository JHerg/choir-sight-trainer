import { useMemo, useState } from 'react'
import { copyBarRange, inspectBarRangeContent, pasteBarRange } from '../core/choirEditor'

export interface BarRangeApplyResult {
  xml: string
  from: number
  to: number
  count: number
  targetMeasure: number
  mode: 'overwrite' | 'insert_after'
  withoutLyrics: boolean
}

interface Props {
  xml: string
  track: string
  trackLabel?: string
  choir: boolean
  measure: number
  barCount: number
  onApply: (result: BarRangeApplyResult) => void
  onCancel: () => void
}

function parseIntField(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) return Number.NaN
  return Number(raw.trim())
}

export function BarRangeSheet({ xml, track, trackLabel, choir, measure, barCount, onApply, onCancel }: Props) {
  const [fromRaw, setFromRaw] = useState(String(measure))
  const [toRaw, setToRaw] = useState(String(measure))
  const [targetRaw, setTargetRaw] = useState(String(measure))
  const [userMode, setUserMode] = useState<'overwrite' | 'insert_after' | null>(null)
  const [withoutLyrics, setWithoutLyrics] = useState(false)
  const [error, setError] = useState('')

  const from = parseIntField(fromRaw)
  const to = parseIntField(toRaw)
  const target = parseIntField(targetRaw)

  let validationError = ''
  if (!Number.isInteger(from) || from < 1 || from > barCount) {
    validationError = `Starttakt muss zwischen 1 und ${barCount} liegen.`
  } else if (!Number.isInteger(to) || to < 1 || to > barCount) {
    validationError = `Endtakt muss zwischen 1 und ${barCount} liegen.`
  } else if (from > to) {
    validationError = 'Starttakt darf nicht größer als Endtakt sein.'
  } else if (!Number.isInteger(target) || target < 1 || target > barCount) {
    validationError = `Zieltakt muss zwischen 1 und ${barCount} liegen.`
  }

  const count = validationError ? 0 : to - from + 1
  const targetContent = useMemo(() => {
    if (validationError || count <= 0) return { hasNotesOrLyrics: false, occupiedMeasures: [] as number[] }
    return inspectBarRangeContent(xml, track, target, Math.min(barCount, target + count - 1))
  }, [xml, track, target, count, barCount, validationError])

  const autoMode: 'overwrite' | 'insert_after' = targetContent.hasNotesOrLyrics ? 'insert_after' : 'overwrite'
  const mode: 'overwrite' | 'insert_after' = userMode ?? autoMode

  const endTarget = target + count - 1
  const extendsEnd = !validationError && mode === 'overwrite' && endTarget > barCount
  const totalAfter = validationError
    ? barCount
    : mode === 'insert_after'
      ? barCount + count
      : Math.max(barCount, endTarget)
  const targetRangeLabel = count === 1 ? `Takt ${target}` : `Takte ${target}–${endTarget}`
  const previewText = validationError
    ? ''
    : mode === 'insert_after'
      ? `Fügt ab Takt ${target + 1} neu ein (Gesamt: ${totalAfter} Takte)`
      : `Überschreibt ${targetRangeLabel}` + (extendsEnd ? ` (Gesamt: ${totalAfter} Takte)` : '')
  const overwriteWarning = !validationError && mode === 'overwrite' && targetContent.hasNotesOrLyrics

  function submit() {
    if (validationError) return
    setError('')
    try {
      const clip = copyBarRange(xml, { track, from, to, includeLyrics: !withoutLyrics })
      const nextXml = pasteBarRange(xml, { track, targetMeasure: target, mode, clip })
      onApply({ xml: nextXml, from, to, count, targetMeasure: target, mode, withoutLyrics })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Taktbereich konnte nicht eingefügt werden.')
    }
  }

  return (
    <form className="signature-form range-copy-form" onSubmit={event => { event.preventDefault(); submit() }}>
      {choir && trackLabel && (
        <p className="signature-hint">Kopiert die Stimme <strong>{trackLabel}</strong> (1 bis {barCount} Takte).</p>
      )}

      <div className="range-inputs-grid">
        <div className="signature-group">
          <label htmlFor="range-from">Von Takt</label>
          <input
            id="range-from"
            type="number"
            inputMode="numeric"
            min={1}
            max={barCount}
            value={fromRaw}
            onChange={e => { setFromRaw(e.target.value); setError('') }}
          />
        </div>
        <div className="signature-group">
          <label htmlFor="range-to">Bis Takt</label>
          <input
            id="range-to"
            type="number"
            inputMode="numeric"
            min={1}
            max={barCount}
            value={toRaw}
            onChange={e => { setToRaw(e.target.value); setError('') }}
          />
        </div>
      </div>

      <div className="signature-group">
        <span className="signature-label" id="range-mode-label">Einfügen</span>
        <div className="signature-clefs" role="group" aria-labelledby="range-mode-label">
          <button
            type="button"
            aria-pressed={mode === 'insert_after'}
            onClick={() => { setUserMode('insert_after'); setError('') }}
          >
            <span>Nach Takt {Number.isInteger(target) ? target : '…'} neu einfügen</span>
            <small>schiebt Folgetakte weiter</small>
          </button>
          <button
            type="button"
            aria-pressed={mode === 'overwrite'}
            onClick={() => { setUserMode('overwrite'); setError('') }}
          >
            <span>Ab Takt {Number.isInteger(target) ? target : '…'} überschreiben</span>
            <small>ersetzt bestehende Takte</small>
          </button>
        </div>
      </div>

      <div className="signature-group">
        <label htmlFor="range-target">{mode === 'insert_after' ? 'Einfügen nach Takt' : 'Überschreiben ab Takt'}</label>
        <input
          id="range-target"
          type="number"
          inputMode="numeric"
          min={1}
          max={barCount}
          value={targetRaw}
          onChange={e => { setTargetRaw(e.target.value); setError('') }}
        />
      </div>

      <button
        type="button"
        className="wake-row"
        role="switch"
        aria-checked={withoutLyrics}
        onClick={() => setWithoutLyrics(v => !v)}
      >
        <span>Ohne Liedtext kopieren</span>
        <span className="switch" />
      </button>

      {previewText && (
        <div className="range-preview-box" role="status">
          <strong>{previewText}</strong>
          {withoutLyrics ? ' · ohne Liedtext' : ''}
          {choir && (mode === 'insert_after' || extendsEnd) ? ' · andere Stimmen erhalten Ganztaktpausen.' : ''}
          {overwriteWarning && (
            <span className="range-preview-warn">
              Achtung: Mindestens ein Takt enthält bereits Noten oder Text.
            </span>
          )}
        </div>
      )}

      {(validationError || error) && (
        <p role="alert" className="signature-error">{validationError || error}</p>
      )}

      <div className="signature-actions">
        <button type="button" onClick={onCancel}>Abbrechen</button>
        <button type="submit" className="primary" disabled={!!validationError}>Einfügen</button>
      </div>
    </form>
  )
}
