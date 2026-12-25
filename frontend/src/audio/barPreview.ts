import type { BarPreviewPlan } from '../core/performance'
import { ChoirMixer } from './multiTrackMixer'

// Plays a single focus bar using AudioContext.currentTime exclusively.
export class BarPreview {
  private context?:AudioContext
  private mixer?:ChoirMixer
  private frame?:number
  private run=0

  async start(plan:BarPreviewPlan,bpm:number,callbacks:{onEnd:()=>void,onError:(message:string)=>void}) {
    const token=++this.run
    this.stopMixer()
    try {
      const context=this.context??=new AudioContext({latencyHint:'interactive'})
      await context.resume()
      if (token!==this.run) return
      if (context.state!=='running') {
        callbacks.onError('Audio konnte nicht gestartet werden.')
        return
      }
      const mixer=new ChoirMixer(context,plan.tracks,plan.focus,plan.mix)
      this.mixer=mixer
      await mixer.ready
      if (token!==this.run) {
        mixer.dispose()
        return
      }
      const origin=context.currentTime+.06
      const end=origin+plan.beats*60/bpm+.25
      const play=mixer.queue(origin,bpm)
      const step=()=>{
        if (token!==this.run) return
        const now=context.currentTime
        play(now)
        if (now>=end) {
          this.stop()
          callbacks.onEnd()
          return
        }
        this.frame=requestAnimationFrame(step)
      }
      step()
    } catch {
      if (token!==this.run) return
      this.stop()
      callbacks.onError('Takt konnte nicht abgespielt werden.')
    }
  }

  private stopMixer() {
    if (this.frame!==undefined) {
      cancelAnimationFrame(this.frame)
      this.frame=undefined
    }
    this.mixer?.dispose()
    this.mixer=undefined
  }

  stop() {
    this.run++
    this.stopMixer()
  }

  close() {
    this.stop()
    void this.context?.close()
    this.context=undefined
  }
}
