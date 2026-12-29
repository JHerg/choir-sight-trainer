import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSheet } from '../src/core/editor'
import { inspectBarRangeContent } from '../src/core/choirEditor'
import { standStore } from '../src/storage/preferences'
import { BarEditor } from '../src/ui/BarEditor'
import { BarRangeSheet } from '../src/ui/BarRangeSheet'
import { MusicStand } from '../src/ui/MusicStand'
import { layoutPages } from '../src/ui/scorePages'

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

const sixEightBassXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Abendlied im 6/8</work-title></work>
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/><lyric number="1"><text>Still</text></lyric></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/><lyric number="1"><text>ruht</text></lyric></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/></note>
    </measure>
    <measure number="3"><note><rest measure="yes"/><duration>6</duration><voice>1</voice></note></measure>
    <measure number="4"><note><rest measure="yes"/><duration>6</duration><voice>1</voice></note></measure>
  </part>
</score-partwise>`

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) { this.cb = cb }
    cb: ResizeObserverCallback
    observe() {
      this.cb([{ contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    disconnect() {}
  })
  vi.mocked(layoutPages).mockImplementation(async () => [
    { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 },
    { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 3 },
  ])
})

afterEach(() => {
  cleanup()
  db.clear()
  vi.restoreAllMocks()
})

describe('v1.22.0 Zählhilfe im Notenständer & Editor-Feinschliff', () => {
  it('hält Taktnummern & Zählzeiten standardmäßig aus, blendet Grob|Alle kontextabhängig ein und speichert in choir-stand-v1', async () => {
    const user = userEvent.setup()
    render(<MusicStand title="Abendlied im 6/8" xml={sixEightBassXml} tracks={['P1-V1']} marks={[]} close={vi.fn()} />)
    expect(await screen.findByText('Seite 1 von 2')).toBeTruthy()

    // Auf Seite 2 blättern (Anker Takt 3)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getByText('Seite 2 von 2')).toBeTruthy()

    // HUD & Popover öffnen
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
    fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })

    await user.click(screen.getByRole('button', { name: 'Ansicht und Schriftgröße' }))
    const numSwitch = screen.getByRole('switch', { name: 'Taktnummern' })
    const countSwitch = screen.getByRole('switch', { name: 'Zählzeiten' })
    expect(numSwitch.getAttribute('aria-checked')).toBe('false')
    expect(countSwitch.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Zählzeiten-Auflösung' })).toBeNull()

    // Taktnummern + Zählzeiten aktivieren -> Grob|Alle erscheint + 6/8-Hinweis
    await user.click(numSwitch)
    await user.click(countSwitch)
    expect(screen.getByRole('group', { name: 'Zählzeiten-Auflösung' })).toBeTruthy()
    expect(screen.getByText(/6\/8: 2er-Puls \/ 1–6/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Alle' }))

    await waitFor(async () => {
      const saved = await standStore.read()
      expect(saved.allMeasureNumbers).toBe(true)
      expect(saved.showCounts).toBe(true)
      expect(saved.countGranularity).toBe('all')
    })

    await waitFor(() => {
      const lastFormat = vi.mocked(layoutPages).mock.calls.at(-1)![2]
      expect(lastFormat.allMeasureNumbers).toBe(true)
      expect(lastFormat.counts?.mode).toBe('eighth')
      expect(lastFormat.counts?.bars[0]?.time).toEqual({ beats: 6, beatType: 8 })
    })

    // Takt-Anker bleibt erhalten (weiterhin Seite 2 von 2, kein Rücksprung auf Seite 1)
    expect(screen.getByText('Seite 2 von 2')).toBeTruthy()
  })

  it('wählt in BarRangeSheet automatisch overwrite bei leeren Zieltakten, respektiert Nutzerwahl und warnt bei belegten Takten', async () => {
    const user = userEvent.setup()
    expect(inspectBarRangeContent(sixEightBassXml, 'P1-V1', 1, 2).hasNotesOrLyrics).toBe(true)
    expect(inspectBarRangeContent(sixEightBassXml, 'P1-V1', 3, 4).hasNotesOrLyrics).toBe(false)

    // Fall 1: Auf belegtem Takt 1 geöffnet -> Standard „insert_after“
    const { unmount } = render(
      <BarRangeSheet
        xml={sixEightBassXml}
        track="P1-V1"
        choir={false}
        measure={1}
        barCount={4}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const insertBtn = () => screen.getByRole('button', { name: /neu einfügen/ })
    const overwriteBtn = () => screen.getByRole('button', { name: /überschreiben/ })
    expect(insertBtn().getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Fügt ab Takt 2 neu ein (Gesamt: 5 Takte)')).toBeTruthy()

    // Ziel auf leeren Takt 3 ändern (noch keine manuelle Moduswahl) -> springt automatisch auf overwrite
    const targetInput = screen.getByLabelText(/Takt$/, { selector: '#range-target' })
    await user.clear(targetInput)
    await user.type(targetInput, '3')
    expect(overwriteBtn().getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Überschreibt Takt 3')).toBeTruthy()
    expect(screen.queryByText(/Achtung:/)).toBeNull()

    // Nutzer wählt manuell „neu einfügen“ -> Wechsel auf Takt 4 darf die Nutzerwahl NICHT überschreiben
    await user.click(insertBtn())
    expect(insertBtn().getAttribute('aria-pressed')).toBe('true')
    await user.clear(targetInput)
    await user.type(targetInput, '4')
    expect(insertBtn().getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Fügt ab Takt 5 neu ein (Gesamt: 5 Takte)')).toBeTruthy()

    // Nutzer wählt manuell „überschreiben“ auf belegtem Takt 1 -> eindeutige Vorschau + ruhiger Warnhinweis
    await user.click(overwriteBtn())
    await user.clear(targetInput)
    await user.type(targetInput, '1')
    expect(screen.getByText('Überschreibt Takt 1')).toBeTruthy()
    expect(screen.getByText(/Achtung: Mindestens ein Takt enthält bereits Noten oder Text/)).toBeTruthy()
    unmount()

    // Fall 2: Direkt auf leerem Takt 3 geöffnet -> sofort Standard „overwrite“
    const emptySheet = createSheet('Leer', 'treble', 0, '4/4', 4)
    render(
      <BarRangeSheet
        xml={emptySheet}
        track="P1-V1"
        choir={false}
        measure={2}
        barCount={4}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: /überschreiben/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('platziert genau einen Rückgängig-Button in .bar-head ohne Duplikat in .bar-actions', async () => {
    const user = userEvent.setup()
    render(
      <BarEditor
        piece={{ id: 'sheet:undo', title: 'Test', xml: sixEightBassXml, builtIn: false }}
        marks={[]}
        editing
        edit={vi.fn()}
        save={vi.fn(async () => {})}
        at={{ track: 'P1-V1', measure: 1, index: 0 }}
        loop={{ from: 1 }}
        bpm={80}
        showLyrics
        tracks={[{ id: 'P1-V1', label: 'Bass', role: 'bass' }]}
        close={vi.fn()}
      />,
    )

    const undoButtons = screen.getAllByRole('button', { name: 'Rückgängig' })
    expect(undoButtons).toHaveLength(1)
    expect(undoButtons[0]!.closest('.bar-head')).toBeTruthy()
    expect(document.querySelector('.bar-actions [aria-label="Rückgängig"]')).toBeNull()
    expect((undoButtons[0] as HTMLButtonElement).disabled).toBe(true)

    // Auch im Reiter Notizen existiert kein zweiter Rückgängig-Button
    await user.click(screen.getByRole('button', { name: 'Notizen' }))
    expect(screen.getAllByRole('button', { name: 'Rückgängig' })).toHaveLength(1)
  })
})
