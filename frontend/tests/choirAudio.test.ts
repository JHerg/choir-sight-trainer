import { expect,it,vi } from 'vitest'
import { TakeRecorder } from '../src/audio/takeRecorder'
import { guideLevel } from '../src/core/loopController'

it('staffelt die Führung und lässt in der Prüfung die Zielstimme weg',()=>{
  expect([1,2,3].map(i=>guideLevel('guided_fadeout',i))).toEqual([1,.35,0])
  expect(guideLevel('exam_run',1)).toBe(0)
  expect(guideLevel('friction_hold',1)).toBe(0)
  expect(guideLevel('phrase_loop',1)).toBeUndefined()
})
it('richtet Mikrofonblöcke an der Audiouhr aus und schneidet beide Ränder ab',()=>{
  const data = new Float32Array(10)
  const ctx = {sampleRate:1000,createBuffer:vi.fn(()=>({getChannelData:()=>data}))}
  const recorder = new TakeRecorder(ctx as unknown as AudioContext,10,.01)
  recorder.write(9.998,new Float32Array([0,0,1,2,3]))
  recorder.write(10.008,new Float32Array([4,5,6,7]))
  recorder.write(10.2,new Float32Array([9]))
  expect([...data]).toEqual([1,2,3,0,0,0,0,0,4,5])
})
