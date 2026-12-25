import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addSetlistItem, createSetlist } from '../src/core/setlists'
import { buildSetlistExport, planSetlistImport } from '../src/core/setlistTransfer'
import { buildBackup, parseBackupWithSetlists, planSetlistsMerge } from '../src/storage/libraryBackup'
import { deletePiece, type Piece } from '../src/storage/pieces'
import { applySetlistImport, readSetlists, saveSetlists, SETLISTS_KEY } from '../src/storage/setlists'
import { Library } from '../src/ui/Library'
import { Reader } from '../src/ui/Reader'

const storeMem = vi.hoisted(() => new Map<string, unknown>())

vi.mock('idb-keyval', () => ({
  get: vi.fn(async (k: string) => storeMem.get(k)),
  set: vi.fn(async (k: string, v: unknown) => { storeMem.set(k, v) }),
  setMany: vi.fn(async (pairs: [string, unknown][]) => {
    for (const [k, v] of pairs) storeMem.set(k, v)
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) storeMem.delete(k)
  }),
  entries: vi.fn(async () => [...storeMem.entries()]),
  createStore: vi.fn(),
  promisifyRequest: vi.fn(),
}))

vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready }: { ready: (v: boolean) => void }) => {
    queueMicrotask(() => ready(true))
    return <div className="score-paper" />
  },
}))

const makeXml = (title: string, step: string, octave: number) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>${title}</work-title></work>
  <part-list><score-part id="P1"><part-name>Stimme</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${octave <= 3 ? 'F' : 'G'}</sign><line>${octave <= 3 ? 4 : 2}</line></clef></attributes>
      <note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type>
        <lyric number="1"><syllabic>single</syllabic><text>Eins</text></lyric>
        <lyric number="2"><syllabic>single</syllabic><text>Zwei</text></lyric>
      </note>
    </measure>
  </part>
