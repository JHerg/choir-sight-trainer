import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { PitchPipeAudio } from '../src/audio/pitchPipeAudio'
import { conductorToolsStore, readerDefaults, readerStore, standDefaults, standStore } from '../src/storage/preferences'
import { MusicStand } from '../src/ui/MusicStand'
import { Reader } from '../src/ui/Reader'
import * as scorePages from '../src/ui/scorePages'

vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready, measure }: { ready: (v: boolean) => void; measure?: number }) => {
    useEffect(() => { ready(true) }, [ready])
    return <div data-testid="mock-score-view" data-measure={measure ?? 1} />
  },
}))

const choirXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Chorprobe Test</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Sopran</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>F</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`

function mockPages(): scorePages.ScorePage[] {
  const s1 = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const s2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  return [
    { first: 1, svg: s1 },
    { first: 2, svg: s2 },
  ]
}

describe('Chorleitungs-Werkzeuge (Opt-in, Ambitus, Akkord, Tap-Tempo)', () => {
  let conductorFlag = false
  let savedReader = { ...readerDefaults }

  beforeEach(() => {
    conductorFlag = false
    savedReader = { ...readerDefaults, mode: 'listen' }
    vi.spyOn(conductorToolsStore, 'read').mockImplementation(async () => conductorFlag)
    vi.spyOn(conductorToolsStore, 'save').mockImplementation(async next => {
      conductorFlag = next
    })
    vi.spyOn(readerStore, 'read').mockImplementation(async () => savedReader)
    vi.spyOn(readerStore, 'save').mockImplementation(async next => {
      savedReader = next
    })
    vi.spyOn(standStore, 'read').mockResolvedValue({ ...standDefaults, hintSeen: true })
    vi.spyOn(standStore, 'save').mockResolvedValue(undefined)
    vi.spyOn(scorePages, 'layoutPages').mockResolvedValue(mockPages())

    class MockResizeObserver implements ResizeObserver {
      private cb: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) { this.cb = cb }
      observe(target: Element) {
        const rect: DOMRectReadOnly = {
          x: 0, y: 0, width: 768, height: 1024, top: 0, right: 768, bottom: 1024, left: 0,
          toJSON: () => ({}),
        }
        const entry: ResizeObserverEntry = {
          target,
          contentRect: rect,
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        }
        this.cb([entry], this)
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('blendet bei Default Aus alle Chorleitungs-Werkzeuge in Reader, Notenständer und SetlistsView komplett aus', async () => {
    const user = userEvent.setup()
    const appView = render(<App />)
    await user.click(screen.getByRole('button', { name: 'Bibliothek' }))
    await user.click(await screen.findByRole('button', { name: 'Auftritte' }))
    expect(screen.queryByText('Stimmumfang prüfen')).toBeNull()
    expect(screen.queryByText('Anfangsakkord & Tempo')).toBeNull()
    expect(screen.queryByText('Chorleitung')).toBeNull()
    appView.unmount()

    const { unmount } = render(
      <Reader piece={{ id: 'test-1', title: 'Chorprobe Test', xml: choirXml, builtIn: false }} back={() => {}} />,
    )

    await user.click(await screen.findByRole('button', { name: 'Mehr' }))
    expect(screen.queryByText('Stimmumfang prüfen')).toBeNull()
    expect(screen.queryByText('Anfangsakkord & Tempo')).toBeNull()
    expect(screen.queryByText('Chorleitung')).toBeNull()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Stimmen-Mixer' }))
    expect(screen.queryByRole('button', { name: 'Tempo tippen' })).toBeNull()
    unmount()

    render(
      <MusicStand
        title="Chorprobe Test"
        xml={choirXml}
        sourceXml={choirXml}
        tracks={['P1-V1', 'P2-V1']}
        marks={[]}
        close={() => {}}
      />,
    )
    await waitFor(() => expect(screen.getByText('Seite 1 von 2')).toBeTruthy())
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 768, height: 1024, right: 768, bottom: 1024, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })
    await user.click(screen.getByRole('button', { name: /Ansicht/ }))
    expect(screen.queryByText('Chorleitung')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Akkord' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tempo tippen' })).toBeNull()
  })

  it('persistiert den Opt-in-Schalter in Einstellungen über einen Neuladevorgang', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }))
    const toggle = await screen.findByRole('switch', { name: /Chorleitungs-Werkzeuge/ })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(/zum normalen Mitsingen nicht nötig/)).toBeTruthy()

    await user.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(conductorFlag).toBe(true)
    first.unmount()

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }))
    const reloaded = await screen.findByRole('switch', { name: /Chorleitungs-Werkzeuge/ })
    await waitFor(() => expect(reloaded.getAttribute('aria-checked')).toBe('true'))
  })

  it('zeigt im Reader bei aktiviertem Schalter Ambitus-Check, Akkord-Anspiel (nur auf Klick) und Tap-Tempo inkl. Übernehmen', async () => {
    conductorFlag = true
    const playSpy = vi.spyOn(PitchPipeAudio.prototype, 'playChord').mockResolvedValue(1600)
    let fakeNow = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => fakeNow)

    const user = userEvent.setup()
    render(
      <Reader piece={{ id: 'test-1', title: 'Chorprobe Test', xml: choirXml, builtIn: false }} back={() => {}} />,
    )

    // 1) Ambitus-Check + Sprung zu Takt 2
    await user.click(await screen.findByRole('button', { name: 'Mehr' }))
    await user.click(await screen.findByRole('button', { name: 'Stimmumfang prüfen' }))
    expect(screen.getByText('A4 – G5')).toBeTruthy()
    expect(screen.getByText('F2 – C3')).toBeTruthy()
    expect(screen.getByText(/Richtwert Bass/)).toBeTruthy()
    const leapBtn = screen.getByRole('button', { name: /Takt 2.*A4.*F5.*Kleine Sexte/ })
    await user.click(leapBtn)
    await waitFor(() => expect(screen.queryByText('Stimmumfang prüfen')).toBeNull())

    // 2) Anfangsakkord & Tempo (kein automatisches Audio beim Öffnen)
    expect(playSpy).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(screen.getByRole('button', { name: 'Anfangsakkord & Tempo' }))
    expect(playSpy).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Akkord' }))
    expect(playSpy).toHaveBeenCalledWith([43, 72], 'simultaneous', 'piano')

    await user.click(screen.getByRole('button', { name: 'Nacheinander' }))
    expect(playSpy).toHaveBeenCalledWith([43, 72], 'arpeggio', 'piano')

    await user.click(screen.getByRole('button', { name: /Bass: G2 anspielen/ }))
    expect(playSpy).toHaveBeenCalledWith([43], 'simultaneous', 'piano')

    // Tap-Tempo: 120 BPM (500 ms steps) -> übernehmen
    const tapBtn = screen.getByRole('button', { name: 'Tempo tippen' })
    fakeNow = 2000; await user.click(tapBtn)
    fakeNow = 2500; await user.click(tapBtn)
    fakeNow = 3000; await user.click(tapBtn)
    expect(screen.getByText('120 BPM')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Tempo übernehmen' }))
    expect(screen.getByText('Übernommen: 120 BPM')).toBeTruthy()
    await waitFor(() => expect(savedReader.bpm).toBe(120))
  })

  it('zeigt im Notenständer-Ansicht-Popover den Bereich Chorleitung ohne neuen stand-bar-Button und blockiert Space-Blättern', async () => {
    conductorFlag = true
    const playSpy = vi.spyOn(PitchPipeAudio.prototype, 'playChord').mockResolvedValue(1600)
    const user = userEvent.setup()

    render(
      <MusicStand
        title="Chorprobe Test"
        xml={choirXml}
        sourceXml={choirXml}
        tracks={['P1-V1', 'P2-V1']}
        marks={[]}
        close={() => {}}
      />,
    )
    await waitFor(() => expect(screen.getByText('Seite 1 von 2')).toBeTruthy())

    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 768, height: 1024, right: 768, bottom: 1024, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })

    // Verify .stand-bar has no conductor button
    const standBar = document.querySelector('.stand-bar')!
    expect(standBar.textContent).not.toContain('Akkord')
    expect(standBar.textContent).not.toContain('Chorleitung')

    await user.click(screen.getByRole('button', { name: /Ansicht/ }))
    const chordBtn = await screen.findByRole('button', { name: 'Akkord' })
    const tapBtn = screen.getByRole('button', { name: 'Tempo tippen' })

    // Space on Akkord or Tempo tippen must NEVER turn the page
    chordBtn.focus()
    fireEvent.keyDown(chordBtn, { key: ' ' })
    expect(screen.getByText('Seite 1 von 2')).toBeTruthy()

    tapBtn.focus()
    fireEvent.keyDown(tapBtn, { key: ' ' })
    expect(screen.getByText('Seite 1 von 2')).toBeTruthy()

    await user.click(chordBtn)
    expect(playSpy).toHaveBeenCalledWith([43, 72], 'simultaneous', 'piano')
  })
})
