import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendBar, correct, createSheet, firstPosition, insertNote, inspectBar, splitTriplet, staffPitch } from '../src/core/editor'
import { changeExpression } from '../src/core/expression'
import { readEnsemble } from '../src/core/musicXmlParser'
import { planPerformance } from '../src/core/performance'
import { ScoreClock, WaitCursor } from '../src/core/reading'
import { updateScoreSignature } from '../src/core/scoreSignature'
import { AudioEngine } from '../src/audio/audioEngine'
import { ChoirMixer } from '../src/audio/multiTrackMixer'
import { NotePreview } from '../src/audio/notePreview'
import { BarEditor } from '../src/ui/BarEditor'
import { FocusBar } from '../src/ui/FocusBar'
import { Reader } from '../src/ui/Reader'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async () => {}),
}))

vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready }: { ready: (v: boolean) => void }) => {
    useEffect(() => { ready(true) }, [ready])
    return <div data-testid="score-view" />
  },
}))

vi.mock('smplr', () => ({
  SplendidGrandPiano: class {
    ready = Promise.resolve()
    start = vi.fn()
    dispose = vi.fn()
  },
  Sampler: class {
    ready = Promise.resolve()
    start = vi.fn()
    dispose = vi.fn()
  },
}))

afterEach(() => {
  cleanup()
  db.clear()
  vi.restoreAllMocks()
})

describe('Punkt 1: Mikrofonfreies Anhören im Modus „Im Takt“', () => {
  it('startet bei mode=listen trotz live=true, ribbon=true und record=true niemals getUserMedia oder MiniStaff', async () => {
    let xml = createSheet('Bass-Probe', 'bass', 0, '4/4')
    xml = insertNote(xml, firstPosition, staffPitch(0, 'bass', 0), 2) // G2
    xml = insertNote(xml, { ...firstPosition, index: 1 }, staffPitch(3, 'bass', 0), 2) // C3
    const piece = { id: 'sheet:listen-test', xml, title: 'Bass-Probe', builtIn: false }

    db.set('choir-voice-v1', { voice: 'bass', offset: 60 })
    db.set('choir-reader-v1', { mode: 'listen', live: true, ribbon: true, bpm: 80, click: false })
    db.set('choir-piece-v1:sheet:listen-test', { from: 1, transpose: 0, record: true })

    const engineStart = vi.spyOn(AudioEngine.prototype, 'start').mockResolvedValue()
    const getUserMedia = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    })

    // Minimal AudioContext mock so ScoreSession can run the non-mic branch cleanly in jsdom
    const fakeGain = { gain: { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn().mockReturnThis(), disconnect: vi.fn() }
    const fakePan = { pan: { value: 0 }, connect: vi.fn().mockReturnThis(), disconnect: vi.fn() }
    const origAudioContext = globalThis.AudioContext
    globalThis.AudioContext = class {
      currentTime = 0
      state = 'running'
      destination = {}
      onstatechange = null
      resume = vi.fn(async () => {})
      close = vi.fn(async () => {})
      createGain = () => fakeGain
      createStereoPanner = () => fakePan
    } as unknown as typeof AudioContext

    try {
      const user = userEvent.setup()
      render(<Reader piece={piece} back={vi.fn()} />)

      const playBtn = await screen.findByRole('button', { name: 'Abspielen' })
      await user.click(playBtn)

      await waitFor(() => expect(screen.getByRole('button', { name: 'Stoppen' })).toBeTruthy())
      expect(engineStart).not.toHaveBeenCalled()
      expect(getUserMedia).not.toHaveBeenCalled()
      expect(document.querySelector('.live-reference')).toBeNull()

      await user.click(screen.getByRole('button', { name: 'Stoppen' }))

      // Im Mixer ist Live-Notensystem in mode=listen ausgeblendet, aber beim Wechsel auf Warten wieder mit gespeichertem true da
      await user.click(screen.getByRole('button', { name: 'Stimmen-Mixer' }))
      expect(screen.queryByRole('switch', { name: 'Live-Notensystem' })).toBeNull()
      await user.selectOptions(screen.getByLabelText('Training'), 'Warten')
      const liveSwitch = await screen.findByRole('switch', { name: 'Live-Notensystem' })
      expect(liveSwitch.getAttribute('aria-checked')).toBe('true')
    } finally {
      globalThis.AudioContext = origAudioContext
    }
  })
})

