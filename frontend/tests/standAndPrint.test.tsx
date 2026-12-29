import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MusicStand } from '../src/ui/MusicStand'
import { PrintOptions } from '../src/ui/PrintOptions'
import { layoutPages } from '../src/ui/scorePages'
import { printDefaults, printStore, standDefaults, standStore } from '../src/storage/preferences'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async () => {}),
}))

vi.mock('../src/ui/scorePages', () => ({
  layoutPages: vi.fn(),
}))

const bassXml = '<score-partwise><part id="B"><measure number="1"><attributes><divisions>1</divisions>' +
  '<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>' +
  '<note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration></note></measure></part></score-partwise>'

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    cb: ResizeObserverCallback
    observe() {
      this.cb([{ contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    disconnect() {}
  })
  vi.mocked(layoutPages).mockImplementation(async (_host, _xml, { zoom }) => {
    const count = zoom >= 0.9 ? 2 : 1
    return Array.from({ length: count }, (_, i) => ({
      svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      first: i * 4 + 1,
    }))
  })
})

afterEach(() => {
  cleanup()
  db.clear()
  document.getElementById('chorraum-print-page')?.remove()
  vi.restoreAllMocks()
})

describe('Persistenz: choir-stand-v1 und choir-print-v1', () => {
  it('validiert und speichert Notenständer- und Druck-Einstellungen getrennt', async () => {
    db.set('choir-stand-v1', { scale: 120, hintSeen: true })
    db.set('choir-print-v1', { size: 'large', orientation: 'landscape' })
    expect(await standStore.read()).toEqual({ scale: 120, hintSeen: true, unrollVerses: false, largeLyrics: false })
    expect(await printStore.read()).toEqual({ size: 'large', orientation: 'landscape', unrollVerses: false })

    // Ungültige Werte fallen sauber auf Standardwerte zurück
    db.set('choir-stand-v1', { scale: 125, hintSeen: 'yes' })
    db.set('choir-print-v1', { size: 'huge', orientation: 'square' })
    expect(await standStore.read()).toEqual(standDefaults)
    expect(await printStore.read()).toEqual(printDefaults)
  })
})

describe('Notenständer: 10-%-Zoom, Reset, Einmal-Hinweis & Vollbild', () => {
  it('zeigt Einmal-Hinweis, ändert Notengröße in 10-%-Schritten mit Reset auf 100 % und speichert in choir-stand-v1', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<MusicStand xml={bassXml} tracks={['B-V1']} marks={[]} close={vi.fn()} />)

    // Beim ersten Öffnen erscheint der dezente Einmal-Hinweis
    expect(await screen.findByText(/Rand tippen: blättern/)).toBeTruthy()
    const initialZoom = vi.mocked(layoutPages).mock.calls.at(-1)![2].zoom

    // Mitten-Tipp öffnet Leiste und blendet Einmal-Hinweis dauerhaft aus
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
    fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })

    expect(screen.queryByText(/Rand tippen: blättern/)).toBeNull()
    expect(screen.getByText('100 %')).toBeTruthy()

    // + zweimal -> 120 % und neuer OSMD-Layout-Aufruf mit größerem Zoom
    await user.click(screen.getByLabelText('Noten vergrößern'))
    await user.click(screen.getByLabelText('Noten vergrößern'))
    expect(screen.getByText('120 %')).toBeTruthy()
    await waitFor(() => {
      const latestZoom = vi.mocked(layoutPages).mock.calls.at(-1)![2].zoom
      expect(latestZoom).toBeGreaterThan(initialZoom)
    })
    await waitFor(() => expect(db.get('choir-stand-v1')).toEqual({ scale: 120, hintSeen: true, unrollVerses: false, largeLyrics: false }))

    // Reset auf 100 % per Klick auf den Prozentwert
    await user.click(screen.getByText('120 %'))
    expect(screen.getByText('100 %')).toBeTruthy()
    await waitFor(() => expect(db.get('choir-stand-v1')).toEqual({ scale: 100, hintSeen: true, unrollVerses: false, largeLyrics: false }))

    // Beim erneuten Öffnen erscheint der Einmal-Hinweis nicht mehr
    unmount()
    render(<MusicStand title="Abendchor" xml={bassXml} tracks={['B-V1']} marks={[]} close={vi.fn()} />)
    await screen.findByText('Seite 1 von 2')
    expect(screen.queryByText(/Rand tippen: blättern/)).toBeNull()
  })

  it('zeigt Vollbild-Button nur bei Unterstützung, synchronisiert fullscreenchange und verlässt Vollbild beim Schließen', async () => {
    const close = vi.fn()
    let fsEl: Element | null = null
    const requestFullscreen = vi.fn(async function (this: Element) {
      fsEl = this
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    const exitFullscreen = vi.fn(async () => {
      fsEl = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true })
    Object.defineProperty(document, 'fullscreenElement', { get: () => fsEl, configurable: true })
    Object.defineProperty(document, 'exitFullscreen', { value: exitFullscreen, configurable: true })
    HTMLElement.prototype.requestFullscreen = requestFullscreen

    const user = userEvent.setup()
    render(<MusicStand title="Abendchor" xml={bassXml} tracks={['B-V1']} marks={[]} close={close} />)
    await screen.findByText('Seite 1 von 2')

    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
    fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })

    const fsBtn = screen.getByRole('button', { name: 'Vollbild' })
    await user.click(fsBtn)
    expect(requestFullscreen).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Vollbild beenden' }).getAttribute('aria-pressed')).toBe('true')

    // Beenden verlässt aktives Vollbild sauber
    await user.click(screen.getByRole('button', { name: 'Beenden' }))
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })
})

