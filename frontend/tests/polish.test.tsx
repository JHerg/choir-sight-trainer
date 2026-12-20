import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { followTrace, PitchRibbon } from '../src/ui/PitchRibbon'

it('führt das Zeitfenster unabhängig von der Bildrate nach, ohne Sprünge bei Neustart oder Pause',()=>{
  const step = followTrace(1,1.04,16,false)
  expect(step).toBeGreaterThan(1)
  expect(step).toBeLessThan(1.04)
  expect(followTrace(step,1.04,16,false)).toBeCloseTo(followTrace(1,1.04,32,false))
  expect(followTrace(1,1.04,16,true)).toBe(1.04)
  expect(followTrace(1,1.04,200,false)).toBe(1.04)
  expect(followTrace(1,0,16,false)).toBe(0)
  expect(followTrace(1,1.4,16,false)).toBe(1.4)
})

it('lässt Lücken, Stille und Zieltonwechsel offen und beendet die Animation beim Stoppen',()=>{
  const ctx = {setTransform:vi.fn(),clearRect:vi.fn(),fillRect:vi.fn(),beginPath:vi.fn(),
    moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn()}
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  let paint: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{ paint=fn; return 42 })
  const cancel = vi.fn()
  vi.stubGlobal('cancelAnimationFrame',cancel)
  const points = {current:[0,10,null,30,-10,-20,0].map((cents,i)=>({
    time:i===6 ? .5 : i*.02,cents,boundary:i===4,
  }))}
  const before = structuredClone(points.current)
  const view = render(<PitchRibbon points={points} strictness="choir"/>)
  paint!(16)
  expect(ctx.stroke).toHaveBeenCalledTimes(2)
  paint!(32)
  expect(ctx.clearRect).toHaveBeenCalledTimes(1)
  expect(points.current).toEqual(before)
  view.unmount()
  expect(cancel).toHaveBeenCalledWith(42)
})

it('hält im Probenraum mindestens 4,5:1 für Schrift, Akzent und Feedback auf beiden Flächen',()=>{
  const styles = readFileSync('src/ui/styles.css','utf8')
  const theme = styles.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)![1]!
  function luminance(name:string) {
    const hex=theme.match(new RegExp('--'+name+': *#([a-f0-9]{6})'))![1]!
    return [0.2126,0.7152,0.0722].reduce((sum,weight,i)=>{
      const s=parseInt(hex.slice(i*2,i*2+2),16)/255
      return sum+weight*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4)
    },0)
  }
  for(const background of ['bg-canvas','bg-surface']) {
    for(const ink of ['text-primary','text-secondary','accent-primary','feedback-good','feedback-warn','feedback-bad']) {
      const ratio=(luminance(ink)+.05)/(luminance(background)+.05)
      expect(ratio,ink+' auf '+background).toBeGreaterThanOrEqual(4.5)
    }
  }
})