describe('Punkt 2: Pure-Core Balkensetzung (Bass G2–C3 & Sopran C5–G5) und FocusBar', () => {
  it('setzt <beam> für Achtel, punktierte Achtel+16tel (Haken), 16tel+punktierte Achtel, Triolen und entfernt sie bei Pausen/Resize', () => {
    const g2 = staffPitch(0, 'bass', 0)
    const c3 = staffPitch(3, 'bass', 0)
    // 1) 4/4 Bass: [Achtel, Achtel] | [punkt. Achtel, 16tel] | [16tel, punkt. Achtel] | [Achtel, Pause]
    let xml = createSheet('Bass-Balken', 'bass', 0, '4/4')
    xml = insertNote(xml, { ...firstPosition, index: 0 }, g2, 0.5)
    xml = insertNote(xml, { ...firstPosition, index: 1 }, c3, 0.5)
    xml = insertNote(xml, { ...firstPosition, index: 2 }, g2, 0.75)
    xml = insertNote(xml, { ...firstPosition, index: 3 }, c3, 0.25)
    xml = insertNote(xml, { ...firstPosition, index: 4 }, g2, 0.25)
    xml = insertNote(xml, { ...firstPosition, index: 5 }, c3, 0.75)
    xml = insertNote(xml, { ...firstPosition, index: 6 }, g2, 0.5)
    xml = insertNote(xml, { ...firstPosition, index: 7 }, null, 0.5)

    const notes = [...xml.matchAll(/<note\b[^>]*>[\s\S]*?<\/note>/g)].map(m => m[0])
    expect(notes).toHaveLength(8)
    // Beat 1: Achtel-Paar
    expect(notes[0]).toContain('<beam number="1">begin</beam>')
    expect(notes[1]).toContain('<beam number="1">end</beam>')
    // Beat 2: punktierte Achtel + 16tel (backward hook)
    expect(notes[2]).toContain('<beam number="1">begin</beam>')
    expect(notes[2]).not.toContain('number="2"')
    expect(notes[3]).toContain('<beam number="1">end</beam>')
    expect(notes[3]).toContain('<beam number="2">backward hook</beam>')
    // Beat 3: 16tel + punktierte Achtel (forward hook)
    expect(notes[4]).toContain('<beam number="1">begin</beam>')
    expect(notes[4]).toContain('<beam number="2">forward hook</beam>')
    expect(notes[5]).toContain('<beam number="1">end</beam>')
    // Beat 4: einzelne Achtel + Pause -> keine Balken!
    expect(notes[6]).not.toContain('<beam')
    expect(notes[7]).not.toContain('<beam')

    // Resize: erste Achtel wird zur Viertel -> verbleibende einzelne Achtel verliert ihren Balken
    let resized = createSheet('Resize-Test', 'bass', 0, '4/4')
    resized = insertNote(resized, { ...firstPosition, index: 0 }, g2, 0.5)
    resized = insertNote(resized, { ...firstPosition, index: 1 }, c3, 0.5)
    expect(resized).toContain('<beam number="1">begin</beam>')
    resized = correct(resized, { ...firstPosition, index: 0 }, { beats: 1 })
    expect(resized).not.toContain('<beam')

    // Löschen: 3 Sechzehntel -> nach Löschen der mittleren bleiben 2 Sechzehntel sauber gebalkt
    let del = createSheet('Delete-Test', 'bass', 0, '4/4')
    del = insertNote(del, { ...firstPosition, index: 0 }, g2, 0.25)
    del = insertNote(del, { ...firstPosition, index: 1 }, c3, 0.25)
    del = insertNote(del, { ...firstPosition, index: 2 }, g2, 0.25)
    del = correct(del, { ...firstPosition, index: 1 }, { remove: true })
    const delNotes = [...del.matchAll(/<note\b[^>]*>[\s\S]*?<\/note>/g)].map(m => m[0])
    expect(delNotes[0]).toContain('<beam number="2">begin</beam>')
    expect(delNotes[1]).toContain('<beam number="2">end</beam>')

    // Achteltriole: 3 gebalkte Achtel
    let trip = createSheet('Triole', 'bass', 0, '4/4')
    trip = insertNote(trip, { ...firstPosition, index: 0 }, g2, 1)
    trip = splitTriplet(trip, { ...firstPosition, index: 0 })
    const tripNotes = [...trip.matchAll(/<note\b[^>]*>[\s\S]*?<\/note>/g)].map(m => m[0])
    expect(tripNotes[0]).toContain('<beam number="1">begin</beam>')
    expect(tripNotes[1]).toContain('<beam number="1">continue</beam>')
    expect(tripNotes[2]).toContain('<beam number="1">end</beam>')
  })

  it('gruppiert 6/8 im Sopran (C5–G5) in 3er-Achtelgruppen, schützt unberührte Fremd-Balken und zeichnet Balken in FocusBar', () => {
    const c5 = staffPitch(5, 'treble', 0)
    const g5 = staffPitch(9, 'treble', 0)
    let xml = createSheet('Sopran-6-8', 'treble', 0, '6/8')
    for (let i = 0; i < 6; i++) {
      xml = insertNote(xml, { ...firstPosition, index: i }, i % 2 === 0 ? c5 : g5, 0.5)
    }
    const notes = [...xml.matchAll(/<note\b[^>]*>[\s\S]*?<\/note>/g)].map(m => m[0])
    expect(notes[0]).toContain('<beam number="1">begin</beam>')
    expect(notes[1]).toContain('<beam number="1">continue</beam>')
    expect(notes[2]).toContain('<beam number="1">end</beam>')
    expect(notes[3]).toContain('<beam number="1">begin</beam>')
    expect(notes[4]).toContain('<beam number="1">continue</beam>')
    expect(notes[5]).toContain('<beam number="1">end</beam>')

    // FocusBar zeichnet 2 Balkengruppen und behält alle 6 Tap-Buttons
    const bar = inspectBar(xml, firstPosition)
    render(<FocusBar bar={bar} signs={{ symbols: [], spans: [], forward: false, backward: false, ending: undefined, endingStart: false, endingEnd: false, ending1MissingRepeat: false, tie: false, canTie: false, samePitchNext: false, slur: false, slurEnd: 1, fermata: false, dynamic: undefined, wedge: undefined, end: 1, targets: [] }} selected={0} writable space={false} onTap={vi.fn()} />)
    expect(document.querySelectorAll('.focus-bar svg [data-sign="beam"]')).toHaveLength(2)
    expect(screen.getAllByRole('button')).toHaveLength(6)

    // Fremd-MusicXML: Bearbeiten von Takt 2 lässt benutzerdefinierte <beam>-Tags in Takt 1 unberührt
    const foreign = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list><part id="P1">` +
      `<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
      `<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>` +
      `<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>` +
      `<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>` +
      `<note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>` +
      `<note><rest/><duration>4</duration><voice>1</voice><type>half</type></note></measure>` +
      `<measure number="2"><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note></measure></part></score-partwise>`

    // Nur Takt 2 bearbeiten -> die 4er-Balkung in Takt 1 bleibt komplett erhalten!
    const editedBar2 = insertNote(foreign, { track: 'P1-V1', measure: 2, index: 1 }, g5, 0.5)
    const m1AfterEdit = editedBar2.match(/<measure number="1">[\s\S]*?<\/measure>/)![0]
    expect(m1AfterEdit.match(/<beam number="1">continue<\/beam>/g)).toHaveLength(2)

    // Nur Tonart ändern -> unberührte Balken bleiben erhalten!
    const keyOnly = updateScoreSignature(foreign, { track: 'P1-V1', fifths: 1 })
    expect(keyOnly.match(/<measure number="1">[\s\S]*?<\/measure>/)![0].match(/<beam number="1">continue<\/beam>/g)).toHaveLength(2)
  })
})

