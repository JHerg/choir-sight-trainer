import { afterEach, expect, it, vi } from 'vitest'
import { PracticePlayer } from '../src/audio/practicePlayer'
import { createPractice } from '../src/core/drillGenerator'

const mixer = vi.hoisted(() => ({
  schedule: vi.fn(), dispose: vi.fn(), ready: Promise.resolve(),
}))

vi.mock('../src/audio/multiTrackMixer', () => ({
  MultiTrackMixer: class {
    schedule = mixer.schedule
    dispose = mixer.dispose
    ready = mixer.ready
  },
}))

const plan = createPractice({
  mode: 'ensemble', voice: 'bass', key: 'G', bpm: 80, prelude: false, click: true,
})

function setup() {
  vi.useFakeTimers()
  const context = {
    currentTime: 0, state: 'running',
    resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
  }
  vi.stubGlobal('AudioContext', vi.fn(function () { return context }))
  const events = { onBeat: vi.fn(), onEnd: vi.fn(), onError: vi.fn() }
  return { context, events, player: new PracticePlayer(events) }
}

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  mixer.ready = Promise.resolve()
})

it('stoppt während des Ladens ohne nachträglichen Start', async () => {
  const { player, events, context } = setup()
  let finish!: () => void
  mixer.ready = new Promise<void>(resolve => { finish = resolve })
  const starting = player.start(plan)
  player.stop()
  finish()
  await starting
  expect(context.close).toHaveBeenCalledOnce()
  expect(mixer.dispose).toHaveBeenCalledOnce()
  expect(mixer.schedule).not.toHaveBeenCalled()
  expect(events.onBeat).not.toHaveBeenCalled()
  expect(events.onError).not.toHaveBeenCalled()
})

it('setzt nach Standby anhand der Audiouhr fort und räumt am Ende auf', async () => {
  const { player, events, context } = setup()
  await player.start(plan)
  expect(mixer.schedule).toHaveBeenCalledWith(plan.beats[0], 0.08, 0.75, 0)
  context.state = 'suspended'
  vi.advanceTimersByTime(2000)
  expect(mixer.schedule).toHaveBeenCalledOnce()
  window.dispatchEvent(new Event('pageshow'))
  expect(context.resume).toHaveBeenCalledTimes(2)
  context.state = 'running'
  context.currentTime = 0.75
  vi.advanceTimersByTime(20)
  expect(mixer.schedule).toHaveBeenLastCalledWith(plan.beats[1], 0.83, 0.75, 1)
  context.currentTime = 120.09
  vi.advanceTimersByTime(100)
  expect(events.onEnd).toHaveBeenCalledOnce()
  expect(context.close).toHaveBeenCalledOnce()
  expect(mixer.dispose).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('gibt den Audiokontext auch nach einem Ladefehler frei', async () => {
  const { player, events, context } = setup()
  mixer.ready = Promise.reject(new Error('Sample fehlt'))
  await player.start(plan)
  expect(events.onError).toHaveBeenCalledOnce()
  expect(context.close).toHaveBeenCalledOnce()
  expect(mixer.schedule).not.toHaveBeenCalled()
})
