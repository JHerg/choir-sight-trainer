import { expect, it, vi } from 'vitest'
import { AudioEngine } from '../src/audio/audioEngine'
import { singerProfile } from '../src/core/pitchSmoothing'

function setup() {
  const track = { stop: vi.fn(), onended: null as (() => void) | null }
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
  const getUserMedia = vi.fn(async () => stream)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })

  const processor = {
    connect: vi.fn(), disconnect: vi.fn(),
    port: { close: vi.fn(), postMessage: vi.fn() },
  }
  const source = { connect: vi.fn(() => processor), disconnect: vi.fn() }
  const context = {
    state: 'running', sampleRate: 44100, currentTime: 9, destination: {},
    resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
    audioWorklet: { addModule: vi.fn(async () => {}) },
    createMediaStreamSource: vi.fn(() => source),
  }
  const makeContext = vi.fn(function () { return context })
  const makeProcessor = vi.fn(function () { return processor })
  vi.stubGlobal('AudioContext', makeContext)
  vi.stubGlobal('AudioWorkletNode', makeProcessor)
  const callbacks = { onError: vi.fn(), onReading: vi.fn(), onCalibration: vi.fn(), onBeat: vi.fn() }
  const engine = new AudioEngine(singerProfile('bass'), callbacks)
  return { engine, makeContext, makeProcessor, context, getUserMedia, track, stream, processor, callbacks }
}

it('startet erst per Aktion und wechselt von Bass zu Sopran ohne erneute Freigabe', async () => {
  const { engine, makeContext, makeProcessor, context, getUserMedia, processor, track } = setup()
  expect(makeContext).not.toHaveBeenCalled()
  expect(getUserMedia).not.toHaveBeenCalled()
  const started = engine.start()
  expect(context.resume).toHaveBeenCalledOnce()
  await started
  expect(getUserMedia).toHaveBeenCalledWith({ audio: {
    echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1,
  } })
  expect(makeProcessor).toHaveBeenCalledWith(context, 'choir-pitch', expect.objectContaining({
    processorOptions: { size: 4096, sampleRate: context.sampleRate },
  }))
  engine.setProfile(singerProfile('soprano'))
  expect(processor.port.postMessage).toHaveBeenCalledWith(2048)
  expect(getUserMedia).toHaveBeenCalledOnce()
  engine.stop()
  engine.stop()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(processor.port.close).toHaveBeenCalledOnce()
  expect(context.close).toHaveBeenCalledOnce()
})

it('reaktiviert die Audiouhr nach Standby, aber nicht nach dem Stoppen', async () => {
  const { engine, context } = setup()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  await engine.start()
  context.state = 'interrupted'
  hidden.mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(context.resume).toHaveBeenCalledOnce()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(context.resume).toHaveBeenCalledTimes(2)
  engine.stop()
  window.dispatchEvent(new Event('pageshow'))
  expect(context.resume).toHaveBeenCalledTimes(2)
})

it('gibt eine erst nach dem Abbruch erteilte Mikrofonfreigabe sofort wieder frei', async () => {
  const { engine, getUserMedia, stream, track, makeProcessor } = setup()
  const pending = Promise.withResolvers<typeof stream>()
  getUserMedia.mockReturnValue(pending.promise)
  const start = engine.start()
  engine.stop()
  pending.resolve(stream)
  await start
  expect(track.stop).toHaveBeenCalledOnce()
  expect(makeProcessor).not.toHaveBeenCalled()
})

it('räumt bei einem getrennten Mikrofon auf und meldet das Ende', async () => {
  const { engine, track, context, callbacks } = setup()
  await engine.start()
  track.onended?.()
  expect(callbacks.onError).toHaveBeenCalledOnce()
  expect(context.close).toHaveBeenCalledOnce()
})
