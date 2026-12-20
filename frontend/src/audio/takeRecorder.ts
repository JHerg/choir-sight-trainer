import type { MixerChannelState, VoiceTrack } from '../core/types'
import { ChoirMixer } from './multiTrackMixer'

export class TakeRecorder {
  readonly buffer:AudioBuffer
  private readonly origin:number
  private readonly rate:number
  constructor(context:AudioContext, origin:number, duration:number) {
    this.origin=origin
    this.rate=context.sampleRate
    this.buffer=context.createBuffer(1,Math.ceil(duration*this.rate),this.rate)
  }
  write(time:number,samples:Float32Array) {
    const index=Math.round((time-this.origin)*this.rate)
    const out=this.buffer.getChannelData(0)
    if (index>=out.length || index+samples.length<=0) return
    out.set(samples.subarray(Math.max(0,-index),out.length-index),Math.max(0,index))
  }
}

export interface Recording {
  buffer:AudioBuffer
  bpm:number
  tracks:VoiceTrack[]
  focus:string
  mix:MixerChannelState[]
}

// Both A and B run continuously against the same sample clock. Switching only
// changes gain, so the backing voices and the current position never restart.
export class Comparison {
  private readonly ctx=new AudioContext({latencyHint:'interactive'})
  private readonly gain=this.ctx.createGain()
  private readonly source=this.ctx.createBufferSource()
  private mixer?:ChoirMixer
  private timer?:number
  private closed=false
  private own=false
  private readonly recording:Recording
  constructor(recording:Recording) { this.recording=recording }

  async play(own:boolean,done:()=>void) {
    this.own=own
    const {ctx,recording}=this
    await ctx.resume()
    if (this.closed) return
    ctx.onstatechange=this.resume
    document.addEventListener('visibilitychange',this.resume)
    window.addEventListener('pageshow',this.resume)
    const mixer=this.mixer=new ChoirMixer(ctx,recording.tracks,recording.focus,recording.mix)
    await mixer.ready
    if (this.closed) return
    const origin=ctx.currentTime+.08
    this.source.buffer=recording.buffer
    this.source.connect(this.gain).connect(ctx.destination)
    this.source.onended=()=>{ if (!this.closed) done() }
    const fill=mixer.queue(origin,recording.bpm)
    this.switchTo(this.own)
    this.source.start(origin)
    const refill=()=>{
      if (this.closed) return
      fill(ctx.currentTime)
      this.timer=window.setTimeout(refill,20)
    }
    refill()
  }

  private resume=()=>{
    if (!this.closed && !document.hidden && this.ctx.state!=='running') void this.ctx.resume()
  }

  switchTo(own:boolean) {
    this.own=own
    this.gain.gain.setTargetAtTime(own?1:0,this.ctx.currentTime,.012)
    this.mixer?.update(this.recording.mix,own?0:1)
  }

  stop() {
    this.closed=true
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange',this.resume)
    window.removeEventListener('pageshow',this.resume)
    this.ctx.onstatechange=null
    this.source.disconnect()
    this.mixer?.dispose()
    void this.ctx.close()
  }
}