describe('Punkt 3: Haltebogen vs. Bindebogen, <tied>-Fallback & Slur-Legato', () => {
  it('verschmilzt <tied>-Fallback ohne <tie> und vermeidet Doppel-Merge bei <tie>+<tied> (Bass 2 + 1,75 = 3,75 & Sopran 3er-Kette)', () => {
    // Bass: Halbe Ab2 + doppelt punktierte Viertel Ab2 = 3,75 Schläge nur mit <tied> (ohne <tie>)
    const tiedOnlyBass = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list><part id="P1">` +
      `<measure number="1"><attributes><divisions>4</divisions><key><fifths>-3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>` +
      `<note><pitch><step>A</step><alter>-1</alter><octave>2</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><tied type="start"/></notations></note>` +
      `<note><pitch><step>A</step><alter>-1</alter><octave>2</octave></pitch><duration>7</duration><voice>1</voice><type>quarter</type><dot/><dot/><notations><tied type="stop"/></notations></note>` +
      `<note><pitch><step>A</step><alter>-1</alter><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type></note></measure></part></score-partwise>`

    const parsedBass = planPerformance(readEnsemble(tiedOnlyBass), true)
    expect(parsedBass.notes).toHaveLength(2)
    expect(parsedBass.notes[0]!.durationBeats).toBeCloseTo(3.75, 5)
    expect(parsedBass.notes[1]!.durationBeats).toBeCloseTo(0.25, 5)

    // Sopran: 3er-Kette über Taktgrenze mit BEIDEN Tags (<tie> + <tied>) -> kein Doppel-Merge, WaitCursor braucht nur 1 Einsatz
    const c5 = staffPitch(5, 'treble', 0)
    let soprano = appendBar(createSheet('Sopran-Tie', 'treble', 0, '4/4'))
    soprano = insertNote(soprano, { ...firstPosition, index: 0 }, c5, 2)
    soprano = insertNote(soprano, { ...firstPosition, index: 1 }, c5, 2)
    soprano = insertNote(soprano, { ...firstPosition, measure: 2, index: 0 }, c5, 2)
    soprano = insertNote(soprano, { ...firstPosition, measure: 2, index: 1 }, staffPitch(7, 'treble', 0), 2)
    soprano = changeExpression(soprano, { ...firstPosition, index: 0 }, 'tie')
    soprano = changeExpression(soprano, { ...firstPosition, index: 1 }, 'tie')
    expect(soprano).toContain('<tie type="start"')
    expect(soprano).toContain('<tied type="start"')

    const perf = planPerformance(readEnsemble(soprano), true)
    expect(perf.notes).toHaveLength(2)
    expect(perf.notes[0]!.durationBeats).toBeCloseTo(6, 5)
    expect(perf.notes[1]!.durationBeats).toBeCloseTo(2, 5)

    // WaitCursor erwartet für die 3er-Haltebogenkette nur EINEN gehaltenen Ton (0,3 s) und springt direkt auf E5!
    const wait = new WaitCursor(perf.notes.map(n => n.midi))
    for (let t = 0; t <= 0.36; t += 0.04) wait.push(t, 72) // C5
    expect(wait.index).toBe(1) // direkt bei E5 (kein zweiter Einsatz für angebundene C5)
  })

  it('spielt Bindebogen (<slur>) mit 100 % bis zur vorletzten Note und 96 % auf der Schlussnote (Live & WAV-Export)', () => {
    const c5 = staffPitch(5, 'treble', 0)
    const e5 = staffPitch(7, 'treble', 0)
    const g5 = staffPitch(9, 'treble', 0)
    let xml = createSheet('Slur-Legato', 'treble', 0, '4/4')
    xml = insertNote(xml, { ...firstPosition, index: 0 }, c5, 1)
    xml = insertNote(xml, { ...firstPosition, index: 1 }, e5, 1)
    xml = insertNote(xml, { ...firstPosition, index: 2 }, g5, 1)
    xml = changeExpression(xml, { ...firstPosition, index: 0 }, 'slur', 2) // C5 -> E5 -> G5

    const perf = planPerformance(readEnsemble(xml), true)
    expect(perf.notes.map(n => !!n.slurred)).toEqual([true, true, false])

    // ScoreClock (Live-Wiedergabe & BarPreview)
    const clock = new ScoreClock(perf.notes, 60, 0)
    expect(clock.due(0)[0]?.tied).toBe(true) // C5: 100 %
    expect(clock.due(1)[0]?.tied).toBe(true) // E5: 100 %
    expect(clock.due(2)[0]?.tied).toBeUndefined() // G5 (Schlussnote): 96 %

    // ChoirMixer.scheduleAll (WAV-Export)
    const fakeGain = { gain: { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn().mockReturnThis(), disconnect: vi.fn() }
    const fakePan = { pan: { value: 0 }, connect: vi.fn().mockReturnThis(), disconnect: vi.fn() }
    const ctx = { currentTime: 0, sampleRate: 22050, destination: {}, startRendering: vi.fn(), createGain: () => fakeGain, createStereoPanner: () => fakePan } as unknown as OfflineAudioContext
    const mix = [{ trackId: perf.tracks[0]!.id, volume: 1, muted: false, solo: false, pan: 0, instrument: 'piano' as const }]
    const mixer = new ChoirMixer(ctx, perf.tracks, perf.active, mix)
    const startSpy = ((mixer as unknown as { channels: Array<{ instrument: { start: ReturnType<typeof vi.fn> } }> }).channels[0]!.instrument.start)
    mixer.scheduleAll(0, 60)
    expect(startSpy).toHaveBeenCalledTimes(3)
    expect(startSpy.mock.calls[0]![0].duration).toBeCloseTo(1.0, 5)  // C5: 100 %
    expect(startSpy.mock.calls[1]![0].duration).toBeCloseTo(1.0, 5)  // E5: 100 %
    expect(startSpy.mock.calls[2]![0].duration).toBeCloseTo(0.96, 5) // G5: 96 %
  })

  it('sperrt Haltebogen bei ungleicher Folgenote, zeigt Erklärung und warnt ruhig bei Bindebogen auf gleichem Ton', () => {
    vi.spyOn(NotePreview.prototype, 'play').mockResolvedValue()
    const g2 = staffPitch(0, 'bass', 0)
    const c3 = staffPitch(3, 'bass', 0)
    let xml = createSheet('Bogen-UI', 'bass', 0, '4/4')
    xml = insertNote(xml, { ...firstPosition, index: 0 }, g2, 1)
    xml = insertNote(xml, { ...firstPosition, index: 1 }, c3, 1) // ungleicher Ton!
    xml = insertNote(xml, { ...firstPosition, index: 2 }, c3, 1) // gleicher Ton wie Pos 2!
    const piece = { id: 'sheet:bogen', xml, title: 'Bogen-UI', builtIn: false }

    render(<BarEditor at={firstPosition} piece={piece} tracks={[{ id: 'P1-V1', label: 'Stimme' }]} marks={[]}
      editing edit={vi.fn()} save={vi.fn(async () => {})} close={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Vortrag' }))
    expect(screen.getByText(/Haltebogen = gleicher Ton durchgehalten/)).toBeTruthy()

    // Auf Position 1 (G2 -> C3): Haltebogen ist deaktiviert, Bindebogen aktiv
    expect(screen.getByRole('button', { name: 'Haltebogen' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Bindebogen' }).hasAttribute('disabled')).toBe(false)

    // Auf Position 2 (C3 -> C3): Haltebogen aktiv; Klick auf Bindebogen zeigt ruhigen Hinweis
    fireEvent.click(screen.getByRole('button', { name: 'Position 2 · C3' }))
    expect(screen.getByRole('button', { name: 'Haltebogen' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Bindebogen' }))
    expect(screen.getByText(/Tipp: Gleiche Töne verbindest du ohne neuen Anschlag mit dem Haltebogen/)).toBeTruthy()
  })
})
