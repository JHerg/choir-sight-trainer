import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readEnsemble } from '../src/core/musicXmlParser'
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

const multiVerseXml = `<score-partwise version="4.0">
  <work><work-title>Morgenlied</work-title></work>
  <part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><text>Eins</text></lyric>
        <lyric number="2"><text>Zwei</text></lyric>
        <lyric number="3"><text>Drei</text></lyric>
      </note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><text>Refrain</text></lyric>
      </note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`

const voltaXml = multiVerseXml.replace(
  '<repeat direction="backward"/>',
  '<ending number="1" type="start"/><repeat direction="backward"/>',
)

function openHud() {
  const surface = document.querySelector<HTMLElement>('.stand-surface')!
  surface.setPointerCapture = vi.fn()
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
  fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
  fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) { this.cb = cb }
    cb: ResizeObserverCallback
    observe() {
      this.cb([{ contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    disconnect() {}
  })
  vi.mocked(layoutPages).mockImplementation(async (_host, xml) => {
    const measures = (xml.match(/<measure\b/g) ?? []).length
    const count = Math.max(1, Math.ceil(measures / 3))
    return Array.from({ length: count }, (_, i) => ({
      svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      first: i * 3 + 1,
    }))
  })
})

afterEach(() => {
  cleanup()
  db.clear()
  document.getElementById('chorraum-print-page')?.remove()
  vi.restoreAllMocks()
})

describe('Getrennte Persistenz für Strophen-Ausrollen (choir-stand-v1 vs. choir-print-v1)', () => {
  it('speichert unrollVerses getrennt und bleibt rückwärtskompatibel zu alten Datensätzen', async () => {
    // Legacy-Einträge ohne unrollVerses -> Default false
    db.set('choir-stand-v1', { scale: 110, hintSeen: true })
    db.set('choir-print-v1', { size: 'compact', orientation: 'portrait' })
    expect(await standStore.read()).toEqual({
      scale: 110,
      hintSeen: true,
      unrollVerses: false,
      fillEmptyRepeatLyrics: false,
      largeLyrics: false,
      allMeasureNumbers: false,
      showCounts: false,
      countGranularity: 'coarse',
    })
    expect(await printStore.read()).toEqual({ size: 'compact', orientation: 'portrait', unrollVerses: false })

    // Stand einschalten lässt Print unberührt
    await standStore.save({ ...standDefaults, unrollVerses: true })
    expect((await standStore.read()).unrollVerses).toBe(true)
    expect((await printStore.read()).unrollVerses).toBe(false)

    // Print einschalten unabhängig vom Stand
    await printStore.save({ ...printDefaults, unrollVerses: true })
    expect((await printStore.read()).unrollVerses).toBe(true)
  })
})

