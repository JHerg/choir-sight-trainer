import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { isPrintAppendixMark, parseNoteId } from '../core/annotations'
import { readEnsemble } from '../core/musicXmlParser'
import { canUnrollScore, mapAnnotationsToUnrolled, unrollReasonLabel, unrollScoreXml } from '../core/scoreUnroll'
import { listScoreVerses, normalizeVerses, toggleVerse } from '../core/verseFilter'
import type { ScoreAnnotation } from '../core/types'
import type { Piece } from '../storage/pieces'
import { printDefaults, printStore, type PrintOrientation, type PrintSize } from '../storage/preferences'
import {
  applyPrintPageRule,
  clearPrintPageRule,
  PRINT_SIZES,
  printAndRestore,
  printHeading,
  printSizeInfo,
  renderPrintPages,
} from './printScore'
import { usePreference } from './usePreference'
import './print.css'

export type PrintSelection=Pick<NonNullable<Parameters<typeof readEnsemble>[1]>,'active'|'all'|'layout'|'transpose'|'showLyrics'|'verses'>

function annotation(mark:ScoreAnnotation) {
  if (mark.type==='bookmark') return 'Lesezeichen · '+mark.label
  const parsed=parseNoteId(mark.noteId)
  return parsed ? 'Note '+(parsed.entryIndex+1)+' · '+mark.label : mark.label
}

function printedMeasureLabel(measure:number, measureMap?:readonly number[]) {
  if (!measureMap?.length) return 'Takt '+measure
  const positions:number[]=[]
  for (let i=0;i<measureMap.length;i++) {
    if (measureMap[i]===measure) positions.push(i+1)
  }
  return 'Takt '+(positions.length?positions.join(', '):String(measure))
}

