import { useEffect, useRef, useState } from 'react'
import { Comparison, type Recording } from '../audio/takeRecorder'
import { mixPreset, type Preset } from '../core/loopController'
import type { MixerChannelState, VoiceTrack } from '../core/types'

const presets={solo:'Solo lernen',focus:'Fokus-Probe',support:'Stütze leise',karaoke:'Chor-Karaoke'}
const instruments={piano:'Klavier',cello:'Cello',soft_pad:'Fläche'}

export function ChoirControls({tracks,focus,mix,change,playing,forced}:{
  tracks:VoiceTrack[], focus:string, mix:MixerChannelState[], change:(mix:MixerChannelState[])=>void,
  playing:boolean, forced:boolean
}) {
  function patch(index:number,settings:Partial<MixerChannelState>) {
    change(mix.map((c,i)=>i===index?{...c,...settings}:c))
  }
  function preset(key:Preset) {
    change(mixPreset(tracks,focus,key).map((c,i)=>({...c,instrument:mix[i]!.instrument})))
  }
  const hasSolo = mix.some(c => c.solo)
  return <details className="choir-mix">
    <summary>Stimmen mischen</summary>
    {forced && <p>Dieses Training steuert die Lautstärke deiner Stimme automatisch.</p>}
    <div className="mix-presets">
      {(Object.keys(presets) as Preset[]).map(key=>
        <button key={key} onClick={()=>preset(key)}>{presets[key]}</button>)}
    </div>
    {mix.map((c,i)=>{
      const name=tracks[i]!.label
      const own=c.trackId===focus
      const silenced=(hasSolo && !c.solo) || c.muted
      return <div key={c.trackId} className="mix-line" data-silenced={silenced || undefined}>
        <div>
          <strong>{name}{own?' · Du':''}</strong>
          <select aria-label={'Klang '+name} disabled={playing} value={c.instrument}
            onChange={e=>patch(i,{instrument:e.target.value as MixerChannelState['instrument']})}>
            {Object.entries(instruments).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          </select>
        </div>
        <div>
          <input type="range" min="0" max="100" aria-label={'Lautstärke '+name} value={Math.round(c.volume*100)}
            disabled={forced&&own} onChange={e=>patch(i,{volume:Number(e.target.value)/100})}/>
          <output>{forced&&own?'Auto':Math.round(c.volume*100)+' %'}</output>
          <button aria-label={'Solo '+name} aria-pressed={c.solo} onClick={()=>patch(i,{solo:!c.solo})}>Solo</button>
          <button disabled={forced&&own} aria-label={'Stumm '+name} aria-pressed={c.muted} onClick={()=>patch(i,{muted:!c.muted})}>Stumm</button>
        </div>
      </div>
    })}
  </details>
}

export function CompareTake({recording}:{recording:Recording}) {
  const player=useRef<Comparison|null>(null)
  const [own,setOwn]=useState<boolean>()
  const [failed,setFailed]=useState(false)
  useEffect(()=>()=>{ player.current?.stop(); player.current=null },[])
  function stop() {
    player.current?.stop()
    player.current=null
    setOwn(undefined)
  }
  function play(value:boolean) {
    setFailed(false)
    setOwn(value)
    if (player.current) return player.current.switchTo(value)
    const next=player.current=new Comparison(recording)
    void next.play(value,stop).catch(()=>{
      if (next===player.current) { stop(); setFailed(true) }
    })
  }
  return <section className="compare">
    <h3>Im Vergleich · {recording.bpm} BPM</h3>
    <p>Wechsle beim Hören zwischen Referenz und Aufnahme. Die Begleitung läuft weiter.</p>
    <div className="mix-presets">
      <button aria-pressed={own===false} onClick={()=>play(false)}>A · Referenz</button>
      <button aria-pressed={own===true} onClick={()=>play(true)}>B · Aufnahme</button>
    </div>
    {own!==undefined && <button onClick={stop}>Wiedergabe stoppen</button>}
    {failed && <p role="alert">Wiedergabe fehlgeschlagen. Bitte erneut versuchen.</p>}
  </section>
}
