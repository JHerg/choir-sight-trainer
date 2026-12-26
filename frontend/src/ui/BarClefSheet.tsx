import { useMemo, useState } from 'react'
import { readClefAtMeasure, setClefFromMeasure } from '../core/scoreSignature'
import type { ClefType } from '../core/types'
import { Signature } from './FocusBar'

interface Props {
  xml: string
  track: string
  trackLabel?: string
  measure: number
  fifths: number
  choir: boolean
  onApply: (nextXml: string) => void
  onCancel: () => void
}

const clefs: readonly { value: ClefType, label: string, sub: string }[] = [
  { value: 'treble', label: 'Violinschlüssel', sub: 'hoch' },
  { value: 'treble_8vb', label: 'Violinschlüssel 8↓', sub: 'klingt 1 Oktave tiefer' },
  { value: 'bass', label: 'Bassschlüssel', sub: 'tief' },
]

export function BarClefSheet({ xml, track, trackLabel, measure, fifths, choir, onApply, onCancel }: Props) {
  const info = useMemo(() => readClefAtMeasure(xml, track, measure), [xml, track, measure])
  const [clef, setClef] = useState<ClefType>(info.clef)
  const [error, setError] = useState('')
  const changed = clef !== info.clef
  const heading = choir && trackLabel ? `Schlüssel ab Takt ${measure} · ${trackLabel}` : `Schlüssel ab Takt ${measure}`

  function submit() {
    if (!changed) return
    try {
      const nextXml = setClefFromMeasure(xml, track, measure, clef)
      onApply(nextXml)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Schlüssel konnte nicht geändert werden.')
    }
  }

  return (
    <form className="signature-form" onSubmit={event => { event.preventDefault(); submit() }}>
      <svg className="key-preview signature-preview" aria-hidden="true" viewBox="0 20 196 126">
        {[52, 64, 76, 88, 100].map(y => <path key={y} d={'M0 ' + y + 'h196'} stroke="currentColor" opacity=".55" />)}
        <Signature clef={clef} fifths={fifths} />
      </svg>

      <div className="signature-group">
        <span className="signature-label" id="bar-clef-label">{heading}</span>
        <div className="signature-clefs" role="group" aria-labelledby="bar-clef-label">
          {clefs.map(item => (
            <button
              key={item.value}
              type="button"
              aria-pressed={item.value === clef}
              onClick={() => { setClef(item.value); setError('') }}
            >
              <span>{item.label}</span>
              <small>{item.sub}</small>
            </button>
          ))}
        </div>
      </div>

      <p className="signature-hint">
        Klingende Töne bleiben unverändert.{info.hasLaterClefChange ? ` Gilt ab Takt ${measure} bis zum nächsten Schlüsselwechsel.` : ''}
      </p>

      {error && <p role="alert" className="signature-error">{error}</p>}

      <div className="signature-actions">
        <button type="button" onClick={onCancel}>Abbrechen</button>
        <button type="submit" className="primary" disabled={!changed}>Übernehmen</button>
      </div>
    </form>
  )
}
