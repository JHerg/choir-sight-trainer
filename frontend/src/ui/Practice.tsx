import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Minus, Play, Plus, SlidersVertical, Square } from 'lucide-react'
import { Note } from 'tonal'
import { PracticePlayer } from '../audio/practicePlayer'
import { createPractice, type PracticeOptions } from '../core/drillGenerator'
import { noteName, type SingingVoice } from '../core/pitchSmoothing'
import { majorKeys, type MajorKey } from '../core/theoryHelpers'
import { BottomSheet } from './BottomSheet'
import { NoteName } from './NoteName'
import { useScreenWakeLock } from './useScreenWakeLock'
import { practiceDefaults, practiceStore } from '../storage/preferences'
import { usePreference } from './usePreference'
import './practice.css'

const modes = {
  warmup: 'Einsingen',
  ensemble: 'Mehrspurtest',
  metronome: 'Metronom',
}
const keys: Record<MajorKey, string> = {
  C: 'C', G: 'G', D: 'D', A: 'A', E: 'E', B: 'H', 'F#': 'Fis',
  Db: 'Des', Ab: 'As', Eb: 'Es', Bb: 'B', F: 'F',
}
const voices = { bass: 'Bass', tenor: 'Tenor', alto: 'Alt', soprano: 'Sopran' }

function practiceNote(midi: number, key: MajorKey) {
  if (!key.endsWith('b') && key !== 'F') return noteName(midi)
  return Note.fromMidi(midi).replace('Bb', 'B').replace('b', '♭')
}

interface PracticeProps {
  voice: SingingVoice
  select: (voice: SingingVoice) => void
  back: () => void
  alreadyAwake: boolean
}

type State = 'idle' | 'loading' | 'playing' | 'done' | 'error'

