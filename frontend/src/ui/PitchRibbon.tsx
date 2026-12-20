import { useEffect, useRef, type RefObject } from 'react'
import { scoringLevels, type Strictness } from '../core/scoringEngine'

export interface TracePoint { time: number, cents: number | null, boundary: boolean }

// Only ease the viewport. Y positions, colours and the audio timeline stay exact.
const margin = .06
export function followTrace(current: number, latest: number, elapsedMs: number, reduced: boolean) {
  const gap = latest - current
  if (reduced || gap <= .001 || gap > margin || elapsedMs > 100) return latest
  return latest - gap * Math.exp(-elapsedMs / 36)
}

export function PitchRibbon({ points, strictness }: { points: RefObject<TracePoint[]>, strictness: Strictness }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = canvas.current!
    const ctx = node.getContext('2d')
    if (!ctx) return
    const colors = getComputedStyle(node)
    const token = (name:string) => colors.getPropertyValue('--'+name).trim()
    const good = token('feedback-good'), warn = token('feedback-warn'), bad = token('feedback-bad')
    const { greenCents, yellowCents } = scoringLevels[strictness]
    const halfBand = greenCents*.004
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, lastPaint = 0, position = 0
    let lastPoint: TracePoint | undefined
    function paint(now: number) {
      frame = requestAnimationFrame(paint)
      const width = node.clientWidth, height = node.clientHeight
      const ratio = window.devicePixelRatio || 1
      const resized = node.width !== Math.round(width*ratio) || node.height !== Math.round(height*ratio)
      const end = points.current.at(-1)
      const latest = end?.time ?? 0
      if (!resized && lastPaint && lastPoint === end && position === latest) return
      position = followTrace(position, latest, now - lastPaint, motion.matches || !lastPoint)
      lastPoint = end
      lastPaint = now
      if (resized) {
        node.width = Math.round(width*ratio)
        node.height = Math.round(height*ratio)
      }
      ctx!.setTransform(ratio,0,0,ratio,0,0)
      ctx!.clearRect(0,0,width,height)
      ctx!.fillStyle = good
      ctx!.globalAlpha = .12
      ctx!.fillRect(0,height*(.5-halfBand),width,height*2*halfBand)
      ctx!.globalAlpha = 1
      ctx!.fillStyle = token('text-secondary')
      ctx!.fillRect(0,height/2,width,1)
      let previous: TracePoint | undefined
      ctx!.lineWidth = 2
      ctx!.lineCap = 'round'
      const x = (t:number) => width*(3+t-position)/(3+margin)
      const y = (c:number) => height*(.5-Math.max(-115,Math.min(115,c))*.004)
      for (const point of points.current) {
        if (point.boundary) {
          ctx!.fillStyle = token('border-subtle')
          ctx!.fillRect(x(point.time),0,1,height)
        } else if (point.cents!==null && previous && previous.cents!==null && point.time-previous.time<.06) {
          const offset = Math.abs(Math.round(point.cents))
          ctx!.strokeStyle = offset<=greenCents ? good : offset<=yellowCents ? warn : bad
          ctx!.beginPath()
          ctx!.moveTo(x(previous.time),y(previous.cents))
          ctx!.lineTo(x(point.time),y(point.cents))
          ctx!.stroke()
        }
        previous = point
      }
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [points,strictness])
  return <canvas className="pitch-ribbon" ref={canvas} role="img" aria-label="Tonhöhe der letzten drei Sekunden relativ zum Zielton" />
}
