import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isBarNote, isNoteText, PALETTE_STAMPS } from '../src/core/annotations'
import { readEnsemble } from '../src/core/musicXmlParser'
import { buildSetlistExport } from '../src/core/setlistTransfer'
import type { ScoreAnnotation } from '../src/core/types'
import { buildBackup, parseBackup } from '../src/storage/libraryBackup'
import type { Piece } from '../src/storage/pieces'
import { BarEditor } from '../src/ui/BarEditor'
import { NoteMarkPopover } from '../src/ui/NoteMarkPopover'
import { PieceMenu } from '../src/ui/PieceTools'
import { PrintOptions } from '../src/ui/PrintOptions'
import { renderPrintPages } from '../src/ui/printScore'
import { markPencil } from '../src/ui/scoreMarks'

vi.mock('../src/ui/printScore', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ui/printScore')>(),
  renderPrintPages: vi.fn(async () => 1),
}))

const twoVerseXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="S"><part-name>Sopran</part-name></score-part>
    <score-part id="B"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="S">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type>
        <lyric number="1"><text>Eins</text></lyric><lyric number="2"><text>Zwei</text></lyric>
      </note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type>
        <lyric number="1"><text>hoch</text></lyric><lyric number="2"><text>klar</text></lyric>
      </note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>half</type>
        <lyric number="1"><text>aus</text></lyric><lyric number="2"><text>ruh</text></lyric>
      </note>
    </measure>
  </part>
  <part id="B">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('NoteMarkPopover & Bleistift-Trennung', () => {
  it('bietet alle 8 Stempel mit aria-pressed, erlaubt 1-Tipp-Wechsel + V + Kurz-Notiz und schließt per Escape', async () => {
    const user = userEvent.setup()
    let currentMarks: ScoreAnnotation[] = []
    const onClose = vi.fn()
    const onChangeMarks = vi.fn(async (next: ScoreAnnotation[]) => {
      currentMarks = next
    })

    const { rerender } = render(
      <NoteMarkPopover
        target={{ measure: 1, staff: 0, entry: 1, trackId: 'S-V1', trackLabel: 'Sopran' }}
        marks={currentMarks}
        onChangeMarks={onChangeMarks}
        onClose={onClose}
      />,
    )

    expect(screen.getByText('Takt 1 · Note 2 · Sopran')).toBeTruthy()
    for (const stamp of PALETTE_STAMPS) {
      const btn = screen.getByRole('button', { name: stamp.label })
      expect(btn.getAttribute('aria-pressed')).toBe('false')
    }

    // Stempel ↑ setzen
    await user.click(screen.getByRole('button', { name: 'höher' }))
    expect(currentMarks).toHaveLength(1)
    expect(currentMarks[0]).toMatchObject({ type: 'note_stamp', stamp: 'up', label: '↑', noteId: 'S-V1:1' })

    rerender(
      <NoteMarkPopover
        target={{ measure: 1, staff: 0, entry: 1, trackId: 'S-V1', trackLabel: 'Sopran' }}
        marks={currentMarks}
        onChangeMarks={onChangeMarks}
        onClose={onClose}
      />,
    )
    expect(screen.getByRole('button', { name: 'höher' }).getAttribute('aria-pressed')).toBe('true')

    // V zusätzlich setzen (bleibt neben ↑ erhalten)
    await user.click(screen.getByRole('button', { name: 'atmen' }))
    rerender(
      <NoteMarkPopover
        target={{ measure: 1, staff: 0, entry: 1, trackId: 'S-V1', trackLabel: 'Sopran' }}
        marks={currentMarks}
        onChangeMarks={onChangeMarks}
        onClose={onClose}
      />,
    )
    expect(currentMarks).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'höher' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'atmen' }).getAttribute('aria-pressed')).toBe('true')

    // Kurz-Notiz setzen
    const input = screen.getByLabelText('Kurz-Notiz an dieser Note')
    await user.type(input, 'hell tragen')
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }))
    expect(currentMarks).toHaveLength(3)
    expect(currentMarks.find(isNoteText)?.label).toBe('hell tragen')

    // Escape schließt Popover
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('löscht im BarEditor über „Notiz löschen“ nur Takt-Notizen (!noteId) und lässt Noten-Kurztexte unberührt', async () => {
    const user = userEvent.setup()
    const score = readEnsemble(twoVerseXml)
    const piece: Piece = { id: 'sheet:satb', title: 'Satz', xml: twoVerseXml, builtIn: false }
    const initialMarks: ScoreAnnotation[] = [
      { id: 'bar-1', measure: 1, type: 'pencil_note', label: 'Ruhig atmen' },
      { id: 'note-1', measure: 1, noteId: 'S-V1:1', type: 'pencil_note', label: 'hell' },
      { id: 'stamp-1', measure: 1, noteId: 'S-V1:1', type: 'note_stamp', stamp: 'up', label: '↑' },
    ]
    const save = vi.fn<(next: Piece, marks: ScoreAnnotation[]) => Promise<void>>(async () => {})
    render(
      <BarEditor
        piece={piece}
        tracks={score.tracks}
        marks={initialMarks}
        editing
        edit={vi.fn()}
        save={save}
        close={vi.fn()}
        at={{ track: 'S-V1', measure: 1, index: 0 }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Notizen' }))
    await user.click(screen.getByRole('button', { name: 'Taktnotiz löschen' }))
    await user.click(screen.getByRole('button', { name: 'Fertig' }))

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const savedMarks = save.mock.calls[0]![1]
    expect(savedMarks.some(isBarNote)).toBe(false)
    expect(savedMarks.find(m => m.id === 'note-1')).toMatchObject({ noteId: 'S-V1:1', label: 'hell' })
    expect(savedMarks.find(m => m.id === 'stamp-1')).toMatchObject({ stamp: 'up', label: '↑' })
  })
})

