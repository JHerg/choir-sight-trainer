import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readEnsemble } from '../src/core/musicXmlParser'
import { clampMeasureRange, planPerformance } from '../src/core/performance'
import { pieceSettings } from '../src/storage/preferences'
import { MusicStand } from '../src/ui/MusicStand'
import { PrintOptions } from '../src/ui/PrintOptions'
import { Reader } from '../src/ui/Reader'

const layoutPagesMock = vi.fn<(...args: unknown[]) => Promise<Array<{ svg: SVGSVGElement; first: number }>>>(
  async () => [{ svg: document.createElementNS('http://www.w3.org/2000/svg', 'svg'), first: 1 }],
)
const renderPrintPagesMock = vi.fn<(...args: unknown[]) => Promise<number>>(async () => 1)

vi.mock('idb-keyval', () => {
  const mem = new Map<string, unknown>()
  return {
    get: vi.fn(async (k: string) => mem.get(k)),
    set: vi.fn(async (k: string, v: unknown) => { mem.set(k, v) }),
    entries: vi.fn(async () => [...mem.entries()]),
  }
})
vi.mock('../src/ui/scorePages', () => ({
  layoutPages: (...args: unknown[]) => layoutPagesMock(...args),
  parseScoreDocument: (xml: string) => new DOMParser().parseFromString(xml, 'application/xml'),
}))
vi.mock('../src/ui/printScore', async () => {
  const actual = await vi.importActual<typeof import('../src/ui/printScore')>('../src/ui/printScore')
  return {
    ...actual,
    renderPrintPages: (...args: unknown[]) => renderPrintPagesMock(...args),
  }
})
vi.mock('../src/ui/ScoreView', () => ({
  ScoreView: ({ ready }: { ready: (v: boolean) => void }) => {
    queueMicrotask(() => ready(true))
    return <div className="score-paper" />
  },
}))

const lyric = (num: number, word: string) => `<lyric number="${num}"><syllabic>single</syllabic><text>${word}</text></lyric>`
const barXml = (num: number, step: string, octave: number, lyrics = '', repeat?: 'forward' | 'backward') =>
  `<measure number="${num}">` +
  (repeat === 'forward' ? '<barline location="left"><repeat direction="forward"/></barline>' : '') +
  (num === 1
    ? `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${octave <= 3 ? 'F' : 'G'}</sign><line>${octave <= 3 ? 4 : 2}</line></clef></attributes>`
    : '') +
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type>${lyrics}</note>` +
  (repeat === 'backward' ? '<barline location="right"><repeat direction="backward"/></barline>' : '') +
  `</measure>`

const repeatBassXml = `<score-partwise><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list><part id="P1">
  ${barXml(1, 'G', 2, lyric(1, 'A1') + lyric(2, 'B1'), 'forward')}
  ${barXml(2, 'A', 2, lyric(1, 'A2') + lyric(2, 'B2'))}
  ${barXml(3, 'B', 2, lyric(1, 'A3') + lyric(2, 'B3'), 'backward')}
  ${barXml(4, 'C', 3, lyric(1, 'Refrain'))}
</part></score-partwise>`

const oneVerseSopranoXml = `<score-partwise><part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list><part id="P1">
  ${barXml(1, 'C', 5, lyric(1, 'Solo1'))}
  ${barXml(2, 'G', 5, lyric(1, 'Solo2'))}
