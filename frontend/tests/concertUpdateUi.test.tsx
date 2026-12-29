import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addSetlistItem, createSetlist } from '../src/core/setlists'
import type { Piece } from '../src/storage/pieces'
import { saveLastSetlistId, standStore } from '../src/storage/preferences'
import { SETLISTS_KEY } from '../src/storage/setlists'
import { Library } from '../src/ui/Library'
import { MusicStand } from '../src/ui/MusicStand'
import { VoiceCheck } from '../src/ui/VoiceCheck'
import { layoutPages } from '../src/ui/scorePages'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  del: vi.fn(async (key: string) => { db.delete(key) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async () => {}),
}))

vi.mock('../src/ui/scorePages', () => ({
  layoutPages: vi.fn(),
}))

const lyricBassXml = '<score-partwise version="4.0"><part-list><score-part id="B"><part-name>Bass</part-name></score-part></part-list>' +
  '<part id="B"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
  '<clef><sign>F</sign><line>4</line></clef></attributes>' +
  '<note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><text>Still</text></lyric></note>' +
  '<note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><text>ruht</text></lyric></note>' +
  '</measure></part></score-partwise>'

const sopranoXml = '<score-partwise version="4.0"><part-list><score-part id="S"><part-name>Sopran</part-name></score-part></part-list>' +
  '<part id="S"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
  '<clef><sign>G</sign><line>2</line></clef></attributes>' +
  '<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>' +
  '<note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>' +
  '</measure></part></score-partwise>'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('ResizeObserver', class {
    cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) { this.cb = cb }
    observe() {
      const entry = { contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry
      this.cb([entry], this as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  })
  vi.mocked(layoutPages).mockImplementation(async (_host, _xml, { zoom }) => {
    const count = zoom >= 1.1 ? 3 : 2
    return Array.from({ length: count }, (_, i) => ({
      svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      first: i * 4 + 1,
    }))
  })
})

