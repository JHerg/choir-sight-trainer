import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { readEnsemble } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import type { Piece } from '../storage/pieces'
import { printAndRestore, printHeading, renderPrintPages } from './printScore'
import './print.css'

export type PrintSelection=Pick<NonNullable<Parameters<typeof readEnsemble>[1]>,'active'|'all'|'layout'|'transpose'|'showLyrics'>

function annotation(mark:ScoreAnnotation) {
  if (mark.type==='bookmark') return 'Lesezeichen · '+mark.label
  if (mark.type==='pencil_note') return mark.label
  const note=mark.noteId?.split(':').at(-1)
  return 'Atemzeichen'+(note?' nach Note '+(Number(note)+1):'')
}

export function PrintOptions({piece,marks,selection,close}:{
  piece:Piece,marks:ScoreAnnotation[],selection:PrintSelection,close:()=>void
}) {
  const {active,all,layout,transpose}=selection
  const [lyrics,setLyrics]=useState(selection.showLyrics!==false)
  const [notes,setNotes]=useState(false)
  const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading')
  const pages=useRef<HTMLDivElement>(null)
  const cancel=useRef<()=>void>(undefined)
  const score=useMemo(()=>readEnsemble(piece.xml,{
    active,all,layout,transpose,scan:!!piece.report,showLyrics:lyrics,hints:'off',
  }),[piece,active,all,layout,transpose,lyrics])
  const heading=useMemo(()=>printHeading(score,!!all),[score,all])

  useEffect(()=>{
    const host=pages.current!
    const controller=new AbortController()
    setStatus('loading')
    void renderPrintPages(host,score.xml,!!all && score.tracks.length>1,controller.signal)
      .then(()=>{if (!controller.signal.aborted) setStatus('ready')})
      .catch(()=>{if (!controller.signal.aborted) setStatus('error')})
    return ()=>{
      controller.abort()
      cancel.current?.()
      host.replaceChildren()
    }
  },[score,all])

  function print() {
    try {cancel.current=printAndRestore(close)}
    catch {setStatus('error')}
  }
  return <div className="print-options">
    <button className="wake-row" role="switch" aria-checked={lyrics} onClick={()=>setLyrics(!lyrics)}>
      Liedtexte drucken<span className="switch"/>
    </button>
    <button className="wake-row" role="switch" aria-checked={notes} onClick={()=>setNotes(!notes)}>
      Proben-Notizen drucken<span className="switch"/>
    </button>
    {notes && !marks.length && <p>Für dieses Stück gibt es noch keine Proben-Notizen.</p>}
    <p>Am Computer im Druckdialog „Als PDF sichern“ wählen. Auf iPhone und iPad im Druckdialog „Teilen → PDF“ wählen.</p>
    {status==='error' && <p role="alert">Druckansicht konnte nicht geöffnet werden. Bitte erneut versuchen.</p>}
    <button className="primary" disabled={status!=='ready'} onClick={print}>
      <Printer size={20}/>{status==='loading'?'Blatt wird vorbereitet …':'Druckdialog öffnen'}
    </button>
    {createPortal(<article className="print-score" aria-hidden="true">
      <div className="print-heading">
        <h1>{piece.title}</h1>
        {heading && <p>{heading}</p>}
      </div>
      <div ref={pages} className="print-pages"/>
      {notes && marks.length>0 && <section className="print-notes">
        <h2>Proben-Notizen</h2>
        <ol>{[...marks].sort((a,b)=>a.measure-b.measure).map(m=>
          <li key={m.id}><strong>Takt {m.measure}</strong> · {annotation(m)}</li>)}</ol>
      </section>}
    </article>,document.body)}
  </div>
}
