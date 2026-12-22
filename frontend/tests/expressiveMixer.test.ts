import { expect,it,vi } from 'vitest'
import { ChoirMixer } from '../src/audio/multiTrackMixer'
import { firstPosition,insertNote,createSheet,splitTriplet } from '../src/core/editor'
import { changeExpression } from '../src/core/expression'
import { mixPreset } from '../src/core/loopController'
import { readEnsemble } from '../src/core/musicXmlParser'
import { planPerformance } from '../src/core/performance'

const instrument=vi.hoisted(()=>({start:vi.fn(),dispose:vi.fn()}))
vi.mock('smplr',()=>({SplendidGrandPiano:class {start=instrument.start;dispose=instrument.dispose}}))

it('plant beide Triolen auf der Audiouhr mit exakt einem bzw. zwei Schlägen',()=>{
  instrument.start.mockClear()
  let xml=createSheet('Dreiergruppe','treble',0,'4/4')
  for (const [index,beats] of [1,2,1].entries())
    xml=insertNote(xml,{...firstPosition,index},{step:'C',octave:5,alter:0},beats)
  const {tracks,active}=planPerformance(readEnsemble(splitTriplet(splitTriplet(xml,firstPosition),{...firstPosition,index:3})),true)
  const audio={currentTime:0,createGain:()=>({gain:{setTargetAtTime:vi.fn()},connect:(other:AudioNode)=>other,disconnect:vi.fn()}),
    createStereoPanner:()=>({pan:{value:0},connect:vi.fn()})}
  const mixer=new ChoirMixer(audio as unknown as AudioContext,tracks,active,mixPreset(tracks,active,'solo'))
  const fill=mixer.queue(2,120)
  for (let i=0;i<50;i++) fill(i/10)
  expect(instrument.start.mock.calls.map(([n])=>n.time)).toEqual([0,1,2,3,5,7,9].map(n=>2+n/6))
  mixer.dispose()
})

it('plant je Wiederholung einen Anschlag pro Bindung und eine lineare Lautstärkerampe',async()=>{
  instrument.start.mockClear()
  instrument.dispose.mockClear()
  const ramp=vi.fn()
  const audio={
    currentTime:0,
    createGain:()=>({gain:{setTargetAtTime:vi.fn(),setValueAtTime:vi.fn(),linearRampToValueAtTime:ramp,
      cancelScheduledValues:vi.fn()},connect:(other:AudioNode)=>other,disconnect:vi.fn()}),
    createStereoPanner:()=>({pan:{value:0},connect:vi.fn()}),
  }
  let xml=createSheet('Vortrag','bass',0,'4/4')
  for (let index=0;index<4;index++)
    xml=insertNote(xml,{...firstPosition,index},{step:'G',octave:2,alter:0},1)
  for (const sign of ['tie','p','crescendo','backward'] as const) xml=changeExpression(xml,firstPosition,sign,2)
  xml=changeExpression(xml,{...firstPosition,index:2},'f')
  const {tracks,active}=planPerformance(readEnsemble(xml),true)
  const mixer=new ChoirMixer(audio as unknown as AudioContext,tracks,active,mixPreset(tracks,active,'solo'))
  const fill=mixer.queue(2,60)
  for (let i=0;i<100;i++) fill(i/10)
  const attacks=instrument.start.mock.calls.map(([n])=>n)
  expect(attacks.map(n=>n.time)).toEqual([2,4,5,6,8,9])
  expect(attacks[0]).toMatchObject({note:43,duration:2})
  expect(attacks[1]!.duration).toBe(.96)
  expect(ramp).toHaveBeenCalledWith(.4,2)
  expect(ramp).toHaveBeenCalledWith(.83,4)
  expect(ramp).toHaveBeenCalledWith(.83,8)
  mixer.dispose()
  expect(instrument.dispose).toHaveBeenCalledOnce()
})
