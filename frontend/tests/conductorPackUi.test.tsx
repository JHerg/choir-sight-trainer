import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBatchZipExport } from '../src/audio/batchExporter'
import { PitchPipeAudio } from '../src/audio/pitchPipeAudio'
import {
  mergeDirectorAnnotations,
  setNoteText,
  toggleBreathMark,
  toggleNoteStamp,
} from '../src/core/annotations'
import { planBatchExport } from '../src/core/batchExportPlan'
import {
  createSetlist,
  resetAllSetlistTranspose,
  setSetlistItemTranspose,
  shiftAllSetlistTranspose,
  transposedKeyPreview,
  type Setlist,
} from '../src/core/setlists'
import {
  buildSetlistExport,
  parseSetlistExport,
  planSetlistImport,
} from '../src/core/setlistTransfer'
import type { ScoreAnnotation } from '../src/core/types'
import { encodeUtf8 } from '../src/core/zipExport'
import * as pieceStorage from '../src/storage/pieces'
import {
  conductorToolsStore,
  directorMarksVisibleStore,
  readerDefaults,
  readerStore,
  standDefaults,
  standStore,
} from '../src/storage/preferences'
import { MusicStand } from '../src/ui/MusicStand'
import { NoteMarkPopover } from '../src/ui/NoteMarkPopover'
import { Reader } from '../src/ui/Reader'
import * as scorePages from '../src/ui/scorePages'
import { SetlistsView } from '../src/ui/SetlistsView'

vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready, measure }: { ready: (v: boolean) => void; measure?: number }) => {
    useEffect(() => { ready(true) }, [ready])
    return <div data-testid="mock-score-view" data-measure={measure ?? 1} />
  },
}))

const satbXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Abendlied</work-title></work>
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
  </part>
