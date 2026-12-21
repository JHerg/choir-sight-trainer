import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bookmark, Delete, Plus, Undo2, Volume2, X } from 'lucide-react'
import { NotePreview } from '../audio/notePreview'
import { annotationAfterDelete, appendBar, checkReport, correct, durations, inspectBar, insertNote,
  isDraft, pitchMidi, pitchName, signatureAlter, staffPitch, staffStep, type Change, type Pitch, type Selection } from '../core/editor'
import { readEnsemble } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import { ownPiece } from '../storage/pieces'
import type { Tools } from './PieceTools'
import { FocusBar, Glyph, noteValue } from './FocusBar'
import './editor.css'

interface EditorProps extends Tools {
  at:Selection
  tracks:{id:string,label:string}[]
  close:(saved?:boolean)=>void
}
const tabs=['Noten','Notizen'] as const
const format=(v:number)=>Number(v.toFixed(3)).toLocaleString('de-DE')

function afterInsert(marks:ScoreAnnotation[],at:Selection) {
  const prefix=at.track+':'
  return marks.map(mark=>{
    if (mark.measure!==at.measure||!mark.noteId?.startsWith(prefix)) return mark
    const index=Number(mark.noteId.slice(prefix.length))
    return index>=at.index?{...mark,noteId:prefix+(index+1)}:mark
  })
}

