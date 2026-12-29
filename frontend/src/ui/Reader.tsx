import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Mic, Minus, Play, Plus, SlidersVertical, Square, X } from 'lucide-react'
import { readEnsemble } from '../core/musicXmlParser'
import { audibleGain, holdDrill, mixPreset, type ChoirMode } from '../core/loopController'
import { clampMeasureRange, planPerformance, visualNotes } from '../core/performance'
import { formatVerseSummary, listScoreVerses, normalizeVerses, toggleVerse } from '../core/verseFilter'
import type { SetlistNavigation } from './SetlistsView'
import { pieceDefaults, pieceStore, readerDefaults, readerStore } from '../storage/preferences'
import { usePreference } from './usePreference'
import type { Recording } from '../audio/takeRecorder'
import { ChoirControls } from './ChoirControls'
import { hintForRun } from '../core/reading'
import type { SingingVoice } from '../core/pitchSmoothing'
import { ScoreSession } from '../audio/scoreSession'
import { readVoice, saveVoice, type VoiceSettings } from '../storage/voiceProfile'
import { readStrictness, saveStrictness } from '../storage/scoringSettings'
import { PieceMenu } from './PieceTools'
import { BarEditor } from './BarEditor'
import { NoteMarkPopover, type PickedNote } from './NoteMarkPopover'
import { editablePiece,readMarks,saveMarks,savePiece } from '../storage/pieces'
import type { ScoreAnnotation } from '../core/types'
import type { Selection } from '../core/editor'
import type { LoopRange } from '../core/choirEditor'
import { ScanReport } from './ScanSheet'
import { BottomSheet } from './BottomSheet'
import { MiniStaff } from './MiniStaff'
import { ScoreView } from './ScoreView'
import { filterAnnotationsForDisplay, hasDirectorAnnotations } from '../core/annotations'
import { clampReaderBpm } from '../core/conductorTools'
import { activeCounts, hasCompoundSixEight } from '../core/counting'
import { formatTransposeSemitones } from '../core/setlists'
import { defaultStrictness, type Assessment, type Report, type Strictness } from '../core/scoringEngine'
import { AssessmentSheet } from './AssessmentSheet'
import { TapTempoBox } from './ConductorControls'
import { PitchRibbon, type TracePoint } from './PitchRibbon'
import type { Piece } from './Library'
import { useConductorTools, useDirectorMarksVisible } from './useConductorTools'
import { useScreenWakeLock } from './useScreenWakeLock'
import './reader.css'

