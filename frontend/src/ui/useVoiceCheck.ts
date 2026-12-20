import { useEffect, useRef, useState } from 'react'
import { AudioEngine } from '../audio/audioEngine'
import { noteName, singerProfile, type Reading, type SingingVoice } from '../core/pitchSmoothing'
import { readVoice, saveVoice, type VoiceSettings } from '../storage/voiceProfile'

type MicState = 'off' | 'starting' | 'listening' | 'calibrating'

function startError(error: unknown) {
  if (!window.isSecureContext) return 'Bitte öffne Chorraum über HTTPS.'
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'Erlaube den Mikrofonzugriff in den Website-Einstellungen.'
    if (error.name === 'NotFoundError') return 'Kein Mikrofon gefunden. Bitte prüfe die Verbindung.'
    if (error.name === 'NotReadableError') return 'Das Mikrofon ist belegt. Schließe andere Audio-Apps.'
  }
  return 'Mikrofonstart fehlgeschlagen. Prüfe deinen Browser und versuche es erneut.'
}

export function useVoiceCheck() {
  const engine = useRef<AudioEngine | null>(null)
  const [settings, setSettings] = useState<VoiceSettings>({ voice: 'bass' })
  const touched = useRef(false)
  const [mic, setMic] = useState<MicState>('off')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [raw, setRaw] = useState<Reading>()
  const [beat, setBeat] = useState(0)
  const [failed, setFailed] = useState(false)
  const [sessionOnly, setSessionOnly] = useState(false)
  const profile = singerProfile(settings.voice, settings.offset)

  useEffect(() => {
    let closed = false
    void readVoice().then(saved => {
      if (!closed && !touched.current && saved) setSettings(saved)
    }).catch(() => { if (!closed) setSessionOnly(true) })
    return () => {
      closed = true
      engine.current?.stop()
      engine.current = null
    }
  }, [])

  useEffect(() => {
    if (touched.current) void saveVoice(settings).catch(() => setSessionOnly(true))
  }, [settings])

  function select(voice: SingingVoice) {
    touched.current = true
    setSettings({ ...settings, voice })
    engine.current?.setProfile(singerProfile(voice, settings.offset))
    setNote('')
    setRaw(undefined)
  }

  function stop() {
    engine.current?.stop()
    engine.current = null
    setMic('off')
    setNote('')
    setRaw(undefined)
  }

  function calibrate(audio: AudioEngine) {
    setMic('calibrating')
    setNote('')
    setRaw(undefined)
    setBeat(0)
    setFailed(false)
    audio.calibrate()
  }

  async function start(withClaps = false) {
    if (engine.current) {
      if (withClaps && mic === 'listening') calibrate(engine.current)
      return
    }
    touched.current = true
    setError('')
    setMic('starting')
    let lastDiagnostic = -Infinity
    const audio = new AudioEngine(profile, {
      onReading(frame, reading) {
        setNote(frame ? noteName(frame.midiFloat) : '')
        if (reading.audioTime - lastDiagnostic >= 0.1) {
          lastDiagnostic = reading.audioTime
          setRaw(reading)
        }
      },
      onBeat: setBeat,
      onCalibration(offset) {
        setMic('listening')
        setFailed(offset === null)
        if (offset !== null) setSettings(previous => ({ ...previous, offset }))
      },
      onError(message) {
        stop()
        setError(message)
      },
    })
    engine.current = audio
    try {
      await audio.start()
      if (engine.current !== audio) return
      if (withClaps) calibrate(audio)
      else setMic('listening')
    } catch (reason) {
      if (engine.current !== audio) return
      stop()
      setError(startError(reason))
    }
  }

  return { mic, note, error, profile, raw, beat, failed, sessionOnly, settings, start, stop, select }
}