describe('Drucken: 4 Größenstufen, Hoch-/Querformat, Seitenzahl & @page-Cleanup', () => {
  it('zeigt Seitenzahl live, setzt und entfernt @page landscape sauber und speichert in choir-print-v1', async () => {
    const user = userEvent.setup()
    const piece = { id: 'sheet:p1', title: 'Abendchor', builtIn: false, xml: bassXml }
    const { unmount } = render(
      <PrintOptions piece={piece} marks={[{ id: 'm1', measure: 1, type: 'pencil_note', label: 'Leise' }]}
        selection={{ active: 'B-V1', all: false, showLyrics: true }} close={vi.fn()} />,
    )

    // Initial: Normal (100 %, zoom 0.75 -> 1 Seite) · A4 Hochformat
    expect(await screen.findByText(/1 Seite · A4 Hochformat · 100 %/)).toBeTruthy()
    expect(document.getElementById('chorraum-print-page')).toBeNull()

    // Wechsel auf Sehr groß (130 %, zoom 0.975 -> 2 Seiten) & Querformat
    await user.click(screen.getByRole('button', { name: 'Sehr groß' }))
    await user.click(screen.getByRole('button', { name: 'Querformat' }))

    await waitFor(() => {
      expect(screen.getByText(/2 Seiten · A4 Querformat · 130 %/)).toBeTruthy()
    })
    expect(document.getElementById('chorraum-print-page')?.textContent).toContain('A4 landscape')
    expect(document.querySelector('.print-score')?.getAttribute('data-orientation')).toBe('landscape')
    await waitFor(() => expect(db.get('choir-print-v1')).toEqual({ size: 'xlarge', orientation: 'landscape', unrollVerses: false }))

    // Proben-Notizen aktivieren ergänzt den Hinweis
    await user.click(screen.getByRole('switch', { name: 'Proben-Notizen drucken' }))
    expect(screen.getByText(/\+ Proben-Notizen/)).toBeTruthy()

    // Beim Unmounten wird das dynamische @page-Stylesheet sauber entfernt
    unmount()
    expect(document.getElementById('chorraum-print-page')).toBeNull()
  })

  it('sperrt Druckbutton während Neuberechnung und verwirft veraltete Ergebnisse', async () => {
    const first = Promise.withResolvers<Awaited<ReturnType<typeof layoutPages>>>()
    vi.mocked(layoutPages).mockReturnValueOnce(first.promise)
    const user = userEvent.setup()
    const piece = { id: 'sheet:p2', title: 'Abendchor', builtIn: false, xml: bassXml }
    render(<PrintOptions piece={piece} marks={[]} selection={{ active: 'B-V1', all: false }} close={vi.fn()} />)

    const busyBtn = screen.getByRole('button', { name: 'Seiten werden berechnet …' })
    expect(busyBtn.hasAttribute('disabled')).toBe(true)

    // Schnell auf Sehr groß wechseln -> erster Render wird abgebrochen, neuer Render zählt
    await user.click(screen.getByRole('button', { name: 'Sehr groß' }))
    await waitFor(() => expect(screen.getByText(/2 Seiten · A4 Hochformat · 130 %/)).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Druckdialog öffnen' }).hasAttribute('disabled')).toBe(false)

    // Veraltete Antwort des ersten Renders darf die 2 Seiten nicht überschreiben
    await act(async () => {
      first.resolve([{ svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 }])
    })
    expect(screen.getByText(/2 Seiten · A4 Hochformat · 130 %/)).toBeTruthy()
  })
})
