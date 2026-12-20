import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ScoreSession } from '../src/audio/scoreSession'
import { readEnsemble } from '../src/core/musicXmlParser'
import { excerpt, mixPreset } from '../src/core/loopController'

const audio=vi.hoisted(()=>({
  now:0, queue:vi.fn(), stop:vi.fn(), record:vi.fn(),
  signal:(_midi:number,_time:number)=>{},
}))
vi.mock('../src/audio/audioEngine',()=>({
  AudioEngine:class {
    audioContext={
      sampleRate:44100,get currentTime(){return audio.now},
      createBuffer:()=>({getChannelData:()=>new Float32Array(10)}),
    }
    start=async()=>{}
    stop=audio.stop
    record=audio.record
    constructor(_:unknown,cb:{onReading:(p:{midiFloat:number},r:{audioTime:number},level:number)=>void}) {
      audio.signal=(midi,time)=>cb.onReading({midiFloat:midi},{audioTime:time},.08)
    }
  }
}))
vi.mock('../src/audio/multiTrackMixer',()=>({
  ChoirMixer:class {
    ready=Promise.resolve()
    queue=audio.queue
    dispose=vi.fn()
  }
}))

it.each(['P4-V1','P1-V1'])('führt Takte 5–8 mit Vorbild, Bewertung, Rampe und kalibrierter Aufnahme durch (%s)',async focus=>{
  audio.now=0
  audio.queue.mockClear()
  audio.record.mockClear()
  let draw=()=>{}
  vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{draw=fn;return 1})
  vi.stubGlobal('cancelAnimationFrame',vi.fn())
  const piece=readEnsemble(readFileSync('src/abend.musicxml','utf8'),{active:focus})
  const {tracks,notes,bars}=excerpt(piece,5,8)
  const finish=vi.fn(),stage=vi.fn()
  const session=new ScoreSession({notes,bars,focus,tracks,mode:'phrase_loop',target:85,
    mix:mixPreset(tracks,focus,'karaoke'),voice:focus==='P4-V1'?'bass':'soprano',
    stage,finish,bpm:80,record:true,wait:false,live:false,assessment:'sing',strictness:'choir',
    click:false,subdivision:false,latency:60,pulse:vi.fn(),trace:vi.fn(),move:vi.fn(),sing:vi.fn()})
  await session.start()
  for (const [i,bpm] of [80,85].entries()) {
    const beat=60/bpm
    expect(stage).toHaveBeenLastCalledWith(true,i+1,bpm,i?100:undefined)
    expect(audio.queue.mock.calls.at(-1)!.slice(1,4)).toEqual([bpm,1,true])
    audio.now+=.11+16*beat
    draw()
    const origin=audio.now+.1+4*beat
    expect(audio.record).toHaveBeenLastCalledWith(origin+.06,origin+.06+16*beat)
    for (const n of notes) {
      for (let t=0;t<n.durationBeats*beat;t+=.012) {
        audio.signal(n.midi!,origin+.06+n.beatStart*beat+t)
      }
    }
    audio.now=origin+16*beat+.4
    draw()
  }
  expect(finish).toHaveBeenCalledWith(undefined,expect.objectContaining({rate:100}),
    expect.objectContaining({bpm:85,focus}))
  expect(audio.stop).toHaveBeenCalled()
})
