import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, AudioLines, ChevronLeft, ChevronRight, Mic, Minus, Piano, Play, Plus } from 'lucide-react'
import { AudioEngine } from '../audio/audioEngine'
import { PitchPipeAudio } from '../audio/pitchPipeAudio'
import {
  clampPitchPipeMidi,
  defaultPitchPipeForVoice,
  evaluatePitchMatch,
  keyboardKeysForOctave,
  keyboardOctaveForMidi,
  midiFromStaffStep,
  PITCH_PIPE_MAX_MIDI,
  PITCH_PIPE_MAX_OCTAVE,
  PITCH_PIPE_MIN_MIDI,
  PITCH_PIPE_MIN_OCTAVE,
  spellPitch,
  staffPlacements,
  triadMidis,
  type PitchMatchFeedback,
  type PitchPipeMode,
  type PitchPipeSound,
} from '../core/pitchPipe'
import { singerProfile, type SingingVoice } from '../core/pitchSmoothing'
import type { ClefType } from '../core/types'
import { pitchPipeDefaults, pitchPipeStore } from '../storage/preferences'
import { BassClef, TrebleClef } from './MiniStaff'
import { NoteName } from './NoteName'
import { usePreference } from './usePreference'
import { useScreenWakeLock } from './useScreenWakeLock'
import './pitchPipe.css'

interface PitchPipeProps {
  voice: SingingVoice
  back: () => void
  alreadyAwake: boolean
}

const CLEF_OPTIONS: ReadonlyArray<{ id: ClefType, short: string, label: string }> = [
  { id: 'treble', short: 'Violin', label: 'Violinschlüssel' },
  { id: 'treble_8vb', short: 'Tenor 8↓', label: 'Violinschlüssel 8↓ (Tenor)' },
  { id: 'bass', short: 'Bass', label: 'Bassschlüssel' },
]

const MODE_OPTIONS: ReadonlyArray<{ id: PitchPipeMode, label: string }> = [
  { id: 'single', label: 'Einzelton' },
  { id: 'major', label: 'Dur' },
  { id: 'minor', label: 'Moll' },
]

const SOUND_OPTIONS: ReadonlyArray<{ id: PitchPipeSound, label: string }> = [
  { id: 'piano', label: 'Klavier' },
  { id: 'pipe', label: 'Stimmpfeife' },
]

const staffY = (step: number) => 100 - 6 * step

function SharpGlyph() {
  return (
    <g transform="translate(-22 0)">
      <path d="M-3-13V15M3-15V13" stroke="currentColor" strokeWidth="1.5" />
      <path d="M-6-4L6-8V-4L-6 0ZM-6 5L6 1V5L-6 9Z" />
    </g>
  )
}