describe('Notenständer: Strophen hintereinander im Popover', () => {
  it('rollt Strophen über das Popover aus, zeigt · ↓ auf dem Button und fällt bei Einzelstrophe/Volta lautlos zurück', async () => {
    const user = userEvent.setup()
    const baseScore = readEnsemble(multiVerseXml, { showLyrics: true })
    const onChangeVerses = vi.fn()
    const marks = [{ id: 'mk1', measure: 1, type: 'pencil_note' as const, label: 'Ruhig' }]

    const { rerender } = render(
      <MusicStand
        xml={baseScore.xml}
        sourceXml={multiVerseXml}
        standOptions={{ active: baseScore.active, all: false, showLyrics: true }}
        tracks={[baseScore.active]}
        marks={marks}
        availableVerses={[1, 2, 3]}
        verses={null}
        showLyrics
        onChangeVerses={onChangeVerses}
        close={vi.fn()}
      />,
    )

    await waitFor(() => expect(document.querySelector('.stand-page svg')).toBeTruthy())
    openHud()
    expect(screen.getByText('1 / 1')).toBeTruthy()

    // Popover öffnen und Schalter aktivieren
    await user.click(screen.getByRole('button', { name: /Strophen: Alle/ }))
    const sw = screen.getByRole('switch', { name: 'Strophen hintereinander' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await user.click(sw)

    // Jetzt 6 Takte ausgerollt -> 2 Seiten, Button zeigt · ↓, gespeichert in choir-stand-v1 (nicht choir-print-v1)
    await waitFor(() => expect(screen.getByText('Seite 1 von 2')).toBeTruthy())
    expect(screen.getByRole('button', { name: /Strophen: Alle, hintereinander/ }).textContent).toContain('· ↓')
    const lastCall = vi.mocked(layoutPages).mock.calls.at(-1)!
    expect(lastCall[1]).toContain('1. Strophe')
    expect(lastCall[1]).toContain('3. Strophe')
    expect(lastCall[2].annotations?.marks.map(m => [m.id, m.measure])).toEqual([
      ['mk1:u1', 1],
      ['mk1:u3', 3],
      ['mk1:u5', 5],
    ])
    await waitFor(() => expect((db.get('choir-stand-v1') as { unrollVerses: boolean }).unrollVerses).toBe(true))
    expect(db.get('choir-print-v1')).toBeUndefined()

    // Auf 1 Strophe filtern -> lautloser Fallback auf normale score.xml ohne choir-stand-v1 zu überschreiben
    rerender(
      <MusicStand
        xml={baseScore.xml}
        sourceXml={multiVerseXml}
        standOptions={{ active: baseScore.active, all: false, showLyrics: true }}
        tracks={[baseScore.active]}
        marks={marks}
        availableVerses={[1, 2, 3]}
        verses={[2]}
        showLyrics
        onChangeVerses={onChangeVerses}
        close={vi.fn()}
      />,
    )
    await waitFor(() => expect(screen.getByText('1 / 1')).toBeTruthy())
    expect(screen.getByText('Erst ab 2 gewählten Strophen verfügbar.')).toBeTruthy()
    expect((db.get('choir-stand-v1') as { unrollVerses: boolean }).unrollVerses).toBe(true)

    // Volta-Stück -> klarer Hinweis, kein Ausrollen
    rerender(
      <MusicStand
        xml={baseScore.xml}
        sourceXml={voltaXml}
        standOptions={{ active: baseScore.active, all: false, showLyrics: true }}
        tracks={[baseScore.active]}
        marks={marks}
        availableVerses={[1, 2, 3]}
        verses={null}
        showLyrics
        onChangeVerses={onChangeVerses}
        close={vi.fn()}
      />,
    )
    expect(screen.getByText(/Sprungzeichen/)).toBeTruthy()

    // showLyrics: false -> Strophen-Button & Popover komplett ausgeblendet
    rerender(
      <MusicStand
        xml={baseScore.xml}
        sourceXml={multiVerseXml}
        standOptions={{ active: baseScore.active, all: false, showLyrics: false }}
        tracks={[baseScore.active]}
        marks={marks}
        availableVerses={[1, 2, 3]}
        verses={null}
        showLyrics={false}
        onChangeVerses={onChangeVerses}
        close={vi.fn()}
      />,
    )
    expect(screen.queryByRole('switch', { name: 'Strophen hintereinander' })).toBeNull()
  })
})

describe('Drucken / PDF: Strophen hintereinander + Live-Seitenzahl + showLyrics: false', () => {
  it('aktualisiert die Live-Seitenzahl, speichert in choir-print-v1 und blendet den Schalter bei Text aus aus', async () => {
    const user = userEvent.setup()
    const piece = { id: 'sheet:unroll', title: 'Morgenlied', builtIn: false, xml: multiVerseXml }
    render(
      <PrintOptions
        piece={piece}
        marks={[]}
        selection={{ active: 'P1-V1', all: false, showLyrics: true }}
        close={vi.fn()}
      />,
    )

    // Initial 2 Takte -> 1 Seite
    expect(await screen.findByText(/1 Seite · A4 Hochformat · 100 %/)).toBeTruthy()

    // Ausrollen einschalten -> 6 Takte -> 2 Seiten live
    const sw = screen.getByRole('switch', { name: 'Strophen hintereinander' })
    await user.click(sw)
    await waitFor(() => expect(screen.getByText(/2 Seiten · A4 Hochformat · 100 %/)).toBeTruthy())
    await waitFor(() => expect((db.get('choir-print-v1') as { unrollVerses: boolean }).unrollVerses).toBe(true))
    expect(db.get('choir-stand-v1')).toBeUndefined()

    // Liedtexte drucken ausschalten -> Schalter verschwindet und fällt zurück auf 1 Seite (nicht ausgerollt)
    await user.click(screen.getByRole('switch', { name: 'Liedtexte drucken' }))
    expect(screen.queryByRole('switch', { name: 'Strophen hintereinander' })).toBeNull()
    await waitFor(() => expect(screen.getByText(/1 Seite · A4 Hochformat · 100 %/)).toBeTruthy())
  })
})