export function PrintOptions({piece,marks,selection,availableVerses,isSetlistOverride,onChangeVerses,close}:{
  piece:Piece,marks:ScoreAnnotation[],selection:PrintSelection,availableVerses?:number[],isSetlistOverride?:boolean,onChangeVerses?:(verses:number[]|null)=>void,close:()=>void
}) {
  const {active,all,layout,transpose}=selection
  const printPref=usePreference(printStore,printDefaults)
  const size:PrintSize=printPref.value.size
  const orientation:PrintOrientation=printPref.value.orientation
  const unrollVerses=printPref.value.unrollVerses
  const sizeInfo=printSizeInfo(size)
  const available=useMemo(()=>availableVerses??listScoreVerses(piece.xml),[availableVerses,piece.xml])
  const [localVerses,setLocalVerses]=useState<number[]|null>(()=>normalizeVerses(selection.verses,available))
  const verses=onChangeVerses?normalizeVerses(selection.verses,available):localVerses
  const [lyrics,setLyrics]=useState(selection.showLyrics!==false)
  const hasMultiVerses=lyrics && available.length>=2
  const unrollCap=useMemo(
    ()=>canUnrollScore(piece.xml,hasMultiVerses?verses:null),
    [piece.xml,hasMultiVerses,verses],
  )
  const canVoltaUnroll=!hasMultiVerses && !!(unrollCap.supported && unrollCap.hasVolta)
  const unrollActive=!!(unrollVerses && unrollCap.supported && (hasMultiVerses || unrollCap.hasVolta))
  const [notes,setNotes]=useState(false)
  const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading')
  const [pageCount,setPageCount]=useState<number>()
  const pages=useRef<HTMLDivElement>(null)
  const cancel=useRef<()=>void>(undefined)
  function updateVerses(next:number[]|null) {
    const normalized=normalizeVerses(next,available)
    setLocalVerses(normalized)
    onChangeVerses?.(normalized)
  }
  const unrolled=useMemo(
    ()=>unrollActive ? unrollScoreXml(piece.xml,hasMultiVerses?verses:null) : undefined,
    [unrollActive,piece.xml,hasMultiVerses,verses],
  )
  const score=useMemo(()=>{
    const source=unrolled?.unrolled ? unrolled.xml : piece.xml
    const effectiveVerses=unrolled?.unrolled ? null : (lyrics?verses:null)
    return readEnsemble(source,{
      active,all,layout,transpose,scan:!!piece.report,showLyrics:lyrics,verses:effectiveVerses,hints:'off',
    })
  },[piece,active,all,layout,transpose,lyrics,verses,unrolled])
  const heading=useMemo(()=>printHeading(score,!!all),[score,all])
  const printedTracks=useMemo(
    ()=>all && score.tracks.length>1 ? score.tracks.map(t=>t.id) : [score.active],
    [all,score],
  )
  const printedMarks=useMemo(
    ()=>!notes ? [] : unrolled?.unrolled ? mapAnnotationsToUnrolled(marks,unrolled.measureMap) : marks,
    [notes,unrolled,marks],
  )
  const appendixMarks=useMemo(
    ()=>[...marks].filter(isPrintAppendixMark).sort((a,b)=>a.measure-b.measure),
    [marks],
  )

  useEffect(()=>{
    applyPrintPageRule(orientation)
    return ()=>clearPrintPageRule()
  },[orientation])

  useEffect(()=>{
    const host=pages.current!
    const controller=new AbortController()
    setStatus('loading')
    void renderPrintPages(host,score.xml,!!all && score.tracks.length>1,controller.signal,{
      zoom:sizeInfo.zoom,
      orientation,
      annotations:printedMarks.length ? { marks: printedMarks, tracks: printedTracks } : undefined,
    })
      .then(count=>{
        if (controller.signal.aborted) return
        setPageCount(typeof count==='number' && count>0 ? count : undefined)
        setStatus('ready')
      })
      .catch(()=>{
        if (!controller.signal.aborted) {
          setPageCount(undefined)
          setStatus('error')
        }
      })
    return ()=>{
      controller.abort()
      cancel.current?.()
      host.replaceChildren()
    }
  },[score,all,sizeInfo.zoom,orientation,printedMarks,printedTracks])

  function print() {
    try {
      applyPrintPageRule(orientation)
      cancel.current=printAndRestore(close)
    } catch {
      clearPrintPageRule()
      setStatus('error')
    }
  }

  const formatLabel=orientation==='landscape'?'A4 Querformat':'A4 Hochformat'
  const pagesLabel=pageCount===1?'1 Seite':pageCount?pageCount+' Seiten':''
  const summaryText=status==='loading'
    ?'Seiten werden berechnet …'
    :status==='error'
      ?''
      :[pagesLabel,formatLabel,sizeInfo.percent+' %',notes && marks.length>0?'+ Proben-Notizen':''].filter(Boolean).join(' · ')

  return <div className="print-options">
    <div className="print-group">
      <span className="print-label" id="print-size-label">Notengröße</span>
      <div className="print-sizes" role="group" aria-labelledby="print-size-label">
        {PRINT_SIZES.map(item=>(
          <button key={item.id} type="button" aria-pressed={size===item.id}
            title={item.label+' ('+item.percent+' %)'}
            onClick={()=>printPref.change({size:item.id})}>
            {item.label}
          </button>
        ))}
      </div>
    </div>

    <div className="print-group">
      <span className="print-label" id="print-orient-label">Format</span>
      <div className="print-orientations" role="group" aria-labelledby="print-orient-label"
        style={{ '--pill-index': orientation === 'portrait' ? 0 : 1, '--pill-count': 2 } as CSSProperties}>
        <button type="button" aria-pressed={orientation==='portrait'}
          onClick={()=>printPref.change({orientation:'portrait'})}>
          Hochformat
        </button>
        <button type="button" aria-pressed={orientation==='landscape'}
          onClick={()=>printPref.change({orientation:'landscape'})}>
          Querformat
        </button>
      </div>
    </div>

    {summaryText && <p className="print-summary" role="status">{summaryText}</p>}

    <button type="button" className="wake-row" role="switch" aria-checked={lyrics} onClick={()=>setLyrics(!lyrics)}>
      Liedtexte drucken<span className="switch"/>
    </button>
    {hasMultiVerses && <div className="print-group">
      <span className="print-label" id="print-verses-label">
        Strophen{isSetlistOverride ? ' · Mappe' : ''}
      </span>
      <div className="verse-pills" role="group" aria-labelledby="print-verses-label">
        <button type="button" aria-pressed={verses===null} onClick={()=>updateVerses(null)}>Alle</button>
        {available.map(v=>(
          <button key={v} type="button" aria-label={'Strophe '+v}
            aria-pressed={verses!==null && verses.includes(v)}
            onClick={()=>updateVerses(toggleVerse(verses,v,available))}>
            {v}
          </button>
        ))}
      </div>
      <button type="button" className="wake-row" role="switch"
        aria-checked={unrollActive}
        disabled={!unrollCap.supported}
        onClick={()=>printPref.change({unrollVerses:!unrollVerses})}>
        Strophen hintereinander<span className="switch"/>
      </button>
      {!unrollCap.supported && unrollCap.reason && (
        <p className="print-tip">{unrollReasonLabel(unrollCap.reason)}</p>
      )}
    </div>}
    {canVoltaUnroll && <button type="button" className="wake-row" role="switch"
      aria-checked={unrollActive}
      onClick={()=>printPref.change({unrollVerses:!unrollVerses})}>
      Wiederholung ausrollen<span className="switch"/>
    </button>}
    <button type="button" className="wake-row" role="switch" aria-checked={notes} onClick={()=>setNotes(!notes)}>
      Proben-Notizen drucken<span className="switch"/>
    </button>
    {notes && !marks.length && <p>Für dieses Stück gibt es noch keine Proben-Notizen.</p>}
    <p className="print-tip">Am Computer im Druckdialog „Als PDF sichern“ wählen. Auf iPhone und iPad im Druckdialog „Teilen → PDF“ wählen.</p>
    {status==='error' && <p role="alert">Druckansicht konnte nicht geöffnet werden. Bitte erneut versuchen.</p>}
    <button type="button" className="primary" disabled={status!=='ready'} onClick={print}>
      <Printer size={20}/>{status==='loading'?'Seiten werden berechnet …':'Druckdialog öffnen'}
    </button>
    {createPortal(<article className="print-score" data-orientation={orientation} aria-hidden="true">
      <div className="print-heading">
        <h1>{piece.title}</h1>
        {heading && <p>{heading}</p>}
      </div>
      <div ref={pages} className="print-pages"/>
      {notes && appendixMarks.length>0 && <section className="print-notes">
        <h2>Proben-Notizen</h2>
        {unrolled?.unrolled && <p className="print-notes-hint">Taktnummern beziehen sich auf die abgedruckte Reihenfolge.</p>}
        <ol>{appendixMarks.map(m=>
          <li key={m.id}><strong>{printedMeasureLabel(m.measure,unrolled?.unrolled?unrolled.measureMap:undefined)}</strong> · {annotation(m)}</li>)}</ol>
      </section>}
    </article>,document.body)}
  </div>
}