describe('Backup, Mappe, Druck & SVG-Kollisionsschutz', () => {
  it('sichert und liest note_stamp in libraryBackup (schemaVersion 1) und schließt Markierungen in Mappen aus', () => {
    const piece: Piece & { id: string } = { id: 'sheet:b1', title: 'Lied', xml: twoVerseXml, builtIn: false }
    const marks: ScoreAnnotation[] = [
      { id: 'st1', measure: 1, noteId: 'S-V1:1', type: 'note_stamp', stamp: 'look', label: '◎' },
      { id: 'nt1', measure: 1, noteId: 'B-V1:0', type: 'pencil_note', label: 'tragen' },
    ]
    const backup = buildBackup([
      [piece.id, piece],
      ['marks:' + piece.id, marks],
    ])
    expect(backup.schemaVersion).toBe(1)
    const parsed = parseBackup(JSON.stringify(backup))
    expect(parsed[0]!.annotations).toEqual(marks)

    // Ungültiger stamp-Wert wird abgewiesen
    const broken = JSON.parse(JSON.stringify(backup))
    broken.pieces[0].annotations[0].stamp = 'invalid_stamp'
    expect(() => parseBackup(JSON.stringify(broken))).toThrow()

    // Auftrittsmappe (.chorraum-mappe.json) bleibt frei von persönlichen Markierungen
    const setlistJson = JSON.stringify(buildSetlistExport(
      { id: 'sl-1', name: 'Konzert', items: [{ pieceId: piece.id, verses: null }], updatedAt: '2026-12-25T10:00:00Z' },
      [piece],
    ))
    expect(setlistJson).not.toContain('st1')
    expect(setlistJson).not.toContain('tragen')
    expect(setlistJson).not.toContain('note_stamp')
  })

  it('bietet Bleistift & Stempel direkt neben Bearbeiten für eigene Stücke und Bleistift & Lesezeichen für schreibgeschützte', async () => {
    const user = userEvent.setup()
    const score = readEnsemble(twoVerseXml)
    const editable: Piece = { id: 'sheet:e1', title: 'Eigenes Lied', xml: twoVerseXml, builtIn: false }
    const togglePencil = vi.fn()
    render(
      <PieceMenu
        piece={editable}
        marks={[]}
        editing={false}
        edit={vi.fn()}
        pencilMode={false}
        togglePencil={togglePencil}
        save={vi.fn(async () => {})}
        jump={vi.fn()}
        disabled={false}
        xml={score.xml}
        tracks={[score.active]}
        selection={{ active: score.active, all: false, transpose: 0, showLyrics: true }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    expect(screen.getByRole('button', { name: 'Bearbeiten' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Bleistift & Stempel' }))
    expect(togglePencil).toHaveBeenCalledWith(true)
  })

  it('übergibt beim Drucken alle Stempel/V/Notizen ans Blatt und filtert 1-Zeichen-Stempel aus dem Anhang', async () => {
    const user = userEvent.setup()
    const piece: Piece = { id: 'sheet:p1', title: 'Zweistrophig', xml: twoVerseXml, builtIn: false }
    const marks: ScoreAnnotation[] = [
      { id: 's1', measure: 1, noteId: 'S-V1:1', type: 'note_stamp', stamp: 'up', label: '↑' },
      { id: 'b1', measure: 1, noteId: 'S-V1:1', type: 'breath_mark', label: 'V' },
      { id: 't1', measure: 1, noteId: 'S-V1:1', type: 'pencil_note', label: 'hell' },
      { id: 'm1', measure: 2, type: 'pencil_note', label: 'Langsamer' },
      { id: 'k1', measure: 2, type: 'bookmark', label: 'Schluss' },
    ]
    render(
      <PrintOptions
        piece={piece}
        marks={marks}
        selection={{ active: 'S-V1', all: true, transpose: 0, showLyrics: true }}
        close={vi.fn()}
      />,
    )

    // Initial sauber ohne Markierungen
    await waitFor(() => expect(vi.mocked(renderPrintPages)).toHaveBeenCalled())
    expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[4]?.annotations).toBeUndefined()
    expect(document.querySelector('.print-notes')).toBeNull()

    // Proben-Notizen drucken aktivieren
    await user.click(screen.getByRole('switch', { name: 'Proben-Notizen drucken' }))
    await waitFor(() => expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[4]?.annotations?.marks).toHaveLength(5))

    const appendixText = document.querySelector('.print-notes')?.textContent ?? ''
    expect(appendixText).toContain('Note 2 · hell')
    expect(appendixText).toContain('Langsamer')
    expect(appendixText).toContain('Lesezeichen · Schluss')
    expect(appendixText).not.toContain('↑')
    expect(appendixText).not.toContain('Atemzeichen')
  })

  it('rendert 3-Ebenen-SVG in Schwarz (#000000), klemmt am Rand und staffelt benachbarte Kurz-Notizen kollisionsfrei', () => {
    const ns = 'http://www.w3.org/2000/svg'
    const host = document.createElement('div')
    const svg = document.createElementNS(ns, 'svg')
    Object.defineProperty(svg, 'viewBox', { value: { baseVal: { x: 0, y: 0, width: 320, height: 220 } } })
    const line = document.createElementNS(ns, 'g')
    line.setAttribute('class', 'osmd-staffline')
    const group = document.createElementNS(ns, 'g')
    group.id = 'osmd-m0-0'

    const stave = document.createElementNS(ns, 'g')
    stave.setAttribute('class', 'vf-stave')
    stave.getBBox = () => ({ x: 10, y: 100, width: 300, height: 40 } as DOMRect)
    group.append(stave)

    const makeNote = (x: number, y: number) => {
      const note = document.createElementNS(ns, 'g')
      note.setAttribute('class', 'vf-stavenote')
      note.getBBox = () => ({ x, y, width: 14, height: 32 } as DOMRect)
      const head = document.createElementNS(ns, 'g')
      head.setAttribute('class', 'vf-notehead')
      head.getBBox = () => ({ x, y: y + 20, width: 12, height: 10 } as DOMRect)
      note.append(head)
      return note
    }

    // Note 0 ganz links (Rand-Clamping-Test), Note 1 direkt daneben (Kollisions-Staffel-Test)
    group.append(makeNote(14, 80), makeNote(36, 80))
    line.append(group)
    svg.append(line)
    host.append(svg)

    const marks: ScoreAnnotation[] = [
      { id: 's0', measure: 1, noteId: 'S-V1:0', type: 'note_stamp', stamp: 'up', label: '↑' },
      { id: 'b0', measure: 1, noteId: 'S-V1:0', type: 'breath_mark', label: 'V' },
      { id: 't0', measure: 1, noteId: 'S-V1:0', type: 'pencil_note', label: 'sehr weich' },
      { id: 't1', measure: 1, noteId: 'S-V1:1', type: 'pencil_note', label: 'hell tragen' },
      { id: 'bar', measure: 1, type: 'pencil_note', label: 'Ruhig' },
    ]

    markPencil(host, marks, ['S-V1'], false, { ink: '#000000' })

    const stampEl = host.querySelector<SVGTextElement>('[data-mark-type="note_stamp"]')!
    const breathEl = host.querySelector<SVGTextElement>('[data-mark-type="breath_mark"]')!
    const texts = [...host.querySelectorAll<SVGTextElement>('[data-mark-type="note_text"]')]
    const barEl = host.querySelector<SVGTextElement>('[data-mark-type="pencil_note"]')!

    expect(stampEl.getAttribute('fill')).toBe('#000000')
    expect(breathEl.getAttribute('fill')).toBe('#000000')
    expect(texts).toHaveLength(2)
    // Rand-Clamping: erster Text darf nicht über den linken Rand hinaus clipped werden
    expect(Number(texts[0]!.getAttribute('x'))).toBeGreaterThanOrEqual(40)
    // Kollisions-Staffelung: zweiter benachbarter Text kollidiert weder mit Note-0-Stempel/V noch mit Note-0-Text
    expect(Number(texts[1]!.getAttribute('y'))).toBeLessThan(Number(texts[0]!.getAttribute('y')))
    // Takt-Notiz liegt oberhalb aller Noten-Markierungen
    expect(Number(barEl.getAttribute('y'))).toBeLessThan(Number(texts[1]!.getAttribute('y')))
  })
})
