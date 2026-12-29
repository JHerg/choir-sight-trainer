import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Check, Hand, ListMusic, RotateCcw, Volume2 } from 'lucide-react'
import { PitchPipeAudio } from '../audio/pitchPipeAudio'
import {
  analyzeEnsembleAmbitus,
  clampReaderBpm,
  extractChordAtMeasure,
  extractChordAtStart,
  recordTap,
  type TapTempoState,
} from '../core/conductorTools'
import type { ChoirTrack } from '../core/musicXmlParser'
import './conductorTools.css'

export function AmbitusPanel({
  tracks,
  onJump,
  onBack,
}: {
  tracks: readonly ChoirTrack[]
  onJump?: (measure: number) => void
  onBack: () => void
}) {
  const analysis = useMemo(() => analyzeEnsembleAmbitus(tracks), [tracks])
  const multiTrack = analysis.tracks.filter(t => !t.empty).length > 1

  return (
    <div className="conductor-sheet">
      <p className="conductor-note">
        Klingender Stimmumfang inkl. aktiver Transposition. Stimmfach-Richtwerte dienen nur zur groben Orientierung; markiert werden Tritonus sowie Sprünge ab kleiner Sexte.
      </p>

      {multiTrack && !analysis.overall.empty && (
        <div className="ambitus-summary" role="group" aria-label="Gesamtumfang">
          <div>
            <span className="ambitus-summary-label">Gesamtumfang</span>
            <strong>{analysis.overall.minLabel} – {analysis.overall.maxLabel}</strong>
          </div>
          <span className="ambitus-summary-span">
            {analysis.overall.spanLabel} · {analysis.overall.spanSemitones} Halbtöne
          </span>
        </div>
      )}

      <div className="ambitus-list">
        {analysis.tracks.map(track => (
          <section key={track.trackId} className="ambitus-card" aria-label={'Stimmumfang ' + track.label}>
            <div className="ambitus-card-head">
              <strong>{track.label}</strong>
              {track.empty ? (
                <span className="ambitus-empty">Keine Töne</span>
              ) : (
                <span className="ambitus-range">
                  {track.minLabel} – {track.maxLabel}
                  <small>{track.spanLabel} ({track.spanSemitones} Ht.)</small>
                </span>
              )}
            </div>

            {!track.empty && track.guidance && (
              <p className="ambitus-guidance" data-status={track.guidance.status}>
                {track.guidance.text}
              </p>
            )}

            {!track.empty && (
              track.leaps.length > 0 ? (
                <div className="ambitus-leaps">
                  <span className="ambitus-leaps-title">
                    Heikle Sprünge ({track.leaps.length})
                  </span>
                  <div className="ambitus-leap-list">
                    {track.leaps.map((leap, idx) => (
                      <button
                        key={`${track.trackId}-${leap.measure}-${idx}`}
                        type="button"
                        className="ambitus-leap-btn"
                        disabled={!onJump}
                        onClick={() => onJump?.(leap.measure)}
                      >
                        <span className="ambitus-leap-bar">Takt {leap.measure}</span>
                        <span className="ambitus-leap-pitches">
                          {leap.fromLabel}
                          {leap.direction === 'up'
                            ? <ArrowUpRight size={15} aria-hidden="true" />
                            : <ArrowDownRight size={15} aria-hidden="true" />}
                          {leap.toLabel}
                        </span>
                        <span className="ambitus-leap-interval">{leap.interval}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="ambitus-quiet">Keine großen Sprünge (Tritonus oder ab kleiner Sexte).</p>
              )
            )}
          </section>
        ))}
      </div>

      <button type="button" className="export-back" onClick={onBack}>Zurück</button>
    </div>
  )
}

export function ChordAuditionBox({
  tracks,
  currentMeasure,
  compact = false,
  onBeforePlay,
}: {
  tracks: readonly ChoirTrack[]
  currentMeasure?: number
  compact?: boolean
  onBeforePlay?: () => void
}) {
  const canPickMeasure = typeof currentMeasure === 'number' && Number.isSafeInteger(currentMeasure) && currentMeasure > 1
  const [scope, setScope] = useState<'start' | 'measure'>('start')
  const [activeKey, setActiveKey] = useState<string>('')
  const audioRef = useRef<PitchPipeAudio | null>(null)
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!canPickMeasure && scope === 'measure') setScope('start')
  }, [canPickMeasure, scope])

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current)
      audioRef.current?.close()
      audioRef.current = null
    }
  }, [])

  const effectiveScope = canPickMeasure ? scope : 'start'
  const chord = useMemo(
    () => (effectiveScope === 'measure' && currentMeasure
      ? extractChordAtMeasure(tracks, currentMeasure)
      : extractChordAtStart(tracks)),
    [tracks, effectiveScope, currentMeasure],
  )

  function triggerPlay(key: string, midis: number[], style: 'simultaneous' | 'arpeggio') {
    if (!midis.length) return
    onBeforePlay?.()
    if (!audioRef.current) audioRef.current = new PitchPipeAudio()
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current)
    setActiveKey(key)
    void audioRef.current.playChord(midis, style, 'piano').then(ms => {
      if (ms > 0) {
        timerRef.current = window.setTimeout(() => {
          setActiveKey(prev => (prev === key ? '' : prev))
        }, Math.min(ms, 2200))
      } else {
        setActiveKey('')
      }
    }).catch(() => {
      setActiveKey('')
    })
  }

  const singleTone = chord.uniqueMidis.length === 1

  return (
    <div className={compact ? 'conductor-box conductor-box-compact' : 'conductor-box'}>
      <div className="conductor-box-head">
        <span className="conductor-box-title">
          {effectiveScope === 'measure' && currentMeasure
            ? `Akkord · Takt ${currentMeasure}`
            : chord.measure && chord.measure > 1
              ? `Anfangsakkord · Takt ${chord.measure}`
              : 'Anfangsakkord'}
        </span>
        {canPickMeasure && (
          <div className="verse-pills" role="group" aria-label="Akkord-Stelle wählen">
            <button type="button" aria-pressed={effectiveScope === 'start'} onClick={() => setScope('start')}>
              Anfang
            </button>
            <button type="button" aria-pressed={effectiveScope === 'measure'} onClick={() => setScope('measure')}>
              Takt {currentMeasure}
            </button>
          </div>
        )}
      </div>

      {chord.empty ? (
        <p className="conductor-empty">
          {effectiveScope === 'measure' && currentMeasure
            ? `In Takt ${currentMeasure} klingen keine Töne – wechsle auf „Anfang“.`
            : 'Dieses Stück enthält keine klingenden Töne.'}
        </p>
      ) : (
        <>
          <div className="conductor-chord-actions">
            <button
              type="button"
              className="conductor-play-btn"
              data-playing={activeKey === 'chord' || undefined}
              onClick={() => triggerPlay('chord', chord.uniqueMidis, 'simultaneous')}
            >
              <Volume2 size={17} aria-hidden="true" />
              <span>Akkord</span>
            </button>
            <button
              type="button"
              className="conductor-play-btn conductor-play-secondary"
              data-playing={activeKey === 'arp' || undefined}
              disabled={singleTone}
              onClick={() => triggerPlay('arp', chord.uniqueMidis, 'arpeggio')}
            >
              <ListMusic size={17} aria-hidden="true" />
              <span>Nacheinander</span>
            </button>
          </div>
          <div className="conductor-tone-chips" role="group" aria-label="Einzeltöne je Stimme">
            {chord.tones.map(tone => {
              const chipKey = 'tone-' + tone.midi
              return (
                <button
                  key={tone.midi}
                  type="button"
                  className="conductor-tone-chip"
                  data-playing={activeKey === chipKey || undefined}
                  aria-label={`${tone.labels.join(' und ')}: ${tone.noteLabel} anspielen`}
                  onClick={() => triggerPlay(chipKey, [tone.midi], 'simultaneous')}
                >
                  <span className="conductor-tone-voice">{tone.shortLabel}</span>
                  <span className="conductor-tone-pitch">{tone.noteLabel}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export function TapTempoBox({
  hasSixEight = false,
  onApplyBpm,
  compact = false,
}: {
  hasSixEight?: boolean
  onApplyBpm?: (bpm: number) => void
  compact?: boolean
}) {
  const [state, setState] = useState<TapTempoState>({ taps: [], bpm: null, reset: false })
  const [pulse, setPulse] = useState(0)
  const [appliedBpm, setAppliedBpm] = useState<number | null>(null)

  function handleTap() {
    const now = typeof performance !== 'undefined' ? performance.now() : 0
    setState(prev => recordTap(prev.taps, now))
    setPulse(n => n + 1)
    setAppliedBpm(null)
  }

  function handleReset() {
    setState({ taps: [], bpm: null, reset: false })
    setAppliedBpm(null)
  }

  function handleApply() {
    if (state.bpm === null || !onApplyBpm) return
    const clamped = clampReaderBpm(state.bpm)
    onApplyBpm(clamped)
    setAppliedBpm(clamped)
  }

  const bpmDisplay = state.bpm !== null
    ? (hasSixEight ? `♩. = ${state.bpm}` : `${state.bpm} BPM`)
    : (state.taps.length === 1 ? 'Nochmals tippen …' : 'Tippe im Takt')

  return (
    <div className={compact ? 'conductor-box conductor-box-compact' : 'conductor-box'}>
      <div className="conductor-box-head">
        <span className="conductor-box-title">
          Tempo tippen{hasSixEight ? ' · 6/8-Takt' : ''}
        </span>
        <output className="conductor-bpm-readout" aria-live="polite" aria-atomic="true">
          {bpmDisplay}
        </output>
      </div>

      <div className="conductor-tap-row">
        <button
          type="button"
          className="conductor-tap-btn"
          data-pulse={pulse > 0 ? String(pulse % 2) : undefined}
          onClick={handleTap}
        >
          <Hand size={18} aria-hidden="true" />
          <span>Tempo tippen</span>
        </button>
        <button
          type="button"
          className="conductor-reset-btn"
          aria-label="Tipptempo zurücksetzen"
          disabled={state.taps.length === 0}
          onClick={handleReset}
        >
          <RotateCcw size={17} aria-hidden="true" />
          <span>Zurücksetzen</span>
        </button>
      </div>

      {hasSixEight && (
        <p className="conductor-hint">
          Im 6/8-Takt als ruhiger 2er-Puls (punktierte Viertel).
        </p>
      )}

      {onApplyBpm && (
        <div className="conductor-apply-row">
          <button
            type="button"
            className="conductor-apply-btn"
            disabled={state.bpm === null}
            onClick={handleApply}
          >
            <Check size={17} aria-hidden="true" />
            <span>Tempo übernehmen</span>
          </button>
          {appliedBpm !== null && (
            <span className="conductor-applied-note" role="status">
              Übernommen: {appliedBpm} BPM
            </span>
          )}
        </div>
      )}
    </div>
  )
}
