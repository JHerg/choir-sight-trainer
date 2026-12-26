import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSheet, insertNote } from '../src/core/editor'
import { changeExpression } from '../src/core/expression'
import { editLyric } from '../src/core/lyricEditor'
import { readEnsemble } from '../src/core/musicXmlParser'
import type { ScoreAnnotation } from '../src/core/types'
import type { Piece } from '../src/storage/pieces'
import { printDefaults, printStore, standDefaults, standStore } from '../src/storage/preferences'
import { BarEditor } from '../src/ui/BarEditor'
import { MusicStand } from '../src/ui/MusicStand'
import { PrintOptions } from '../src/ui/PrintOptions'
import { renderPrintPages } from '../src/ui/printScore'
import { layoutPages } from '../src/ui/scorePages'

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
vi.mock('../src/ui/printScore', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ui/printScore')>(),
  renderPrintPages: vi.fn(async () => 1),
}))
vi.mock('../src/ui/scorePages', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ui/scorePages')>(),
  layoutPages: vi.fn(async () => [{ svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 }]),
}))

function makeSingleVerseVoltaXml() {
  let xml = createSheet('Einstrophige Volta', 'treble_8vb', 0, '4/4', 4)
  xml = insertNote(xml, { track: 'P1-V1', measure: 1, index: 0 }, { step: 'E', octave: 3, alter: 0 }, 4)
  xml = editLyric(xml, { track: 'P1-V1', measure: 1, index: 0 }, '1', 'Auf')
  xml = insertNote(xml, { track: 'P1-V1', measure: 2, index: 0 }, { step: 'G', octave: 3, alter: 0 }, 4)
  xml = insertNote(xml, { track: 'P1-V1', measure: 3, index: 0 }, { step: 'F', octave: 3, alter: 0 }, 4)
  xml = insertNote(xml, { track: 'P1-V1', measure: 4, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)
  xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 0 }, 'ending1')
  xml = changeExpression(xml, { track: 'P1-V1', measure: 3, index: 0 }, 'backward')
  xml = changeExpression(xml, { track: 'P1-V1', measure: 4, index: 0 }, 'ending2')
  return xml
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe() {
      const entry = { contentRect: { width: 768, height: 1024 } } as ResizeObserverEntry
      this.cb([entry], this as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Volta UI (ExpressionPanel, FocusBar, MusicStand & PrintOptions)', () => {
  it('setzt 1. und 2. Haus im ExpressionPanel, zeigt Klammer im FocusBar und warnt bei fehlendem :|', async () => {
    const user = userEvent.setup()
    let xml = createSheet('Volta-UI', 'bass', 0, '4/4', 4)
    for (let m = 1; m <= 4; m++) {
      xml = insertNote(xml, { track: 'P1-V1', measure: m, index: 0 }, { step: 'C', octave: 3, alter: 0 }, 4)
    }
    const piece: Piece = { id: 'sheet:v1', title: 'Volta-UI', xml, builtIn: false }
    render(
      <BarEditor
        piece={piece}
        tracks={[{ id: 'P1-V1', label: 'Bass' }]}
        marks={[]}
        editing
        edit={vi.fn()}
        save={vi.fn(async () => {})}
        close={vi.fn()}
        at={{ track: 'P1-V1', measure: 3, index: 0 }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Vortrag' }))
    const btn1 = screen.getByRole('button', { name: '1. Haus' })
    const btn2 = screen.getByRole('button', { name: '2. Haus' })
    expect(btn1.getAttribute('aria-pressed')).toBe('false')

    // 1. Haus setzen -> Klammer im FocusBar sichtbar + Hinweis auf fehlendes :|
    await user.click(btn1)
    expect(btn1.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-sign="ending1"]')).toBeTruthy()
    expect(screen.getByText(/noch „Ende :\|“ setzen/)).toBeTruthy()

    // :| setzen -> Hinweis wechselt auf Mehrtakt-Tipp
    await user.click(screen.getByRole('button', { name: 'Wiederholung Ende' }))
    expect(screen.queryByText(/noch „Ende :\|“ setzen/)).toBeNull()

    // 2. Haus schließt 1. Haus aus
    await user.click(btn2)
    expect(btn1.getAttribute('aria-pressed')).toBe('false')
    expect(btn2.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-sign="ending2"]')).toBeTruthy()
  })

  it('bietet im MusicStand bei einstrophiger Volta (auch bei showLyrics=false) „1./2.“ ohne Strophen-Pillen an', async () => {
    const user = userEvent.setup()
    vi.spyOn(standStore, 'read').mockResolvedValue({ ...standDefaults, unrollVerses: false })
    vi.spyOn(standStore, 'save').mockResolvedValue()
    const xml = makeSingleVerseVoltaXml()
    const score = readEnsemble(xml, { showLyrics: false })

    render(
      <MusicStand
        xml={score.xml}
        sourceXml={xml}
        standOptions={{ active: score.active, all: false, showLyrics: false }}
        tracks={[score.active]}
        marks={[]}
        availableVerses={[1]}
        verses={null}
        showLyrics={false}
        onChangeVerses={vi.fn()}
        close={vi.fn()}
      />,
    )

    // HUD per Tab öffnen
    await user.keyboard('{Tab}')
    const btn = await screen.findByRole('button', { name: /Wiederholung 1\.\/2\. Haus/ })
    expect(btn.textContent).toContain('1./2.')

    await user.click(btn)
    // Keine Strophen-Pillen (Alle/1/2), sondern direkt „Wiederholung ausrollen“
    expect(screen.queryByRole('button', { name: 'Alle' })).toBeNull()
    const sw = screen.getByRole('switch', { name: 'Wiederholung ausrollen' })
    expect(sw.getAttribute('aria-checked')).toBe('false')

    await user.click(sw)
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('true'))
    expect(btn.textContent).toContain('· ↓')
    expect(vi.mocked(layoutPages).mock.calls.at(-1)?.[1]).toContain('1. Durchlauf')
    expect(vi.mocked(layoutPages).mock.calls.at(-1)?.[1]).not.toContain('<ending')
  })

  it('zeigt in PrintOptions bei einstrophiger Volta & Liedtexte aus „Wiederholung ausrollen“ und druckt exakte Anhang-Taktnummern', async () => {
    const user = userEvent.setup()
    vi.spyOn(printStore, 'read').mockResolvedValue({ ...printDefaults, unrollVerses: false })
    vi.spyOn(printStore, 'save').mockResolvedValue()
    const xml = makeSingleVerseVoltaXml()
    const piece: Piece = { id: 'sheet:pv', title: 'Volta-Druck', xml, builtIn: false }
    const marks: ScoreAnnotation[] = [
      { id: 'b1', measure: 1, type: 'pencil_note', label: 'Anfang' },
      { id: 'e1', measure: 3, type: 'pencil_note', label: 'Nur Haus 1' },
      { id: 'e2', measure: 4, type: 'pencil_note', label: 'Nur Haus 2' },
    ]

    render(
      <PrintOptions
        piece={piece}
        marks={marks}
        selection={{ active: 'P1-V1', all: false, transpose: 0, showLyrics: false }}
        close={vi.fn()}
      />,
    )

    // Auch bei ausgeschalteten Liedtexten ist „Wiederholung ausrollen“ direkt erreichbar
    const unrollSwitch = await screen.findByRole('switch', { name: 'Wiederholung ausrollen' })
    await user.click(unrollSwitch)
    await user.click(screen.getByRole('switch', { name: 'Proben-Notizen drucken' }))

    await waitFor(() => {
      const lastXml = vi.mocked(renderPrintPages).mock.calls.at(-1)?.[1] ?? ''
      expect(lastXml).toContain('1. Durchlauf')
      expect(lastXml).not.toContain('<ending')
    })

    // measureMap = [1, 2, 3, 1, 2, 4] -> Anfang = Takt 1, 4; Nur Haus 1 = Takt 3; Nur Haus 2 = Takt 6!
    const appendix = document.querySelector('.print-notes')?.textContent ?? ''
    expect(appendix).toContain('Takt 1, 4 · Anfang')
    expect(appendix).toContain('Takt 3 · Nur Haus 1')
    expect(appendix).toContain('Takt 6 · Nur Haus 2')
  })
})