</part></score-partwise>`

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(private cb: ResizeObserverCallback) {}
    observe() {
      this.cb([{ contentRect: { width: 800, height: 1000 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    disconnect() {}
    unobserve() {}
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  layoutPagesMock.mockClear()
  renderPrintPagesMock.mockClear()
})

describe('Takt-Bereich, Wiederholungen & Persistenz', () => {
  it('begrenzt Takt-Bereiche sauber und spielt Teilbereiche linear (ignoreRepeats), das ganze Stück aber mit Repeats', () => {
    expect(clampMeasureRange(0, undefined, 4)).toEqual({ from: 1, to: 4, isPartial: false })
    expect(clampMeasureRange(3, 2, 4)).toEqual({ from: 3, to: 3, isPartial: true })
    expect(clampMeasureRange(2, 99, 4)).toEqual({ from: 2, to: 4, isPartial: true })

    const score = readEnsemble(repeatBassXml)
    // Ganzes Stück (1..4): Takt 1-3 zweimal + Takt 4 = 7 Takte
    const full = planPerformance(score, true, 1, 4)
    expect(full.bars.map(b => b.entries[0]?.id)).toHaveLength(7)

    // Eingeschränkter Teilbereich (2..3): linear, obwohl Takt 3 ein backward-Repeat hat -> genau 2 Takte
    const partial = planPerformance(score, true, 2, 3)
    expect(partial.bars).toHaveLength(2)
    expect(partial.notes.map(n => n.measure)).toEqual([2, 3])
  })

  it('speichert verses, from, to und loop in choir-piece-v1 und bereinigt gelöschte Strophen auf null', () => {
    const score = readEnsemble(repeatBassXml)
    const valid = pieceSettings({ from: 2, to: 3, loop: true, verses: [2] }, score, [1, 2])
    expect(valid).toMatchObject({ from: 2, to: 3, loop: true, verses: [2] })

    // Gelöschte Strophe 3 wird herausgefiltert und fällt auf null/undefined (Alle) zurück
    const stale = pieceSettings({ from: 1, loop: false, verses: [3] }, score, [1, 2])
    expect(stale.verses ?? null).toBeNull()

    // Alle Strophen ausgewählt -> normalisiert auf null/undefined
    const all = pieceSettings({ from: 1, verses: [1, 2] }, score, [1, 2])
    expect(all.verses ?? null).toBeNull()
  })
})

describe('UI: Strophen-Filter & Takt-Bereich in Reader, Notenständer und Drucken', () => {
  it('zeigt bei einem 1-Strophen-Stück (Sopran C5–G5) keinen Strophen-Filter an', async () => {
    const { unmount } = render(
      <PrintOptions
        piece={{ id: 'one', title: 'Einstrophig', xml: oneVerseSopranoXml, builtIn: false }}
        marks={[]}
        selection={{ active: 'P1-V1', all: false, transpose: 0, showLyrics: true }}
        close={vi.fn()}
      />,
    )
    await waitFor(() => expect(renderPrintPagesMock).toHaveBeenCalled())
    expect(screen.queryByRole('group', { name: 'Strophen' })).toBeNull()
    unmount()

    render(<MusicStand xml={oneVerseSopranoXml} tracks={['P1-V1']} marks={[]} availableVerses={[1]} close={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Strophen/i })).toBeNull()
  })

  it('filtert Strophen im Druck-Sheet (blendet sie bei Liedtexte aus aus) und im Notenständer-Popover (ohne Blättern)', async () => {
    const user = userEvent.setup()
    const onChangeVerses = vi.fn()
    const { unmount } = render(
      <PrintOptions
        piece={{ id: 'two', title: 'Zweistrophig', xml: repeatBassXml, builtIn: false }}
        marks={[]}
        selection={{ active: 'P1-V1', all: false, transpose: 0, showLyrics: true, verses: null }}
        availableVerses={[1, 2]}
        onChangeVerses={onChangeVerses}
        close={vi.fn()}
      />,
    )
    await waitFor(() => expect(renderPrintPagesMock).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Strophe 2' }))
    expect(onChangeVerses).toHaveBeenLastCalledWith([2])

    // Liedtexte drucken aus -> Strophen-Pillen ausgeblendet
    await user.click(screen.getByRole('switch', { name: 'Liedtexte drucken' }))
    expect(screen.queryByRole('group', { name: 'Strophen' })).toBeNull()
    unmount()

    // Notenständer: Popover öffnen, Escape schließt zuerst Popover (nicht den Notenständer!)
    const closeStand = vi.fn()
    const changeStandVerses = vi.fn()
    render(
      <MusicStand
        xml={repeatBassXml}
        tracks={['P1-V1']}
        marks={[]}
        availableVerses={[1, 2]}
        verses={null}
        onChangeVerses={changeStandVerses}
        close={closeStand}
      />,
    )
    await user.keyboard('{Tab}')
    const verseBtn = await screen.findByRole('button', { name: /Strophen: Alle/i })
    await user.click(verseBtn)
    expect(screen.getByRole('group', { name: 'Strophen filtern' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Strophe 2' }))
    expect(changeStandVerses).toHaveBeenLastCalledWith([2])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Strophen filtern' })).toBeNull()
    expect(closeStand).not.toHaveBeenCalled()
  })

  it('bietet Takt-Bereich, Loop und Strophen-Filter im Reader-Mixer inkl. 1-Tipp-Zurücksetzen', async () => {
    const user = userEvent.setup()
    render(
      <Reader
        piece={{ id: 'bass-2v', title: 'Basslied', xml: repeatBassXml, builtIn: false }}
        back={vi.fn()}
      />,
    )
    const mixerBtn = await screen.findByRole('button', { name: 'Stimmen-Mixer' })
    await user.click(mixerBtn)

    await user.selectOptions(screen.getByLabelText('Von Takt'), '2')
    await user.selectOptions(screen.getByLabelText('Bis Takt'), '3')
    await user.click(screen.getByRole('switch', { name: 'Abschnitt wiederholen' }))
    await user.click(screen.getByRole('button', { name: 'Strophe 2' }))
    await user.click(screen.getByRole('button', { name: 'Schließen' }))

    // Ruhige Glas-Pille zeigt Bereich + Loop und setzt beides mit 1 Tipp zurück
    const resetPill = await screen.findByRole('button', { name: 'Takt-Bereich und Wiederholung zurücksetzen' })
    expect(resetPill.textContent).toContain('Takte 2–3 · ↻')
    expect(screen.getByRole('status').textContent).toContain('Str. 2')

    await user.click(resetPill)
    expect(screen.queryByRole('button', { name: 'Takt-Bereich und Wiederholung zurücksetzen' })).toBeNull()
  })
})
