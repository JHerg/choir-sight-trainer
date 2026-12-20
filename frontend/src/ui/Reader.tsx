import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, Mic, Minus, Play, Plus, SlidersVertical, Square } from 'lucide-react'
import { readMusicXml } from '../core/musicXmlParser'
import { hintForRun, type HintMode } from '../core/reading'
import type { ClefTrainingMode, SingingOctaveMode } from '../core/types'
import type { SingingVoice } from '../core/pitchSmoothing'
import { ScoreSession } from '../audio/scoreSession'
import { readVoice } from '../storage/voiceProfile'
import { BottomSheet } from './BottomSheet'
import { MiniStaff } from './MiniStaff'
import { ScoreView } from './ScoreView'
import type { Piece } from './Library'
import { useScreenWakeLock } from './useScreenWakeLock'
import './reader.css'

const profiles = { bass:'Bass', tenor:'Tenor', alto:'Alt', soprano:'Sopran' }
const layouts = { treble:'Violinschlüssel', bass:'Bassschlüssel', combined_alternate:'Schlüsselwechsel', combined_grand_staff:'Großes System' }
const hints = { off:'Aus', numbers_1_7:'1–7', solfege_do_re_mi:'Do–Re–Mi', auto_fade_hints:'1–7 im ersten Durchlauf' }

function Choice<T extends string>({ label, value, options, change }: {
  label: string, value: T, options: Record<T,string>, change: (key: T) => void
}) {
  return <label>{label}
    <select value={value} onChange={e => change(e.target.value as T)}>
      {Object.keys(options).map(k => <option key={k} value={k}>{options[k as T]}</option>)}
    </select>
  </label>
}

export function Reader({piece, back}: {piece: Piece, back: () => void}) {
  const [voice, setVoice] = useState<SingingVoice>('bass')
  const [layout, setLayout] = useState<ClefTrainingMode>('combined_alternate')
  const [octave, setOctave] = useState<SingingOctaveMode>('adapt_to_voice')
  const [hint, setHint] = useState<HintMode>('off')
  const [run, setRun] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [wait, setWait] = useState(true)
  const [bpm, setBpm] = useState(80)
  const [live, setLive] = useState(false)
  const [active, setActive] = useState(false)
  const [ready, setReady] = useState(false)
  const [done, setDone] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [index, setIndex] = useState(0)
  const [note, setNote] = useState('')
  const session = useRef<ScoreSession | null>(null)
  const touched = useRef(false)
  const degree = hintForRun(hint,run)
  const score = useMemo(() => readMusicXml(piece.xml,{
    layout:piece.builtIn ? layout : undefined, voice, octave, hints:degree,
  }), [piece,layout,voice,octave,degree])
  useScreenWakeLock(active)
  useEffect(() => {
    let closed = false
    void readVoice().then(saved => {
      if (!closed && !touched.current && saved) setVoice(saved.voice)
    }).catch(() => {})
    return () => { closed = true; session.current?.stop() }
  }, [])

  function reset() {
    setIndex(0)
    setDone(false)
    setMessage('')
    setNote('')
  }

  function toggle() {
    reset()
    if (active) {
      session.current?.stop()
      session.current = null
      setActive(false)
      return
    }
    touched.current = true
    setActive(true)
    const player = new ScoreSession({
      notes:score.notes, bpm, voice, wait, live, sing:setNote,
      // Apply OSMD's cursor move inside this audio-clock animation frame.
      move: next => flushSync(() => setIndex(next)),
      finish(problem) {
        session.current = null
        setActive(false)
        setNote('')
        if (problem) setMessage(problem)
        else {
          setDone(true)
          setRun(n => n+1)
        }
      },
    })
    session.current = player
    void player.start()
  }
  const status = done ? 'Geschafft' : active ? 'Takt ' + score.notes[index]!.measure :
    (piece.builtIn ? layouts[layout] : 'Erste Stimme')
  const start = wait ? 'Singen' : 'Abspielen'
  return <main className="reader">
    <div className="score-head">
      <button className="icon-button" aria-label="Zur Bibliothek" onClick={back}><ArrowLeft /></button>
      <h1 className="font-editorial">{piece.title}</h1>
      <button className="icon-button" aria-label="Noten verkleinern" disabled={zoom <= 0.75} onClick={() => setZoom(zoom-0.125)}><Minus size={20}/></button>
      <button className="icon-button" aria-label="Noten vergrößern" disabled={zoom >= 1.5} onClick={() => setZoom(zoom+0.125)}><Plus size={20}/></button>
    </div>
    <ScoreView xml={score.xml} index={score.notes[index]!.cursor} zoom={zoom} ready={setReady} failed={setError}/>
    <div className="score-controls">
      {live && active && <div className="live-reference"><MiniStaff voice={voice} note={note}/></div>}
      {error || message ? <p role="alert">{error || message}</p> :
        <p role="status">{ready ? status + ' · ' + profiles[voice] + (wait ? '' : ' · '+bpm+' BPM') : 'Noten werden gesetzt …'}</p>}
      <div className="score-actions">
        <div className="mode-choice" role="group" aria-label="Übungsmodus">
          <button aria-pressed={wait} disabled={active} onClick={() => {reset(); setWait(true)}}>Warten</button>
          <button aria-pressed={!wait} disabled={active} onClick={() => {reset(); setWait(false)}}>Im Takt</button>
        </div>
        <button className="primary" aria-label={active ? 'Stoppen' : start} disabled={!ready && !active} onClick={toggle}>
          {active ? <Square size={18} fill="currentColor"/> : wait ? <Mic size={22}/> : <Play size={18} fill="currentColor"/>}
          <span>{active ? 'Stoppen' : start}</span>
        </button>
        <BottomSheet title="Noten üben" trigger={<button className="icon-button" aria-label="Lesetraining einstellen"><SlidersVertical size={20}/></button>}>
          <p>{active ? 'Stoppe die Übung, um die Einstellungen zu ändern.' : wait
            ? 'Halte jeden richtigen Ton mindestens 0,3 Sekunden. Du hast Zeit zum Atmen.'
            : 'Das Klavier spielt die Melodie. Folge dem Cursor im Takt.'}</p>
          <fieldset className="practice-options reader-options" disabled={active} onChange={() => {reset(); setRun(1)}}>
            {piece.builtIn && <Choice label="Schlüssel" options={layouts} value={layout} change={setLayout}/>}
            <Choice label="Stimmlage" options={profiles} value={voice} change={v => { touched.current = true; setVoice(v) }}/>
            <Choice label="Oktave" value={octave} options={{adapt_to_voice:'An Stimme anpassen',strict:'Wie notiert'}} change={setOctave}/>
            <Choice label="Stufen" value={hint} options={hints} change={setHint}/>
            {!wait && <div className="tempo-row">
              <span>Tempo</span>
              <button className="icon-button" aria-label="Langsamer" disabled={bpm<=40} onClick={() => setBpm(bpm-4)}><Minus size={18}/></button>
              <output>{bpm} BPM</output>
              <button className="icon-button" aria-label="Schneller" disabled={bpm>=160} onClick={() => setBpm(bpm+4)}><Plus size={18}/></button>
            </div>}
            <button role="switch" aria-checked={live} onClick={() => setLive(!live)}>
              Live-Notensystem<span className="switch" />
            </button>
            <p>{live ? 'Das Mikrofon zeigt deinen Ton unter der Partitur. Beim Mitspielen helfen Kopfhörer.' : 'Das kleine Notensystem für deine Stimme ist ausgeblendet.'}</p>
          </fieldset>
        </BottomSheet>
      </div>
    </div>
  </main>
}
