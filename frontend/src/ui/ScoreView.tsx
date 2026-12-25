import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Bar, CountMode } from '../core/counting'
import type { Report } from '../core/scoringEngine'
import type { OmrQualityReport, ScoreAnnotation } from '../core/types'
import { markFirstMeasureNumber, markScore, markPencil, scoreHit, spaceTuplets } from './scoreMarks'
import { parseScoreDocument } from './scorePages'

interface Props {
  tracks:string[]
  annotations:ScoreAnnotation[]
  editing:boolean
  selectedNote?:{measure:number,staff:number,entry:number}
  hit?:(measure:number,staff:number,entry:number)=>void
  parts?:Array<string|undefined>
  scan?:OmrQualityReport
  dim?:boolean
  measure?:number
  xml: string
  bars: Bar[]
  counts: CountMode
  report?: Report
  index: number
  zoom: number
  ready: (value: boolean) => void
  failed: (message: string) => void
}

export function ScoreView({ tracks, annotations, editing, selectedNote, hit, parts, scan, xml, bars, counts, report, index, zoom, ready, failed, dim, measure }: Props) {
  const annotated=annotations.length>0
  const [compact,setCompact]=useState(()=>typeof window!=='undefined' && window.matchMedia('(max-width: 599px)').matches)
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 599px)')
    const sync=()=>setCompact(media.matches)
    sync()
    media.addEventListener('change',sync)
    return ()=>media.removeEventListener('change',sync)
  },[])
  const box = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const move = useRef<() => void>(undefined)
  const target = useRef(index)
  const focus = useRef('')
  const reviewing = useRef(false)
  const marks = useRef<() => void>(undefined)
  useLayoutEffect(() => {
    marks.current = () => {
      const sheet=paper.current!
      if (dim) {
        sheet.querySelectorAll<SVGGElement>('[id^="osmd-m"]').forEach(group=>{
          const staff=/^osmd-m\d+-(\d+)$/.exec(group.id)?.[1]
          group.toggleAttribute('data-muted', !!staff && Number(staff)!==bars[0]?.staff)
        })
      }
      markScore(sheet,bars,counts,report,scan,parts)
      markPencil(sheet,annotations,tracks,editing,{selected:selectedNote})
    }
    if (move.current) marks.current()
  }, [bars,counts,report,dim,scan,parts,annotations,tracks,editing,selectedNote])
  useLayoutEffect(() => {
    focus.current=measure && (dim || xml.includes('<lyric')) ? '#osmd-m'+(measure-1)+'-'+bars[measure-1]?.staff : ''
    reviewing.current = !!report
    target.current = index
    move.current?.()
  }, [index,report,dim,measure,bars,xml])

  useEffect(() => {
    const host = paper.current!
    const viewport = box.current!
    let view: OpenSheetMusicDisplay | undefined
    let disposed = false
    let width = 0, height = 0
    const grand = xml.includes('<staves>2</staves>')
    let current = 0
    ready(false)
    failed('')
    function error() {
      if (!disposed) {
        ready(false)
        failed('Das Notenbild konnte nicht geladen werden. Öffne die Partitur erneut.')
      }
    }
    function position() {
      if (!view || disposed) return
      const cursor = view.cursor
      if (reviewing.current) {
        cursor.hide()
        viewport.scrollTop = 0
        viewport.scrollLeft = 0
        return
      }
      if (current > target.current) {
        cursor.reset()
        current = 0
      }
      while (current < target.current && !cursor.Iterator.EndReached) {
        cursor.next()
        current++
      }
      cursor.show()
      const note = cursor.cursorElement.getBoundingClientRect()
      const frame = viewport.getBoundingClientRect()
      // OSMD draws the words beside the measure group, inside its staff line.
      const bar = focus.current ? host.querySelector(focus.current) : null
      const staff = bar?.closest('.osmd-staffline')
      const row = (staff?.querySelector('.osmd-lyrics') ? staff : bar)?.getBoundingClientRect() ?? note
      const padding = Math.min(32, Math.max(0,(frame.height-row.height)/2))
      if (current === 0 && !dim) viewport.scrollTop = 0
      else if (row.top < frame.top + padding || row.bottom > frame.bottom - padding) {
        viewport.scrollTop += row.top - frame.top - Math.max(0,(frame.height-row.height)/2)
      }
      if (note.left < frame.left || note.right > frame.right) {
        viewport.scrollLeft += note.left - frame.left - frame.width/3
      }
    }
    const resize = new ResizeObserver(() => {
      if (!view || disposed || !host.clientWidth) return
      try {
        if (width !== viewport.clientWidth || height !== viewport.clientHeight) {
          width = viewport.clientWidth
          height = viewport.clientHeight
          host.style.minWidth = ''
          const divisor = compact && dim ? 460 : 330
          const scale = Math.min(1.25, host.clientWidth / divisor, grand ? height / 256 : Infinity) * zoom
          // Keep both staves in view and leave room for solfège in a dense first bar.
          view.Zoom = grand ? Math.min(scale, height / 233) : scale
          host.style.minWidth = Math.ceil(view.Zoom * 298) + 'px'
          view.render()
          spaceTuplets(host)
          markFirstMeasureNumber(host, getComputedStyle(host).getPropertyValue('--text-secondary').trim())
          marks.current?.()
          view.cursor.reset()
          current = 0
          move.current = position
          ready(true)
          // Returning from print also triggers ResizeObserver. Keep the
          // reader's scroll position when the screen size hasn't changed.
          position()
        }
      } catch { error() }
    })
    async function init() {
      const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
      if (disposed) return
      const colors = getComputedStyle(host)
      view = new OpenSheetMusicDisplay(host, {
        backend:'svg', autoResize:false, drawTitle:false, drawPartNames:!!dim, drawCredits:false,
        drawPartAbbreviations:!!dim, drawComposer:false, drawLyricist:false, drawSubtitle:false,
        drawMeasureNumbers:true, drawMeasureNumbersOnlyAtSystemStart:true,
        autoBeam:true, autoBeamOptions:{beam_rests:false, maintain_stem_directions:false},
        followCursor:false, stretchLastSystemLine:true, newSystemFromXML:false,
        cursorsOptions:[{type:0, color:colors.getPropertyValue('--accent-primary').trim(), alpha:0.55, follow:false}],
        defaultColorMusic:colors.getPropertyValue('--text-primary').trim(),
        defaultColorLabel:colors.getPropertyValue('--text-secondary').trim(),
      })
      const rules = view.EngravingRules
      rules.CursorIgnoreRepetitions = true
      rules.PageLeftMargin = grand ? 2.6 : 1
      rules.PageRightMargin = 1
      rules.PageTopMargin = annotated ? 8.5 : counts==='off' ? 3.5 : 5
      if (xml.includes('<tuplet')) rules.PageTopMargin=Math.max(4,rules.PageTopMargin)
      rules.PageBottomMargin = 2
      rules.MinimumDistanceBetweenSystems = annotated ? 12 : counts==='off' ? 5 : 8
      if (annotated) {
        rules.StaffDistance = Math.max(rules.StaffDistance, 9.5)
        rules.BetweenStaffDistance = Math.max(rules.BetweenStaffDistance, 9.5)
        rules.MinSkyBottomDistBetweenStaves = Math.max(rules.MinSkyBottomDistBetweenStaves, 4.5)
        rules.MinSkyBottomDistBetweenSystems = Math.max(rules.MinSkyBottomDistBetweenSystems, 5.5)
      }
      rules.RenderLyrics = true
      rules.DefaultColorLyrics = colors.getPropertyValue('--text-primary').trim()
      rules.LyricsHeight = 1.65
      rules.VerticalBetweenLyricsDistance = 0.6
      rules.LyricsUseXPaddingForLongLyrics = true
      rules.LyricsXPaddingForLastNoteInMeasure = true
      rules.FixedMeasureWidth = counts === 'eighth'
      await view.load(parseScoreDocument(xml,compact))
      if (!disposed) resize.observe(viewport)
    }
    void init().catch(error)
    return () => {
      disposed = true
      resize.disconnect()
      move.current = undefined
      view?.destroy()
    }
  }, [xml, zoom, counts, ready, failed,dim,annotated,compact])

  function choose(target:EventTarget,x:number) {
    if (!hit) return
    const found=scoreHit(target,x)
    if (found) hit(found.measure,found.staff,found.entry)
  }
  return <div ref={box} className="score-scroll" role="region" aria-label="Notenblatt" tabIndex={0}>
    <div ref={paper} className="score-paper" onClick={e=>choose(e.target,e.clientX)}
      onKeyDown={e=>{
        if ((e.key==='Enter'||e.key===' ') && e.target instanceof Element && e.target.hasAttribute('aria-label')) {
          e.preventDefault()
          choose(e.target,0)
        }
      }}/>
  </div>
}
