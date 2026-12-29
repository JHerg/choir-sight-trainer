import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addSetlistItem, createSetlist } from '../src/core/setlists'
import { buildSetlistExport } from '../src/core/setlistTransfer'
import type { ScoreAnnotation } from '../src/core/types'
import type { Piece } from '../src/storage/pieces'
import { standStore } from '../src/storage/preferences'
import { SETLISTS_KEY } from '../src/storage/setlists'
import { Library } from '../src/ui/Library'
import { MusicStand } from '../src/ui/MusicStand'
import { Reader } from '../src/ui/Reader'
import { layoutPages } from '../src/ui/scorePages'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  del: vi.fn(async (key: string) => { db.delete(key) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async (pairs: [string, unknown][]) => {
    for (const [k, v] of pairs) db.set(k, v)
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) db.delete(k)
  }),
}))

vi.mock('../src/ui/scorePages', () => ({
  layoutPages: vi.fn(),
}))

vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready }: { ready: (v: boolean) => void }) => {
    queueMicrotask(() => ready(true))
    return <div className="score-paper" />
  },
}))

const bassSixEightXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Abendsegen</work-title></work>
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/>
        <lyric number="1"><text>Still</text></lyric><lyric number="2"><text>Warm</text></lyric>
      </note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/>
        <lyric number="1"><text>ruht</text></lyric>
      </note>
    </measure>
    <measure number="2"><note><pitch><step>A</step><octave>2</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="3"><note><pitch><step>B</step><octave>2</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="4"><note><pitch><step>G</step><octave>2</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="5"><note><pitch><step>C</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
    <measure number="6"><note><pitch><step>G</step><octave>2</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
  </part>
</score-partwise>`

const sopranoXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Morgenklang</work-title></work>
  <part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>Hell</text></lyric></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>auf</text></lyric></note>
    </measure>
  </part>
</score-partwise>`

