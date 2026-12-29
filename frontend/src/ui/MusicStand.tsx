import * as Dialog from '@radix-ui/react-dialog'
import { Bookmark, ChevronLeft, ChevronRight, ListMusic, Maximize2, Minimize2, Minus, Plus, SkipBack, SkipForward, Sun, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { hasCompoundSixEight, type Bar, type CountMode } from '../core/counting'
import { readEnsemble, type ChoirTrack } from '../core/musicXmlParser'
import {
  canUnrollScore,
  countScoreMeasures,
  findUnrolledMeasure,
  mapAnnotationsToUnrolled,
  originalMeasureFromUnrolled,
  unrollReasonLabel,
  unrollScoreXml,
} from '../core/scoreUnroll'
import { formatTransposeShort } from '../core/setlists'
import type { ScoreAnnotation } from '../core/types'
import { formatVerseSummary, normalizeVerses, toggleVerse } from '../core/verseFilter'
import { standDefaults, standStore } from '../storage/preferences'
import { ChordAuditionBox, TapTempoBox } from './ConductorControls'
import { layoutPages, type ScorePage } from './scorePages'
import { useConductorTools, useDirectorMarksVisible } from './useConductorTools'
import { usePreference } from './usePreference'
import { useScreenWakeLock } from './useScreenWakeLock'
import './musicStand.css'

const MIN_SCALE = 70
const MAX_SCALE = 160
const SCALE_STEP = 10

const STAND_SIZE_PRESETS = [
  { id: 'normal', label: 'Normal', scale: 100 },
  { id: 'large', label: 'Groß', scale: 120 },
  { id: 'xlarge', label: 'Sehr groß', scale: 150 },
] as const

function activeSizePreset(scale: number): (typeof STAND_SIZE_PRESETS)[number]['id'] {
  if (scale >= 140) return 'xlarge'
  if (scale >= 115) return 'large'
  return 'normal'
}

export interface StandSetlistNav {
  name: string
  index: number
  total: number
  onNavigate: (nextIndex: number) => void
}

export type StandEnsembleOptions = Pick<
  NonNullable<Parameters<typeof readEnsemble>[1]>,
  'active' | 'all' | 'layout' | 'transpose' | 'showLyrics' | 'voice' | 'octave' | 'hints' | 'scan'
>

interface StandProps {
  title?:string
  xml:string
  sourceXml?:string
  standOptions?:StandEnsembleOptions
  tracks:string[]
  marks:ScoreAnnotation[]
  hasDirectorMarks?:boolean
  mapTranspose?:number
  availableVerses?:number[]
  verses?:number[] | null
  showLyrics?:boolean
  setlist?:StandSetlistNav
  isSetlistOverride?:boolean
  onChangeVerses?:(verses:number[] | null)=>void
  close:()=>void
}

function isTextInputElement(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLElement && el.isContentEditable) return true
  return !!el.closest('[contenteditable="true"]')
}

function isInteractiveSpaceElement(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement) return true
  return !!el.closest('button, a, [role="switch"], [role="menuitem"], [role="checkbox"], [role="radio"]')
}

