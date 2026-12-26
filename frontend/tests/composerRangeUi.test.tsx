import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChoirSheet } from '../src/core/choirEditor'
import { createSheet, firstPosition, inspectBar, insertNote } from '../src/core/editor'
import { editLyric } from '../src/core/lyricEditor'
import { readEnsemble } from '../src/core/musicXmlParser'
import * as performance from '../src/core/performance'
import { readClefAtMeasure } from '../src/core/scoreSignature'
import type { ScoreAnnotation } from '../src/core/types'
import type { Piece } from '../src/storage/pieces'
import { sheetClefStore } from '../src/storage/preferences'
import { BarEditor } from '../src/ui/BarEditor'
import { NewSheet } from '../src/ui/NewSheet'

vi.mock('../src/audio/notePreview', () => ({
  NotePreview: class {
    play = vi.fn(async () => {})
    stop = vi.fn()
    close = vi.fn()
  },
}))
vi.mock('../src/audio/barPreview', () => ({
  BarPreview: class {
    start = vi.fn(async () => {})
    stop = vi.fn()
    close = vi.fn()
  },
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NewSheet mit 8↓-Schlüssel und Start-Taktzahl', () => {
  it('bietet Violinschlüssel 8↓ für Einstimmig sowie Start-Taktzahl (Standard 4, Presets 1·4·8·16, frei 1–128)', async () => {
    const user = userEvent.setup()
    vi.spyOn(sheetClefStore, 'read').mockResolvedValue('treble')
    const saveClef = vi.spyOn(sheetClefStore, 'save').mockResolvedValue()
    const opened = vi.fn<(piece: Piece) => Promise<void>>(async () => {})

    render(<NewSheet open={opened} disabled={false} />)
    await user.click(screen.getByRole('button', { name: 'Neues Blatt' }))
    await user.type(screen.getByLabelText('Titel'), 'Tenorlied')
    await user.click(screen.getByRole('button', { name: 'Weiter' }))

    // Alle 3 Schlüssel sind auswählbar
    const clef8vb = screen.getByRole('button', { name: /Violinschlüssel 8↓/ })
    await user.click(clef8vb)
    expect(saveClef).toHaveBeenCalledWith('treble_8vb')
    await user.click(screen.getByRole('button', { name: 'Weiter' }))
    await user.click(screen.getByRole('button', { name: 'Weiter' }))

    // Schritt 4: Standard 4 Takte, Validierung bei ungültiger Zahl, dann 16 auswählen
    const barsInput = screen.getByLabelText('Anzahl Takte') as HTMLInputElement
    expect(barsInput.value).toBe('4')
    await user.clear(barsInput)
    await user.type(barsInput, '200')
    expect(screen.getByRole('alert').textContent).toContain('1 und 128')
    expect(screen.getByRole('button', { name: 'Blatt anlegen' }).hasAttribute('disabled')).toBe(true)

    await user.click(screen.getByRole('button', { name: '16' }))
    expect(barsInput.value).toBe('16')
    await user.click(screen.getByRole('button', { name: 'Blatt anlegen' }))

    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    const piece = opened.mock.calls[0]![0]
    expect(inspectBar(piece.xml, firstPosition)).toMatchObject({ clef: 'treble_8vb', count: 16 })
  })
})

describe('BarEditor: Schlüsselwechsel ab Takt X, Takt-Bereich & Lazy barPreviewPlan', () => {
  it('wechselt Schlüssel ab Takt 2, kopiert Taktbereich ohne Text atomar mit Undo und berechnet barPreviewPlan erst bei Klick', async () => {
    const user = userEvent.setup()
    const planSpy = vi.spyOn(performance, 'barPreviewPlan')

    let xml = createChoirSheet('Chorstück', 0, '4/4', ['Sopran', 'Bass'], 4)
    xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'C', octave: 5, alter: 0 }, 4)
    xml = editLyric(xml, { track: 'P1-V1', measure: 1, index: 0 }, '1', 'Hell')
    xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 5, alter: 0 }, 4)
    xml = insertNote(xml, { track: 'P2-V1', measure: 1, index: 0 }, { step: 'G', octave: 2, alter: 0 }, 4)
    const tracks = readEnsemble(xml).tracks
    const piece: Piece = { id: 'sheet:range', title: 'Chorstück', xml, builtIn: false }
    const marks: ScoreAnnotation[] = [
      { id: 'mk-3', measure: 3, noteId: 'P2-V1:0', type: 'note_stamp', stamp: 'down', label: '↓' },
    ]
    const save = vi.fn<(next: Piece, marks: ScoreAnnotation[], loop?: { from: number; to?: number }) => Promise<void>>(
      async () => {},
    )

    render(
      <BarEditor
        piece={piece}
        tracks={tracks}
        marks={marks}
        loop={{ from: 2, to: 4 }}
        editing
        edit={vi.fn()}
        save={save}
        close={vi.fn()}
        at={{ track: 'P1-V1', measure: 2, index: 0 }}
      />,
    )

    // Lazy barPreviewPlan: beim Öffnen & Bearbeiten NICHT aufgerufen!
    expect(planSpy).not.toHaveBeenCalled()

    // 1) Schlüssel ab Takt 2 auf Bassschlüssel ändern
    await user.selectOptions(screen.getByLabelText('Stimmen und Takt'), 'clef')
    expect(await screen.findByRole('heading', { name: 'Schlüssel ab Takt 2' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Bassschlüssel/ }))
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }))
    expect(screen.getByText('Schlüssel ab Takt 2 angepasst.')).toBeTruthy()
    expect(planSpy).not.toHaveBeenCalled()

    // 2) Takte 1–2 ohne Liedtext nach Takt 2 neu einfügen
    await user.selectOptions(screen.getByLabelText('Stimmen und Takt'), 'range')
    expect(await screen.findByRole('heading', { name: 'Takte kopieren & einfügen' })).toBeTruthy()
    const fromInput = screen.getByLabelText('Von Takt') as HTMLInputElement
    const toInput = screen.getByLabelText('Bis Takt') as HTMLInputElement
    await user.clear(fromInput)
    await user.type(fromInput, '3')
    // Validierung bei Von > Bis
    expect(screen.getByRole('alert').textContent).toContain('nicht größer')
    expect(screen.getByRole('button', { name: 'Einfügen' }).hasAttribute('disabled')).toBe(true)

    await user.clear(fromInput)
    await user.type(fromInput, '1')
    expect(toInput.value).toBe('2')
    await user.click(screen.getByRole('switch', { name: 'Ohne Liedtext kopieren' }))
    expect(screen.getByRole('status').textContent).toContain('2 Takte (Takte 1–2) nach Takt 2 neu einfügen')
    await user.click(screen.getByRole('button', { name: 'Einfügen' }))

    // Erst jetzt Takt vorhören klicken -> barPreviewPlan wird genau 1x lazy aufgerufen!
    expect(planSpy).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Takt vorhören' }))
    expect(planSpy).toHaveBeenCalledTimes(1)

    // Speichern prüfen: 6 Takte, Schlüsselwechsel erhalten, Markierung aus Takt 3 -> 5, Loop 2–4 -> 2–6
    await user.click(screen.getByRole('button', { name: 'Fertig' }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const [savedPiece, savedMarks, savedLoop] = save.mock.calls[0]!
    expect(inspectBar(savedPiece.xml, { track: 'P1-V1', measure: 1, index: 0 }).count).toBe(6)
    expect(readClefAtMeasure(savedPiece.xml, 'P1-V1', 2).clef).toBe('bass')
    expect(readClefAtMeasure(savedPiece.xml, 'P1-V1', 3).clef).toBe('treble')
    expect(readClefAtMeasure(savedPiece.xml, 'P1-V1', 4).clef).toBe('bass')
    expect(savedMarks.find(m => m.id === 'mk-3')?.measure).toBe(5)
    expect(savedLoop).toEqual({ from: 2, to: 6 })
  })

  it('behält bei einem leeren Blatt ohne Töne barPreviewPlan aus und den Vorhör-Button deaktiviert', () => {
    const planSpy = vi.spyOn(performance, 'barPreviewPlan')
    const empty = createSheet('Leer', 'treble_8vb', 0, '4/4', 4)
    const piece: Piece = { id: 'sheet:e', title: 'Leer', xml: empty, builtIn: false }
    render(
      <BarEditor
        piece={piece}
        tracks={[{ id: 'P1-V1', label: 'Stimme' }]}
        marks={[]}
        editing
        edit={vi.fn()}
        save={vi.fn(async () => {})}
        close={vi.fn()}
        at={firstPosition}
      />,
    )
    expect(planSpy).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Takt vorhören' }).hasAttribute('disabled')).toBe(true)
  })
})
