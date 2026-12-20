import { useEffect, useLayoutEffect, useRef } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'

interface Props {
  xml: string
  index: number
  zoom: number
  ready: (value: boolean) => void
  failed: (message: string) => void
}

export function ScoreView({ xml, index, zoom, ready, failed }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const move = useRef<() => void>(undefined)
  const target = useRef(index)
  useLayoutEffect(() => {
    target.current = index
    move.current?.()
  }, [index])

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
      const padding = Math.min(32, Math.max(0,(frame.height-note.height)/2))
      if (current === 0) viewport.scrollTop = 0
      else if (note.top < frame.top + padding || note.bottom > frame.bottom - padding) {
        viewport.scrollTop += note.top - frame.top - Math.max(0,(frame.height-note.height)/2)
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
          const scale = Math.min(1.25, host.clientWidth / 330, grand ? height / 256 : Infinity) * zoom
          // Keep both staves in view and leave room for solfège in a dense first bar.
          view.Zoom = grand ? Math.min(scale, height / 233) : scale
          host.style.minWidth = Math.ceil(view.Zoom * 298) + 'px'
          view.render()
          view.cursor.reset()
          current = 0
          move.current = position
          ready(true)
        }
        position()
      } catch { error() }
    })
    async function init() {
      const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
      if (disposed) return
      const colors = getComputedStyle(host)
      view = new OpenSheetMusicDisplay(host, {
        backend:'svg', autoResize:false, drawTitle:false, drawPartNames:false, drawCredits:false,
        drawPartAbbreviations:false, drawComposer:false, drawLyricist:false, drawSubtitle:false,
        drawMeasureNumbers:true, drawMeasureNumbersOnlyAtSystemStart:true,
        followCursor:false, stretchLastSystemLine:true, newSystemFromXML:false,
        cursorsOptions:[{type:0, color:colors.getPropertyValue('--accent-primary').trim(), alpha:0.55, follow:false}],
        defaultColorMusic:colors.getPropertyValue('--text-primary').trim(),
        defaultColorLabel:colors.getPropertyValue('--text-secondary').trim(),
      })
      const rules = view.EngravingRules
      rules.PageLeftMargin = grand ? 2.6 : 1
      rules.PageRightMargin = 1
      rules.PageTopMargin = 2
      rules.PageBottomMargin = 2
      rules.MinimumDistanceBetweenSystems = 5
      rules.LyricsHeight = 1.65
      await view.load(new DOMParser().parseFromString(xml,'application/xml'))
      if (!disposed) resize.observe(viewport)
    }
    void init().catch(error)
    return () => {
      disposed = true
      resize.disconnect()
      move.current = undefined
      view?.destroy()
    }
  }, [xml, zoom, ready, failed])

  return <div ref={box} className="score-scroll" role="region" aria-label="Notenblatt" tabIndex={0}>
    <div ref={paper} className="score-paper" />
  </div>
}