function FlatGlyph() {
  return (
    <g transform="translate(-21 0)">
      <path d="M-3-16V7C2 4 6 0 6-3.5C6-6.2 3.8-7.6 1.2-6.5C-.6-5.7-2-4.2-3-2.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
}

export function PitchPipe({ voice, back, alreadyAwake }: PitchPipeProps) {
  const pref = usePreference(pitchPipeStore, pitchPipeDefaults)
  const fallback = useMemo(() => defaultPitchPipeForVoice(voice), [voice])
  const clef: ClefType = pref.value.clef ?? fallback.clef
  const midi: number = clampPitchPipeMidi(pref.value.midi ?? fallback.midi)
  const mode: PitchPipeMode = pref.value.mode
  const sound: PitchPipeSound = pref.value.sound

  const [octave, setOctave] = useState<number>(() => keyboardOctaveForMidi(midi))
  const [singBack, setSingBack] = useState(false)
  const [micState, setMicState] = useState<'off' | 'starting' | 'listening'>('off')
  const [micError, setMicError] = useState('')
  const [feedback, setFeedback] = useState<PitchMatchFeedback | null>(null)
  const [speakerMuted, setSpeakerMuted] = useState(false)

  const audioRef = useRef<PitchPipeAudio | null>(null)
  const micRef = useRef<AudioEngine | null>(null)
  const muteUntilRef = useRef(0)
  const muteTimerRef = useRef<number | undefined>(undefined)
  const targetMidiRef = useRef(midi)
  targetMidiRef.current = midi

  useScreenWakeLock(singBack && !alreadyAwake)

  // Keep keyboard octave synced when stored midi loads or changes via staff/step buttons.
  useEffect(() => {
    setOctave(prev => keyboardOctaveForMidi(midi, prev))
  }, [midi])

  // Update AudioEngine voice profile if the singer changes voice while sing-back is running.
  useEffect(() => {
    micRef.current?.setProfile(singerProfile(voice))
  }, [voice])

  // Full cleanup on unmount: stop audio, close AudioContext, clear timers, stop microphone.
  useEffect(() => {
    return () => {
      if (muteTimerRef.current !== undefined) window.clearTimeout(muteTimerRef.current)
      micRef.current?.stop()
      micRef.current = null
      audioRef.current?.close()
      audioRef.current = null
    }
  }, [])

  const spelling = useMemo(() => spellPitch(midi), [midi])
  const placements = useMemo(() => staffPlacements(midi, clef, mode), [midi, clef, mode])
  const chordSet = useMemo(() => new Set(triadMidis(midi, mode)), [midi, mode])
  const keys = useMemo(() => keyboardKeysForOctave(octave), [octave])

  const minY = useMemo(() => Math.min(20, ...placements.map(p => staffY(p.step) - 18)), [placements])
  const maxY = useMemo(() => Math.max(144, ...placements.map(p => staffY(p.step) + 18)), [placements])

  function getAudio(): PitchPipeAudio {
    if (!audioRef.current) audioRef.current = new PitchPipeAudio()
    return audioRef.current
  }

  function triggerPlay(nextMidi: number, nextMode: PitchPipeMode, nextSound: PitchPipeSound) {
    const notes = triadMidis(nextMidi, nextMode)
    const audio = getAudio()
    void audio.play(notes, nextSound).then(durationMs => {
      if (!durationMs) return
      const pauseMs = durationMs + 300
      muteUntilRef.current = performance.now() + pauseMs
      if (micRef.current) {
        setSpeakerMuted(true)
        setFeedback(null)
        if (muteTimerRef.current !== undefined) window.clearTimeout(muteTimerRef.current)
        muteTimerRef.current = window.setTimeout(() => {
          setSpeakerMuted(false)
          muteTimerRef.current = undefined
        }, pauseMs)
      }
    }).catch(() => {})
  }

  function selectMidi(nextMidi: number, playTone = true) {
    const clamped = clampPitchPipeMidi(nextMidi)
    pref.change({ clef, midi: clamped, mode, sound })
    setOctave(prev => keyboardOctaveForMidi(clamped, prev))
    setFeedback(null)
    if (playTone) triggerPlay(clamped, mode, sound)
  }

  function selectClef(nextClef: ClefType) {
    pref.change({ clef: nextClef, midi, mode, sound })
  }

  function selectMode(nextMode: PitchPipeMode) {
    pref.change({ clef, midi, mode: nextMode, sound })
    setFeedback(null)
    triggerPlay(midi, nextMode, sound)
  }

  function selectSound(nextSound: PitchPipeSound) {
    pref.change({ clef, midi, mode, sound: nextSound })
    triggerPlay(midi, mode, nextSound)
  }

  function handleStaffClick(event: React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.height) return
    const svgY = minY + ((event.clientY - rect.top) / rect.height) * (maxY - minY)
    const rawStep = Math.round((100 - svgY) / 6)
    const clampedStep = Math.max(-10, Math.min(18, rawStep))
    selectMidi(midiFromStaffStep(clampedStep, clef), true)
  }

  function stopSingBack() {
    if (muteTimerRef.current !== undefined) {
      window.clearTimeout(muteTimerRef.current)
      muteTimerRef.current = undefined
    }
    micRef.current?.stop()
    micRef.current = null
    setSingBack(false)
    setMicState('off')
    setMicError('')
    setFeedback(null)
    setSpeakerMuted(false)
  }

  async function toggleSingBack() {
    if (singBack) {
      stopSingBack()
      return
    }
    setSingBack(true)
    setMicState('starting')
    setMicError('')
    setFeedback(null)
    const engine = new AudioEngine(singerProfile(voice), {
      onReading: frame => {
        if (performance.now() < muteUntilRef.current) return
        if (!frame) {
          setFeedback(null)
          return
        }
        setFeedback(evaluatePitchMatch(frame.midiFloat, targetMidiRef.current))
      },
      onBeat: () => {},
      onCalibration: () => {},
      onError: message => {
        stopSingBack()
        setMicError(message)
      },
    })
    micRef.current = engine
    try {
      await engine.start()
      if (micRef.current !== engine) return
      setMicState('listening')
    } catch (err) {
      if (micRef.current === engine) {
        stopSingBack()
        setMicError(err instanceof Error ? err.message : 'Mikrofon konnte nicht gestartet werden.')
      }
    }
  }

  function handleBack() {
    stopSingBack()
    audioRef.current?.close()
    audioRef.current = null
    back()
  }

  const rootHasAccidental = placements[0]?.accidental !== ''
  const replayLabel = mode === 'major' ? 'Dur' : mode === 'minor' ? 'Moll' : 'Ton'

  return (
    <main className="pitch-pipe" aria-label="Anstimmen">
      <div className="pipe-head">
        <button type="button" className="icon-button" aria-label="Zurück zum Probenraum" onClick={handleBack}>
          <ArrowLeft />
        </button>
        <h1 className="font-editorial">Anstimmen</h1>
        <div className="pipe-clefs" role="group" aria-label="Notenschlüssel">
          {CLEF_OPTIONS.map(opt => (
            <button key={opt.id} type="button" aria-label={opt.label} aria-pressed={clef === opt.id}
              onClick={() => selectClef(opt.id)}>
              {opt.short}
            </button>
          ))}
        </div>
      </div>

      <section className="pipe-stage" aria-label="Gewählter Ton">
        <div className="pipe-staff-row">
          <button type="button" className="icon-button pipe-step" aria-label="Einen Halbton tiefer"
            disabled={midi <= PITCH_PIPE_MIN_MIDI} onClick={() => selectMidi(midi - 1, true)}>
            <Minus size={20} />
          </button>
          <svg className="pipe-staff" viewBox={`0 ${minY} 240 ${maxY - minY}`}
            role="img" aria-label={`Notensystem: ${spelling.label} im ${CLEF_OPTIONS.find(c => c.id === clef)?.label}`}
            onClick={handleStaffClick}>
            <g stroke="currentColor" strokeOpacity=".52">
              {[0, 2, 4, 6, 8].map(line => (
                <line key={line} x1="4" x2="236" y1={staffY(line)} y2={staffY(line)} />
              ))}
            </g>
            {clef === 'bass' ? <BassClef /> : <TrebleClef octaveDown={clef === 'treble_8vb'} />}
            {placements.map((note, idx) => (
              <g key={`${note.midi}-${idx}`} opacity={note.isRoot ? 1 : 0.42}>
                {note.ledgerSteps.map(line => (
                  <line key={line} x1="126" x2="154" y1={staffY(line)} y2={staffY(line)}
                    stroke="currentColor" strokeWidth="1.5" />
                ))}
                <g transform={`translate(140 ${staffY(note.step)})`} fill="var(--accent-primary)" color="var(--accent-primary)">
                  {note.accidental && (
                    <g transform={!note.isRoot && rootHasAccidental ? 'translate(-13 0)' : undefined}>
                      {note.accidental === '♯' ? <SharpGlyph /> : <FlatGlyph />}
                    </g>
                  )}
                  <ellipse rx="8.5" ry="5.6" transform="rotate(-23)" />
                </g>
              </g>
            ))}
          </svg>
          <button type="button" className="icon-button pipe-step" aria-label="Einen Halbton höher"
            disabled={midi >= PITCH_PIPE_MAX_MIDI} onClick={() => selectMidi(midi + 1, true)}>
            <Plus size={20} />
          </button>
        </div>

        <div className="pipe-readout">
          <div className="pipe-note-label" aria-live="polite">
            <NoteName note={spelling.label} />
            {mode !== 'single' && <span className="pipe-mode-tag">{mode === 'major' ? 'Dur' : 'Moll'}</span>}
          </div>
          <button type="button" className="primary pipe-play"
            aria-label={`${spelling.label} ${replayLabel} abspielen`}
            onClick={() => triggerPlay(midi, mode, sound)}>
            <Play size={18} fill="currentColor" />
            <span>{replayLabel}</span>
          </button>
        </div>
      </section>

      <div className="pipe-toggles">
        <div className="pipe-segment" role="group" aria-label="Klangmodus"
          style={{ '--pill-index': MODE_OPTIONS.findIndex(o => o.id === mode), '--pill-count': MODE_OPTIONS.length } as CSSProperties}>
          {MODE_OPTIONS.map(opt => (
            <button key={opt.id} type="button" aria-pressed={mode === opt.id} onClick={() => selectMode(opt.id)}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="pipe-segment" role="group" aria-label="Klangfarbe"
          style={{ '--pill-index': SOUND_OPTIONS.findIndex(o => o.id === sound), '--pill-count': SOUND_OPTIONS.length } as CSSProperties}>
          {SOUND_OPTIONS.map(opt => (
            <button key={opt.id} type="button" aria-pressed={sound === opt.id} onClick={() => selectSound(opt.id)}>
              {opt.id === 'piano' ? <Piano size={16} aria-hidden="true" /> : <AudioLines size={16} aria-hidden="true" />}
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <section className="pipe-keyboard-card" aria-label="Klaviatur">
        <div className="pipe-octave-bar">
          <button type="button" className="icon-button" aria-label="Eine Oktave tiefer"
            disabled={octave <= PITCH_PIPE_MIN_OCTAVE}
            onClick={() => setOctave(o => Math.max(PITCH_PIPE_MIN_OCTAVE, o - 1))}>
            <ChevronLeft size={20} />
          </button>
          <span className="pipe-octave-range">C{octave} – C{octave + 1}</span>
          <button type="button" className="icon-button" aria-label="Eine Oktave höher"
            disabled={octave >= PITCH_PIPE_MAX_OCTAVE}
            onClick={() => setOctave(o => Math.min(PITCH_PIPE_MAX_OCTAVE, o + 1))}>
            <ChevronRight size={20} />
          </button>
        </div>

        <div className="piano-keys" role="group" aria-label={`Klaviatur C${octave} bis C${octave + 1}`}>
          <div className="piano-white-row">
            {keys.filter(k => !k.black).map(k => {
              const isRoot = k.midi === midi
              const isChord = !isRoot && chordSet.has(k.midi)
              return (
                <button key={k.midi} type="button" className="piano-key white"
                  aria-label={k.label} aria-pressed={isRoot}
                  data-chord={isChord || undefined}
                  onClick={() => selectMidi(k.midi, true)}>
                  <span>{k.shortLabel}</span>
                </button>
              )
            })}
          </div>
          {keys.filter(k => k.black).map(k => {
            const isRoot = k.midi === midi
            const isChord = !isRoot && chordSet.has(k.midi)
            return (
              <button key={k.midi} type="button" className="piano-key black"
                style={{ left: `${(k.whiteIndex + 1) * 12.5}%` }}
                aria-label={k.label} aria-pressed={isRoot}
                data-chord={isChord || undefined}
                onClick={() => selectMidi(k.midi, true)}>
                <span>{k.shortLabel}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="pipe-singback" aria-label="Nachsingen prüfen">
        <button type="button" className="pipe-singback-switch" role="switch" aria-checked={singBack}
          onClick={() => void toggleSingBack()}>
          <span className="pipe-singback-title">
            <Mic size={18} aria-hidden="true" />
            <span>Nachsingen prüfen</span>
          </span>
          <span className="switch" />
        </button>

        {micError && <p role="alert" className="pipe-feedback bad">{micError}</p>}

        {singBack && !micError && (
          <div className="pipe-feedback-row" role="status" aria-live="polite">
            {micState === 'starting' ? (
              <span className="pipe-feedback-muted">Mikrofon wird aktiviert …</span>
            ) : speakerMuted ? (
              <span className="pipe-feedback-muted">Referenzton klingt …</span>
            ) : feedback ? (
              <span className={`pipe-feedback ${feedback.status}`}>
                <strong>{feedback.label}</strong>
                <span> · Gesungen: {feedback.sungNote}</span>
              </span>
            ) : (
              <span className="pipe-feedback-muted">
                {mode === 'single'
                  ? `Sing jetzt ${spelling.label} nach.`
                  : `Sing den Grundton ${spelling.label} nach.`}
              </span>
            )}
          </div>
        )}
      </section>
    </main>
  )
}
