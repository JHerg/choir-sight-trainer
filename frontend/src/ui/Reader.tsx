import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, Mic, Minus, Play, Plus, SlidersVertical, Square } from 'lucide-react'
import { readMusicXml } from '../core/musicXmlParser'
import { hintForRun, type HintMode } from '../core/reading'
import type { ClefTrainingMode, SingingOctaveMode } from '../core/types'
import type { SingingVoice } from '../core/pitchSmoothing'
import { ScoreSession } from '../audio/scoreSession'
import { readVoice } from '../storage/voiceProfile'
import { readStrictness, saveStrictness } from '../storage/scoringSettings'
import { BottomSheet } from './BottomSheet'
import { MiniStaff } from './MiniStaff'
import { ScoreView } from './ScoreView'
import { activeCounts, type CountMode } from '../core/counting'
import { defaultStrictness, type Assessment, type Report, type Strictness } from '../core/scoringEngine'
import { AssessmentSheet } from './AssessmentSheet'
import { PitchRibbon, type TracePoint } from './PitchRibbon'
import type { Piece } from './Library'
import { useScreenWakeLock } from './useScreenWakeLock'
import './reader.css'

const profiles = { bass:'Bass', tenor:'Tenor', alto:'Alt', soprano:'Sopran' }
const layouts = { treble:'Violinschlüssel', bass:'Bassschlüssel', combined_alternate:'Schlüsselwechsel', combined_grand_staff:'Großes System' }
const hints = { off:'Aus', numbers_1_7:'1–7', solfege_do_re_mi:'Do–Re–Mi', auto_fade_hints:'1–7 im ersten Durchlauf' }
const modes = { wait:'Warten', listen:'Klavier anhören', sing:'Singen mit Bewertung', ta:'Rhythmus · Ta', clap:'Rhythmus · Klatschen' }
const counting = { off:'Aus', quarter:'Viertel', eighth:'Achtel' }
const levels: Record<Strictness,string> = { relaxed:'Locker', choir:'Chor', precise:'Präzise' }
const help = {
  wait:'Halte jeden richtigen Ton mindestens 0,3 Sekunden. Du hast Zeit zum Atmen.',
  listen:'Das Klavier spielt die Melodie. Folge dem Cursor im Takt.',
  sing:'Nach einem Takt Vorzählen singst du die Melodie. Achte auf Tonhöhe, Einsatz und Dauer.',
  ta:'Singe nach dem Vorzählen auf beliebiger Höhe „Ta“. Halte die Silbe bis zum Notenende und löse sie vor der Pause.',
  clap:'Klatsche nach dem Vorzählen einmal pro Note. Nur der Einsatz zählt.',
}

let reminded = false
function headphoneHint() {
  if (reminded) return false
  reminded = true
  try {
    if (sessionStorage.getItem('choir-headphones')) return false
    sessionStorage.setItem('choir-headphones','yes')
  } catch { /* The in-memory reminder still works. */ }
  return true
}