function openStandHud() {
  const surface = document.querySelector<HTMLElement>('.stand-surface')!
  surface.setPointerCapture = vi.fn()
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
  fireEvent.pointerDown(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
  fireEvent.pointerUp(surface, { pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 })
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('ResizeObserver', class {
    cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) { this.cb = cb }
    observe() {
      this.cb([{ contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry], this as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  })
  vi.mocked(layoutPages).mockImplementation(async () => [
    { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 },
    { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 3 },
    { svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 5 },
  ])
})

afterEach(() => {
  cleanup()
  db.clear()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('v1.23.0 Notenständer: Tastatur/Fußpedal, Takt-/Lesezeichen-Sprung & Ausroll-Text', () => {
  it('blättert per Tastatur & Fußpedal (inkl. Shift+Space), schützt Eingaben/Buttons und stoppt an erster & letzter Seite', async () => {
    const onNavigate = vi.fn()
    render(
      <MusicStand
        title="Abendsegen"
        xml={bassSixEightXml}
        tracks={['P1-V1']}
        marks={[]}
        setlist={{ name: 'Konzert', index: 0, total: 2, onNavigate }}
        close={vi.fn()}
      />,
    )
    expect(await screen.findByText('Seite 1 von 3')).toBeTruthy()

    // Am Anfang: ArrowLeft blättert nicht, ruft kein preventDefault auf und wechselt kein Stück
    const leftAtStart = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true })
    fireEvent(document, leftAtStart)
    expect(leftAtStart.defaultPrevented).toBe(false)
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()
    expect(onNavigate).not.toHaveBeenCalled()

    // Modifier (Ctrl+ArrowRight) wird ignoriert
    const ctrlRight = new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, cancelable: true })
    fireEvent(document, ctrlRight)
    expect(ctrlRight.defaultPrevented).toBe(false)
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()

    // Vorwärts per ArrowRight -> Seite 2
    const rightEv = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })
    fireEvent(document, rightEv)
    expect(rightEv.defaultPrevented).toBe(true)
    expect(screen.getByText('Seite 2 von 3')).toBeTruthy()

    // Vorwärts per Space -> Seite 3
    const spaceEv = new KeyboardEvent('keydown', { key: ' ', cancelable: true })
    fireEvent(document, spaceEv)
    expect(spaceEv.defaultPrevented).toBe(true)
    expect(screen.getByText('Seite 3 von 3')).toBeTruthy()

    // Am Ende: PageDown / Space blättern nicht, kein preventDefault, kein Stückwechsel
    const pageDownEnd = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true })
    fireEvent(document, pageDownEnd)
    expect(pageDownEnd.defaultPrevented).toBe(false)
    expect(screen.getByText('Seite 3 von 3')).toBeTruthy()
    expect(onNavigate).not.toHaveBeenCalled()

    // Rückwärts per Shift+Space -> Seite 2
    const shiftSpaceEv = new KeyboardEvent('keydown', { key: ' ', shiftKey: true, cancelable: true })
    fireEvent(document, shiftSpaceEv)
    expect(shiftSpaceEv.defaultPrevented).toBe(true)
    expect(screen.getByText('Seite 2 von 3')).toBeTruthy()

    // Rückwärts per PageUp -> Seite 1
    const pageUpEv = new KeyboardEvent('keydown', { key: 'PageUp', cancelable: true })
    fireEvent(document, pageUpEv)
    expect(pageUpEv.defaultPrevented).toBe(true)
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()

    // Fokussierter Button: Space darf nicht blättern
    openStandHud()
    const closeBtn = screen.getByRole('button', { name: 'Beenden' })
    closeBtn.focus()
    const spaceOnBtn = new KeyboardEvent('keydown', { key: ' ', cancelable: true, bubbles: true })
    fireEvent(closeBtn, spaceOnBtn)
    expect(spaceOnBtn.defaultPrevented).toBe(false)
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()
  })

  it('springt im Ansicht-Popover zu Lesezeichen & Taktnummern, validiert Eingaben und speichert Ausroll-Text-Option', async () => {
    const user = userEvent.setup()
    const marks: ScoreAnnotation[] = [
      { id: 'bm1', measure: 5, type: 'bookmark', label: 'Refrain' },
      { id: 'pn1', measure: 2, type: 'pencil_note', label: 'leise' },
    ]
    render(
      <MusicStand
        title="Abendsegen"
        xml={bassSixEightXml}
        sourceXml={bassSixEightXml}
        tracks={['P1-V1']}
        marks={marks}
        availableVerses={[1, 2]}
        verses={null}
        onChangeVerses={vi.fn()}
        close={vi.fn()}
      />,
    )
    expect(await screen.findByText('Seite 1 von 3')).toBeTruthy()

    openStandHud()
    await user.click(screen.getByRole('button', { name: /Ansicht und Strophen/ }))

    // Taktnummern-Feld: Pfeiltaste im Input darf NICHT umblättern
    const barInput = screen.getByLabelText('Taktnummer')
    barInput.focus()
    fireEvent.keyDown(barInput, { key: 'ArrowRight' })
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()

    // Ungültige Eingaben (0 / zu groß) werden ruhig abgefangen, Popover bleibt offen
    await user.type(barInput, '0')
    await user.click(screen.getByRole('button', { name: 'Zu Takt' }))
    expect(screen.getByRole('alert').textContent).toContain('1 bis 6')
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy()

    await user.clear(barInput)
    await user.type(barInput, '99')
    await user.click(screen.getByRole('button', { name: 'Zu Takt' }))
    expect(screen.getByRole('alert').textContent).toContain('1 bis 6')

    // Gültiger Sprung zu Takt 4 -> Seite 2 von 3 und Popover schließt sich
    await user.clear(barInput)
    await user.type(barInput, '4{Enter}')
    expect(screen.getByText('Seite 2 von 3')).toBeTruthy()
    expect(screen.queryByLabelText('Taktnummer')).toBeNull()

    // Wieder öffnen und per Lesezeichen-Chip „Refrain“ (Takt 5) auf Seite 3 springen
    await user.click(screen.getByRole('button', { name: /Ansicht und Strophen/ }))
    await user.click(screen.getByRole('button', { name: /Refrain.*Takt 5/ }))
    expect(screen.getByText('Seite 3 von 3')).toBeTruthy()
    expect(screen.queryByLabelText('Taktnummer')).toBeNull()

    // Ausrollen einschalten -> Option „Fehlenden Text im 2. Durchlauf übernehmen“ erscheint & wird gespeichert
    await user.click(screen.getByRole('button', { name: /Ansicht und Strophen/ }))
    await user.click(screen.getByRole('switch', { name: 'Strophen hintereinander' }))
    const fillSwitch = screen.getByRole('switch', { name: 'Fehlenden Text im 2. Durchlauf übernehmen' })
    expect(fillSwitch.getAttribute('aria-checked')).toBe('false')
    await user.click(fillSwitch)
    await waitFor(async () => {
      const saved = await standStore.read()
      expect(saved.unrollVerses).toBe(true)
      expect(saved.fillEmptyRepeatLyrics).toBe(true)
    })
  })
})