function countdown(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function Practice({ voice, select, back, alreadyAwake }: PracticeProps) {
  const settings=usePreference(practiceStore,practiceDefaults)
  const choices=settings.value
  const { mode, bpm, key, prelude, click, subdivision } = choices
  const plan = useMemo(() => createPractice({ ...choices, voice }), [choices, voice])
  const player = useRef<PracticePlayer | null>(null)
  const [state, setState] = useState<State>('idle')
  const [index, setIndex] = useState(-1)
  const active = state === 'playing' || state === 'loading'
  useScreenWakeLock(active && !alreadyAwake)
  useEffect(() => () => player.current?.stop(), [])

  function change(update: Partial<typeof choices>) {
    settings.change(update)
    setState('idle')
  }

  function toggle() {
    if (active) {
      player.current?.stop()
      player.current = null
      setState('idle')
      return
    }
    setIndex(-1)
    setState('loading')
    player.current = new PracticePlayer({
      onBeat(beat) {
        setIndex(beat)
        setState('playing')
      },
      onEnd() { setState('done') },
      onError() { setState('error') },
    })
    void player.current.start(plan,subdivision)
  }

  const beat = plan.beats[index]
  const elapsed = state === 'done' ? 120 : active ? Math.max(0, index - plan.leadBeats) * 60 / bpm : 0
  const remaining = countdown(Math.ceil(120 - elapsed))
  const playing = state === 'playing' && index >= 0
  const intro = playing && index < plan.leadBeats
  const warmup = mode === 'warmup'
  const solo = mode === 'metronome'
  const root = playing ? beat?.root : undefined
  const currentKey = root === undefined ? key : majorKeys.find(k => Note.chroma(k) === root % 12) ?? key
  const summary = [warmup && voices[voice], !solo && keys[currentKey] + '-Dur', bpm + ' BPM'].filter(Boolean).join(' · ')
  let display: React.ReactNode = remaining
  let title = modes[mode]
  if (state === 'loading') title = 'Klänge laden …'
  if (state === 'done') title = 'Geschafft'
  if (playing && warmup) {
    if (intro && prelude && index < 4) {
      title = 'Kadenz'
      display = ['I', 'IV', 'V', 'I'][index]!
    } else if (beat && beat.pitch !== null) {
      title = beat.reference ? 'Einsatzton' : 'Mitsingen'
      display = <NoteName note={practiceNote(beat.pitch, currentKey)} />
    } else {
      title = 'Einatmen'
      display = '–'
    }
  }

  if (!settings.ready) return null
  return (
    <main className="practice">
      <div className="practice-dial">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48" />
          <circle cx="50" cy="50" r="48" pathLength="120" strokeDasharray="120"
            strokeDashoffset={120 - elapsed} transform="rotate(-90 50 50)" />
        </svg>
        {typeof display === 'string' ? <span className="dial-value">{display}</span> : display}
      </div>
      <div className="intro">
        <h1 className="font-editorial">{title}</h1>
        {state === 'error'
          ? <p role="alert">Die Wiedergabe konnte nicht starten. Bitte versuche es erneut.</p>
          : <p>{playing && warmup ? remaining + ' · ' : ''}{summary}</p>}
        <div className="beat-dots" aria-hidden="true">
          {[0,1,2,3].map(n => <span key={n} className={playing && index % 4 === n ? 'current' : ''} />)}
        </div>
      </div>
      <div className="practice-transport">
        <button className="icon-button" aria-label="Zurück zum Stimm-Check" onClick={back}><ArrowLeft /></button>
        <button className="primary" onClick={toggle}>
          {active ? <Square size={16} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          {active ? 'Stoppen' : 'Starten'}
        </button>
        <BottomSheet title="Übung einstellen" trigger={
          <button className="icon-button" aria-label="Übung einstellen"><SlidersVertical /></button>
        }>
          {active && <p>Stoppe die Wiedergabe, um die Übung zu ändern.</p>}
          <fieldset className="practice-options" disabled={active}>
            {(Object.keys(modes) as PracticeOptions['mode'][]).map(value => (
              <button key={value} aria-pressed={mode === value} onClick={() => change({ mode: value })}>
                {modes[value]}{mode === value && <Check size={18} />}
              </button>
            ))}
            <p>{warmup ? 'Zwei Minuten Dreiklänge auf und ab. Höre vor jeder Stufe den Grundton und atme ein.'
              : solo ? 'Zwei Minuten im Viervierteltakt. Der erste Schlag klingt höher.'
              : 'Zwei Minuten mit Klavier, Cello und weicher Klangfläche.'}</p>
            <div className="tempo-row">
              <span>Tempo</span>
              <button className="icon-button" aria-label="Langsamer" disabled={bpm <= 60}
                onClick={() => change({ bpm: bpm - 4 })}><Minus size={18} /></button>
              <output>{bpm} BPM</output>
              <button className="icon-button" aria-label="Schneller" disabled={bpm >= 120}
                onClick={() => change({ bpm: bpm + 4 })}><Plus size={18} /></button>
            </div>
            {warmup && <label>Stimmlage
              <select value={voice} onChange={event => { select(event.target.value as SingingVoice); change({}) }}>
                {Object.entries(voices).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>}
            {!solo && <label>Tonart
              <select value={key} onChange={event => change({ key: event.target.value as MajorKey })}>
                {majorKeys.map(k => <option key={k} value={k}>{keys[k]}-Dur</option>)}
              </select>
            </label>}
            {warmup && <button role="switch" aria-checked={prelude} onClick={() => change({ prelude: !prelude })}>
              Kadenz vor dem ersten Einsatz<span className="switch" />
            </button>}
            {!solo && <button role="switch" aria-checked={click} onClick={() => change({ click: !click })}>
              Metronom<span className="switch" />
            </button>}
            {(solo || click) && <button role="switch" aria-checked={subdivision} onClick={() => change({subdivision:!subdivision})}>
              Leiser Achtelklick<span className="switch" />
            </button>}
            {settings.failed && <p>Die Auswahl gilt nur für diese Sitzung.</p>}
            <button className="restore-options" onClick={()=>change(practiceDefaults)}>Standard wiederherstellen</button>
          </fieldset>
        </BottomSheet>
      </div>
    </main>
  )
}