function Switch({label, value, change}: {label:string, value:boolean, change:(value:boolean)=>void}) {
  return <button role="switch" aria-checked={value} onClick={() => change(!value)}>
    {label}<span className="switch" />
  </button>
}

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
  const [mode, setMode] = useState<keyof typeof modes>('wait')
  const [strictness = defaultStrictness, setStrictness] = useState<Strictness>()
  const [saveError, setSaveError] = useState(false)
  const wait = mode==='wait'
  const assessment: Assessment | null = mode==='listen' || mode==='wait' ? null : mode
  const rhythmOnly = mode==='ta' || mode==='clap'
  const [report,setReport] = useState<Report>()
  const [countMode,setCountMode] = useState<CountMode>('off')
  const [fade,setFade] = useState(false)
  const [beatVisible,setBeatVisible] = useState(true)
  const [pulse,setPulse] = useState<{number:number,total:number,lead:boolean}>()
  const [click,setClick] = useState(true)
  const [subdivision,setSubdivision] = useState(false)
  const [accompany,setAccompany] = useState(false)
  const piano = mode==='listen' || (mode==='sing' && accompany)
  const [ribbon,setRibbon] = useState(true)
  const [reminder,setReminder] = useState(false)
  const latency = useRef(60)
  const points = useRef<TracePoint[]>([])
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
  const degree = rhythmOnly ? 'off' : hintForRun(hint,run)
  const score = useMemo(() => readMusicXml(piece.xml,{
    layout:piece.builtIn ? layout : undefined, voice, octave, hints:degree,
  }), [piece,layout,voice,octave,degree])
  useScreenWakeLock(active)
  useEffect(() => {
    let closed = false
    void readStrictness().then(saved => {
      if (!closed) setStrictness(current => current ?? saved)
    }).catch(() => {})
    void readVoice().then(saved => {
      if (!closed && saved) {
        latency.current = saved.offset ?? 60
        if (!touched.current) setVoice(saved.voice)
      }
    }).catch(() => {})
    return () => { closed = true; session.current?.stop() }
  }, [])

  function chooseStrictness(level: Strictness) {
    setStrictness(level)
    setSaveError(false)
    void saveStrictness(level).catch(() => setSaveError(true))
  }

  function reset() {
    points.current = []
    setReport(undefined)
    setPulse(undefined)
    setReminder(false)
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
    if (assessment) setStrictness(strictness)
    setActive(true)
    if (assessment && (piano || click)) setReminder(headphoneHint())
    const player = new ScoreSession({
      notes:score.notes, bars:score.bars, bpm, voice, wait, live:live&&!rhythmOnly, sing:setNote,
      piano, assessment, strictness, click:click&&!wait, subdivision, latency:latency.current,
      pulse(number,total,lead) {
        setPulse({number,total,lead})
        if (!lead) setReminder(false)
      },
      trace(time,cents,boundary) {
        if (!ribbon) return
        points.current.push({time,cents,boundary})
        while (points.current[0]!.time < time-3) points.current.shift()
      },
      // Apply OSMD's cursor move inside this audio-clock animation frame.
      move: next => flushSync(() => setIndex(next)),
      finish(problem, result) {
        session.current = null
        setActive(false)
        setNote('')
        setPulse(undefined)
        setReminder(false)
        setReport(result)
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
    assessment ? modes[mode] : piece.builtIn ? layouts[layout] : 'Erste Stimme'
  const start = mode==='listen' ? 'Abspielen' : rhythmOnly ? (mode==='ta'?'Ta singen':'Klatschen') : 'Singen'
  const showRibbon = active && mode==='sing' && ribbon
  const showStaff = active && live && !rhythmOnly
  const showBeat = active && pulse && (pulse.lead || beatVisible)
  return <main className="reader">
    <div className="score-head">
      <button className="icon-button" aria-label="Zur Bibliothek" onClick={back}><ArrowLeft /></button>
      <h1 className="font-editorial">{piece.title}</h1>
      <button className="icon-button" aria-label="Noten verkleinern" disabled={zoom <= 0.75} onClick={() => setZoom(zoom-0.125)}><Minus size={20}/></button>
      <button className="icon-button" aria-label="Noten vergrößern" disabled={zoom >= 1.5} onClick={() => setZoom(zoom+0.125)}><Plus size={20}/></button>
    </div>
    <ScoreView xml={score.xml} bars={score.bars} report={report} counts={activeCounts(countMode,fade,run)}
      index={score.notes[index]!.cursor} zoom={zoom} ready={setReady} failed={setError}/>
    <div className="score-controls">
      {(showStaff || showRibbon) && <div className="live-reference">
        {showStaff && <MiniStaff voice={voice} note={note}/>}
        {showRibbon && <PitchRibbon points={points} strictness={strictness}/>}
      </div>}
      {error || message ? <p role="alert">{error || message}</p> : report ? <AssessmentSheet report={report} /> :
        showBeat && pulse ? <div className="pulse-row">
          {pulse.lead && <span>{reminder?'Kopfhörer empfohlen':'Vorzählen'}</span>}
          {pulse.total <= 8 ? Array.from({length:pulse.total},(_,i) =>
            <span className="beat-number" data-current={pulse.number===i+1} key={i}>{i+1}</span>)
            : <span>{pulse.number} / {pulse.total}</span>}
        </div> : <p role="status">{ready ? status + (rhythmOnly ? '' : ' · ' + profiles[voice]) + (wait ? '' : ' · '+bpm+' BPM') : 'Noten werden gesetzt …'}</p>}
      <div className="score-actions">
        <div className="mode-choice" role="group" aria-label="Übungsmodus">
          <button aria-pressed={wait} disabled={active} onClick={() => {reset(); setMode('wait')}}>Warten</button>
          <button aria-pressed={!wait} disabled={active} onClick={() => {reset(); setMode('listen')}}>Im Takt</button>
        </div>
        <button className="primary" aria-label={active ? 'Stoppen' : start} disabled={!ready && !active} onClick={toggle}>
          {active ? <Square size={18} fill="currentColor"/> : mode!=='listen' ? <Mic size={22}/> : <Play size={18} fill="currentColor"/>}
          <span>{active ? 'Stoppen' : start}</span>
        </button>
        <BottomSheet title="Noten üben" trigger={<button className="icon-button" aria-label="Lesetraining einstellen"><SlidersVertical size={20}/></button>}>
          <p>{active ? 'Stoppe die Übung, um die Einstellungen zu ändern.' : help[mode]}</p>
          <fieldset className="practice-options reader-options" disabled={active} onChange={() => {reset(); setRun(1)}}>
            <Choice label="Training" options={modes} value={mode} change={setMode}/>
            {assessment && <Choice label="Bewertungsstrenge" options={levels} value={strictness} change={chooseStrictness}/>}
            {assessment && saveError && <p role="status">Die Auswahl gilt nur für diese Sitzung.</p>}
            <Choice label="Zählzeiten" options={counting} value={countMode} change={setCountMode}/>
            {countMode!=='off' && <Switch label="Nur im ersten Durchlauf" value={fade} change={v=>{setFade(v);setRun(1)}}/>}
            {!wait && <>
              <Switch label="Schläge anzeigen" value={beatVisible} change={setBeatVisible}/>
              <Switch label="Metronom" value={click} change={setClick}/>
              {click && <Switch label="Leiser Achtelklick" value={subdivision} change={setSubdivision}/>}
            </>}
            {mode==='sing' && <>
              <Switch label="Klavierbegleitung" value={accompany} change={setAccompany}/>
              <Switch label="Intonationskurve" value={ribbon} change={setRibbon}/>
            </>}
            {piece.builtIn && <Choice label="Schlüssel" options={layouts} value={layout} change={setLayout}/>}
            {!rhythmOnly && <>
              <Choice label="Stimmlage" options={profiles} value={voice} change={v => { touched.current = true; setVoice(v) }}/>
              <Choice label="Oktave" value={octave} options={{adapt_to_voice:'An Stimme anpassen',strict:'Wie notiert'}} change={setOctave}/>
              <Choice label="Stufen" value={hint} options={hints} change={setHint}/>
            </>}
            {!wait && <div className="tempo-row">
              <span>Tempo</span>
              <button className="icon-button" aria-label="Langsamer" disabled={bpm<=40} onClick={() => setBpm(bpm-4)}><Minus size={18}/></button>
              <output>{bpm} BPM</output>
              <button className="icon-button" aria-label="Schneller" disabled={bpm>=160} onClick={() => setBpm(bpm+4)}><Plus size={18}/></button>
            </div>}
            {!rhythmOnly && <Switch label="Live-Notensystem" value={live} change={setLive}/>}
          </fieldset>
        </BottomSheet>
      </div>
    </div>
  </main>
}
