import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bookmark, Delete, Ellipsis, Play, Plus, Square, Trash2, Undo2, Volume2, X } from 'lucide-react'
import { isBarNote } from '../core/annotations'
import { clearBarNoteMarks,clearBarRangeNoteMarks,completeChoir,copyBar,copyVerse,insertBar,pasteBar,removeBar,resizeReport,resizeReportRange,shiftLoop,shiftLoopRange,shiftMarks,shiftMarksRange,type BarClipboard,type LoopRange } from '../core/choirEditor'
import { NotePreview } from '../audio/notePreview'
import { BarPreview } from '../audio/barPreview'
import { barPreviewPlan } from '../core/performance'
import { annotationAfterDelete, appendBar, checkReport, correct, dottedBeats, durations, fitBaseDots, inspectBar, insertNote,
  isDraft, nextDots, noteValue, pitchMidi, pitchName, signatureAlter, splitTriplet, staffPitch, staffStep, type Change, type Pitch, type Selection } from '../core/editor'
import { editLyric, joinsRight, lyricLine, removeVerse, type Delimiter } from '../core/lyricEditor'
import { LyricPanel } from './LyricPanel'
import { changeExpression, expressionAt } from '../core/expression'
import { ExpressionPanel } from './ExpressionPanel'
import { readEnsemble } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import { editablePiece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { BarClefSheet } from './BarClefSheet'
import { BarRangeSheet, type BarRangeApplyResult } from './BarRangeSheet'
import { ScoreSignatureForm } from './ScoreSignatureForm'
import type { Tools } from './PieceTools'
import { FocusBar, Glyph } from './FocusBar'
import './editor.css'

interface EditorProps extends Tools {
  showLyrics?:boolean
  bpm?:number
  at:Selection
  loop?:LoopRange
  tracks:{id:string,label:string,role?:string}[]
  close:(saved?:boolean)=>void
}
const tabs=['Noten','Text','Notizen','Vortrag'] as const
const format=(v:number)=>Number(v.toFixed(3)).toLocaleString('de-DE')

function afterInsert(marks:ScoreAnnotation[],at:Selection,count=1) {
  const prefix=at.track+':'
  return marks.map(mark=>{
    if (mark.measure!==at.measure||!mark.noteId?.startsWith(prefix)) return mark
    const index=Number(mark.noteId.slice(prefix.length))
    return index>=at.index?{...mark,noteId:prefix+(index+count)}:mark
  })
}

export function BarEditor({at,loop,piece,tracks,marks,editing,edit,save,close,showLyrics=true,bpm=80,legacyScan}:EditorProps) {
  const editable=editablePiece(piece)
  const choir=editable && tracks.length>1
  const [guide,showGuide]=useState('')
  const [notice,notify]=useState('')
  const [clipboard,setClipboard]=useState<BarClipboard & {voiceShort?:string}>()
  const [configuring,setConfiguring]=useState(false)
  const [clefSheet,setClefSheet]=useState(false)
  const [rangeSheet,setRangeSheet]=useState(false)
  const [tab,setTab]=useState<typeof tabs[number]>(editable?'Noten':'Notizen')
  const [state,set]=useState(()=>{
    const initial=inspectBar(piece.xml,at)
    const index=initial.items.findIndex(n=>n.slot===at.index)
    return {xml:piece.xml,report:piece.report,marks,loop:loop??{from:1},at:{...at,index},length:1,rest:false,verse:'1',added:[] as string[]}
  })
  const history=useRef<{snapshot:typeof state,pending?:string}[]>([])
  const lastPitch=useRef<Selection|undefined>(undefined)
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [label,write]=useState('')
  const [draft,type]=useState<string>()
  const input=useRef<HTMLInputElement>(null)
  const editor=useRef<HTMLElement>(null)
  useEffect(()=>{
    const viewport=window.visualViewport
    const host=editor.current
    if (!viewport||!host) return
    function resizeViewport() {
      if (!host||!viewport) return
      host.dataset.keyboard=String(viewport.height<window.innerHeight-110 && host.querySelector('input')===document.activeElement)
      host.style.setProperty('--viewport-height',viewport.height+'px')
      host.style.setProperty('--viewport-top',viewport.offsetTop+'px')
    }
    viewport.addEventListener('resize',resizeViewport)
    viewport.addEventListener('scroll',resizeViewport)
    host.addEventListener('focusout',resizeViewport)
    return ()=>{
      viewport.removeEventListener('resize',resizeViewport)
      viewport.removeEventListener('scroll',resizeViewport)
      host.removeEventListener('focusout',resizeViewport)
    }
  },[])
  const audio=useRef(new NotePreview())
  const barAudio=useRef(new BarPreview())
  const [previewing,setPreviewing]=useState(false)
  useEffect(()=>()=>{
    audio.current.close()
    barAudio.current.close()
  },[])
  const {xml,report,at:cursor}=state
  const {measure,index,track}=cursor
  const hasReport=!!report
  useEffect(()=>{
    barAudio.current.stop()
    setPreviewing(false)
  },[measure,track,xml])
  const bar=useMemo(()=>inspectBar(xml,cursor),[xml,cursor])
  const canPreview=bar.items.some(n=>!!n.pitch) || (tracks.length>1 && /<pitch[\s>]/.test(xml))
  const reference=useMemo(()=>guide && guide!==track?inspectBar(xml,{measure,track:guide,index:-1}):undefined,
    [xml,measure,track,guide])
  const signs=useMemo(()=>expressionAt(xml,cursor),[xml,cursor])
  const item=bar.items[index]
  const pitch=item?.pitch
  useEffect(()=>{if (pitch) lastPitch.current=cursor},[cursor,pitch])
  const notes=editing && editable && tab==='Noten'
  const textMode=editing && editable && tab==='Text'
  const line=useMemo(()=>textMode?lyricLine(xml,track,state.verse):undefined,[textMode,xml,track,state.verse])
  const entries=line?.notes??[]
  const here=entries.filter(n=>n.at.measure===measure)
  const current=here.find(n=>n.at.index===index)??here[0]
  const position=current?entries.indexOf(current):-1
  const word=draft??current?.syllable?.text??''
  const verses=[...new Set([...(line?.verses??[]),...state.added,state.verse])].sort((a,b)=>a.localeCompare(b,'de',{numeric:true}))
  const captions=textMode?bar.items.map((item,i)=>{
    if (!item.pitch) return ''
    const syllable=here.find(n=>n.at.index===i)?.syllable
    const label=current?.at.index===i?word:syllable?.text
    return (label??'')+(joinsRight(syllable)?'-':'')+(syllable?.extend?'_':'')
  }):undefined
  const dirty=draft!==undefined && draft!==(current?.syllable?.text??'')
  const {remaining}=bar
  const group=item?.triplet
  const room=remaining>=.25
  const canAppend=notes && (choir || (!report && !bar.mismatch && !!bar.items.length))
  const last=measure===bar.count
  const nextLength=state.length<=remaining?state.length:[4,2,1,.5,.25].find(n=>n<=remaining)
  const length=group?.base??item?.beats??nextLength??state.length
  const {base,dots}=noteValue(length)
  const rest=item?!pitch:state.rest
  const reasons=report?.flaggedMeasures.filter(i=>i.measure===measure&&(!i.voiceId||i.voiceId===bar.part))
    .flatMap(i=>/Taktsumme|statt .*Schläge/.test(i.reason)?(bar.mismatch?[bar.message]:[]):[i.reason])??[]
  const canFit=(beats:number)=>group?(beats===.5||beats===1) && 2*(beats-group.base)<=Math.max(0,remaining):
    beats<=Math.max(remaining,0)+(item?.beats??0)
  const canSplit=!group && (item?.beats===1 || item?.beats===2)
  const nextDot=group?dots:nextDots(base,dots,canFit)
  const dotDisabled=!!group || (dots===0 && nextDot===0)
  const dotLabel=dots===2?'Doppelt punktiert':dots===1?'Einfach punktiert':'Punktierung aus'

  function stopPreview() {
    barAudio.current.stop()
    setPreviewing(false)
  }
  function play(p:Pitch|null|undefined) {
    if (!p) return
    stopPreview()
    void audio.current.play(pitchMidi(p)).catch(()=>warn('Ton konnte nicht abgespielt werden.'))
  }
  function togglePreview() {
    if (previewing) {
      stopPreview()
      return
    }
    const plan=barPreviewPlan(xml,track,measure,{choir:tracks.length>1,scan:hasReport})
    if (!plan) {
      notify('In diesem Takt gibt es noch keine Töne zum Vorhören.')
      return
    }
    audio.current.stop()
    warn('')
    setPreviewing(true)
    void barAudio.current.start(plan,bpm,{
      onEnd:()=>setPreviewing(false),
      onError:message=>{setPreviewing(false);warn(message)},
    })
  }
  function remember(before:typeof state,pending?:string) {
    history.current.push({snapshot:before,pending})
    if (history.current.length>80) history.current.shift()
  }
  function change(job:()=>Partial<typeof state>) {
    notify('')
    try {
      const next={...state,...job()}
      if (next.xml!==xml) {
        // Validate the new lane before showing it, including an empty last bar.
        inspectBar(next.xml,next.at)
        if (report && next.report===report && tab==='Noten') next.report=checkReport(report,next.xml,cursor,true)
      }
      remember(state)
      set(next)
      warn('')
      return true
    } catch (e) {warn(e instanceof Error?e.message:'Änderung nicht möglich.'); return false}
  }
  // Flush one whole syllable on navigation, tab change or save. Plain typing
  // only changes the local preview and never reparses a score per keystroke.
  function flush(delimiter?:Delimiter,value?:string) {
    if (!textMode || !current || (!dirty && !delimiter && value===undefined)) return xml
    return editLyric(xml,current.at,state.verse,value??word,delimiter)
  }
  function textChange(patch:Partial<typeof state>,delimiter?:Delimiter,value?:string,clear=false) {
    try {
      const updated=clear?removeVerse(xml,track,state.verse):flush(delimiter,value)
      const at=current?.at??cursor
      const deleting=clear||value===''
      if (updated!==xml || clear || (deleting && dirty)) remember({...state,at},deleting?draft:undefined)
      set({...state,xml:updated,at,...patch})
      type(undefined)
      warn('')
      return true
    } catch {warn('Silbe konnte nicht übernommen werden.');return false}
  }
  function move(direction:number,delimiter?:Delimiter,value?:string) {
    const next=entries[position+direction]
    if (textChange({at:next?.at??current!.at},delimiter,value) && !next && direction>0)
      input.current?.blur()
  }
  function undo() {
    notify('')
    if (draft!==undefined) {type(undefined);return}
    const prev=history.current.pop()
    if (prev) {set(prev.snapshot);type(prev.pending);warn('')}
  }
  function update(patch:Change) {
    change(()=>{
      const next=correct(xml,cursor,patch)
      return {xml:next,at:patch.remove?{...cursor,index:-1}:cursor,
        marks:patch.remove?annotationAfterDelete(state.marks,cursor):state.marks,
        length:patch.beats??state.length,rest:false}
    })
    play(patch.pitch)
  }
  function resize(beats:number) {
    if (item) update({beats})
    else set({...state,length:beats})
  }
  function insert(i:number,p:Pitch|null) {
    const at={...cursor,index:i}
    const beats=nextLength
    if (!beats) return
    change(()=>({xml:insertNote(xml,at,p,beats),at,length:beats,rest:false,marks:afterInsert(state.marks,at)}))
    play(p)
  }
  function tap(i:number,line:number) {
    warn('')
    notify('')
    if (textMode) {
      if (bar.items[i]?.pitch) {
        textChange({at:{...cursor,index:i}})
        input.current?.focus({preventScroll:true})
      }
      return
    }
    const current=bar.items[i]
    const target=staffPitch(line,bar.clef,bar.fifths)
    if (!current) {
      if (notes) insert(i,state.rest?null:target)
    } else if (notes && index===i && current.pitch && staffStep(current.pitch,bar.clef)!==line) {
      update({pitch:target})
    } else {
      set({...state,at:{...cursor,index:i},rest:false})
      play(current.pitch)
    }
  }
  function navigate(delta:number) {
    notify('')
    const at={...cursor,measure:measure+delta,index:-1}
    if (textMode) {textChange({at});return}
    if (at.measure>bar.count) change(()=>({xml:appendBar(xml),at,report:resizeReport(report)}))
    else {set({...state,at});warn('')}
  }
  function switchVoice(id:string) {
    if (id===track) return
    notify('')
    if (textChange({at:{measure,track:id,index:-1},rest:false}) && guide===id) showGuide(track)
  }
  function copyText() {
    if (!window.confirm('Strophe '+state.verse+' im ganzen Stück auf alle Stimmen kopieren? Text an gleichen Einsätzen wird ersetzt.')) return
    try {
      const source=flush()
      const next=copyVerse(source,track,state.verse)
      if (source!==xml) remember(state)
      remember({...state,xml:source})
      type(undefined)
      set({...state,xml:next})
      warn('')
      notify('Strophe '+state.verse+' an gleiche Einsätze kopiert.')
    } catch (e) {warn(e instanceof Error?e.message:'Kopieren fehlgeschlagen.')}
  }
  const voiceShort=(id:string)=>{
    const t=tracks.find(v=>v.id===id)
    return t?({soprano:'S',alto:'A',tenor:'T',bass:'B'} as Record<string,string>)[t.role??'']??t.label.slice(0,1):''
  }
  function copyMeasure() {
    if (!editable) return
    try {
      const clip=copyBar(xml,cursor)
      setClipboard({...clip,voiceShort:choir?voiceShort(track):undefined})
      warn('')
      notify('Takt '+measure+' kopiert.')
    } catch (e) {warn(e instanceof Error?e.message:'Takt konnte nicht kopiert werden.')}
  }
  function pasteMeasure() {
    if (!editable || !clipboard) return
    stopPreview()
    audio.current.stop()
    if (change(()=>({
      xml:pasteBar(xml,cursor,clipboard),
      at:{track,measure,index:-1},
      marks:clearBarNoteMarks(state.marks,track,measure),
    }))) {
      notify('Takt '+clipboard.sourceMeasure+' eingefügt.')
    }
  }
  function insertMeasure(target:number) {
    change(()=>({
      xml:insertBar(xml,target),at:{track,measure:target,index:-1},
      report:resizeReport(report,target,'insert'),
      marks:shiftMarks(state.marks,target,'insert'),
      loop:shiftLoop(state.loop,target,'insert',bar.count+1),
    }))
  }
  function applyBarRange(result:BarRangeApplyResult) {
    stopPreview()
    audio.current.stop()
    const {xml:nextXml,from,to,count,targetMeasure,mode,withoutLyrics}=result
    const ok=change(()=>{
      if (mode==='insert_after') {
        const insertAt=targetMeasure+1
        return {
          xml:nextXml,
          at:{track,measure:insertAt,index:-1},
          report:resizeReportRange(report,insertAt,count),
          marks:shiftMarksRange(state.marks,insertAt,count),
          loop:shiftLoopRange(state.loop,insertAt,count),
        }
      }
      return {
        xml:nextXml,
        at:{track,measure:targetMeasure,index:-1},
        marks:clearBarRangeNoteMarks(state.marks,track,targetMeasure,targetMeasure+count-1),
      }
    })
    if (ok) {
      const rangeText=from===to?'Takt '+from:'Takte '+from+'–'+to
      const actionText=mode==='insert_after'?'nach Takt '+targetMeasure+' eingefügt':'ab Takt '+targetMeasure+' überschrieben'
      notify((count===1?'1 Takt':count+' Takte')+' ('+rangeText+') '+actionText+(withoutLyrics?' (ohne Text).':'.'))
      setRangeSheet(false)
    }
  }
  function removeMeasure() {
    const prompt=choir
      ?'Takt '+measure+' in allen Stimmen samt Text und Notizen löschen?'
      :'Takt '+measure+' samt Text und Notizen löschen?'
    if (!window.confirm(prompt)) return
    change(()=>({
      xml:removeBar(xml,measure),at:{track,measure:Math.min(measure,bar.count-1),index:-1},
      report:resizeReport(report,measure,'remove'),
      marks:shiftMarks(state.marks,measure,'remove'),
      loop:shiftLoop(state.loop,measure,'remove',bar.count-1),
    }))
  }
  function annotate(type:ScoreAnnotation['type']) {
    const noteId=type==='breath_mark'?track+':'+index:undefined
    const mark={id:crypto.randomUUID(),type,measure,noteId,label:type==='breath_mark'?'V':label.trim()||'Einstieg'}
    change(()=>({marks:[...state.marks,mark]}))
    write('')
  }
  const hasBarNote=state.marks.some(m=>m.measure===measure && isBarNote(m))
  function removeBarNotes() {
    if (!hasBarNote) return
    change(()=>({marks:state.marks.filter(m=>!(m.measure===measure && isBarNote(m)))}))
  }
  async function finish() {
    stopPreview()
    wait(true)
    try {
      const source=flush()
      const xml=editable && source!==piece.xml?completeChoir(source):source
      if (isDraft(xml) && !isDraft(piece.xml)) throw Error('Bitte füge mindestens einen Ton ein.')
      if (!isDraft(xml) && xml!==piece.xml) {
        const parsed=readEnsemble(xml,{scan:!!report})
        if (parsed.tracks.length<tracks.length) throw Error('Bitte behalte mindestens einen Ton je Stimme.')
      }
      const checked=report && tab==='Noten' && report.flaggedMeasures.some(f=>f.measure===measure && (!f.voiceId||f.voiceId===bar.part))
        ?checkReport(report,xml,cursor,true):report
      const next=xml===piece.xml && checked===piece.report?piece:{...piece,xml,report:checked}
      const loopChanged=!!loop && (state.loop.from!==loop.from || state.loop.to!==loop.to)
      if (loopChanged) await save(next,state.marks,state.loop)
      else await save(next,state.marks)
      close(true)
    } catch(e) {warn(e instanceof Error?e.message:'Speichern fehlgeschlagen.'); wait(false)}
  }
  const canUndo = draft !== undefined || history.current.length > 0
  return <main className="reader composer" ref={editor} aria-label="Noten bearbeiten">
    <div className="bar-head">
      <button aria-label="Schließen" disabled={busy} onClick={()=>{
        if ((!history.current.length && !dirty) || window.confirm('Änderungen an diesem Blatt verwerfen?')) {
          stopPreview()
          close()
        }
      }}><X size={21}/></button>
      <button aria-label="Vorheriger Takt" disabled={measure===1||busy} onClick={()=>navigate(-1)}><ArrowLeft size={20}/></button>
      <div><h1 className="font-editorial">Takt {measure}</h1>
        <span className={remaining<0?'overfull':''}>{format(bar.actual)}{bar.expected?' / '+bar.expected:''} Schläge</span></div>
      <button aria-label={last?'Takt hinzufügen':'Nächster Takt'} disabled={busy||(last&&!canAppend)} onClick={()=>navigate(1)}>
        {last&&canAppend?<Plus size={22}/>:<ArrowRight size={20}/>}
      </button>
      {editing && (
        <button
          type="button"
          className="bar-undo"
          aria-label="Rückgängig"
          title="Rückgängig"
          disabled={busy || !canUndo}
          onClick={undo}
        >
          <Undo2 size={19}/>
        </button>
      )}
      {editable && !choir && notes && <label className="bar-menu" title="Takt"><Ellipsis size={19}/>
        <select aria-label="Takt" value="" disabled={busy} onChange={e=>{
          const action=e.target.value
          if (action==='copy') copyMeasure()
          else if (action==='paste') pasteMeasure()
          else if (action==='range') { stopPreview(); audio.current.stop(); setRangeSheet(true) }
          else if (action==='clef') { stopPreview(); audio.current.stop(); setClefSheet(true) }
          else if (action==='insert:before') insertMeasure(measure)
          else if (action==='insert:after') insertMeasure(measure+1)
          else if (action==='remove') removeMeasure()
          else if (action==='signature') { stopPreview(); audio.current.stop(); setConfiguring(true) }
        }}>
          <option value="" disabled>Takt</option>
          <option value="copy">Takt kopieren</option>
          <option value="paste" disabled={!clipboard}>
            {clipboard?'In diesen Takt einfügen (Takt '+clipboard.sourceMeasure+')':'In diesen Takt einfügen'}
          </option>
          <option value="range">Takte kopieren / einfügen …</option>
          <option value="clef">Schlüssel ab Takt {measure} …</option>
          <option value="insert:before">Takt davor einfügen</option>
          <option value="insert:after">Takt danach einfügen</option>
          <option value="remove" disabled={bar.count<=1}>Takt löschen …</option>
          {!legacyScan && <option value="signature">Tonart, Taktart & Schlüssel …</option>}
        </select>
      </label>}
      {editing && <button className="bar-save" disabled={busy} onClick={()=>void finish()}>Fertig</button>}
      {choir && editing && <section role="group" className="voice-strip" aria-label="Fokus-Stimme">
        {tracks.map(t=>{
          const short=({soprano:'S',alto:'A',tenor:'T',bass:'B'} as Record<string,string>)[t.role??'']??t.label.slice(0,1)
          return <button key={t.id} disabled={busy} title={t.label} aria-label={t.label} aria-pressed={t.id===track}
            onClick={()=>switchVoice(t.id)}>{short}</button>
        })}
        <label title="Stimmen und Takt"><Ellipsis size={19}/>
          <select aria-label="Stimmen und Takt" value="" disabled={busy} onChange={e=>{
            const action=e.target.value
            if (action==='copy') copyMeasure()
            else if (action==='paste') pasteMeasure()
            else if (action==='range') { stopPreview(); audio.current.stop(); setRangeSheet(true) }
            else if (action==='clef') { stopPreview(); audio.current.stop(); setClefSheet(true) }
            else if (action==='insert:before') insertMeasure(measure)
            else if (action==='insert:after') insertMeasure(measure+1)
            else if (action==='remove') removeMeasure()
            else if (action==='signature') { stopPreview(); audio.current.stop(); setConfiguring(true) }
            else if (action.startsWith('swap:')) update({swap:action.slice(5)})
            else showGuide(action.slice(6))
          }}>
            <option value="" disabled>Stimmen und Takt</option>
            <option value="guide:">Orientierung aus</option>
            {tracks.filter(t=>t.id!==track).map(t=><option key={t.id} value={'guide:'+t.id}>Orientierung · {t.label}</option>)}
            {notes && tracks.filter(t=>item?.swaps.includes(t.id)).map(t=>
              <option key={'swap'+t.id} value={'swap:'+t.id}>Tauschen mit {t.label}</option>)}
            {notes && <optgroup label="Aktiver Takt">
              <option value="copy">Takt kopieren</option>
              <option value="paste" disabled={!clipboard}>
                {clipboard?'In diesen Takt einfügen ('+(clipboard.voiceShort?clipboard.voiceShort+', ':'')+'Takt '+clipboard.sourceMeasure+')':'In diesen Takt einfügen'}
              </option>
              <option value="range">Takte kopieren / einfügen …</option>
              <option value="clef">Schlüssel ab Takt {measure} …</option>
            </optgroup>}
            {notes && <optgroup label="Alle Stimmen">
              <option value="insert:before">Takt davor einfügen (alle Stimmen)</option>
              <option value="insert:after">Takt danach einfügen (alle Stimmen)</option>
              <option value="remove" disabled={bar.count<=1}>Takt in allen Stimmen löschen …</option>
              {!legacyScan && <option value="signature">Tonart, Taktart & Schlüssel …</option>}
            </optgroup>}
          </select>
        </label>
      </section>}
    </div>
    <div className="focus-stage">
      <FocusBar bar={bar} reference={reference} signs={signs} selected={textMode?current?.at.index??-1:index} captions={captions} writable={notes} space={notes&&room} onTap={(i,line)=>{if(!busy)tap(i,line)}}/>
      <div className="focus-footer">
        <div className="focus-caption" aria-live="polite">
          {error?<span role="alert">{error}</span>:notice?<span>{notice}</span>:textMode?
            (!current?'Dieser Takt enthält nur Pausen oder ist leer. Gib unter „Noten“ einen Ton ein.':
            !showLyrics?'Liedtexte sind in der Leseansicht ausgeblendet. „Text anzeigen“ bleibt aus.':
            current.shared?'Gemeinsamer Liedtext für mehrere Stimmen.':
            'Leertaste für ein Wortende · Bindestrich für die nächste Silbe'):
            tab==='Vortrag'?(!item?'Note oder Pause im Takt auswählen':pitch?
              pitchName(pitch)+' · Erneut tippen zum Entfernen':'Pause · Fermate oder Wiederholung wählen'):
            reasons.length?reasons.join(' · '):
            notes && group?(group.base===.5?'Achteltriole':'Vierteltriole')+' · Wert gilt für alle drei':
            notes && canSplit?(item.beats===1?'Triole teilt in drei Achtel':'Triole teilt in drei Viertel'):
            notes?(last&&canAppend&&!room?'Takt voll · Mit + einen Takt anfügen':!item&&room?'Im gestrichelten Feld auf eine Linie oder dazwischen tippen':
            pitch?'Zum Verschieben dieselbe Spalte antippen':piece.title):piece.readOnly?'Schreibgeschützt · '+piece.title:piece.title}
        </div>
        <button type="button" className="bar-preview"
          aria-label={previewing?'Takt-Vorhören stoppen':'Takt vorhören'}
          aria-pressed={previewing}
          disabled={busy||!canPreview}
          onClick={togglePreview}>
          {previewing?<Square size={15} fill="currentColor"/>:<Play size={15} fill="currentColor"/>}
          <span>{previewing?'Stopp':'Takt'}</span>
        </button>
      </div>
    </div>
    <fieldset className="bar-dock" disabled={busy}>
      {!editing?<button className="bar-save" onClick={()=>edit(true)}>{editable?'Korrektur aktivieren':'Bleistift aktivieren'}</button>:<>
        <div className="bar-tabs" role="group" aria-label="Bearbeitungsbereich">
          {tabs.map(t=><button key={t} aria-pressed={tab===t} disabled={!editable&&t!=='Notizen'} onClick={()=>{
            if (t===tab || (textMode && !textChange({}))) return
            const last=lastPitch.current
            if (t==='Text' && !pitch && last?.track===track && last.measure===measure && bar.items[last.index]?.pitch)
              set({...state,at:last})
            warn('')
            notify('')
            setTab(t)
          }}>{t}</button>)}
          {notes && <button className="next-value" disabled={!item||!room}
            onClick={()=>set({...state,at:{...cursor,index:-1},rest:false})}>Nächster Wert</button>}
          {tracks.length>1 && !choir && <select aria-label="Stimme" value={track} onChange={e=>{
            const id=e.target.value
            if (id.startsWith('swap:')) update({swap:id.slice(5)})
            else textChange({at:{...cursor,track:id,index:-1}})
          }}>
            {tracks.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
            {notes && tracks.filter(t=>item?.swaps.includes(t.id)).map(t=>
              <option key={'swap'+t.id} value={'swap:'+t.id}>Tauschen mit {t.label}</option>)}
          </select>}
        </div>
        {notes && <div className="bar-rows">
          <div className="bar-values">
            {durations.slice(0,5).map(([v,,name])=>{
              const target=group?v:fitBaseDots(v,dots,canFit)
              return <button key={name} aria-label={name} aria-pressed={base===v}
                disabled={target===undefined||!canFit(target)} onClick={()=>{if(target!==undefined)resize(target)}}>
                <svg viewBox="-1.7 -3.2 3.4 5" aria-hidden="true"><Glyph beats={v} rest={rest}/></svg>{v===.25?'1/16':name}
              </button>
            })}
            <button aria-pressed={rest} onClick={()=>{
              if (item) update({pitch:pitch?null:staffPitch(4,bar.clef,bar.fifths)})
              else set({...state,rest:!rest})
            }}><svg viewBox="-1.7 -2.2 3.4 4.4" aria-hidden="true"><Glyph beats={1} rest/></svg>Pause</button>
            <button aria-label={dotLabel} aria-pressed={dots>0} disabled={dotDisabled}
              onClick={()=>resize(dottedBeats(base,nextDot))}>
              <span className="dot-glyph" aria-hidden="true">{dots===2?'··':'·'}</span>{dots===2?'Doppelt':'Punktiert'}
            </button>
          </div>
          <div className="bar-pitch">
            {[-1,0,1].map(delta=><button key={delta} disabled={!pitch} aria-label={delta?(delta<0?'Einen Schritt tiefer':'Einen Schritt höher'):'Ton vorhören'}
              onClick={()=>{if (pitch && delta) update({pitch:staffPitch(staffStep(pitch,bar.clef)+delta,bar.clef,bar.fifths)})
                else play(pitch)}}>
              {delta<0?<ArrowDown size={20}/>:delta>0?<ArrowUp size={20}/>:<><Volume2 size={17}/>{item?pitchName(pitch??null):'–'}</>}
            </button>)}
            {['♭','♮','♯'].map((sign,i)=>{
              const active=!!item?.explicit && pitch?.alter===i-1
              return <button key={sign} disabled={!pitch} aria-pressed={active} onClick={()=>{
                if (pitch) update({pitch:{...pitch,alter:active?signatureAlter(pitch.step,bar.fifths):i-1},explicit:!active})
              }}>{sign}</button>
            })}
          </div>
          <div className="bar-actions">
            <button aria-pressed={!!group} disabled={!!group} onClick={()=>change(()=>({
              xml:splitTriplet(xml,cursor),marks:afterInsert(state.marks,{...cursor,index:index+1},2),
            }))}>Triole</button>
            <button disabled={!item||!room||!!group} onClick={()=>insert(index+1,pitch??null)}><Plus size={17}/>Einfügen</button>
            <button disabled={!item} onClick={()=>update({remove:true})}><Delete size={17}/>Löschen</button>
          </div>
        </div>}
        {tab==='Vortrag' && editable && <ExpressionPanel key={track+':'+measure+':'+index}
          signs={signs} at={cursor} pitched={!!pitch}
          apply={(kind,target)=>{
            const addingSamePitchSlur=kind==='slur' && !signs.slur && (target??1)===1 && signs.samePitchNext
            if (change(()=>({xml:changeExpression(xml,cursor,kind,target)})) && addingSamePitchSlur) {
              notify('Tipp: Gleiche Töne verbindest du ohne neuen Anschlag mit dem Haltebogen.')
            }
          }}/>}
        {textMode && (current?<LyricPanel input={input} verse={state.verse} verses={verses}
          position={track+':'+measure+':'+current.at.index} value={word} present={!!current.syllable}
          previous={position>0} next={position<entries.length-1}
          change={v=>{notify('');type(v)}} move={move} copy={choir?copyText:undefined}
          choose={verse=>textChange({verse,added:verses.includes(verse)?state.added:[...state.added,verse]})}
          clear={()=>textChange({verse:'1',added:state.added.filter(v=>v!==state.verse)},undefined,undefined,true)}/>
          :null)}
        {tab==='Notizen' && <div className="bar-rows bar-notes">
          <input aria-label="Text der Markierung" placeholder="Refrain, leiser singen …" enterKeyHint="done"
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            maxLength={48} value={label} onChange={e=>write(e.target.value)}/>
          <div>
            <button disabled={!pitch} onClick={()=>annotate('breath_mark')}>V · Atemzeichen</button>
            <button onClick={()=>annotate('bookmark')}><Bookmark size={16}/>Lesezeichen</button>
          </div>
          <div className="bar-note-actions">
            <button aria-label="Taktnotiz löschen" disabled={!hasBarNote} onClick={removeBarNotes}>
              <Trash2 size={17}/>Notiz löschen
            </button>
            <button className="bar-save" disabled={!label.trim()} onClick={()=>annotate('pencil_note')}>Taktnotiz setzen</button>
          </div>
          <span role="status">{state.marks.filter(m=>m.measure===measure).map(m=>m.label).join(' · ')}</span>
        </div>}
      </>}
    </fieldset>
    {editable && !legacyScan && <BottomSheet title="Tonart, Taktart & Schlüssel" open={configuring}
      onOpenChange={open=>{if(!open) setConfiguring(false)}}>
      {configuring && <ScoreSignatureForm xml={xml} track={track}
        trackLabel={choir?tracks.find(t=>t.id===track)?.label:undefined} choir={choir}
        onCancel={()=>setConfiguring(false)}
        onApply={nextXml=>{
          stopPreview()
          audio.current.stop()
          if (change(()=>({xml:nextXml,at:{...cursor,index:-1}}))) {
            notify('Notenbild angepasst.')
            setConfiguring(false)
          }
        }}/>}
    </BottomSheet>}
    {editable && <BottomSheet title={'Schlüssel ab Takt '+measure} open={clefSheet}
      onOpenChange={open=>{if(!open) setClefSheet(false)}}>
      {clefSheet && <BarClefSheet xml={xml} track={track}
        trackLabel={choir?tracks.find(t=>t.id===track)?.label:undefined}
        measure={measure} fifths={bar.fifths} choir={choir}
        onCancel={()=>setClefSheet(false)}
        onApply={nextXml=>{
          stopPreview()
          audio.current.stop()
          if (change(()=>({xml:nextXml,at:{...cursor,index:-1}}))) {
            notify('Schlüssel ab Takt '+measure+' angepasst.')
            setClefSheet(false)
          }
        }}/>}
    </BottomSheet>}
    {editable && <BottomSheet title="Takte kopieren & einfügen" open={rangeSheet}
      onOpenChange={open=>{if(!open) setRangeSheet(false)}}>
      {rangeSheet && <BarRangeSheet xml={xml} track={track}
        trackLabel={choir?tracks.find(t=>t.id===track)?.label:undefined}
        choir={choir} measure={measure} barCount={bar.count}
        onCancel={()=>setRangeSheet(false)}
        onApply={applyBarRange}/>}
    </BottomSheet>}
  </main>
}
