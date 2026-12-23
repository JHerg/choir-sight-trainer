import * as Dialog from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, Sun, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { ScoreAnnotation } from '../core/types'
import { layoutPages, type ScorePage } from './scorePages'
import { useScreenWakeLock } from './useScreenWakeLock'
import './musicStand.css'

interface StandProps {
  xml:string
  tracks:string[]
  marks:ScoreAnnotation[]
  close:()=>void
}

export function MusicStand({xml,tracks,marks,close}:StandProps) {
  const panel=useRef<HTMLDivElement>(null)
  const frame=useRef<HTMLDivElement>(null)
  const work=useRef<HTMLDivElement>(null)
  const paper=useRef<HTMLDivElement>(null)
  const [pages,setPages]=useState<ScorePage[]>([])
  const [failed,setFailed]=useState(false)
  const [hud,setHud]=useState(false)
  const [awake,setAwake]=useState(true)
  const supported=!!navigator.wakeLock?.request
  const unavailable=useScreenWakeLock(awake && supported)
  // Keep the measure as the anchor across reflows, including successive
  // viewport changes while Safari is settling after a rotation.
  const [measure,setMeasure]=useState(1)
  const next=pages.findIndex(p=>p.first>measure)
  const index=Math.max(0,(next<0?pages.length:next)-1)
  const current=pages[index]

  useLayoutEffect(()=>{
    const reader=document.querySelector<HTMLElement>('.score-scroll')
    if (!reader) return
    const {scrollTop,scrollLeft}=reader
    return ()=>{
      reader.scrollTop=scrollTop
      reader.scrollLeft=scrollLeft
    }
  },[])

  useEffect(()=>{
    const host=work.current!
    let render:AbortController|undefined
    const observer=new ResizeObserver(([entry])=>{
      if (!entry) return
      const {width,height}=entry.contentRect
      if (!width || !height) return
      render?.abort()
      render=new AbortController()
      const {signal}=render
      const ink=getComputedStyle(host).getPropertyValue('--text-primary').trim()
      // Fit multiple measures per system on narrow phone portrait screens and keep whole choir systems in landscape.
      const compact=width<600
      const minZoom=compact?(tracks.length>1?.5:.58):.7
      const zoom=Math.min(1.35,Math.max(minZoom,width/810),height/(125*tracks.length))
      setFailed(false)
      void layoutPages(host,xml,{width,height,zoom,ink,ensemble:tracks.length>1,compact,annotations:{marks,tracks}},signal)
        .then(next=>{if (!signal.aborted) setPages(next)})
        .catch(()=>{if (!signal.aborted) {setFailed(true);setHud(true)}})
    })
    observer.observe(frame.current!)
    return ()=>{observer.disconnect();render?.abort()}
  },[xml,marks,tracks])

  useLayoutEffect(()=>{
    if (current) paper.current!.replaceChildren(current.svg)
  },[current])

  function go(to:number) {
    if (pages[to]) setMeasure(pages[to].first)
  }
  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      let to:number
      switch (event.key) {
        case ' ':
          if (document.activeElement instanceof HTMLButtonElement) return
          to=index+1
          break
        case 'ArrowRight': case 'PageDown': to=index+1;break
        case 'ArrowLeft': case 'PageUp': to=index-1;break
        case 'Home': to=0;break
        case 'End': to=pages.length-1;break
        case 'Escape':
          event.preventDefault()
          if (!event.repeat) close()
          return
        case 'Tab': setHud(true);return
        default:return
      }
      event.preventDefault()
      if (!event.repeat) go(to)
    }
    document.addEventListener('keydown',key,true)
    return ()=>document.removeEventListener('keydown',key,true)
  },[index,pages,close])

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
      go(index+(dx<0?1:-1))
    } else if (Math.hypot(dx,dy)<=12) {
      const area=e.currentTarget.getBoundingClientRect()
      const x=(from.x-area.left)/area.width
      if (x<.28) go(index-1)
      else if (x>.72) go(index+1)
      else setHud(value=>!value)
    }
  }

  return <Dialog.Root open>
    <Dialog.Portal>
      <Dialog.Content className="music-stand" ref={panel} tabIndex={-1} aria-describedby={undefined}
        onOpenAutoFocus={e=>{e.preventDefault();panel.current?.focus({preventScroll:true})}}
        onCloseAutoFocus={e=>{e.preventDefault();document.querySelector<HTMLElement>('.more-button')?.focus({preventScroll:true})}}>
        <Dialog.Title className="sr-only">Notenständer</Dialog.Title>
        <div className="stand-surface" onPointerDown={down} onPointerUp={up}
          onPointerCancel={()=>{start.current=undefined}}>
          <div className="stand-frame" ref={frame}>
            <div className="stand-work" ref={work} aria-hidden="true"/>
            <div className="stand-page" ref={paper}/>
            {(failed||!current) && <span role="status">{failed?'Blatt konnte nicht angezeigt werden.':'Blatt wird vorbereitet …'}</span>}
          </div>
        </div>
        <div className="stand-bar" data-open={hud}>
          {hud && <>
            <button onClick={close} aria-label="Beenden"><X size={20}/>Beenden</button>
            <button disabled={index===0} aria-label="Zurück" onClick={()=>go(index-1)}><ChevronLeft/></button>
          </>}
          <span className="stand-count" aria-live="polite" aria-atomic="true">{current?index+1+' / '+pages.length:'–'}</span>
          {hud && <>
            <button disabled={index>=pages.length-1} aria-label="Weiter" onClick={()=>go(index+1)}><ChevronRight/></button>
            <button role="switch" aria-label="Display wach halten" aria-checked={supported && awake}
              disabled={!supported} onClick={()=>setAwake(!awake)}>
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
