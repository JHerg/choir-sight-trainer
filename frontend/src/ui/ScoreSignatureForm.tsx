import { useMemo, useState } from 'react'
import {
  KEY_ORDER,
  STANDARD_METERS,
  keyLabel,
  readScoreSignature,
  updateScoreSignature,
} from '../core/scoreSignature'
import type { ClefType } from '../core/types'
import { Signature } from './FocusBar'

interface Props {
  xml: string
  track: string
  trackLabel?: string
  choir: boolean
  onApply: (nextXml: string) => Promise<void> | void
  onCancel: () => void
}

const clefs: readonly { value: ClefType, label: string, sub?: string }[] = [
  { value: 'treble', label: 'Violinschlüssel' },
  { value: 'treble_8vb', label: 'Violinschlüssel 8↓', sub: 'Tenor · klingt 1 Oktave tiefer' },
  { value: 'bass', label: 'Bassschlüssel' },
]

export function ScoreSignatureForm({ xml, track, trackLabel, choir, onApply, onCancel }: Props) {
  const info = useMemo(() => readScoreSignature(xml, track), [xml, track])
  const [fifths, setFifths] = useState(info.fifths)
  const [meter, setMeter] = useState(info.meter)
  const [clef, setClef] = useState<ClefType>(info.clef)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const meters: string[] = (STANDARD_METERS as readonly string[]).includes(info.meter)
    ? [...STANDARD_METERS]
    : [...STANDARD_METERS, info.meter]

  const changed = fifths !== info.fifths || meter !== info.meter || clef !== info.clef
  const hasLaterChanges = info.hasLaterKeyChange || info.hasLaterMeterChange || info.hasLaterClefChange
  const clefHeading = choir && trackLabel ? 'Schlüssel · ' + trackLabel : 'Schlüssel'

  async function submit() {
    if (!changed || busy) return
    setBusy(true)
    setError('')
    try {
      const nextXml = updateScoreSignature(xml, {
        track,
        fifths: fifths !== info.fifths ? fifths : undefined,
        meter: meter !== info.meter ? meter : undefined,
        clef: clef !== info.clef ? clef : undefined,
      })
      await onApply(nextXml)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Änderung nicht möglich.')
      setBusy(false)
    }
  }

  return (
    <form className="signature-form" onSubmit={event => { event.preventDefault(); void submit() }}>
      <svg className="key-preview signature-preview" aria-hidden="true" viewBox="0 20 196 126">
        {[52, 64, 76, 88, 100].map(y => <path key={y} d={'M0 ' + y + 'h196'} stroke="currentColor" opacity=".55" />)}
        <Signature clef={clef} fifths={fifths} />
      </svg>

      <div className="signature-group">
        <label htmlFor="signature-key">Tonart</label>
        <select id="signature-key" aria-label="Tonart" disabled={busy} value={fifths}
          onChange={e => { setFifths(Number(e.target.value)); setError('') }}>
          {KEY_ORDER.map(n => <option key={n} value={n}>{keyLabel(n)}</option>)}
        </select>
        <p className="signature-hint">Klingende Töne bleiben gleich – Vorzeichen werden automatisch angepasst.</p>
      </div>

      <div className="signature-group">
        <span className="signature-label" id="signature-meter-label">Taktart</span>
        <div className="wizard-options meters" role="group" aria-labelledby="signature-meter-label">
          {meters.map(m => (
            <button key={m} type="button" disabled={busy} aria-pressed={m === meter}
              onClick={() => { setMeter(m); setError('') }}>
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="signature-group">
        <span className="signature-label" id="signature-clef-label">{clefHeading}</span>
        <div className="signature-clefs" role="group" aria-labelledby="signature-clef-label">
          {clefs.map(item => (
            <button key={item.value} type="button" disabled={busy} aria-pressed={item.value === clef}
              onClick={() => { setClef(item.value); setError('') }}>
              <span>{item.label}</span>
              {item.sub && <small>{item.sub}</small>}
            </button>
          ))}
        </div>
      </div>

      {hasLaterChanges && (
        <p className="signature-hint">Gilt ab Takt 1 bis zum nächsten Wechsel im Stück.</p>
      )}

      {error && <p role="alert" className="signature-error">{error}</p>}

      <div className="signature-actions">
        <button type="button" disabled={busy} onClick={onCancel}>Abbrechen</button>
        <button type="submit" className="primary" disabled={!changed || busy}>Übernehmen</button>
      </div>
    </form>
  )
}