</score-partwise>`

function mockPages(): scorePages.ScorePage[] {
  const s1 = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  return [{ first: 1, svg: s1 }]
}

describe('v1.25.0 – Mappen-Transposition, Chorleitungs-Ebene & ZIP-Stapel-Export', () => {
  let conductorFlag = false
  let directorVisible = true
  let savedMarks: Record<string, ScoreAnnotation[]> = {}

  beforeEach(() => {
    conductorFlag = false
    directorVisible = true
    savedMarks = {}
    vi.spyOn(conductorToolsStore, 'read').mockImplementation(async () => conductorFlag)
    vi.spyOn(conductorToolsStore, 'save').mockImplementation(async next => { conductorFlag = next })
    vi.spyOn(directorMarksVisibleStore, 'read').mockImplementation(async () => directorVisible)
    vi.spyOn(directorMarksVisibleStore, 'save').mockImplementation(async next => { directorVisible = next })
    vi.spyOn(readerStore, 'read').mockResolvedValue({ ...readerDefaults, mode: 'listen' })
    vi.spyOn(readerStore, 'save').mockResolvedValue(undefined)
    vi.spyOn(standStore, 'read').mockResolvedValue({ ...standDefaults, hintSeen: true })
    vi.spyOn(standStore, 'save').mockResolvedValue(undefined)
    vi.spyOn(pieceStorage, 'readMarks').mockImplementation(async id => savedMarks[id] ?? [])
    vi.spyOn(pieceStorage, 'saveMarks').mockImplementation(async (id, marks) => { savedMarks[id] = marks })
    vi.spyOn(scorePages, 'layoutPages').mockResolvedValue(mockPages())

    class MockResizeObserver implements ResizeObserver {
      private cb: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) { this.cb = cb }
      observe(target: Element) {
        const rect: DOMRectReadOnly = {
          x: 0, y: 0, width: 768, height: 1024, top: 0, right: 768, bottom: 1024, left: 0,
          toJSON: () => ({}),
        }
        this.cb([{ target, contentRect: rect, borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] }], this)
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

  it('trennt Mappen-Transposition non-destruktiv, berechnet Tonart-Vorschau und bleibt abwärtskompatibel zu alten Mappen', () => {
    let list = createSetlist('setlist:test', 'Konzert', '2026-12-20T10:00:00.000Z')
    list = { ...list, items: [{ pieceId: 'sheet:1' }, { pieceId: 'sheet:2' }] }
    list = setSetlistItemTranspose(list, 0, 2)
    expect(list.items[0]!.transposeSemitones).toBe(2)
    expect(list.items[1]!.transposeSemitones).toBeUndefined()
    expect(transposedKeyPreview(satbXml, 2)).toEqual({ base: 'C-Dur', transposed: 'D-Dur' })
    expect(transposedKeyPreview(satbXml, -2)).toEqual({ base: 'C-Dur', transposed: 'B-Dur' })

    list = shiftAllSetlistTranspose(list, -1)
    expect(list.items[0]!.transposeSemitones).toBe(1)
    expect(list.items[1]!.transposeSemitones).toBe(-1)

    list = resetAllSetlistTranspose(list)
    expect(list.items[0]!.transposeSemitones).toBeUndefined()
    expect(list.items[1]!.transposeSemitones).toBeUndefined()

    // Old .chorraum-mappe.json without transposeSemitones or directorMarks loads cleanly
    const legacy = JSON.stringify({
      format: 'chorraum-setlist',
      formatVersion: 1,
      exportedAt: '2026-12-01T10:00:00.000Z',
      setlist: { id: 'setlist:old', name: 'Alte Mappe', items: [{ pieceId: 'sheet:1' }] },
      pieces: [{ id: 'sheet:1', title: 'Abendlied', xml: satbXml, contentHash: '0000000000000000' }],
    })
    const parsed = parseSetlistExport(legacy)
    expect(parsed.setlist.items[0]!.transposeSemitones).toBeUndefined()
    expect(parsed.pieces[0]!.directorMarks).toBeUndefined()
  })

  it('trennt persönliche Notizen strikt von Chorleitungs-Hinweisen bei Bearbeitung, Export und Import-Merge', () => {
    let marks: ScoreAnnotation[] = []
    marks = toggleNoteStamp(marks, 1, 'P1-V1:0', 'up', 'p-stamp', 'personal')
    marks = setNoteText(marks, 1, 'P1-V1:0', 'eigene Notiz', 'p-text', 'personal')
    marks = toggleBreathMark(marks, 1, 'P1-V1:0', 'd-breath', 'director')
    marks = setNoteText(marks, 1, 'P1-V1:0', 'alle atmen', 'd-text', 'director')

    // Personal and director coexist on the exact same note
    expect(marks).toHaveLength(4)

    const setlist: Setlist = {
      id: 'setlist:dir',
      name: 'Probe',
      updatedAt: '2026-12-20T10:00:00.000Z',
      items: [{ pieceId: 'sheet:1', transposeSemitones: 2 }],
    }
    const piece = { id: 'sheet:1', title: 'Abendlied', xml: satbXml }
    const marksMap = new Map<string, ScoreAnnotation[]>([['sheet:1', marks]])

    // Export with includeDirectorMarks=true exports ONLY director marks (never personal)
    const exported = buildSetlistExport(setlist, [piece], '2026-12-20T12:00:00.000Z', {
      includeDirectorMarks: true,
      marksByPieceId: marksMap,
    })
    expect(exported.pieces[0]!.directorMarks).toHaveLength(2)
    expect(exported.pieces[0]!.directorMarks!.every(m => m.layer === 'director')).toBe(true)
    expect(JSON.stringify(exported)).not.toContain('eigene Notiz')

    // Round-trip parse & plan
    const reparsed = parseSetlistExport(JSON.stringify(exported))
    const plan = planSetlistImport(reparsed, [piece], [])
    expect(plan.directorMarkCount).toBe(2)
    expect(plan.transposedItemCount).toBe(1)

    // Merge into recipient who already has personal notes & an old director mark
    const recipientExisting: ScoreAnnotation[] = [
      { id: 'rec-p1', measure: 1, noteId: 'P2-V1:0', type: 'pencil_note', label: 'mein Atem' },
      { id: 'old-d1', measure: 1, type: 'pencil_note', layer: 'director', label: 'alter Hinweis' },
    ]
    const merged = mergeDirectorAnnotations(recipientExisting, reparsed.pieces[0]!.directorMarks!)
    expect(merged.some(m => m.id === 'rec-p1' && m.label === 'mein Atem')).toBe(true)
    expect(merged.some(m => m.id === 'old-d1')).toBe(false)
    expect(merged.filter(m => m.layer === 'director')).toHaveLength(2)
  })

  it('wendet Mappen-Transposition in Reader, Ambitus-Check und Akkord-Anspiel an, ohne das Original zu ändern', async () => {
    conductorFlag = true
    const playSpy = vi.spyOn(PitchPipeAudio.prototype, 'playChord').mockResolvedValue(1500)
    const user = userEvent.setup()

    render(
      <Reader
        piece={{ id: 'sheet:1', title: 'Abendlied', xml: satbXml, builtIn: false }}
        setlist={{
          setlistId: 'setlist:1',
          setlistName: 'Konzert',
          index: 0,
          total: 2,
          verses: null,
          transposeSemitones: 2,
          onNavigate: () => {},
        }}
        back={() => {}}
      />,
    )

    expect(await screen.findByText(/\+2 Halbtöne \(Mappe\)/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(screen.getByRole('button', { name: 'Stimmumfang prüfen' }))
    // Bass G2–C3 (+2) -> A2–D3; Sopran C5–G5 (+2) -> D5–A5
    expect(screen.getByText('A2 – D3')).toBeTruthy()
    expect(screen.getByText('D5 – A5')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Zurück' }))
    await user.click(screen.getByRole('button', { name: 'Anfangsakkord & Tempo' }))
    await user.click(screen.getByRole('button', { name: 'Akkord' }))
    // Original start G2(43), C5(72) -> transposed +2 => A2(45), D5(74)
    expect(playSpy).toHaveBeenCalledWith([45, 74], 'simultaneous', 'piano')
  })

  it('schützt Opt-in (Aus = 0 Bearbeitungs-/Export-Elemente) und zeigt passive Chorleitungs-Hinweise nur bei Bedarf', async () => {
    const user = userEvent.setup()
    const setlist: Setlist = {
      id: 'setlist:opt',
      name: 'Konzert',
      updatedAt: '2026-12-20T10:00:00.000Z',
      items: [{ pieceId: 'sheet:1', transposeSemitones: 2 }],
    }
    const piece = { id: 'sheet:1', title: 'Abendlied', xml: satbXml, builtIn: false }

    // 1) SetlistsView with conductorTools = false: no transpose buttons, no ZIP button, but passive +2 HT pill
    const v1 = render(
      <SetlistsView
        setlists={[setlist]}
        allPieces={[piece]}
        activeSetlistId={setlist.id}
        onSelectSetlist={() => {}}
        onChangeSetlists={() => {}}
        onPiecesImported={() => {}}
        onOpenFromSetlist={() => {}}
      />,
    )
    expect(screen.queryByText('Übe-Dateien als Paket (ZIP)')).toBeNull()
    expect(screen.queryByText('Mappen-Transposition')).toBeNull()
    expect(screen.getByText('+2 HT')).toBeTruthy()
    v1.unmount()

    // 2) NoteMarkPopover with conductorTools = false: no layer switch
    const v2 = render(
      <NoteMarkPopover
        target={{ measure: 1, staff: 0, entry: 0, trackId: 'P1-V1' }}
        marks={[]}
        onChangeMarks={async () => {}}
        onClose={() => {}}
      />,
    )
    expect(screen.queryByRole('group', { name: 'Notizen-Ebene' })).toBeNull()
    v2.unmount()

    // 3) MusicStand with conductorTools = false & hasDirectorMarks = true: shows passive Chorleitungs-Hinweise toggle + map transpose header
    render(
      <MusicStand
        title="Abendlied"
        xml={satbXml}
        sourceXml={satbXml}
        tracks={['P1-V1', 'P2-V1']}
        marks={[{ id: 'd1', measure: 1, type: 'pencil_note', layer: 'director', label: 'leise' }]}
        hasDirectorMarks
        mapTranspose={2}
        close={() => {}}
      />,
    )
    await waitFor(() => expect(screen.getByText('+2 HT · Mappe')).toBeTruthy())
    const surface = document.querySelector<HTMLElement>('.stand-surface')!
    surface.setPointerCapture = vi.fn()
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 768, height: 1024, right: 768, bottom: 1024, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })
    fireEvent.pointerUp(surface, { isPrimary: true, button: 0, pointerId: 1, clientX: 384, clientY: 500 })
    await user.click(screen.getByRole('button', { name: /Ansicht/ }))
    expect(screen.getByRole('switch', { name: 'Chorleitungs-Hinweise' })).toBeTruthy()
    expect(screen.queryByText('Chorleitung')).toBeNull()
  })

  it('erzeugt ZIP-Stapel-Archiv, meldet Einzelfehler als übersprungen und respektiert Abbrechen', async () => {
    const plan = planBatchExport(
      [{ id: 'sheet:1', title: 'Abendlied', xml: satbXml, transposeSemitones: 2 }],
      { includeWav: false, includeMusicXml: true, wavQuality: 'compact', selectedVoices: ['soprano', 'bass'], applyTranspose: true, bpm: 80 },
    )
    expect(plan.jobs).toHaveLength(2)

    // 1) One job succeeds, one throws -> ZIP still contains the good file & reports the skipped one honestly
    const res = await runBatchZipExport('Konzertprobe', plan.jobs, {
      signal: { cancelled: false },
      renderJob: async job => {
        if (job.voiceLabel === 'Bass') throw new Error('Testfehler Bass')
        return encodeUtf8('<xml>Sopran</xml>')
      },
    })
    expect(res.cancelled).toBe(false)
    expect(res.producedCount).toBe(1)
    expect(res.skipped).toHaveLength(1)
    expect(res.skipped[0]!.reason).toBe('Testfehler Bass')
    expect(res.file?.name).toBe('Konzertprobe.zip')

    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(res.file!)
    })
    const unpacked = unzipSync(new Uint8Array(buf))
    expect(Object.keys(unpacked)).toEqual(['Abendlied_Sopran_plus2HT.musicxml'])
    expect(strFromU8(unpacked['Abendlied_Sopran_plus2HT.musicxml']!)).toBe('<xml>Sopran</xml>')

    // 2) Cancellation stops cleanly
    const signal = { cancelled: false }
    const cancelledRes = await runBatchZipExport('Konzertprobe', plan.jobs, {
      signal,
      renderJob: async () => {
        signal.cancelled = true
        return encodeUtf8('<xml/>')
      },
    })
    expect(cancelledRes.cancelled).toBe(true)
    expect(cancelledRes.file).toBeUndefined()
  })
})