export function MusicStand({title,xml,sourceXml,standOptions,tracks,marks,hasDirectorMarks=false,mapTranspose=0,availableVerses,verses,showLyrics=true,setlist,isSetlistOverride,onChangeVerses,close}:StandProps) {
  const panel=useRef<HTMLDivElement>(null)
  const frame=useRef<HTMLDivElement>(null)
  const work=useRef<HTMLDivElement>(null)
  const paper=useRef<HTMLDivElement>(null)
  const viewportRef=useRef<{width:number,height:number}>(undefined)
  const renderRef=useRef<AbortController>(undefined)
  const debounceRef=useRef<number>(undefined)
  const standPref=usePreference(standStore,standDefaults)
  const {enabled:conductorTools}=useConductorTools()
  const {visible:directorMarksVisible,setVisible:setDirectorMarksVisible}=useDirectorMarksVisible()
  const scale=standPref.value.scale
  const largeLyrics=standPref.value.largeLyrics
  const allMeasureNumbers=standPref.value.allMeasureNumbers
  const showCounts=standPref.value.showCounts
  const countGranularity=standPref.value.countGranularity
  const countMode:CountMode=showCounts?(countGranularity==='all'?'eighth':'quarter'):'off'
  const scaleRef=useRef(scale)
  scaleRef.current=scale
  const largeLyricsRef=useRef(largeLyrics)
  largeLyricsRef.current=largeLyrics
  const allMeasureNumbersRef=useRef(allMeasureNumbers)
  allMeasureNumbersRef.current=allMeasureNumbers
  const countModeRef=useRef(countMode)
  countModeRef.current=countMode
  const [pages,setPages]=useState<ScorePage[]>([])
  const [failed,setFailed]=useState(false)
  const [hud,setHud]=useState(false)
  const [verseOpen,setVerseOpen]=useState(false)
  const [jumpInput,setJumpInput]=useState('')
  const [jumpError,setJumpError]=useState('')
  const [awake,setAwake]=useState(true)
  const canFilterVerses=showLyrics && !!availableVerses && availableVerses.length>=2 && !!onChangeVerses
  const activeVerses=canFilterVerses?normalizeVerses(verses,availableVerses):null
  const unrollPref=standPref.value.unrollVerses
  const fillEmptyRepeatLyrics=standPref.value.fillEmptyRepeatLyrics
  const unrollCap=useMemo(
    ()=>sourceXml ? canUnrollScore(sourceXml,canFilterVerses?activeVerses:null) : undefined,
    [sourceXml,canFilterVerses,activeVerses],
  )
  const canVoltaUnroll=!canFilterVerses && !!(unrollCap?.supported && unrollCap.hasVolta)
  const showStructureControls=canFilterVerses || canVoltaUnroll
  const unrollActive=!!(unrollPref && sourceXml && unrollCap?.supported && (canFilterVerses || unrollCap.hasVolta))
  const soActive=standOptions?.active
  const soAll=standOptions?.all
  const soLayout=standOptions?.layout
  const soTranspose=standOptions?.transpose
  const soVoice=standOptions?.voice
  const soOctave=standOptions?.octave
  const soHints=standOptions?.hints
  const soScan=standOptions?.scan
  const rendered=useMemo(()=>{
    if (!unrollActive || !sourceXml) return {xml,marks,measureMap:undefined as number[]|undefined,bars:undefined as Bar[]|undefined}
    try {
      const res=unrollScoreXml(sourceXml,canFilterVerses?activeVerses:null,{fillEmptyRepeatLyrics})
      if (!res.unrolled) return {xml,marks,measureMap:undefined as number[]|undefined,bars:undefined as Bar[]|undefined}
      const ensemble=readEnsemble(res.xml,{
        active:soActive,
        all:soAll,
        layout:soLayout,
        transpose:soTranspose,
        voice:soVoice,
        octave:soOctave,
        hints:soHints,
        scan:soScan,
        showLyrics,
        verses:null,
      })
      return {
        xml:ensemble.xml,
        marks:mapAnnotationsToUnrolled(marks,res.measureMap),
        measureMap:res.measureMap,
        bars:ensemble.bars,
      }
    } catch {
      return {xml,marks,measureMap:undefined as number[]|undefined,bars:undefined as Bar[]|undefined}
    }
  },[unrollActive,sourceXml,canFilterVerses,activeVerses,fillEmptyRepeatLyrics,soActive,soAll,soLayout,soTranspose,soVoice,soOctave,soHints,soScan,showLyrics,xml,marks])
  const countBars=useMemo<Bar[]>(()=>{
    if (!showCounts) return []
    if (rendered.bars) return rendered.bars.map(b=>({...b,staff:0}))
    try {
      const parsed=readEnsemble(rendered.xml,{all:tracks.length>1,showLyrics:false})
      return parsed.bars.map(b=>({...b,staff:0}))
    } catch {
      return []
    }
  },[showCounts,rendered.bars,rendered.xml,tracks.length])
  const countBarsRef=useRef(countBars)
  countBarsRef.current=countBars
  const hasSixEight=useMemo(
    ()=>showCounts ? hasCompoundSixEight(countBars) : (rendered.xml.includes('<beats>6</beats>') && rendered.xml.includes('<beat-type>8</beat-type>')),
    [showCounts,countBars,rendered.xml],
  )
  const conductorTracks=useMemo<ChoirTrack[]|null>(()=>{
    if (!conductorTools || !hud || !verseOpen) return null
    try {
      const parsed=readEnsemble(sourceXml ?? rendered.xml,{
        all:true,
        layout:soLayout,
        transpose:soTranspose,
        voice:soVoice,
        octave:soOctave,
        scan:soScan,
        showLyrics:false,
      })
      return parsed.tracks
    } catch {
      return null
    }
  },[conductorTools,hud,verseOpen,sourceXml,rendered.xml,soLayout,soTranspose,soVoice,soOctave,soScan])
  useEffect(()=>{ if (!hud) setVerseOpen(false) },[hud])
  useEffect(()=>{ if (!verseOpen) { setJumpInput(''); setJumpError('') } },[verseOpen])
  const maxMeasure=useMemo(()=>{
    if (rendered.measureMap?.length) return rendered.measureMap.length
    const counted=countScoreMeasures(rendered.xml)
    if (counted>0) return counted
    return pages.at(-1)?.first ?? 1
  },[rendered.measureMap,rendered.xml,pages])
  const bookmarks=useMemo(
    ()=>[...rendered.marks].filter(m=>m.type==='bookmark').sort((a,b)=>a.measure-b.measure),
    [rendered.marks],
  )
  const supported=!!navigator.wakeLock?.request
  const unavailable=useScreenWakeLock(awake && supported)
  const fullscreenSupported=typeof document!=='undefined' && !!document.fullscreenEnabled
  const [fullscreen,setFullscreen]=useState(()=>typeof document!=='undefined' && !!document.fullscreenElement)
  // Keep the measure as the anchor across reflows, including successive
  // viewport changes while Safari is settling after a rotation.
  const [measure,setMeasure]=useState(1)
  const setlistPos=setlist ? setlist.name + ':' + setlist.index : ''
  const prevSetlistPos=useRef(setlistPos)
  const prevMeasureMap=useRef<number[]|undefined>(rendered.measureMap)
  useEffect(()=>{
    if (prevSetlistPos.current===setlistPos) return
    prevSetlistPos.current=setlistPos
    prevMeasureMap.current=rendered.measureMap
    setMeasure(1)
    setVerseOpen(false)
  },[setlistPos,rendered.measureMap])
  useEffect(()=>{
    const prev=prevMeasureMap.current
    const nextMap=rendered.measureMap
    if (prev===nextMap) return
    prevMeasureMap.current=nextMap
    setMeasure(currentMeasure=>{
      const orig=prev?originalMeasureFromUnrolled(prev,currentMeasure):currentMeasure
      return nextMap?findUnrolledMeasure(nextMap,orig):orig
    })
  },[rendered.measureMap])
  const next=pages.findIndex(p=>p.first>measure)
  const index=Math.max(0,(next<0?pages.length:next)-1)
  const current=pages[index]

  const dismissHint=useCallback(()=>{
    if (standPref.ready && !standPref.value.hintSeen) {
      standPref.change({hintSeen:true})
    }
  },[standPref])

  const handleClose=useCallback(()=>{
    if (typeof document!=='undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(()=>{})
    }
    close()
  },[close])

  useEffect(()=>{
    if (!fullscreenSupported) return
    const sync=()=>setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange',sync)
    return ()=>{
      document.removeEventListener('fullscreenchange',sync)
      if (document.fullscreenElement) void document.exitFullscreen().catch(()=>{})
    }
  },[fullscreenSupported])

  useLayoutEffect(()=>{
    const reader=document.querySelector<HTMLElement>('.score-scroll')
    if (!reader) return
    const {scrollTop,scrollLeft}=reader
    return ()=>{
      reader.scrollTop=scrollTop
      reader.scrollLeft=scrollLeft
    }
  },[])

  const runLayout=useCallback((
    width:number,
    height:number,
    nextScale:number,
    nextLargeLyrics:boolean,
    nextAllMeasureNumbers:boolean,
    nextCountMode:CountMode,
    nextCountBars:Bar[],
  )=>{
    const host=work.current
    if (!host || !width || !height) return
    renderRef.current?.abort()
    const controller=new AbortController()
    renderRef.current=controller
    const {signal}=controller
    const ink=getComputedStyle(host).getPropertyValue('--text-primary').trim()
    // Fit multiple measures per system on narrow phone portrait screens and keep whole choir systems in landscape.
    const compact=width<600
    const minZoom=compact?(tracks.length>1?.5:.58):.7
    const baseZoom=Math.min(1.35,Math.max(minZoom,width/810),height/(125*tracks.length))
    const zoom=Math.min(2.0,Math.max(.45,Number((baseZoom*nextScale/100).toFixed(3))))
    setFailed(false)
    const counts=nextCountMode!=='off' && nextCountBars.length ? {mode:nextCountMode,bars:nextCountBars} : undefined
    void layoutPages(host,rendered.xml,{
      width,height,zoom,ink,ensemble:tracks.length>1,compact,
      largeLyrics:nextLargeLyrics,allMeasureNumbers:nextAllMeasureNumbers,counts,
      annotations:{marks:rendered.marks,tracks},
    },signal)
      .then(nextPages=>{if (!signal.aborted) setPages(nextPages)})
      .catch(()=>{if (!signal.aborted) {setFailed(true);setHud(true)}})
  },[rendered.xml,rendered.marks,tracks])

  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      if (!entry) return
      const {width,height}=entry.contentRect
      if (!width || !height) return
      viewportRef.current={width,height}
      if (debounceRef.current!==undefined) {
        window.clearTimeout(debounceRef.current)
        debounceRef.current=undefined
      }
      runLayout(width,height,scaleRef.current,largeLyricsRef.current,allMeasureNumbersRef.current,countModeRef.current,countBarsRef.current)
    })
    observer.observe(frame.current!)
    return ()=>{
      observer.disconnect()
      if (debounceRef.current!==undefined) window.clearTimeout(debounceRef.current)
      renderRef.current?.abort()
    }
  },[runLayout])

  const appliedRef=useRef({scale,largeLyrics,allMeasureNumbers,countMode,countBars})
  useEffect(()=>{
    if (
      appliedRef.current.scale===scale &&
      appliedRef.current.largeLyrics===largeLyrics &&
      appliedRef.current.allMeasureNumbers===allMeasureNumbers &&
      appliedRef.current.countMode===countMode &&
      appliedRef.current.countBars===countBars
    ) return
    appliedRef.current={scale,largeLyrics,allMeasureNumbers,countMode,countBars}
    const vp=viewportRef.current
    if (!vp) return
    if (debounceRef.current!==undefined) window.clearTimeout(debounceRef.current)
    renderRef.current?.abort()
    debounceRef.current=window.setTimeout(()=>{
      debounceRef.current=undefined
      runLayout(vp.width,vp.height,scale,largeLyrics,allMeasureNumbers,countMode,countBars)
    },50)
  },[scale,largeLyrics,allMeasureNumbers,countMode,countBars,runLayout])

  useLayoutEffect(()=>{
    if (current) paper.current!.replaceChildren(current.svg)
  },[current])

  function changeScale(nextScale:number) {
    const clamped=Math.max(MIN_SCALE,Math.min(MAX_SCALE,Math.round(nextScale/SCALE_STEP)*SCALE_STEP))
    dismissHint()
    standPref.change({scale:clamped})
  }

  async function toggleFullscreen() {
    dismissHint()
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await panel.current?.requestFullscreen?.()
    } catch { /* Ignore rejected fullscreen requests. */ }
  }

  function go(to:number) {
    if (pages[to]) setMeasure(pages[to].first)
  }

  function jumpToMeasure(target:number) {
    if (!Number.isSafeInteger(target) || target<1 || target>maxMeasure) return
    dismissHint()
    setMeasure(target)
    setJumpInput('')
    setJumpError('')
    setVerseOpen(false)
  }

  function handleJumpSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const raw=jumpInput.trim()
    if (!/^\d+$/.test(raw)) {
      setJumpError(maxMeasure<=1?'Bitte Takt 1 eingeben.':'Bitte eine Taktnummer von 1 bis '+maxMeasure+' eingeben.')
      return
    }
    const target=Number(raw)
    if (!Number.isSafeInteger(target) || target<1 || target>maxMeasure) {
      setJumpError(maxMeasure<=1?'Dieses Stück hat nur Takt 1.':'Bitte eine Taktnummer von 1 bis '+maxMeasure+' eingeben.')
      return
    }
    jumpToMeasure(target)
  }

  const keyStateRef=useRef({index,pages,handleClose,dismissHint,verseOpen,go})
  keyStateRef.current={index,pages,handleClose,dismissHint,verseOpen,go}

  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const {index:curIdx,pages:curPages,handleClose:curClose,dismissHint:curDismiss,verseOpen:curVerseOpen,go:curGo}=keyStateRef.current
      if (event.key==='Escape') {
        event.preventDefault()
        if (!event.repeat) {
          if (curVerseOpen) setVerseOpen(false)
          else curClose()
        }
        return
      }
      if (event.key==='Tab') {
        curDismiss()
        setHud(true)
        return
      }
      const targetEl=(event.target instanceof Element ? event.target : null) ?? document.activeElement
      if (isTextInputElement(targetEl)) return
      let to:number
      switch (event.key) {
        case ' ': {
          if (curVerseOpen || isInteractiveSpaceElement(targetEl)) return
          const nestedDialog=targetEl?.closest('[role="dialog"]')
          if (nestedDialog && nestedDialog!==panel.current) return
          to=event.shiftKey?curIdx-1:curIdx+1
          break
        }
        case 'ArrowRight': case 'PageDown':
          if (targetEl?.closest('.stand-verse-popover')) return
          to=curIdx+1;break
        case 'ArrowLeft': case 'PageUp':
          if (targetEl?.closest('.stand-verse-popover')) return
          to=curIdx-1;break
        case 'Home':
          if (targetEl?.closest('.stand-verse-popover')) return
          to=0;break
        case 'End':
          if (targetEl?.closest('.stand-verse-popover')) return
          to=curPages.length-1;break
        default:return
      }
      if (!curPages.length || to<0 || to>=curPages.length || to===curIdx) return
      event.preventDefault()
      if (!event.repeat) {
        curDismiss()
        curGo(to)
      }
    }
    document.addEventListener('keydown',key,true)
    return ()=>document.removeEventListener('keydown',key,true)
  },[])

  const start=useRef<{x:number,y:number,id:number}>(undefined)
  function down(e:PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button!==0) {start.current=undefined;return}
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current={x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  function up(e:PointerEvent<HTMLDivElement>) {
    const from=start.current
    start.current=undefined
    if (!from || e.pointerId!==from.id) return
    const dx=e.clientX-from.x,dy=e.clientY-from.y
    if (Math.abs(dx)>=48 && Math.abs(dx)>Math.abs(dy)*1.5) {
      dismissHint()
      go(index+(dx<0?1:-1))
    } else if (Math.hypot(dx,dy)<=12) {
      dismissHint()
      if (verseOpen) {
        setVerseOpen(false)
        return
      }
      const area=e.currentTarget.getBoundingClientRect()
      const x=(from.x-area.left)/area.width
      if (x<.28) go(index-1)
      else if (x>.72) go(index+1)
      else setHud(value=>!value)
    }
  }

  const showCoach=standPref.ready && !standPref.value.hintSeen && !failed && !!current && !hud
  const hasMultiPage=!!current && pages.length>1
  const showHead=!!title || hasMultiPage
  const sizePreset=activeSizePreset(scale)
  const hasLyricsInScore=showLyrics && rendered.xml.includes('<lyric')
  const popoverBtnText=canFilterVerses?formatVerseSummary(activeVerses):canVoltaUnroll?'1./2.':'Ansicht'
  const popoverActive=activeVerses!==null || unrollActive || scale!==100 || (hasLyricsInScore && largeLyrics) || allMeasureNumbers || showCounts

  return <Dialog.Root open>
    <Dialog.Portal>
      <Dialog.Content className="music-stand" data-large-head={scale>=120?'true':undefined} ref={panel} tabIndex={-1} aria-describedby={undefined}
        onOpenAutoFocus={e=>{e.preventDefault();panel.current?.focus({preventScroll:true})}}
        onCloseAutoFocus={e=>{e.preventDefault();document.querySelector<HTMLElement>('.more-button')?.focus({preventScroll:true})}}>
        <Dialog.Title className="sr-only">{title?`Notenständer · ${title}`:'Notenständer'}</Dialog.Title>
        {showHead && (
          <header className="stand-head" aria-label="Stück und Seite">
            {title && <span className="stand-head-title">{title}</span>}
            {mapTranspose !== 0 && (
              <span className="stand-head-transpose">{formatTransposeShort(mapTranspose)} · Mappe</span>
            )}
            {hasMultiPage && (
              <span className="stand-head-page" aria-live="polite" aria-atomic="true">
                Seite {index + 1} von {pages.length}
              </span>
            )}
          </header>
        )}
        <div className="stand-surface" onPointerDown={down} onPointerUp={up}
          onPointerCancel={()=>{start.current=undefined}}>
          <div className="stand-frame" ref={frame}>
            <div className="stand-work" ref={work} aria-hidden="true"/>
            <div className="stand-page" ref={paper}/>
            {(failed||!current) && <span role="status">{failed?'Blatt konnte nicht angezeigt werden.':'Blatt wird vorbereitet …'}</span>}
          </div>
        </div>
        {showCoach && <div className="stand-coach" role="status">Rand tippen: blättern · Mitte: Leiste</div>}
        {hud && verseOpen && (
          <div className="stand-verse-popover" role="group" aria-label="Notenständer-Ansicht"
            onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}>
            <div className="stand-verse-row">
              <span className="stand-verse-heading">Notenblatt</span>
              <div className="verse-pills" role="group" aria-label="Größe des Notenblatts">
                {STAND_SIZE_PRESETS.map(preset=>(
                  <button key={preset.id} type="button" aria-pressed={sizePreset===preset.id}
                    onClick={()=>changeScale(preset.scale)}>
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            {hasLyricsInScore && (
              <div className="stand-verse-row stand-popover-sep">
                <span className="stand-verse-heading">Liedtext</span>
                <div className="verse-pills" role="group" aria-label="Größe des Liedtexts">
                  <button type="button" aria-pressed={!largeLyrics}
                    onClick={()=>{dismissHint();standPref.change({largeLyrics:false})}}>
                    Normal
                  </button>
                  <button type="button" aria-pressed={largeLyrics}
                    onClick={()=>{dismissHint();standPref.change({largeLyrics:true})}}>
                    Groß
                  </button>
                </div>
              </div>
            )}
            <div className="stand-counting-box stand-popover-sep">
              {hasDirectorMarks && (
                <button type="button" className="stand-unroll-row" role="switch"
                  aria-checked={directorMarksVisible}
                  onClick={()=>{dismissHint();setDirectorMarksVisible(!directorMarksVisible)}}>
                  <span>Chorleitungs-Hinweise</span>
                  <span className="switch"/>
                </button>
              )}
              <button type="button" className="stand-unroll-row" role="switch"
                aria-checked={allMeasureNumbers}
                onClick={()=>{dismissHint();standPref.change({allMeasureNumbers:!allMeasureNumbers})}}>
                <span>Taktnummern</span>
                <span className="switch"/>
              </button>
              <button type="button" className="stand-unroll-row" role="switch"
                aria-checked={showCounts}
                onClick={()=>{dismissHint();standPref.change({showCounts:!showCounts})}}>
                <span>Zählzeiten</span>
                <span className="switch"/>
              </button>
              {showCounts && (
                <div className="stand-count-detail">
                  <div className="stand-verse-row">
                    <span className="stand-verse-heading">
                      Zählung{hasSixEight ? ' · 6/8: 2er-Puls / 1–6' : ''}
                    </span>
                    <div className="verse-pills" role="group" aria-label="Zählzeiten-Auflösung">
                      <button type="button" aria-pressed={countGranularity==='coarse'}
                        onClick={()=>{dismissHint();standPref.change({countGranularity:'coarse'})}}>
                        Grob
                      </button>
                      <button type="button" aria-pressed={countGranularity==='all'}
                        onClick={()=>{dismissHint();standPref.change({countGranularity:'all'})}}>
                        Alle
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            {canFilterVerses && availableVerses && onChangeVerses && (
              <div className="stand-verse-row stand-popover-sep">
                <span className="stand-verse-heading">
                  Strophen{isSetlistOverride ? ' · diese Probe' : ''}
                </span>
                <div className="verse-pills" role="group" aria-label="Strophen filtern">
                  <button type="button" aria-pressed={activeVerses===null}
                    onClick={()=>onChangeVerses(null)}>Alle</button>
                  {availableVerses.map(v=>(
                    <button key={v} type="button" aria-label={'Strophe '+v}
                      aria-pressed={activeVerses!==null && activeVerses.includes(v)}
                      onClick={()=>onChangeVerses(toggleVerse(activeVerses,v,availableVerses))}>
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showStructureControls && sourceXml && (
              <div className="stand-unroll-box">
                <button type="button" className="stand-unroll-row" role="switch"
                  aria-checked={unrollActive}
                  disabled={!unrollCap?.supported}
                  onClick={()=>{dismissHint();standPref.change({unrollVerses:!unrollPref})}}>
                  <span>{canFilterVerses?'Strophen hintereinander':'Wiederholung ausrollen'}</span>
                  <span className="switch"/>
                </button>
                {canFilterVerses && unrollActive && (
                  <button type="button" className="stand-unroll-row" role="switch"
                    aria-checked={fillEmptyRepeatLyrics}
                    onClick={()=>{dismissHint();standPref.change({fillEmptyRepeatLyrics:!fillEmptyRepeatLyrics})}}>
                    <span>Fehlenden Text im 2. Durchlauf übernehmen</span>
                    <span className="switch"/>
                  </button>
                )}
                {!unrollCap?.supported && unrollCap?.reason && (
                  <span className="stand-unroll-note">{unrollReasonLabel(unrollCap.reason)}</span>
                )}
              </div>
            )}
            <div className="stand-jump-box stand-popover-sep">
              <span className="stand-verse-heading">
                {bookmarks.length > 0 ? 'Zu Takt / Lesezeichen' : 'Zu Takt springen'}
              </span>
              {bookmarks.length > 0 && (
                <div className="stand-jump-bookmarks" role="group" aria-label="Lesezeichen">
                  {bookmarks.map(mark => (
                    <button key={mark.id} type="button" className="stand-bookmark-chip"
                      onClick={() => jumpToMeasure(mark.measure)}>
                      <Bookmark size={14} aria-hidden="true" />
                      <span className="stand-bookmark-label">{mark.label}</span>
                      <span className="stand-bookmark-bar">Takt {mark.measure}</span>
                    </button>
                  ))}
                </div>
              )}
              <form className="stand-jump-form" onSubmit={handleJumpSubmit} noValidate>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="Taktnummer"
                  placeholder={maxMeasure <= 1 ? 'Takt 1' : 'Takt 1–' + maxMeasure}
                  value={jumpInput}
                  onChange={e => { setJumpInput(e.target.value); setJumpError('') }}
                />
                <button type="submit" className="stand-jump-submit">Zu Takt</button>
              </form>
              {jumpError && <p className="stand-jump-error" role="alert">{jumpError}</p>}
            </div>
            {conductorTools && (
              <div className="stand-conductor-box stand-popover-sep" role="group" aria-label="Chorleitung">
                <span className="stand-verse-heading">Chorleitung</span>
                {conductorTracks && conductorTracks.length > 0 && (
                  <ChordAuditionBox
                    tracks={conductorTracks}
                    currentMeasure={rendered.measureMap ? originalMeasureFromUnrolled(rendered.measureMap, measure) : measure}
                    compact
                  />
                )}
                <TapTempoBox hasSixEight={hasSixEight} compact />
              </div>
            )}
          </div>
        )}
        <div className="stand-bar" data-open={hud}
          onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}>
          {hud && <>
            <button type="button" onClick={handleClose} aria-label="Beenden"><X size={20}/><span className="stand-close-label">Beenden</span></button>
            <button type="button" disabled={index===0} aria-label="Zurück" onClick={()=>{dismissHint();go(index-1)}}><ChevronLeft/></button>
            <span className="stand-count" aria-live="polite" aria-atomic="true">{current?index+1+' / '+pages.length:'–'}</span>
            <button type="button" disabled={index>=pages.length-1} aria-label="Weiter" onClick={()=>{dismissHint();go(index+1)}}><ChevronRight/></button>
            {setlist && setlist.total > 1 && (
              <div className="stand-setlist" role="group" aria-label={'Mappe ' + setlist.name}>
                <button type="button" disabled={setlist.index <= 0} aria-label="Vorheriges Stück"
                  onClick={() => { dismissHint(); setVerseOpen(false); setlist.onNavigate(setlist.index - 1) }}>
                  <SkipBack size={16}/>
                </button>
                <span className="stand-setlist-pos" title={setlist.name}>{setlist.index + 1}/{setlist.total}</span>
                <button type="button" disabled={setlist.index >= setlist.total - 1} aria-label="Nächstes Stück"
                  onClick={() => { dismissHint(); setVerseOpen(false); setlist.onNavigate(setlist.index + 1) }}>
                  <SkipForward size={16}/>
                </button>
              </div>
            )}
            <div className="stand-zoom" role="group" aria-label="Notengröße">
              <button type="button" disabled={scale<=MIN_SCALE} aria-label="Noten verkleinern" onClick={()=>changeScale(scale-SCALE_STEP)}>
                <Minus size={18}/>
              </button>
              <button type="button" className="stand-zoom-value" disabled={scale===100}
                aria-label={'Notengröße '+scale+' %, tippen für 100 %'}
                onClick={()=>changeScale(100)}>
                {scale} %
              </button>
              <button type="button" disabled={scale>=MAX_SCALE} aria-label="Noten vergrößern" onClick={()=>changeScale(scale+SCALE_STEP)}>
                <Plus size={18}/>
              </button>
            </div>
            <button type="button" className="stand-verse-btn" aria-expanded={verseOpen} aria-haspopup="true"
              aria-label={canFilterVerses
                ? ('Ansicht und Strophen: '+formatVerseSummary(activeVerses)+(unrollActive?', hintereinander':''))
                : canVoltaUnroll
                  ? ('Ansicht und Wiederholung 1./2. Haus'+(unrollActive?', ausgerollt':''))
                  : 'Ansicht und Schriftgröße'}
              data-active={popoverActive || undefined}
              onClick={()=>{dismissHint();setVerseOpen(v=>!v)}}>
              <ListMusic size={18}/>
              <span className="stand-verse-text">{popoverBtnText}</span>
              {unrollActive && <span className="stand-verse-unroll" aria-hidden="true">· ↓</span>}
            </button>
            {fullscreenSupported && (
              <button type="button" aria-pressed={fullscreen}
                aria-label={fullscreen?'Vollbild beenden':'Vollbild'}
                onClick={()=>void toggleFullscreen()}>
                {fullscreen?<Minimize2 size={18}/>:<Maximize2 size={18}/>}
                <span className="stand-btn-label">{fullscreen?'Normal':'Vollbild'}</span>
              </button>
            )}
            <button type="button" role="switch" aria-label="Display wach halten" aria-checked={supported && awake}
              disabled={!supported} onClick={()=>{dismissHint();setAwake(!awake)}}>
              <Sun size={18}/><span className="stand-wake">Wachhalten</span><span className="switch"/>
            </button>
            {(!supported||unavailable) && <span className="stand-hint" role="status">
              {supported?'Wachhalten gerade nicht verfügbar':'Wachhalten nicht unterstützt'}
            </span>}
          </>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