describe('v1.23.0 Konsistenz & Mappen-Import-Vorschau', () => {
  it('zeigt im Reader einheitlich Grob/Alle inkl. 6/8-Hinweis', async () => {
    const user = userEvent.setup()
    const piece: Piece = { id: 'sheet:r1', title: 'Abendsegen', xml: bassSixEightXml, builtIn: false }
    render(<Reader piece={piece} back={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stimmen-Mixer' })).toBeTruthy())
    await user.click(screen.getByRole('button', { name: 'Stimmen-Mixer' }))

    const select = screen.getByLabelText('Zählzeiten') as HTMLSelectElement
    const labels = [...select.options].map(o => o.textContent)
    expect(labels).toEqual(['Aus', 'Grob', 'Alle'])
    await user.selectOptions(select, 'Grob')
    expect(screen.getByText('6/8: 2er-Puls / 1–6')).toBeTruthy()
  })

  it('zeigt in der geöffneten Mappen-Detailansicht den Notenständer-Button nur für nicht-leere Mappen', async () => {
    const user = userEvent.setup()
    const p1: Piece & { id: string } = { id: 'sheet:p1', title: 'Abendsegen', xml: bassSixEightXml, builtIn: false }
    db.set(p1.id, p1)
    const filled = addSetlistItem(createSetlist('setlist:f', 'Weihnachtskonzert', '2026-12-01T10:00:00Z', '2099-12-24'), p1.id)
    const empty = createSetlist('setlist:e', 'Leere Mappe', '2026-12-01T10:00:00Z')
    db.set(SETLISTS_KEY, [filled, empty])

    render(<Library back={vi.fn()} initialTab="setlists" />)
    expect(await screen.findByText('Weihnachtskonzert')).toBeTruthy()

    // Leere Mappe öffnen -> kein Notenständer-Button
    await user.click(screen.getByRole('button', { name: /Leere Mappe.*0 Lieder/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Leere Mappe' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Notenständer/ })).toBeNull()

    // Zurück und gefüllte Mappe öffnen -> Notenständer-Button öffnet direkt Lied 1 im Notenständer
    await user.click(screen.getByRole('button', { name: 'Zurück zu allen Auftritten' }))
    await user.click(screen.getByRole('button', { name: /Weihnachtskonzert.*1 Lied/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Weihnachtskonzert' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Notenständer für „Weihnachtskonzert“ öffnen' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Abendsegen')).toBeTruthy()
  })

  it('zeigt vor dem Speichern einer .chorraum-mappe.json eine Vorschau, speichert bei Abbrechen/Escape nichts und fängt defekte Dateien ruhig ab', async () => {
    const user = userEvent.setup()
    const p1: Piece & { id: string } = { id: 'sheet:a', title: 'Abendsegen', xml: bassSixEightXml, builtIn: false }
    const p2: Piece & { id: string } = { id: 'sheet:b', title: 'Morgenklang', xml: sopranoXml, builtIn: false }
    // p1 ist bereits in der Bibliothek, p2 ist neu
    db.set(p1.id, p1)

    let shared = createSetlist('setlist:xmas', 'Weihnachtskonzert', '2026-12-01T10:00:00Z', '2026-12-24')
    shared = addSetlistItem(shared, p1.id)
    shared = addSetlistItem(shared, p2.id)
    const payload = buildSetlistExport(shared, [p1, p2])
    const validFile = new File([JSON.stringify(payload)], 'Weihnachtskonzert.chorraum-mappe.json', { type: 'application/json' })

    render(<Library back={vi.fn()} initialTab="setlists" />)
    await screen.findByRole('button', { name: 'Mappe importieren' })

    const input = document.querySelector<HTMLInputElement>('input[type="file"][aria-label="Auftrittsmappe importieren"]')!

    // 1) Defekte Datei -> ruhige Fehlermeldung in Alltagssprache, nichts gespeichert
    const badFile = new File(['{kaputt'], 'defekt.chorraum-mappe.json', { type: 'application/json' })
    await user.upload(input, badFile)
    expect(await screen.findByText(/keine gültige Chorraum-Auftrittsmappe/i)).toBeTruthy()
    expect(db.get(SETLISTS_KEY)).toBeUndefined()

    // 2) Gültige Datei -> Vorschau öffnet sich VOR dem Speichern
    await user.upload(input, validFile)
    const dialog = await screen.findByRole('dialog', { name: 'Auftrittsmappe hinzufügen' })
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Weihnachtskonzert' })).toBeTruthy()
    expect(within(dialog).getByText(/24\.\s*Dez\.?\s*2026/)).toBeTruthy()
    expect(within(dialog).getByText(/Enthält 2 Lieder für „Weihnachtskonzert“ – jetzt hinzufügen\?/)).toBeTruthy()
    expect(within(dialog).getByText(/1 neu · 1 bereits in deiner Bibliothek/)).toBeTruthy()
    const list = within(dialog).getByRole('list', { name: 'Enthaltene Lieder' })
    expect(within(list).getByText('Abendsegen')).toBeTruthy()
    expect(within(list).getByText('Morgenklang')).toBeTruthy()
    // Noch NICHT im Speicher!
    expect(db.get(SETLISTS_KEY)).toBeUndefined()
    expect(db.has(p2.id)).toBe(false)

    // 3) Abbrechen speichert nichts
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Auftrittsmappe hinzufügen' })).toBeNull())
    expect(db.get(SETLISTS_KEY)).toBeUndefined()
    expect(db.has(p2.id)).toBe(false)

    // 4) Erneut laden & Escape speichert nichts
    await user.upload(input, validFile)
    await screen.findByRole('dialog', { name: 'Auftrittsmappe hinzufügen' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Auftrittsmappe hinzufügen' })).toBeNull())
    expect(db.get(SETLISTS_KEY)).toBeUndefined()

    // 5) Erneut laden & „Mappe hinzufügen“ speichert Mappe und neues Lied
    await user.upload(input, validFile)
    const confirmDialog = await screen.findByRole('dialog', { name: 'Auftrittsmappe hinzufügen' })
    await user.click(within(confirmDialog).getByRole('button', { name: 'Mappe hinzufügen' }))
    await waitFor(() => expect(db.get(SETLISTS_KEY)).toBeTruthy())
    expect(await screen.findByRole('heading', { level: 2, name: 'Weihnachtskonzert' })).toBeTruthy()
    expect(db.has(p2.id)).toBe(true)
  })
})