export function BarEditor({at,piece,tracks,marks,editing,edit,save,close}:EditorProps) {
  const own=ownPiece(piece)
  const [tab,setTab]=useState<typeof tabs[number]>(own?'Noten':'Notizen')
  const [state,set]=useState(()=>{
    const initial=inspectBar(piece.xml,at)
    const index=initial.items.findIndex(n=>n.slot===at.index)
    return {xml:piece.xml,report:piece.report,marks,at:{...at,index},length:1,rest:false}
  })
  const history=useRef<typeof state[]>([])
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [label,write]=useState('')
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
  useEffect(()=>()=>audio.current.close(),[])
  const {xml,report,at:cursor}=state
  const {measure,index,track}=cursor
  const bar=useMemo(()=>inspectBar(xml,cursor),[xml,cursor])
  const item=bar.items[index]
  const pitch=item?.pitch
  const notes=editing && own && tab==='Noten'
  const remaining=bar.expected?(bar.expected-bar.actual)*4/bar.unit:Infinity
  const room=remaining>=.5-.001
  const canAppend=notes && !report && tracks.length===1 && !bar.mismatch && !!bar.items.length
  const last=measure===bar.count
  const nextLength=state.length<=remaining+.001?state.length:[4,2,1,.5].find(n=>n<=remaining+.001)
  const length=item?.beats??nextLength??state.length
  const {base,dotted}=noteValue(length)
  const rest=item?!pitch:state.rest
  const reasons=report?.flaggedMeasures.filter(i=>i.measure===measure&&(!i.voiceId||i.voiceId===bar.part))
    .flatMap(i=>/Taktsumme|statt .*Schläge/.test(i.reason)?(bar.mismatch?[bar.message]:[]):[i.reason])??[]
  const canFit=(beats:number)=>beats<=remaining+(item?.beats??0)+.001 || (!!item && beats<=item.beats)

  function play(p:Pitch|null|undefined) {
    if (p) void audio.current.play(pitchMidi(p)-(bar.clef==='treble_8vb'?12:0)).catch(()=>warn('Ton konnte nicht abgespielt werden.'))
  }
  function change(job:()=>Partial<typeof state>) {
    try {
      const next={...state,...job()}
      if (next.xml!==xml) {
        // Validate the new lane before showing it, including an empty last bar.
        inspectBar(next.xml,next.at)
        if (report) next.report=checkReport(report,next.xml,cursor,true)
      }
      history.current.push(state)
      if (history.current.length>80) history.current.shift()
      set(next)
      warn('')
    } catch (e) {warn(e instanceof Error?e.message:'Änderung nicht möglich.')}
  }
  function undo() {
    const prev=history.current.pop()
    if (prev) {set(prev);warn('')}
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
    const at={...cursor,measure:measure+delta,index:-1}
    if (at.measure>bar.count) change(()=>({xml:appendBar(xml),at}))
    else {set({...state,at});warn('')}
  }
  function annotate(type:ScoreAnnotation['type']) {
    const noteId=type==='breath_mark'?track+':'+index:undefined
    const mark={id:crypto.randomUUID(),type,measure,noteId,label:type==='breath_mark'?'V':label.trim()||'Einstieg'}
    change(()=>({marks:[...state.marks,mark]}))
    write('')
  }
  async function finish() {
    wait(true)
    try {
      if (isDraft(xml) && !isDraft(piece.xml)) throw Error('Bitte füge mindestens einen Ton ein.')
      if (!isDraft(xml) && xml!==piece.xml) {
        const parsed=readEnsemble(xml,{scan:!!report})
        if (parsed.tracks.length<tracks.length) throw Error('Bitte behalte mindestens einen Ton je Stimme.')
      }
      const checked=report && tab==='Noten' && report.flaggedMeasures.some(f=>f.measure===measure && (!f.voiceId||f.voiceId===bar.part))
        ?checkReport(report,xml,cursor,true):report
      const next=xml===piece.xml && checked===piece.report?piece:{...piece,xml,report:checked}
      await save(next,state.marks)
      close(true)
    } catch(e) {warn(e instanceof Error?e.message:'Speichern fehlgeschlagen.'); wait(false)}
  }
  const undoButton=<button disabled={!history.current.length} onClick={undo}><Undo2 size={17}/>Rückgängig</button>
  return <main className="reader composer" ref={editor} aria-label="Noten bearbeiten">
    <div className="bar-head">
      <button aria-label="Schließen" disabled={busy} onClick={()=>{
        if (!history.current.length || window.confirm('Änderungen an diesem Blatt verwerfen?')) close()
      }}><X size={21}/></button>
      <button aria-label="Vorheriger Takt" disabled={measure===1||busy} onClick={()=>navigate(-1)}><ArrowLeft size={20}/></button>
      <div><h1 className="font-editorial">Takt {measure}</h1>
        <span className={remaining<-.001?'overfull':''}>{format(bar.actual)}{bar.expected?' / '+bar.expected:''} Schläge</span></div>
      <button aria-label={last?'Takt hinzufügen':'Nächster Takt'} disabled={busy||(last&&!canAppend)} onClick={()=>navigate(1)}>
        {last&&canAppend?<Plus size={22}/>:<ArrowRight size={20}/>}
      </button>
      {editing && <button className="bar-save" disabled={busy} onClick={()=>void finish()}>Fertig</button>}
    </div>
    <div className="focus-stage">
      <FocusBar bar={bar} selected={index} writable={notes} space={notes&&room} onTap={(i,line)=>{if(!busy)tap(i,line)}}/>
      <div className="focus-caption" aria-live="polite">
        {error?<span role="alert">{error}</span>:reasons.length?reasons.join(' · '):
          notes?(last&&canAppend?'Takt voll · Mit + einen Takt anfügen':!item&&room?'Im gestrichelten Feld auf eine Linie oder dazwischen tippen':
          pitch?'Zum Verschieben dieselbe Spalte antippen':piece.title):piece.title}
      </div>
    </div>
    <fieldset className="bar-dock" disabled={busy}>
      {!editing?<button className="bar-save" onClick={()=>edit(true)}>{own?'Korrektur aktivieren':'Bleistift aktivieren'}</button>:<>
        <div className="bar-tabs" role="group" aria-label="Bearbeitungsbereich">
          {tabs.map(t=><button key={t} aria-pressed={tab===t} disabled={!own&&t==='Noten'} onClick={()=>setTab(t)}>{t}</button>)}
          {notes && tracks.length===1 && <button className="next-value" disabled={!item||!room}
            onClick={()=>set({...state,at:{...cursor,index:-1},rest:false})}>Nächster Wert</button>}
          {tracks.length>1 && <select aria-label="Stimme" value={track} onChange={e=>{
            const id=e.target.value
            if (id.startsWith('swap:')) update({swap:id.slice(5)})
            else set({...state,at:{...cursor,track:id,index:-1}})
          }}>
            {tracks.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
            {notes && tracks.filter(t=>item?.swaps.includes(t.id)).map(t=>
              <option key={'swap'+t.id} value={'swap:'+t.id}>Tauschen mit {t.label}</option>)}
          </select>}
        </div>
        {notes && <div className="bar-rows">
          <div className="bar-values">
            {durations.slice(0,4).map(([v,,name])=><button key={name} aria-pressed={base===v}
              disabled={!canFit(v*(dotted?1.5:1))} onClick={()=>resize(v*(dotted?1.5:1))}>
              <svg viewBox="-1.7 -3.2 3.4 4.4" aria-hidden="true"><Glyph beats={v} rest={false}/></svg>{name}
            </button>)}
            <button aria-pressed={rest} onClick={()=>{
              if (item) update({pitch:pitch?null:staffPitch(4,bar.clef,bar.fifths)})
              else set({...state,rest:!rest})
            }}><svg viewBox="-1.7 -2.2 3.4 4.4" aria-hidden="true"><Glyph beats={1} rest/></svg>Pause</button>
            <button aria-pressed={dotted} disabled={!canFit(base*(dotted?1:1.5))||base<.5}
              onClick={()=>resize(base*(dotted?1:1.5))}><span aria-hidden="true">·</span>Punktiert</button>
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
            <button disabled={!item||!room} onClick={()=>insert(index+1,pitch??null)}><Plus size={17}/>Einfügen</button>
            <button disabled={!item} onClick={()=>update({remove:true})}><Delete size={17}/>Löschen</button>
            {undoButton}
          </div>
        </div>}
        {tab==='Notizen' && <div className="bar-rows bar-notes">
          <input aria-label="Text der Markierung" placeholder="Refrain, leiser singen …" enterKeyHint="done"
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            maxLength={48} value={label} onChange={e=>write(e.target.value)}/>
          <div>
            <button disabled={!pitch} onClick={()=>annotate('breath_mark')}>V · Atemzeichen</button>
            <button onClick={()=>annotate('bookmark')}><Bookmark size={16}/>Lesezeichen</button>
          </div>
          <div>{undoButton}<button className="bar-save" disabled={!label.trim()} onClick={()=>annotate('pencil_note')}>Taktnotiz setzen</button></div>
          <span role="status">{state.marks.filter(m=>m.measure===measure).map(m=>m.label).join(' · ')}</span>
        </div>}
      </>}
    </fieldset>
  </main>
}