</score-partwise>`

beforeEach(() => {
  storeMem.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Auftrittsmappen Storage, Backup & Import-Ausführung', () => {
  it('bereinigt Mappen automatisch beim Löschen eines Stücks aus der Bibliothek', async () => {
    const p1: Piece & { id: string } = { id: 'sheet:1', title: 'Lied 1', xml: makeXml('Lied 1', 'G', 2), builtIn: false }
    storeMem.set(p1.id, p1)
    const list = addSetlistItem(createSetlist('setlist:1', 'Konzert'), p1.id, [2])
    await saveSetlists([list])

    await deletePiece(p1)
    const after = await readSetlists()
    expect(after[0]!.items).toEqual([])
    expect(storeMem.has(p1.id)).toBe(false)
  })

  it('hält Bibliothekssicherung rückwärtskompatibel und bereinigt verwaiste Mappen-IDs', () => {
    const p1: Piece & { id: string } = { id: 'sheet:1', title: 'Sopranlied', xml: makeXml('Sopranlied', 'C', 5), builtIn: false }
    const list = addSetlistItem(addSetlistItem(createSetlist('setlist:k', 'Konzert'), 'sheet:1', [2]), 'sheet:missing')
    const rows: [IDBValidKey, unknown][] = [
      [p1.id, p1],
      ['marks:' + p1.id, []],
      [SETLISTS_KEY, [list]],
    ]
    const backup = buildBackup(rows)
    expect(backup.schemaVersion).toBe(1)
    expect(backup.setlists).toHaveLength(1)

    const decoded = parseBackupWithSetlists(JSON.stringify(backup))
    expect(decoded.setlists).toHaveLength(1)
    const merged = planSetlistsMerge(decoded.setlists, [], decoded.pieces)
    // sheet:missing wurde sauber entfernt, sheet:1 bleibt erhalten
    expect(merged.addSetlists[0]!.items.map(i => i.pieceId)).toEqual(['sheet:1'])

    // Alte Sicherung ohne setlists-Feld bleibt voll kompatibel
    const legacy = JSON.stringify({ schemaVersion: 1, exportedAt: '2026-12-25T10:00:00Z', pieces: backup.pieces })
    expect(parseBackupWithSetlists(legacy).setlists).toEqual([])
  })

  it('wendet Mappen-Import an: keep, replace (mit Markierungserhalt), copy und demo:abend-Schutz', async () => {
    const existingReplace: Piece & { id: string } = { id: 'sheet:r', title: 'Ersetzen', xml: makeXml('Ersetzen', 'G', 2), builtIn: false }
    const existingCopy: Piece & { id: string } = { id: 'sheet:c', title: 'Kopieren', xml: makeXml('Kopieren', 'A', 2), builtIn: false }
    const demo: Piece & { id: string } = { id: 'demo:abend', title: 'Abend am Fluss', xml: makeXml('Abend am Fluss', 'B', 2), builtIn: false }
    storeMem.set(existingReplace.id, existingReplace)
    storeMem.set('marks:' + existingReplace.id, [{ id: 'm1', measure: 1, type: 'pencil_note', label: 'Atem!' }])
    storeMem.set(existingCopy.id, existingCopy)

    let list = createSetlist('setlist:imp', 'Weihnachtskonzert')
    list = addSetlistItem(list, 'sheet:r', [2])
    list = addSetlistItem(list, 'sheet:c')
    list = addSetlistItem(list, 'demo:abend')

    const file = buildSetlistExport(list, [
      { id: 'sheet:r', title: 'Ersetzen', xml: makeXml('Ersetzen', 'C', 3) },
      { id: 'sheet:c', title: 'Kopieren', xml: makeXml('Kopieren', 'C', 3) },
      { id: 'demo:abend', title: 'Abend am Fluss', xml: makeXml('Abend am Fluss', 'G', 5) },
    ])

    const plan = planSetlistImport(file, [existingReplace, existingCopy, demo], [])
    // Auch wenn jemand für demo:abend 'replace' übergeben würde, greift der Schutz -> bleibt 'keep'!
    const applied = await applySetlistImport(
      plan,
      [existingReplace, existingCopy, demo],
      [],
      { 'sheet:r': 'replace', 'sheet:c': 'copy', 'demo:abend': 'replace' },
      'create',
    )

    expect(applied.updatedPieces.map(p => p.id)).toEqual(['sheet:r'])
    expect(storeMem.get('marks:sheet:r')).toEqual([{ id: 'm1', measure: 1, type: 'pencil_note', label: 'Atem!' }])
    expect(applied.addedPieces).toHaveLength(1)
    expect(applied.addedPieces[0]!.title).toBe('Kopieren (Kopie)')
    expect(applied.setlist.items[2]!.pieceId).toBe('demo:abend')
    expect(storeMem.has('demo:abend')).toBe(false)
  })
})

describe('Auftrittsmappen UI & Strophen-Override ohne choir-piece-v1-Seiteneffekt', () => {
  it('nutzt im Reader den Mappen-Strophenfilter ohne choir-piece-v1 zu überschreiben und wechselt per ‹ 1/2 ›', async () => {
    const user = userEvent.setup()
    const p1: Piece & { id: string } = { id: 'sheet:s1', title: 'Stück 1', xml: makeXml('Stück 1', 'G', 2), builtIn: false }
    storeMem.set('choir-piece-v1:' + p1.id, { from: 1, transpose: 0, record: false, verses: [1] })
    const onNavigate = vi.fn()

    render(
      <Reader
        piece={p1}
        setlist={{ setlistId: 'setlist:1', setlistName: 'Konzert', index: 0, total: 2, verses: [2], onNavigate }}
        back={vi.fn()}
      />,
    )

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Konzert'))
    expect(screen.getByRole('status').textContent).toContain('Str. 2')

    // Spontanes Umstellen im Mixer auf "Alle" lässt choir-piece-v1 unverändert bei verses: [1]!
    await user.click(screen.getByRole('button', { name: 'Stimmen-Mixer' }))
    expect(screen.getByText(/nur für diese Probe/i)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Alle' }))
    await user.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(storeMem.get('choir-piece-v1:' + p1.id)).toMatchObject({ verses: [1] })

    // Weiter zum nächsten Stück
    await user.click(screen.getByRole('button', { name: 'Nächstes Stück' }))
    expect(onNavigate).toHaveBeenCalledWith(1)
  })

  it('legt in der Bibliothek eine Mappe an, fügt Stücke hinzu, sortiert und warnt beim Löschen aus der Bibliothek', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const p1: Piece & { id: string } = { id: 'sheet:p1', title: 'Morgenlied', xml: makeXml('Morgenlied', 'C', 5), builtIn: false }
    storeMem.set(p1.id, p1)

    render(<Library back={vi.fn()} />)
    await screen.findByText('Morgenlied')

    await user.click(screen.getByRole('button', { name: 'Mappen' }))
    await user.click(screen.getByRole('button', { name: 'Neue Mappe' }))
    await user.type(screen.getByLabelText('Name der Auftrittsmappe'), 'Sommerfest')
    await user.click(screen.getByRole('button', { name: 'Anlegen' }))

    await user.click(screen.getByRole('button', { name: 'Stück' }))
    await user.click(screen.getByRole('button', { name: /Morgenlied/ }))
    // Bereits enthaltenes Stück ist deaktiviert
    expect((screen.getByRole('button', { name: /Morgenlied.*Enthalten/ }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Schließen' }))

    // Zurück zu Alle Stücke -> Löschen warnt über betroffene Mappe "Sommerfest"
    await user.click(screen.getByRole('button', { name: 'Alle Stücke' }))
    await user.click(screen.getByRole('button', { name: 'Morgenlied verwalten' }))
    await user.click(screen.getByRole('button', { name: 'Löschen' }))
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Sommerfest'))
  })
})
