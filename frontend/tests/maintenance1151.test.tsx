import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildBackup, parseBackupWithSetlists } from '../src/storage/libraryBackup'
import { BackupSheet } from '../src/ui/LibraryTools'
import { MusicStand } from '../src/ui/MusicStand'
import { PrintOptions } from '../src/ui/PrintOptions'
import { layoutPages } from '../src/ui/scorePages'
import { usePreference } from '../src/ui/usePreference'
import { readEnsemble } from '../src/core/musicXmlParser'

const db = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => db.get(key)),
  set: vi.fn(async (key: string, value: unknown) => { db.set(key, value) }),
  entries: vi.fn(async () => [...db.entries()]),
  setMany: vi.fn(async () => {}),
  createStore: vi.fn(() => async (_mode: string, cb: (store: unknown) => unknown) => {
    const keys = [...db.keys()]
    const vals = keys.map(k => db.get(k))
    const tx = { oncomplete: null as null | (() => void), onerror: null }
    const store = {
      transaction: tx,
      getAllKeys: () => ({ result: keys }),
      getAll: () => {
        const req = { result: vals, onsuccess: null as null | (() => void) }
        queueMicrotask(() => {
          req.onsuccess?.()
          tx.oncomplete?.()
        })
        return req
      },
      add: (val: unknown, key: string) => { db.set(key, val) },
      put: (val: unknown, key: string) => { db.set(key, val) },
    }
    return cb(store)
  }),
  promisifyRequest: vi.fn((tx: { oncomplete: null | (() => void) }) => new Promise<void>(resolve => {
    const prev = tx.oncomplete
    tx.oncomplete = () => { prev?.(); resolve() }
  })),
}))

vi.mock('../src/ui/scorePages', () => ({
  layoutPages: vi.fn(),
}))

const satbBassLyricsXml = `<score-partwise version="4.0">
  <work><work-title>Bass-Strophen</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Sopran</part-name></score-part>
    <score-part id="P4"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P4">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
        <lyric number="1"><text>Tief</text></lyric>
        <lyric number="2"><text>Klar</text></lyric>
        <lyric number="3"><text>Stark</text></lyric>
      </note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
        <lyric number="1"><text>ruht</text></lyric>
        <lyric number="2"><text>klingt</text></lyric>
        <lyric number="3"><text>singt</text></lyric>
      </note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><text>es</text></lyric>
      </note>
    </measure>
  </part>
</score-partwise>`