afterEach(() => {
  cleanup()
  db.clear()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('v1.21.0 Chor- & Konzert-Update UI', () => {
  it('zeigt im Notenständer dauerhaft Titel + „Seite 1 von 2“ (bei 1 Seite nur Titel, nie 1 von 0) und speichert Normal/Groß/Sehr groß & Liedtext', async () => {
    const user = userEvent.setup()

    // 1-seitiges Stück: nur Titel, kein "Seite 1 von 1"
    vi.mocked(layoutPages).mockResolvedValueOnce([
      { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 },
    ])
    const first = render(<MusicStand title="Kurzes Lied" xml={lyricBassXml} tracks={['B-V1']} marks={[]} close={vi.fn()} />)
    expect(await screen.findByText('Kurzes Lied')).toBeTruthy()
    expect(screen.queryByText(/Seite \d+ von/)).toBeNull()
    first.unmount()

    // Mehrseitiges Stück: Titel + "Seite 1 von 2", kein doppeltes "1 / 2" bei geschlossenem HUD
    render(<MusicStand title="Weihnachts-Wiegenlied" xml={lyricBassXml} tracks={['B-V1']} marks={[]} close={vi.fn()} />)
    expect(await screen.findByText('Weihnachts-Wiegenlied')).toBeTruthy()
    expect(await screen.findByText('Seite 1 von 2')).toBeTruthy()
    expect(screen.queryByText('1 / 2')).toBeNull()

    // Mitten-Tipp öffnet HUD -> "Ansicht"-Button ist auch für einstrophige Stücke da
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
    fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })

    await user.click(screen.getByRole('button', { name: 'Ansicht und Schriftgröße' }))
    await user.click(screen.getByRole('button', { name: 'Sehr groß' }))
    await waitFor(() => expect(screen.getByText('Seite 1 von 3')).toBeTruthy())

    const lyricGroup = screen.getByRole('group', { name: 'Größe des Liedtexts' })
    await user.click(lyricGroup.querySelectorAll('button')[1]!)
    await waitFor(async () => {
      const saved = await standStore.read()
      expect(saved.scale).toBe(150)
      expect(saved.largeLyrics).toBe(true)
    })
  })

  it('blendet die Auftrittsmappen-Karte ohne Mappe aus und startet mit Mappe direkt im Notenständer', async () => {
    const user = userEvent.setup()

    // Ohne Mappe: keine Auftrittskarte
    const emptyView = render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)
    await waitFor(() => expect(screen.getByText('Abend am Fluss')).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Direkt zum Notenständer/ })).toBeNull()
    emptyView.unmount()

    // Mit kommender Mappe + vergangener Mappe -> nächste kommende Mappe erscheint oben
    const p1: Piece & { id: string } = { id: 'sheet:p1', title: 'Weihnachts-Wiegenlied', xml: lyricBassXml, builtIn: false }
    const p2: Piece & { id: string } = { id: 'sheet:p2', title: 'Abendsegen', xml: sopranoXml, builtIn: false }
    db.set(p1.id, p1)
    db.set(p2.id, p2)
    const past = addSetlistItem(createSetlist('setlist:past', 'Herbstprobe', '2026-10-01T10:00:00Z', '2026-10-01'), p2.id)
    const future = addSetlistItem(
      addSetlistItem(createSetlist('setlist:next', 'Festkonzert', '2026-12-01T10:00:00Z', '2099-12-24'), p1.id),
      p2.id,
    )
    db.set(SETLISTS_KEY, [past, future])
    saveLastSetlistId(past.id)

    render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)
    expect(await screen.findByText('Festkonzert')).toBeTruthy()
    expect(screen.getByText('2 Lieder')).toBeTruthy()

    // 1 Tipp öffnet direkt den Notenständer mit Lied 1 & Titel in der Kopfzeile
    await user.click(screen.getByRole('button', { name: /Direkt zum Notenständer/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Weihnachts-Wiegenlied')).toBeTruthy()
  })

  it('bietet in der Bibliothek Reiter „Lieder“ (Suche + A–Z-Raster) und „Auftritte“ (Gruppen & Datum)', async () => {
    const user = userEvent.setup()
    const pA: Piece & { id: string } = { id: 'sheet:a', title: 'Ährenfeld', xml: lyricBassXml, builtIn: false }
    const pM: Piece & { id: string } = { id: 'sheet:m', title: 'Morgenlied', xml: sopranoXml, builtIn: false }
    db.set(pM.id, pM)
    db.set(pA.id, pA)

    const upcoming = addSetlistItem(createSetlist('setlist:u', 'Neujahrskonzert', '2026-12-01T10:00:00Z', '2099-01-01'), pA.id)
    const past = addSetlistItem(createSetlist('setlist:p', 'Sommerfest', '2026-07-01T10:00:00Z', '2020-07-01'), pM.id)
    const undated = addSetlistItem(createSetlist('setlist:n', 'Stammrepertoire', '2026-12-01T10:00:00Z'), pM.id)
    db.set(SETLISTS_KEY, [undated, past, upcoming])

    render(<Library back={vi.fn()} />)
    expect(await screen.findByText('Ährenfeld')).toBeTruthy()

    // Alphabetisch sortiert: Ährenfeld vor Morgenlied
    const rows = [...document.querySelectorAll('.own-row .piece-row')].map(el => el.textContent?.trim())
    expect(rows).toEqual(['Ährenfeld', 'Morgenlied'])

    // A–Z-Raster öffnen und nach A filtern (Ährenfeld bleibt, Morgenlied weg; Z ist deaktiviert)
    await user.click(screen.getByRole('button', { name: 'Buchstabenfilter A–Z' }))
    expect((screen.getByRole('button', { name: 'Z' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'A' }))
    expect(screen.getByText('Ährenfeld')).toBeTruthy()
    expect(screen.queryByText('Morgenlied')).toBeNull()

    // Suche ohne Treffer zeigt freundlichen Hinweis + Filter zurücksetzen
    await user.type(screen.getByLabelText('Lieder durchsuchen'), 'xyz')
    expect(screen.getByText(/Keine Lieder/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))
    expect(screen.getByText('Morgenlied')).toBeTruthy()

    // Reiter „Auftritte“ zeigt die 3 Gruppen chronologisch
    await user.click(screen.getByRole('button', { name: 'Auftritte' }))
    expect(screen.getByText('Kommende Auftritte')).toBeTruthy()
    expect(screen.getByText('Vergangene Auftritte')).toBeTruthy()
    expect(screen.getByText('Ohne Termin')).toBeTruthy()
    expect(screen.getByText('Neujahrskonzert')).toBeTruthy()
  })

  it('zeigt auf nicht-leeren Mappen-Karten den Direkt-Button „Notenständer“ (bei leerer Mappe ausgeblendet)', async () => {
    const user = userEvent.setup()
    const p1: Piece & { id: string } = { id: 'sheet:p1', title: 'Weihnachts-Wiegenlied', xml: lyricBassXml, builtIn: false }
    db.set(p1.id, p1)

    const filled = addSetlistItem(createSetlist('setlist:filled', 'Weihnachtskonzert', '2026-12-01T10:00:00Z', '2099-12-24'), p1.id)
    const empty = createSetlist('setlist:empty', 'Leere Planung', '2026-12-01T10:00:00Z')
    db.set(SETLISTS_KEY, [filled, empty])

    render(<Library back={vi.fn()} initialTab="setlists" />)
    expect(await screen.findByText('Weihnachtskonzert')).toBeTruthy()
    expect(screen.getByText('Leere Planung')).toBeTruthy()

    // Leere Mappe hat keinen Notenständer-Button
    expect(screen.queryByRole('button', { name: 'Notenständer für „Leere Planung“ öffnen' })).toBeNull()

    // Nicht-leere Mappe startet per 1 Tipp direkt im Notenständer mit Lied 1
    const standBtn = screen.getByRole('button', { name: 'Notenständer für „Weihnachtskonzert“ öffnen' })
    await user.click(standBtn)
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Weihnachts-Wiegenlied')).toBeTruthy()
  })

  it('gliedert die Bibliothek in Lieder, Auftritte & Übungen mit + Lied hinzufügen-Menü, Sicherung oben rechts und Beispielstück unter Übungen', async () => {
    const user = userEvent.setup()
    render(<Library back={vi.fn()} />)

    // Kopfzeile: Sicherung oben rechts, kein Importieren-Button mehr in der Kopfzeile
    expect(screen.getByRole('button', { name: 'Sicherung' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'MusicXML importieren' })).toBeNull()

    // 3-Reiter-Umschalter startet auf Lieder; Abend am Fluss & Suche sind bei 0 Liedern nicht sichtbar
    expect(screen.getByRole('button', { name: 'Lieder' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Auftritte' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Übungen' })).toBeTruthy()
    expect(screen.queryByText('Abend am Fluss')).toBeNull()
    expect(screen.queryByLabelText('Lieder durchsuchen')).toBeNull()

    // Leerer Zustand zeigt Start-Optionen + Link zu Übungen
    expect(screen.getByText(/Noch keine eigenen Lieder/)).toBeTruthy()

    // + Lied hinzufügen öffnet das Popover-Menü mit allen 4 Aktionen und schließt per Escape
    const addBtn = screen.getByRole('button', { name: 'Lied hinzufügen' })
    await user.click(addBtn)
    const menu = screen.getByRole('menu', { name: 'Lied hinzufügen' })
    expect(within(menu).getByRole('menuitem', { name: 'Neues Blatt' })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: 'Noten scannen' })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: 'Noten im Netz suchen' })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: 'Datei importieren' })).toBeTruthy()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu', { name: 'Lied hinzufügen' })).toBeNull()
    expect(document.activeElement).toBe(addBtn)

    // Neues Blatt aus dem Menü öffnet das Assistenten-Sheet
    await user.click(addBtn)
    await user.click(screen.getByRole('menuitem', { name: 'Neues Blatt' }))
    expect(await screen.findByRole('dialog', { name: 'Neues Blatt' })).toBeTruthy()
    await user.keyboard('{Escape}')

    // Link im leeren Zustand wechselt direkt zu „Übungen“ mit Tonart + Beispielstück „Abend am Fluss“
    await user.click(screen.getByRole('button', { name: /Übungen & Beispielstück/ }))
    expect(screen.getByRole('button', { name: 'Übungen' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { level: 2, name: 'Beispielstück' })).toBeTruthy()
    expect(screen.getByText('Abend am Fluss')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^0[1-6]/ })).toHaveLength(6)

    // Öffnen & Zurückkehren aus „Abend am Fluss“ landet wieder im Reiter „Übungen“
    await user.click(screen.getByRole('button', { name: /Abend am Fluss/ }))
    const backBtn = await screen.findByRole('button', { name: 'Zur Bibliothek' })
    await user.click(backBtn)
    expect(screen.getByRole('button', { name: 'Übungen' }).getAttribute('aria-pressed')).toBe('true')
  })
})