const profiles = { bass:'Bass', tenor:'Tenor', alto:'Alt', soprano:'Sopran' }
const layouts = { treble:'Violinschlüssel', bass:'Bassschlüssel', combined_alternate:'Schlüsselwechsel', combined_grand_staff:'Großes System' }
const hints = { off:'Aus', numbers_1_7:'1–7', solfege_do_re_mi:'Do–Re–Mi', auto_fade_hints:'1–7 im ersten Durchlauf' }
const rehearsal = {phrase_loop:'Phrasen-Loop',guided_fadeout:'Führung ausblenden',exam_run:'Prüfungs-Durchlauf',friction_hold:'Reibung & Halten'}
const modes = { ...rehearsal, wait:'Warten', listen:'Klavier anhören', sing:'Singen mit Bewertung', ta:'Rhythmus · Ta', clap:'Rhythmus · Klatschen' }
const counting = { off:'Aus', quarter:'Grob', eighth:'Alle' }
const levels: Record<Strictness,string> = { relaxed:'Locker', choir:'Chor', precise:'Präzise' }
const help = {
  phrase_loop:'Höre die Phrase und singe nach dem Vorzählen. Stoppen öffnet die letzte vollständige Auswertung.',
  guided_fadeout:'Singe dreimal. Erst führt deine Stimme deutlich, dann leise. Im dritten Durchlauf hörst du nur die Begleitung.',
  exam_run:'Singe das ganze Stück ohne Führungsstimme. Tippe danach in der Auswertung auf einen Takt zum Nachüben.',
  friction_hold:'Höre den Anfangston und halte ihn nach dem Vorzählen acht Schläge gegen die bewegte zweite Stimme.',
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

const strictnessStore={read:readStrictness,save:saveStrictness}

export function Reader({piece, back, resetFilter,preview,updated,notice,setlist,initialStand,onStandClose}: {piece: Piece, updated?:(piece:Piece)=>void, preview?:boolean, notice?:string, setlist?:SetlistNavigation, initialStand?:boolean, onStandClose?:()=>void, back: () => void, resetFilter?:()=>void}) {
  const [editing,edit]=useState(false)
  const [pencilMode,setPencilMode]=useState(false)
  const [pickedNote,setPickedNote]=useState<PickedNote>()
  const [at,setAt]=useState<Selection>()
  const [marks,setMarks]=useState<ScoreAnnotation[]>([])
  const [entryPoint,setEntryPoint]=useState(1)
  const id=piece.id??piece.title
  useEffect(()=>{
    let closed=false
    void readMarks(id).then(items=>{if (!closed && Array.isArray(items)) setMarks(items)}).catch(()=>{})
    return ()=>{closed=true}
  },[id])
  const original=useMemo(()=>readEnsemble(piece.xml,{scan:!!piece.report}),[piece])
  const availableVerses=useMemo(()=>listScoreVerses(piece.xml),[piece.xml])
  const choir=original.tracks.length>1
  const localStore=useMemo(()=>pieceStore(piece.id??piece.title,original,availableVerses),[piece,original,availableVerses])
  const global=usePreference(readerStore,readerDefaults)
  const local=usePreference(localStore,pieceDefaults)
  const rating=usePreference(strictnessStore,defaultStrictness)
  const {enabled:conductorTools}=useConductorTools()
  const {visible:directorMarksVisible,setVisible:setDirectorMarksVisible}=useDirectorMarksVisible()
  const hasDirectorMarks=useMemo(()=>hasDirectorAnnotations(marks),[marks])
  const visibleMarks=useMemo(
    ()=>filterAnnotationsForDisplay(marks,directorMarksVisible),
    [marks,directorMarksVisible],
  )
  const [profile,setProfile]=useState<VoiceSettings>()
  const [audition,setAudition] = useState(!!preview)
  const mode = audition ? 'listen' : global.value.mode
  function stopPlayback() {
    if (!session.current && !active) return
    session.current?.stop()
    session.current = null
    setActive(false)
  }
  function selectMode(mode:typeof global.value.mode) {
    stopPlayback()
    setAudition(false)
    global.change({mode})
  }
  const {octave,hint,zoom,all,showLyrics,ramp,target,countMode,fade,beatVisible,click,subdivision,accompany,ribbon,bpm,live}=global.value
  const {trackId,transpose,from,to,verses,custom,record}=local.value
  const loop=!!local.value.loop
  const pieceSwitchKey=(piece.id??piece.title)+':'+(setlist?.setlistId??'')+':'+(setlist?.index??-1)
  const [sessionVersesState,setSessionVersesState]=useState<{key:string,verses:number[]|null}>(
    ()=>({key:pieceSwitchKey,verses:setlist?.verses??null}),
  )
  const sessionVerses=sessionVersesState.key===pieceSwitchKey ? sessionVersesState.verses : (setlist?.verses??null)
  const effectiveVerses=setlist?sessionVerses:verses
  const activeVerses=useMemo(()=>normalizeVerses(effectiveVerses,availableVerses),[effectiveVerses,availableVerses])
  const mapTranspose=setlist?.transposeSemitones??0
  const [sessionTransposeState,setSessionTransposeState]=useState<{key:string,value:number}>(
    ()=>({key:pieceSwitchKey,value:mapTranspose}),
  )
  const effectiveTranspose=setlist
    ? (sessionTransposeState.key===pieceSwitchKey ? sessionTransposeState.value : mapTranspose)
    : transpose
  function changeTranspose(next:number) {
    if (setlist) setSessionTransposeState({key:pieceSwitchKey,value:next})
    else local.change({transpose:next})
  }
  function changeVerses(next:number[]|null) {
    const normalized=normalizeVerses(next,availableVerses)
    if (setlist) setSessionVersesState({key:pieceSwitchKey,verses:normalized})
    else local.change({verses:normalized})
  }
  const voice=(choir||piece.scanVoice?local.value.voice:undefined)??piece.scanVoice??profile?.voice??global.value.voice??'bass'
  const layout=global.value.layout??(voice==='bass'||voice==='tenor'?'bass':'treble')
  const strictness=rating.value
  const saveError=global.failed||local.failed||rating.failed
  const [run, setRun] = useState(1)
  const wait = mode==='wait'
  const training:ChoirMode|undefined = Object.hasOwn(rehearsal,mode)?mode as ChoirMode:undefined
  const assessment: Assessment | null = mode==='listen' || mode==='wait' ? null : mode==='ta'||mode==='clap'?mode:'sing'
  const [recording,setRecording]=useState<Recording>()
  const [stage,setStage]=useState<{preview:boolean,pass:number,bpm:number,last?:number}>()
  const rhythmOnly = mode==='ta' || mode==='clap'
  const [report,setReport] = useState<Report>()
  const [pulse,setPulse] = useState<{number:number,total:number,lead:boolean}>()
  const [reminder,setReminder] = useState(false)
  const points = useRef<TracePoint[]>([])
  const [active, setActive] = useState(false)
  const [ready, setReady] = useState(false)
  const [done, setDone] = useState(false)
  const [message, setMessage] = useState(notice ?? '')
  useEffect(() => { if (notice) setMessage(notice) }, [notice])
  const prevSwitchKey=useRef(pieceSwitchKey)
  useEffect(()=>{
    if (prevSwitchKey.current===pieceSwitchKey) return
    prevSwitchKey.current=pieceSwitchKey
    stopPlayback()
    reset()
    setEntryPoint(1)
    setIndex(0)
    edit(false)
    setPencilMode(false)
    setPickedNote(undefined)
    setAt(undefined)
    setSessionVersesState({key:pieceSwitchKey,verses:setlist?.verses??null})
    setSessionTransposeState({key:pieceSwitchKey,value:setlist?.transposeSemitones??0})
  },[pieceSwitchKey,setlist?.verses,setlist?.transposeSemitones])
  function navigateSetlist(nextIndex:number) {
    if (!setlist) return
    stopPlayback()
    reset()
    setEntryPoint(1)
    setIndex(0)
    edit(false)
    setPencilMode(false)
    setPickedNote(undefined)
    setAt(undefined)
    setlist.onNavigate(nextIndex)
  }
  const [error, setError] = useState('')
  const [index, setIndex] = useState(0)
  const [playingNote,setPlayingNote]=useState<{cursor:number,measure:number}>()
  const [note, setNote] = useState('')
  const session = useRef<ScoreSession | null>(null)
  const degree = rhythmOnly ? 'off' : hintForRun(hint,run)
  const focus=trackId??original.tracks.find(t=>t.role===voice && t.notes.some(n=>n.midi!==null))?.id??original.active
  const friction=mode==='friction_hold'
  const hydrated=profile && global.ready && local.ready && rating.ready
  const score=useMemo(()=>{
    if (!hydrated) return original
    const ensemble=readEnsemble(piece.xml,{
      scan:!!piece.report,editing,layout:piece.builtIn?layout:undefined,voice,octave:editing?'strict':octave,
      hints:editing?'off':degree,active:focus,all,showLyrics,verses:editing?null:activeVerses,transpose:editing?0:effectiveTranspose,
    })
    if (!friction) return ensemble
    const midi=ensemble.notes.find(n=>n.midi!==null)?.midi??original.notes.find(n=>n.midi!==null)!.midi!
    return holdDrill(midi)
  },[piece,layout,voice,octave,degree,focus,all,showLyrics,activeVerses,effectiveTranspose,friction,hydrated,original,editing])
  const ensembleMix=choir && !friction
  const selected=score.tracks.find(t=>t.id===score.active)!
  const visibleTracks=useMemo(()=>(all && ensembleMix ? score.tracks : [selected]).map(t=>t.id),[all,score,selected,ensembleMix])
  const displayedParts=useMemo(()=>piece.report && !friction ?
    (all?score.tracks:[selected]).map(t=>t.sourcePartId) : undefined,[piece,friction,all,score,selected])
  const standOptions=useMemo(()=>({
    active:score.active,
    all,
    layout:piece.builtIn?layout:undefined,
    transpose:editing?0:effectiveTranspose,
    showLyrics,
    voice,
    octave:(editing?'strict':octave) as typeof octave,
    hints:(editing?'off':degree) as typeof degree,
    scan:!!piece.report,
  }),[score.active,all,piece.builtIn,layout,editing,effectiveTranspose,showLyrics,voice,octave,degree,piece.report])
  const mix=ensembleMix && custom ? custom : mixPreset(score.tracks,score.active,friction?'karaoke':'focus')
  const range=clampMeasureRange(from,to,score.bars.length)
  const lastMeasure=range.to
  const playing=mode==='listen'||!!training||(mode==='sing'&&(choir||accompany||record))
  function selectTrack(id:string) {
    const role=score.tracks.find(t=>t.id===id)!.role
    local.change({trackId:id,custom:undefined,voice:role==='custom'||role==='piano'?voice:role})
  }
  useScreenWakeLock(active)
  useEffect(() => {
    let closed = false
    void readVoice().catch(()=>undefined).then(saved => {
      if (!closed) setProfile(saved??{voice:'bass'})
    })
    return () => { closed = true; session.current?.stop() }
  }, [])

  function jump(measure:number) {
    reset()
    edit(false)
    setPencilMode(false)
    setPickedNote(undefined)
    setEntryPoint(measure)
    if (mode==='phrase_loop' || range.isPartial) {
      local.change({from:measure,to:measure>range.to?undefined:range.to})
    }
    setIndex(Math.max(0,score.notes.findIndex(n=>n.measure>=measure)))
  }
  function clearRange() {
    stopPlayback()
    reset()
    setEntryPoint(1)
    local.change({from:1,to:undefined,loop:false})
  }
  async function save(next:Piece,items:ScoreAnnotation[],nextLoop?:LoopRange) {
    if (piece===next) await saveMarks(id,items)
    else {
      await savePiece(next,items)
      if (nextLoop) {
        const nextSettings={...local.value,...nextLoop}
        await localStore.save(nextSettings)
        local.save(nextSettings)
      }
      reset()
      setEntryPoint(1)
      updated?.(next)
    }
    setMarks(items)
  }
  function toggleEdit(enabled:boolean) {
    reset()
    setEntryPoint(1)
    setPencilMode(false)
    setPickedNote(undefined)
    edit(enabled)
  }
  function togglePencil(enabled:boolean) {
    reset()
    setEntryPoint(1)
    edit(false)
    setPickedNote(undefined)
    setPencilMode(enabled)
  }
  function restore() {
    reset()
    setRun(1)
    setAudition(false)
    global.save(readerDefaults)
    local.save(pieceDefaults)
    rating.save(defaultStrictness)
    resetFilter?.()
  }

  function reset() {
    points.current = []
    setReport(undefined)
    setRecording(undefined)
    setStage(undefined)
    setPulse(undefined)
    setReminder(false)
    setIndex(0)
    setPlayingNote(undefined)
    setDone(false)
    setMessage('')
    setNote('')
  }

  function toggle(retry?:number) {
    if (active && (training || (loop && !!assessment))) {
      session.current?.finishPass()
      return
    }
    reset()
    if (active) {
      session.current?.stop()
      session.current = null
      setActive(false)
      return
    }
    setPencilMode(false)
    setPickedNote(undefined)
    const kind=retry?'phrase_loop':training
    const startBar=kind==='phrase_loop'?(retry??range.from):friction?1:range.isPartial?range.from:entryPoint
    const endBar=kind==='phrase_loop'?(retry??range.to):friction?score.bars.length:range.isPartial?range.to:score.bars.length
    const phrase=planPerformance(score,mode==='listen',startBar,endBar)
    if (!phrase.notes.some(n=>n.midi!==null)) {
      setMessage('Wähle einen Abschnitt mit mindestens einem Ton.')
      return
    }
    if (retry) {
      global.change({mode:'phrase_loop',ramp:false})
      local.change({from:retry,to:retry})
    }
    setActive(true)
    const backing=playing && (choir || (kind!=='phrase_loop' && mode!=='sing') || accompany)
    if (assessment && (backing || click || kind==='phrase_loop')) setReminder(headphoneHint())
    const visual=wait?phrase.notes:visualNotes(phrase.notes)
    setPlayingNote(visual[0])
    const player = new ScoreSession({
      visual:visual.length===phrase.notes.length?undefined:visual,
      notes:phrase.notes, bars:phrase.bars, bpm, voice, wait, loop:!kind && !friction && loop, live:live&&!rhythmOnly&&mode!=='listen', sing:setNote,
      tracks:playing?phrase.tracks:[],focus:score.active,mode:kind,record:record&&assessment==='sing',
      mix:backing?mix:mix.map(c=>({...c,volume:0})),
      target:kind==='phrase_loop'&&ramp&&!retry?Math.max(target,bpm):undefined,
      assessment, strictness, click:click&&!wait, subdivision, latency:profile?.offset??60,
      stage(preview,pass,speed,last) {
        if (pass>1) setRun(pass)
        setStage({preview,pass,bpm:speed,last})
        setPulse(undefined)
        setNote('')
        points.current=[]
      },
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
      move: next => flushSync(() => setPlayingNote(visual[next])),
      finish(problem, result, audio) {
        session.current = null
        setActive(false)
        setNote('')
        setPulse(undefined)
        setReminder(false)
        setReport(result)
        setRecording(audio)
        setStage(undefined)
        if (!problem && !result && assessment) { setIndex(0); return }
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
  if (!hydrated) return null
  const tools={piece,marks,editing,edit:toggleEdit,pencilMode,togglePencil,save,legacyScan:original.legacyScan}
  if (at) return <BarEditor {...tools} at={at} loop={{from,to}} bpm={bpm} showLyrics={showLyrics} tracks={original.tracks} close={()=>{setAt(undefined);edit(false)}}/>
  const shown=(active||done) && playingNote?playingNote:score.notes[index]
  const status = done ? 'Geschafft' : active ? 'Takt ' + shown?.measure :
    entryPoint>1 && !friction ? 'Ab Takt '+entryPoint : assessment ? modes[mode] : piece.builtIn ? layouts[layout] : ensembleMix ? 'Chorprobe' : selected.label
  const start = mode==='listen' ? 'Abspielen' : rhythmOnly ? (mode==='ta'?'Ta singen':'Klatschen') : 'Singen'
  const soloNames=ensembleMix?score.tracks.filter((_,i)=>mix[i]?.solo).map(t=>t.label):[]
  const allMuted=ensembleMix && score.tracks.every((_,i)=>audibleGain(mix[i]!,mix)===0)
  const mixSummary=!ensembleMix?'Klavier':allMuted?'Alle Stimmen stumm':soloNames.length?'Solo · '+soloNames.join(', '):
    selected.label+(custom?' · Eigene Mischung':' · Fokus-Mix')
  const exportLoop=range.isPartial ? {from:range.from,to:range.to} : undefined
  const showLoopBadge=!training && !friction && loop
  const showRangePill=!friction && (range.isPartial || showLoopBadge)
  const rangeLabel=range.isPartial
    ?(range.from===range.to?'Takt '+range.from:'Takte '+range.from+'–'+range.to)
    :'Wiederholen'
  const rangePillText=showLoopBadge ? rangeLabel+' · ↻' : rangeLabel
  const showRibbon = active && assessment==='sing' && ribbon && !stage?.preview
  const showStaff = active && live && !rhythmOnly && mode!=='listen' && !stage?.preview
  const showBeat = active && pulse && (pulse.lead || beatVisible)
  return <main className="reader" data-playing={active}>
    <div className="score-head">
      <button className="icon-button" aria-label={setlist?'Zurück zur Mappe':'Zur Bibliothek'} onClick={()=>{stopPlayback();back()}}><ArrowLeft /></button>
      <h1 className="font-editorial">{piece.title}</h1>
      <button className="icon-button" aria-label="Noten verkleinern" disabled={zoom <= 0.75} onClick={() => global.change({zoom:zoom-.125})}><Minus size={20}/></button>
      <button className="icon-button" aria-label="Noten vergrößern" disabled={zoom >= 1.5} onClick={() => global.change({zoom:zoom+.125})}><Plus size={20}/></button>
      <PieceMenu {...tools} jump={jump} disabled={active||friction} xml={score.xml} tracks={visibleTracks}
        visibleMarks={visibleMarks}
        hasDirectorMarks={hasDirectorMarks}
        mapTranspose={setlist && effectiveTranspose !== 0 ? effectiveTranspose : 0}
        scoreTracks={friction?undefined:score.tracks}
        currentMeasure={shown?.measure ?? entryPoint}
        hasSixEight={hasCompoundSixEight(score.bars)}
        onApplyBpm={nextBpm=>global.change({bpm:clampReaderBpm(nextBpm)})}
        activeTrackLabel={choir?selected.label:undefined}
        availableVerses={availableVerses}
        isSetlistOverride={!!setlist}
        initialStand={initialStand}
        onStandClose={onStandClose}
        setlist={setlist?{name:setlist.setlistName,index:setlist.index,total:setlist.total,onNavigate:navigateSetlist}:undefined}
        onChangeVerses={changeVerses}
        audioExport={friction?undefined:{
          title:piece.title,score,mix,bpm,transpose:effectiveTranspose,
          voiceLabel:ensembleMix?selected.label:undefined,
          mixSummary,loop:exportLoop,preferLoop:mode==='phrase_loop',stopPlayback,
        }}
        standOptions={standOptions}
        selection={{active:score.active,all,layout:piece.builtIn?layout:undefined,transpose:effectiveTranspose,showLyrics,verses:activeVerses}}/>
    </div>
    <ScoreView editing={editing||pencilMode} selectedNote={pencilMode?pickedNote:undefined} tracks={visibleTracks} annotations={friction?[]:visibleMarks}
      hit={active||friction?undefined:(measure,staff,entry)=>{
        const track=visibleTracks[staff]??selected.id
        const trackInfo=score.tracks.find(t=>t.id===track)
        const part=trackInfo?.sourcePartId
        if (original.legacyScan) {
          setError('Dieser ältere Scan hat versetzte Stimmen. Bitte für die Taktprüfung neu scannen.')
          return
        }
        if (pencilMode) {
          setError('')
          setPickedNote({measure,staff,entry,trackId:track,trackLabel:choir?trackInfo?.label:undefined})
          return
        }
        if (editing||piece.report?.flaggedMeasures.some(f=>f.measure===measure && (!f.voiceId||f.voiceId===part)))
          setAt({measure,track,index:entry})
      }} parts={displayedParts} scan={friction?undefined:piece.report} dim={ensembleMix&&all} measure={shown?.measure} xml={score.xml} bars={score.bars} report={report} counts={activeCounts(countMode,fade,run)}
      index={shown?.cursor??0} zoom={zoom} ready={setReady} failed={setError}/>
    {pencilMode && pickedNote && !active && !friction && (
      <NoteMarkPopover
        target={pickedNote}
        marks={marks}
        onChangeMarks={next=>save(piece,next)}
        onClose={()=>setPickedNote(undefined)}
      />
    )}
    {editing || pencilMode ? <div className="editing-bar">
      <span>{error || (pencilMode ? 'Bleistift aktiv · Note tippen' : editablePiece(piece) ? 'Bearbeiten · Note antippen' : 'Bleistift · Note antippen')}</span>
      <button onClick={()=>pencilMode?togglePencil(false):toggleEdit(false)}>Fertig</button>
    </div> : <div className="score-controls">
      {(showStaff || showRibbon) && <div className="live-reference">
        {showStaff && <MiniStaff voice={voice} note={note}/>}
        {showRibbon && <PitchRibbon points={points} strictness={strictness}/>}
      </div>}
      {error || message ? <p role="alert">{error || message}</p> : report ? <AssessmentSheet report={report} recording={recording} practice={mode==='exam_run'?toggle:undefined} /> :
        <div className="score-status-row">
          {active && training && stage?.preview ? <p role="status">{reminder?'Kopfhörer empfohlen':stage.last!==undefined?'Zuletzt '+stage.last+' %':'Vorhören'} · {stage.bpm} BPM</p> :
          showBeat && pulse ? <div className="pulse-row" data-lead={pulse.lead}>
            {training && !pulse.lead && stage && <span>{stage.pass}. Runde · {stage.bpm} BPM</span>}
            {pulse.lead && <span>{reminder?'Kopfhörer empfohlen':'Vorzählen'}</span>}
            {pulse.total <= 8 ? Array.from({length:pulse.total},(_,i) =>
              <span className="beat-number" data-current={pulse.number===i+1} key={i}>{i+1}</span>)
              : <span>{pulse.number} / {pulse.total}</span>}
          </div> : <p role="status">{ready ? (setlist ? setlist.setlistName + ' · ' : '') + status + (rhythmOnly ? '' : ' · ' + (ensembleMix ? selected.label : profiles[voice])) + (wait ? '' : ' · '+bpm+' BPM') + (setlist && effectiveTranspose !== 0 ? ' · ' + formatTransposeSemitones(effectiveTranspose) + ' (Mappe)' : '') + (showLyrics && activeVerses ? ' · '+formatVerseSummary(activeVerses) : '') : 'Noten werden gesetzt …'}</p>}
          {setlist && setlist.total > 1 && (
            <div className="setlist-nav-pill" role="group" aria-label={'Mappe ' + setlist.setlistName}>
              <button type="button" disabled={setlist.index <= 0} aria-label="Vorheriges Stück"
                onClick={() => navigateSetlist(setlist.index - 1)}>
                <ChevronLeft size={16} />
              </button>
              <span className="setlist-nav-pos">{setlist.index + 1}/{setlist.total}</span>
              <button type="button" disabled={setlist.index >= setlist.total - 1} aria-label="Nächstes Stück"
                onClick={() => navigateSetlist(setlist.index + 1)}>
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {showRangePill && (
            <button type="button" className="range-pill"
              aria-label="Takt-Bereich und Wiederholung zurücksetzen"
              onClick={clearRange}>
              <span>{rangePillText}</span>
              <X size={15} aria-hidden="true"/>
            </button>
          )}
        </div>}
      <div className="score-actions">
        <div className="mode-choice" role="group" aria-label="Übungsmodus"
          style={{ '--pill-index': wait ? 0 : 1, '--pill-count': 2 } as CSSProperties}>
          <button aria-pressed={wait} disabled={active} onClick={() => {reset(); selectMode('wait')}}>Warten</button>
          <button aria-pressed={!wait} disabled={active} onClick={() => {reset(); selectMode('listen')}}>Im Takt</button>
        </div>
        <button className="primary" aria-label={active ? 'Stoppen' : start} disabled={!ready && !active} onClick={()=>toggle()}>
          {active ? <Square size={18} fill="currentColor"/> : mode!=='listen' ? <Mic size={22}/> : <Play size={18} fill="currentColor"/>}
          <span>{active ? 'Stoppen' : start}</span>
        </button>
        <BottomSheet title="Stimmen-Mixer" trigger={<button className="mixer-button" aria-label="Stimmen-Mixer"><SlidersVertical size={18}/><span>Mixer</span></button>}>
          <p>{active ? ensembleMix && playing ? 'Passe die Mischung während der Probe an.' : 'Stoppe die Übung, um die Einstellungen zu ändern.' :
            choir && mode==='listen'?'Höre die Stimmen zusammen oder einzeln über den Mixer.':help[mode]}</p>
          {piece.report && <ScanReport report={piece.report} tracks={original.tracks}/>}
          {ensembleMix && playing && <ChoirControls tracks={score.tracks} focus={score.active}
            playing={active} forced={mode==='guided_fadeout'||mode==='exam_run'} mix={mix}
            change={next=>{local.change({custom:next,trackId:score.active});session.current?.updateMix(next)}}/>}
          <fieldset className="practice-options reader-options" disabled={active || !local.storeReady} onChange={() => {reset(); setRun(1)}}>
            <Choice label="Training" options={choir?{...modes,listen:'Chor anhören'}:modes} value={mode} change={selectMode}/>
            {assessment && <Choice label="Bewertungsstrenge" options={levels} value={strictness} change={rating.save}/>}
            {ensembleMix && <>
              <Choice label="Meine Stimme" value={score.active} change={selectTrack}
                options={Object.fromEntries(score.tracks.map(t=>[t.id,t.label]))}/>
              <Switch label="Alle Stimmen zeigen" value={all} change={all=>global.change({all})}/>
            </>}
            {!friction && score.bars.length>1 && <>
              <label>Von Takt<select value={range.from} onChange={e=>{
                stopPlayback()
                const n=Number(e.target.value)
                local.change({from:n,to:n>lastMeasure?n:to})
                setIndex(Math.max(0,score.notes.findIndex(note=>note.measure>=n)))
              }}>{score.bars.map((_,i)=><option key={i}>{i+1}</option>)}</select></label>
              <label>Bis Takt<select value={lastMeasure} onChange={e=>{
                stopPlayback()
                const n=Number(e.target.value)
                local.change({to:n>=score.bars.length?undefined:n})
              }}>
                {score.bars.map((_,i)=>i>=range.from-1 && <option key={i}>{i+1}</option>)}
              </select></label>
            </>}
            {!training && !friction && <Switch label="Abschnitt wiederholen" value={loop} change={v=>{stopPlayback();local.change({loop:v})}}/>}
            {mode==='phrase_loop' && <>
              <Switch label="Tempo-Rampe" value={ramp} change={ramp=>global.change({ramp})}/>
              {ramp && <>
                <label>Zieltempo<select value={Math.max(bpm,target)} onChange={e=>global.change({target:Number(e.target.value)})}>
                  {Array.from({length:161-bpm},(_,i)=><option key={i} value={bpm+i}>{bpm+i} BPM</option>)}
                </select></label>
                <p>Ab 85 % steigt das Tempo um 5 BPM. Nach einem erfolgreichen Durchlauf im Zieltempo endet die Probe.</p>
              </>}
            </>}
            {assessment==='sing' && <>
              <Switch label="Eigenaufnahme" value={record} change={record=>local.change({record})}/>
              {record && <p>Nur der letzte vollständige Durchlauf bleibt zum Vergleich im Arbeitsspeicher. Beim Neustart oder Verlassen wird er verworfen.</p>}
            </>}
            <label>{setlist && effectiveTranspose !== 0 ? 'Transposition (Mappe)' : 'Transposition'}<select value={effectiveTranspose} onChange={e=>changeTranspose(Number(e.target.value))}>
              {Array.from({length:13},(_,i)=><option key={i} value={i-6}>{i===6?'Original':(i>6?'+':'')+(i-6)+(Math.abs(i-6)===1?' Halbton':' Halbtöne')}</option>)}
            </select></label>
            {hasDirectorMarks && <Switch label="Chorleitungs-Hinweise" value={directorMarksVisible} change={setDirectorMarksVisible}/>}
            <Switch label="Text anzeigen" value={showLyrics} change={showLyrics=>global.change({showLyrics})}/>
            {showLyrics && availableVerses.length>=2 && <div className="reader-verses">
              <span className="reader-verses-label" id="reader-verses-label">
                Strophen{setlist ? ' · nur für diese Probe' : ''}
              </span>
              <div className="verse-pills" role="group" aria-labelledby="reader-verses-label">
                <button type="button" aria-pressed={activeVerses===null} onClick={()=>changeVerses(null)}>Alle</button>
                {availableVerses.map(v=>(
                  <button key={v} type="button" aria-label={'Strophe '+v}
                    aria-pressed={activeVerses!==null && activeVerses.includes(v)}
                    onClick={()=>changeVerses(toggleVerse(activeVerses,v,availableVerses))}>
                    {v}
                  </button>
                ))}
              </div>
            </div>}
            <Choice label="Zählzeiten" options={counting} value={countMode} change={countMode=>global.change({countMode})}/>
            {countMode!=='off' && hasCompoundSixEight(score.bars) && <p>6/8: 2er-Puls / 1–6</p>}
            {countMode!=='off' && <Switch label="Nur im ersten Durchlauf" value={fade} change={v=>{global.change({fade:v});setRun(1)}}/>}
            {!wait && <>
              <Switch label="Schläge anzeigen" value={beatVisible} change={beatVisible=>global.change({beatVisible})}/>
              <Switch label="Metronom" value={click} change={click=>global.change({click})}/>
              {click && <Switch label="Leiser Achtelklick" value={subdivision} change={subdivision=>global.change({subdivision})}/>}
            </>}
            {assessment==='sing' && <>
              {!choir && (!training || mode==='phrase_loop') && <Switch label="Klavierbegleitung" value={accompany} change={accompany=>global.change({accompany})}/>}
              <Switch label="Intonationskurve" value={ribbon} change={ribbon=>global.change({ribbon})}/>
            </>}
            {piece.builtIn && !friction && <Choice label="Schlüssel" options={layouts} value={layout} change={layout=>global.change({layout})}/>}
            {!rhythmOnly && <>
              <Choice label="Stimmlage" options={profiles} value={voice} change={(v:SingingVoice) => {
                if (choir||piece.scanVoice) local.change({voice:v})
                else {
                  const next={...profile,voice:v}
                  setProfile(next)
                  void saveVoice(next).catch(()=>{})
                  if (global.value.voice) global.change({voice:undefined})
                }
              }}/>
              {!choir && <Choice label="Oktave" value={octave} options={{adapt_to_voice:'An Stimme anpassen',strict:'Wie notiert'}} change={octave=>global.change({octave})}/>}
              <Choice label="Stufen" value={hint} options={hints} change={hint=>global.change({hint})}/>
            </>}
            {!wait && <div className="tempo-row">
              <span>Tempo</span>
              <button className="icon-button" aria-label="Langsamer" disabled={bpm<=40} onClick={() => global.change({bpm:Math.max(40,bpm-4)})}><Minus size={18}/></button>
              <output>{bpm} BPM</output>
              <button className="icon-button" aria-label="Schneller" disabled={bpm>=160} onClick={() => global.change({bpm:Math.min(160,bpm+4)})}><Plus size={18}/></button>
            </div>}
            {conductorTools && !wait && !friction && (
              <TapTempoBox
                hasSixEight={hasCompoundSixEight(score.bars)}
                onApplyBpm={nextBpm => global.change({ bpm: clampReaderBpm(nextBpm) })}
                compact
              />
            )}
            {!rhythmOnly && mode!=='listen' && <Switch label="Live-Notensystem" value={live} change={live=>global.change({live})}/>}
            {saveError && <p role="status">Die Auswahl gilt nur für diese Sitzung.</p>}
            <button className="restore-options" onClick={restore}>Standard wiederherstellen</button>
          </fieldset>
        </BottomSheet>
      </div>
    </div>}
  </main>
}
