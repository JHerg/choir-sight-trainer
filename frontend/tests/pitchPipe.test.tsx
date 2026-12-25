import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defaultPitchPipeForVoice,
  evaluatePitchMatch,
  keyboardOctaveForMidi,
  midiFromStaffStep,
  spellPitch,
  staffPlacement,
  staffPlacements,
  triadMidis,
} from '../src/core/pitchPipe'
import { AudioEngine } from '../src/audio/audioEngine'
import { PitchPipeAudio } from '../src/audio/pitchPipeAudio'
import { PitchPipe } from '../src/ui/PitchPipe'
import { VoiceCheck } from '../src/ui/VoiceCheck'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async () => {}),
}))

vi.mock('smplr', () => ({
  SplendidGrandPiano: class {
    ready = Promise.resolve()
    start = vi.fn()
    stop = vi.fn()
    dispose = vi.fn()
  },
  Sampler: class {
    ready = Promise.resolve()
    start = vi.fn()
    stop = vi.fn()
    dispose = vi.fn()
  },
}))

function installFakeAudioContext() {
  const oscStarts: number[] = []
  const closeSpy = vi.fn(async () => {})
  const orig = globalThis.AudioContext
  globalThis.AudioContext = class {
    currentTime = 0
    state: AudioContextState = 'running'
    destination = {}
    resume = vi.fn(async () => { this.state = 'running' })
    close = closeSpy
    createGain = () => ({
      gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
      connect: vi.fn().mockReturnThis(),
      disconnect: vi.fn(),
    })
    createStereoPanner = () => ({ pan: { value: 0 }, connect: vi.fn().mockReturnThis(), disconnect: vi.fn() })
    createOscillator = () => ({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn().mockReturnThis(),
      start: vi.fn((t: number) => { oscStarts.push(t) }),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    })
  } as unknown as typeof AudioContext
  return { oscStarts, closeSpy, restore: () => { globalThis.AudioContext = orig } }
}

afterEach(() => {
  cleanup()
  db.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Pure Core: pitchPipe.ts (Bass G2–C3, Tenor 8↓, Sopran C5–G5 & C6)', () => {
  it('schreibt chorübliche deutsche Tonnamen (C♯, E♭, F♯, A♭, B, H) und Notenlinien korrekt', () => {
    expect(spellPitch(49).label).toBe('C♯3')
    expect(spellPitch(51).label).toBe('E♭3')
    expect(spellPitch(54).label).toBe('F♯3')
    expect(spellPitch(56).label).toBe('A♭3')
    expect(spellPitch(58)).toMatchObject({ label: 'B3', accidental: '♭', diatonicIndex: 6 })
    expect(spellPitch(59)).toMatchObject({ label: 'H3', accidental: '', diatonicIndex: 6 })

    // Bass G2–C3
    expect(staffPlacement(43, 'bass')).toMatchObject({ label: 'G2', step: 0, ledgerSteps: [] })
    expect(staffPlacement(48, 'bass')).toMatchObject({ label: 'C3', step: 3, ledgerSteps: [] })
    expect(staffPlacement(36, 'bass')).toMatchObject({ label: 'C2', step: -4, ledgerSteps: [-2, -4] })

    // Tenor 8↓ (klingend G3 -> notiert G4 auf Linie step 2; klingend C4 -> notiert C5 auf step 5)
    expect(staffPlacement(55, 'treble_8vb')).toMatchObject({ label: 'G3', step: 2, ledgerSteps: [] })
    expect(staffPlacement(60, 'treble_8vb')).toMatchObject({ label: 'C4', step: 5, ledgerSteps: [] })

    // Sopran C5–G5 und oberer Rand C6 mit Dur-Dreiklang (kein Absturz)
    expect(staffPlacement(72, 'treble')).toMatchObject({ label: 'C5', step: 5, ledgerSteps: [] })
    expect(staffPlacement(79, 'treble')).toMatchObject({ label: 'G5', step: 9, ledgerSteps: [] })
    const topMajor = staffPlacements(84, 'treble', 'major')
    expect(topMajor.map(n => n.midi)).toEqual([84, 88, 91])
    expect(topMajor[0]!.ledgerSteps).toEqual([10, 12])
    expect(topMajor[2]!.ledgerSteps).toEqual([10, 12, 14, 16])

    // Direkter Notensystem-Tipp -> Stammton
    expect(midiFromStaffStep(0, 'bass')).toBe(43)       // G2
    expect(midiFromStaffStep(2, 'treble_8vb')).toBe(55) // G3
    expect(midiFromStaffStep(5, 'treble')).toBe(72)     // C5

    // Oktav-Synchronisation & Nachsingen-Bewertung
    expect(keyboardOctaveForMidi(60, 3)).toBe(3) // oberes C4 bleibt in C3–C4
    expect(keyboardOctaveForMidi(47, 3)).toBe(2) // H2 springt nach C2–C3
    expect(defaultPitchPipeForVoice('bass')).toEqual({ clef: 'bass', midi: 48 })
    expect(defaultPitchPipeForVoice('soprano')).toEqual({ clef: 'treble', midi: 67 })
    expect(triadMidis(48, 'minor')).toEqual([48, 51, 55])
    expect(evaluatePitchMatch(55.15, 55).status).toBe('hit')
    expect(evaluatePitchMatch(54.2, 55)).toMatchObject({ status: 'low', label: 'Etwas höher ↑' })
    expect(evaluatePitchMatch(55.8, 55)).toMatchObject({ status: 'high', label: 'Etwas tiefer ↓' })
  })
})