const eightBarVerseXml = `<score-partwise version="4.0">
  <work><work-title>Abendlied</work-title></work>
  <part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list>
  <part id="P1">
    ${Array.from({ length: 8 }, (_, i) => {
      const m = i + 1
      const attrs = m === 1
        ? '<barline location="left"><repeat direction="forward"/></barline><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
        : ''
      const end = m === 8 ? '<barline location="right"><repeat direction="backward"/></barline>' : ''
      const lyrics = m <= 2
        ? '<lyric number="1"><text>Eins</text></lyric><lyric number="2"><text>Zwei</text></lyric>'
        : '<lyric number="1"><text>Ref</text></lyric>'
      return `<measure number="${m}">${attrs}<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${lyrics}</note>${end}</measure>`
    }).join('')}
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
  vi.mocked(layoutPages).mockImplementation(async (_host, xml) => {
    const measures = (xml.match(/<measure\b/g) ?? []).length
    return [{ svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: measures > 0 ? 1 : 1 }]
  })
})

afterEach(() => {
  cleanup()
  db.clear()
  document.getElementById('chorraum-print-page')?.remove()
  vi.restoreAllMocks()
})

describe('v1.15.1 Regressionen (P1 & P2)', () => {
  it('P1.1: BackupSheet reicht onRestoreSetlists weiter und benachrichtigt Library sofort nach Restore', async () => {
    const user = userEvent.setup()
    const onRestore = vi.fn()
    const onRestoreSetlists = vi.fn()
    const backup = {
      schemaVersion: 1,
      exportedAt: '2026-12-25T12:00:00.000Z',
      pieces: [],
      setlists: [{
        id: 'setlist:restored-1',
        name: 'Weihnachtsmesse',
        updatedAt: '2026-12-25T12:00:00.000Z',
        items: [{ pieceId: 'demo:abend' }],
      }],
    }
    const file = new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' })
    Object.defineProperty(file, 'text', { value: async () => JSON.stringify(backup) })

    render(<BackupSheet onRestore={onRestore} onRestoreSetlists={onRestoreSetlists} />)
    await user.click(screen.getByRole('button', { name: 'Sicherung' }))
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Sicherungsdatei"]')!
    await user.upload(input, file)

    await user.click(await screen.findByRole('button', { name: 'Mappen hinzufügen' }))
    await waitFor(() => expect(onRestoreSetlists).toHaveBeenCalledTimes(1))
    expect(onRestore).toHaveBeenCalledWith([])
  })

  it('P1.2: usePreference setzt bei Store-Wechsel sofort zurück, ignoriert verspätetes read() und leakt nie Werte von A nach B', async () => {
    type Pref = { transpose: number; loop: boolean }
    const fallback: Pref = { transpose: 0, loop: false }

    const readA = Promise.withResolvers<Pref>()
    const readB = Promise.withResolvers<Pref>()
    const saveA = vi.fn(async () => {})
    const saveB = vi.fn(async () => {})

    const storeA = { read: vi.fn(() => readA.promise), save: saveA }
    const storeB = { read: vi.fn(() => readB.promise), save: saveB }

    let latest!: ReturnType<typeof usePreference<Pref>>
    function Harness({ store }: { store: typeof storeA }) {
      latest = usePreference(store, fallback)
      return <output data-testid="val">{JSON.stringify(latest.value)}|{String(latest.storeReady)}</output>
    }

    const { rerender } = render(<Harness store={storeA} />)
    // Store A lädt transpose: 3, loop: true
    await act(async () => {
      readA.resolve({ transpose: 3, loop: true })
      await readA.promise
    })
    expect(latest.value).toEqual({ transpose: 3, loop: true })
    expect(latest.storeReady).toBe(true)

    // Wechsel auf Store B (readB noch ausstehend) -> sofort zurück auf fallback, KEIN Schreibzugriff!
    rerender(<Harness store={storeB} />)
    expect(latest.value).toEqual(fallback)
    expect(latest.storeReady).toBe(false)
    expect(saveB).not.toHaveBeenCalled()

    // change() noch vor Abschluss von readB darf NIEMALS Werte von A (transpose: 3) in B schreiben!
    act(() => {
      latest.change({ loop: true })
    })
    expect(saveB).toHaveBeenCalledTimes(1)
    expect(saveB).toHaveBeenCalledWith({ transpose: 0, loop: true })

    // Verspätetes readB darf die explizite Nutzeraktion nicht überschreiben
    await act(async () => {
      readB.resolve({ transpose: -2, loop: false })
      await readB.promise
    })
    expect(latest.value).toEqual({ transpose: 0, loop: true })

    // Zweiter Wechsel (ohne Klick): verspätetes read eines alten Stores überschreibt neuen Store nicht
    const readC = Promise.withResolvers<Pref>()
    const readD = Promise.withResolvers<Pref>()
    const storeC = { read: vi.fn(() => readC.promise), save: vi.fn(async () => {}) }
    const storeD = { read: vi.fn(() => readD.promise), save: vi.fn(async () => {}) }
    rerender(<Harness store={storeC} />)
    rerender(<Harness store={storeD} />)
    await act(async () => {
      readC.resolve({ transpose: 5, loop: true })
      await readC.promise
    })
    expect(latest.value).toEqual(fallback)
    await act(async () => {
      readD.resolve({ transpose: -1, loop: false })
      await readD.promise
    })
    expect(latest.value).toEqual({ transpose: -1, loop: false })
    expect(storeD.save).not.toHaveBeenCalled()
  })

  it('P2.4: libraryBackup erhält SATB-Strophenfilter auch wenn die Strophen nur im Bass (Part 2) stehen', () => {
    const piece = { id: 'sheet:satb-bass', title: 'Bass-Strophen', builtIn: false, xml: satbBassLyricsXml }
    const rows: [string, unknown][] = [
      ['sheet:satb-bass', piece],
      ['marks:sheet:satb-bass', []],
      ['choir-piece-v1:sheet:satb-bass', { from: 1, transpose: 0, record: false, verses: [1, 3] }],
    ]
    const backup = buildBackup(rows)
    expect(backup.pieces[0]?.settings?.verses).toEqual([1, 3])

    const parsed = parseBackupWithSetlists(JSON.stringify(backup))
    expect(parsed.pieces[0]?.settings?.verses).toEqual([1, 3])
  })

  it('P2.3 & P2.6: MusicStand vermeidet Neu-Layout bei gleicher standOptions-Semantik und schützt · ↓ im eigenen Span', async () => {
    db.set('choir-stand-v1', { scale: 100, hintSeen: true, unrollVerses: true })
    const base = readEnsemble(eightBarVerseXml, { showLyrics: true })
    const tracks = [base.active]
    const marks: never[] = []
    const availableVerses = [1, 2]
    const onChangeVerses = vi.fn()
    const close = vi.fn()
    const { rerender } = render(
      <MusicStand
        xml={base.xml}
        sourceXml={eightBarVerseXml}
        standOptions={{ active: base.active, all: false, showLyrics: true, transpose: 0 }}
        tracks={tracks}
        marks={marks}
        availableVerses={availableVerses}
        verses={null}
        showLyrics
        onChangeVerses={onChangeVerses}
        close={close}
      />,
    )
    // Warten bis choir-stand-v1 (unrollVerses: true) geladen und ausgerollt gerendert wurde
    await waitFor(() => {
      expect(vi.mocked(layoutPages).mock.calls.some(call => call[1].includes('1. Strophe'))).toBe(true)
    })
    const callsBefore = vi.mocked(layoutPages).mock.calls.length

    // Neues standOptions-Objekt mit identischen Werten -> kein unnötiger layoutPages-Neustart
    rerender(
      <MusicStand
        xml={base.xml}
        sourceXml={eightBarVerseXml}
        standOptions={{ active: base.active, all: false, showLyrics: true, transpose: 0 }}
        tracks={tracks}
        marks={marks}
        availableVerses={availableVerses}
        verses={null}
        showLyrics
        onChangeVerses={onChangeVerses}
        close={close}
      />,
    )
    expect(vi.mocked(layoutPages).mock.calls.length).toBe(callsBefore)

    // HUD öffnen und prüfen, dass · ↓ im eigenen flex-shrink:0-Span liegt
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 768, 1024))
    surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 }))
    surface.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: 384, clientY: 500 }))
    await waitFor(() => {
      expect(document.querySelector('.stand-verse-text')?.textContent).toBe('Alle')
      expect(document.querySelector('.stand-verse-unroll')?.textContent).toBe('· ↓')
    })
  })

  it('P2.7: PrintOptions zeigt im Proben-Notizen-Anhang bei ausgerolltem Druck Takt 2, 10 inkl. Hinweis', async () => {
    const user = userEvent.setup()
    const piece = { id: 'sheet:print-unroll', title: 'Abendlied', builtIn: false, xml: eightBarVerseXml }
    const marks = [{ id: 'mk-2', measure: 2, type: 'pencil_note' as const, label: 'Leise' }]

    render(
      <PrintOptions
        piece={piece}
        marks={marks}
        selection={{ active: 'P1-V1', all: false, showLyrics: true }}
        close={vi.fn()}
      />,
    )
    await screen.findByText(/1 Seite/)
    await user.click(screen.getByRole('switch', { name: 'Proben-Notizen drucken' }))

    // Nicht ausgerollt -> Original-Takt 2 ohne Hinweis
    expect(document.querySelector('.print-notes li')?.textContent).toBe('Takt 2 · Leise')
    expect(document.querySelector('.print-notes-hint')).toBeNull()

    // Ausrollen aktivieren -> ausgerollte Takte 2, 10 + ruhiger Hinweis
    await user.click(screen.getByRole('switch', { name: 'Strophen hintereinander' }))
    await waitFor(() => {
      expect(document.querySelector('.print-notes li')?.textContent).toBe('Takt 2, 10 · Leise')
    })
    expect(document.querySelector('.print-notes-hint')?.textContent).toContain('abgedruckte Reihenfolge')
  })
})