describe('PitchPipeAudio: Arpeggio-Timer-Abbruch & Cleanup', () => {
  it('bricht laufende Arpeggio-Timer bei schnellem Neu-Tipp oder close() sauber ab', async () => {
    vi.useFakeTimers()
    const fake = installFakeAudioContext()
    try {
      const audio = new PitchPipeAudio()
      await audio.play([48, 52, 55], 'pipe')
      expect(fake.oscStarts.length).toBe(3) // 1. Ton (3 Partials)

      // Nach 50 ms sofort neuen Ton tippen -> Terz/Quinte des alten Dreiklangs dürfen nicht nachfeuern
      vi.advanceTimersByTime(50)
      await audio.play([55], 'pipe')
      const countAfterSecond = fake.oscStarts.length
      expect(countAfterSecond).toBe(6)

      vi.advanceTimersByTime(500)
      expect(fake.oscStarts.length).toBe(countAfterSecond)

      audio.close()
      expect(fake.closeSpy).toHaveBeenCalledTimes(1)
    } finally {
      fake.restore()
    }
  })
})

describe('PitchPipe UI: Kopplung, Persistenz, 0 Mikrofon im Standard & Nachsingen prüfen', () => {
  it('öffnet über „Anstimmen“ im Probenraum, bleibt 100 % ohne Mikrofon, koppelt System & Klaviatur und persistiert Einstellungen', async () => {
    const fake = installFakeAudioContext()
    const engineStart = vi.spyOn(AudioEngine.prototype, 'start').mockResolvedValue()
    const getUserMedia = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })

    try {
      const user = userEvent.setup()
      const { unmount } = render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)

      await user.click(await screen.findByRole('button', { name: 'Anstimmen' }))
      expect(await screen.findByRole('heading', { name: 'Anstimmen' })).toBeTruthy()

      // Bass-Vorbelegung: Bassschlüssel + C3 + Oktave C3 – C4
      expect(screen.getByRole('button', { name: 'Bassschlüssel' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: 'C3' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByText('C3 – C4')).toBeTruthy()

      // Tipp auf Klaviaturtaste G3 aktualisiert Notensystem & spielt Ton
      await user.click(screen.getByRole('button', { name: 'G3' }))
      expect(screen.getByRole('button', { name: 'G3' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('img', { name: /Notensystem: G3/ })).toBeTruthy()

      // Schritt unter C3 (über C3 -> H2) wechselt Klaviatur-Oktave automatisch auf C2 – C3
      await user.click(screen.getByRole('button', { name: 'C3' }))
      await user.click(screen.getByRole('button', { name: 'Einen Halbton tiefer' }))
      expect(screen.getByText('C2 – C3')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'H2' }).getAttribute('aria-pressed')).toBe('true')

      // Direkter Klick auf die unterste Notenlinie im Bassschlüssel (G2, step 0 -> y = 100)
      const staff = document.querySelector('.pipe-staff') as SVGSVGElement
      vi.spyOn(staff, 'getBoundingClientRect').mockReturnValue({
        top: 0, left: 0, width: 240, height: 124, right: 240, bottom: 124, x: 0, y: 0, toJSON: () => ({}),
      })
      // viewBox für H2 (step 2): minY=20, maxY=144 -> y=100 entspricht clientY = (100 - 20) / 124 * 124 = 80
      fireEvent.click(staff, { clientY: 80 })
      expect(screen.getByRole('button', { name: 'G2' }).getAttribute('aria-pressed')).toBe('true')

      // Schlüssel, Modus & Klang ändern -> wird in choir-pitch-pipe-v1 gespeichert
      await user.click(screen.getByRole('button', { name: 'Violinschlüssel 8↓ (Tenor)' }))
      await user.click(screen.getByRole('button', { name: 'Dur' }))
      await user.click(screen.getByRole('button', { name: 'Stimmpfeife' }))

      await waitFor(() => expect(db.get('choir-pitch-pipe-v1')).toMatchObject({
        clef: 'treble_8vb',
        midi: 43,
        mode: 'major',
        sound: 'pipe',
      }))

      // Garantiert 0 Mikrofon-Aufrufe während des gesamten reinen Anstimmens!
      expect(engineStart).not.toHaveBeenCalled()
      expect(getUserMedia).not.toHaveBeenCalled()

      // Neu öffnen lädt gespeicherten Schlüssel, Ton, Modus & Klang
      unmount()
      render(<PitchPipe voice="soprano" back={vi.fn()} alreadyAwake={false} />)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Violinschlüssel 8↓ (Tenor)' }).getAttribute('aria-pressed')).toBe('true')
        expect(screen.getByRole('button', { name: 'Dur' }).getAttribute('aria-pressed')).toBe('true')
        expect(screen.getByRole('button', { name: 'Stimmpfeife' }).getAttribute('aria-pressed')).toBe('true')
      })
    } finally {
      fake.restore()
    }
  })

  it('startet „Nachsingen prüfen“ nur auf Wunsch, prüft gegen Grundton und räumt Mikrofon + AudioContext beim Beenden auf', async () => {
    const fake = installFakeAudioContext()
    let onReadingCb: ((frame: { midiFloat: number, frequencyHz: number, clarity: number, rmsVolume: number, audioTime: number } | null) => void) | undefined
    const origStart = AudioEngine.prototype.start
    const stopSpy = vi.spyOn(AudioEngine.prototype, 'stop').mockImplementation(() => {})
    const startSpy = vi.spyOn(AudioEngine.prototype, 'start').mockImplementation(async function (this: AudioEngine) {
      const cbs = (this as unknown as { callbacks: { onReading: typeof onReadingCb } }).callbacks
      onReadingCb = cbs.onReading
    })
    const back = vi.fn()

    try {
      const user = userEvent.setup()
      render(<PitchPipe voice="soprano" back={back} alreadyAwake={false} />)

      const singSwitch = await screen.findByRole('switch', { name: 'Nachsingen prüfen' })
      expect(singSwitch.getAttribute('aria-checked')).toBe('false')
      expect(startSpy).not.toHaveBeenCalled()

      // In Dur-Modus zeigt Hinweis explizit den Grundton (G4 bei Sopran)
      await user.click(screen.getByRole('button', { name: 'Dur' }))
      await user.click(singSwitch)
      await waitFor(() => expect(startSpy).toHaveBeenCalledTimes(1))
      expect(screen.getByText(/Sing den Grundton G4 nach/)).toBeTruthy()

      // Gesungenen Ton simulieren (nach Ablauf der Lautsprecher-Pause)
      vi.spyOn(performance, 'now').mockReturnValue(Date.now() + 10000)
      act(() => {
        onReadingCb?.({ midiFloat: 67.08, frequencyHz: 392, clarity: 0.96, rmsVolume: 0.05, audioTime: 1 })
      })
      expect(screen.getByText('Getroffen')).toBeTruthy()

      // Ausschalten stoppt Mikrofon sofort und leert Feedback
      await user.click(singSwitch)
      expect(stopSpy).toHaveBeenCalledTimes(1)
      expect(screen.queryByText('Getroffen')).toBeNull()

      // Erneut einschalten und dann per Zurück-Button verlassen -> schließt Mikrofon & AudioContext
      await user.click(singSwitch)
      await waitFor(() => expect(startSpy).toHaveBeenCalledTimes(2))
      await user.click(screen.getByRole('button', { name: 'Zurück zum Probenraum' }))
      expect(stopSpy).toHaveBeenCalledTimes(2)
      expect(fake.closeSpy).toHaveBeenCalledTimes(1)
      expect(back).toHaveBeenCalledTimes(1)
    } finally {
      AudioEngine.prototype.start = origStart
      fake.restore()
    }
  })

  it('zeigt die drei Werkzeuge in der Reihenfolge Anstimmen → Einsingen → Ton prüfen und stoppt das Mikrofon beim Tippen auf ← Ton prüfen', async () => {
    const startSpy = vi.spyOn(AudioEngine.prototype, 'start').mockResolvedValue()
    const stopSpy = vi.spyOn(AudioEngine.prototype, 'stop').mockImplementation(() => {})
    const openLibrary = vi.fn()
    const user = userEvent.setup()
    render(<VoiceCheck openLibrary={openLibrary} alreadyAwake={false} />)

    const cards = [...document.querySelectorAll('.tool-grid .tool-card')]
    expect(cards.map(c => c.getAttribute('aria-label'))).toEqual(['Anstimmen', 'Einsingen', 'Ton prüfen'])

    await user.click(screen.getByRole('button', { name: 'Alle Stücke in der Bibliothek' }))
    expect(openLibrary).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Ton prüfen' }))
    await waitFor(() => expect(startSpy).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('heading', { name: 'Ton prüfen' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Zurück zum Probenraum' }))
    expect(stopSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Dein Probenraum' })).toBeTruthy()
  })
})
