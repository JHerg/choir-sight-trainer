import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { VoiceCheck } from '../src/ui/VoiceCheck'

vi.mock('idb-keyval', () => ({
  entries: vi.fn(async () => []),
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => {}),
}))

afterEach(() => {
  cleanup()
})

describe('In-App-Hilfe (Notenständer, Schnelleinstieg & Handbuch)', () => {
  it('öffnet Hilfe standardmäßig mit Notenständer-Anleitung, wechselt zu Schnelleinstieg & Handbuch, nutzt das Kapitelverzeichnis und schließt per Escape', async () => {
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoView

    render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)

    await user.click(screen.getByRole('button', { name: 'Hilfe und Handbuch öffnen' }))

    // Drucken-Button ist beim ersten Laden noch deaktiviert und wird bereit, sobald das Dokument geladen ist
    const initialPrint = screen.getByRole('button', { name: 'Drucken oder als PDF sichern' })
    expect((initialPrint as HTMLButtonElement).disabled).toBe(true)

    // Einfache Anleitung „Notenständer & Auftritt“ ist als erster Eintrag sofort offen
    expect(await screen.findByRole('heading', { level: 1, name: /Notenständer & Auftritt/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Notenständer' }).getAttribute('aria-pressed')).toBe('true')
    const standFigures = document.querySelectorAll('.help-figure')
    expect(standFigures.length).toBeGreaterThanOrEqual(8)
    const firstImg = standFigures[0]?.querySelector('img')
    expect(firstImg?.getAttribute('loading')).toBe('lazy')
    expect(firstImg?.getAttribute('decoding')).toBe('async')
    expect(standFigures[0]?.querySelector('figcaption')?.textContent?.trim().length).toBeGreaterThan(10)
    expect(document.querySelector('blockquote[data-tone="tip"]')).toBeTruthy()

    // Wechsel zum Schnelleinstieg
    await user.click(screen.getByRole('button', { name: 'Schnelleinstieg' }))
    expect(await screen.findByRole('heading', { level: 1, name: /Schnelleinstieg/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Schnelleinstieg' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('.help-figure').length).toBeGreaterThanOrEqual(4)

    // Querverweis "./handbuch.md" schaltet direkt auf den Handbuch-Tab um
    await user.click(screen.getByRole('button', { name: /ausführlichen Handbuch/i }))
    expect(await screen.findByRole('heading', { level: 1, name: /Das Handbuch/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Handbuch' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('.help-figure').length).toBeGreaterThanOrEqual(14)
    expect(document.querySelector('blockquote[data-tone="warn"]')).toBeTruthy()

    // Aufklappbares Kapitelverzeichnis öffnen und zu Kapitel 9 & 10 springen -> schließt <details> wieder
    const summary = screen.getByText(/Kapitel \(\d+\)/)
    const details = summary.closest('details')!
    expect(details.open).toBe(false)
    await user.click(summary)
    expect(details.open).toBe(true)
    expect(screen.getByRole('button', { name: /9\. Praxis-Rezept/i })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /10\. Spickzettel/i }))
    expect(details.open).toBe(false)
    expect(scrollIntoView).toHaveBeenCalled()

    // Escape schließt den Hilfe-Dialog sauber
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: /Das Handbuch/i })).toBeNull()
    })
  })

  it('öffnet Hilfe & Handbuch sauber aus dem globalen Einstellungen-Sheet ohne Dialog-Konflikt', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Einstellungen' }))
    expect(await screen.findByRole('heading', { name: 'Einstellungen' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Hilfe & Handbuch/i }))
    expect(await screen.findByRole('heading', { level: 1, name: /Notenständer & Auftritt/i })).toBeTruthy()
    // Einstellungen-Sheet wurde vorher sauber geschlossen
    expect(screen.queryByRole('heading', { name: 'Einstellungen' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Hilfe schließen' }))
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: /Notenständer & Auftritt/i })).toBeNull()
    })
  })

  it('druckt die Hilfe sauber mit data-print-mode, setzt Dokumenttitel & eager-Bilder und räumt nach afterprint sowie bei Abbruch auf', async () => {
    const user = userEvent.setup()
    const origTitle = document.title
    document.title = 'Chorraum'
    const media = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    vi.spyOn(window, 'matchMedia').mockReturnValue(media as unknown as MediaQueryList)

    let seenPrintMode: string | undefined
    let seenTitle: string | undefined
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {
      seenPrintMode = document.documentElement.dataset.printMode
      seenTitle = document.title
    })

    const view = render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)
    await user.click(screen.getByRole('button', { name: 'Hilfe und Handbuch öffnen' }))
    expect(await screen.findByRole('heading', { level: 1, name: /Notenständer & Auftritt/i })).toBeTruthy()

    const printBtn = screen.getByRole('button', { name: 'Drucken oder als PDF sichern' })
    expect((printBtn as HTMLButtonElement).disabled).toBe(false)

    // Lazy images start as lazy -> become eager when print is triggered
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.help-article img')]
    expect(imgs.length).toBeGreaterThanOrEqual(8)
    for (const img of imgs) {
      Object.defineProperty(img, 'complete', { value: true, configurable: true })
      Object.defineProperty(img, 'naturalWidth', { value: 640, configurable: true })
      img.decode = vi.fn(async () => {})
    }

    await user.click(printBtn)
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1))
    expect(seenPrintMode).toBe('help')
    expect(seenTitle).toBe('Chorraum – Notenständer & Auftritt')
    expect(imgs.every(img => img.loading === 'eager')).toBe(true)

    // afterprint restores data-print-mode & document.title cleanly
    window.dispatchEvent(new Event('afterprint'))
    await waitFor(() => {
      expect(document.documentElement.dataset.printMode).toBeUndefined()
      expect(document.title).toBe('Chorraum')
    })

    // Tab-Wechsel während aktivem Vorladen bricht sauber ab (kein verzögertes window.print)
    let resolveSlowDecode: (() => void) | undefined
    imgs[0]!.decode = vi.fn(() => new Promise<void>(r => { resolveSlowDecode = r }))
    await user.click(printBtn)
    expect(printBtn.getAttribute('aria-busy')).toBe('true')
    expect((printBtn as HTMLButtonElement).disabled).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Handbuch' }))
    resolveSlowDecode?.()
    expect(await screen.findByRole('heading', { level: 1, name: /Das Handbuch/i })).toBeTruthy()
    await new Promise(r => setTimeout(r, 30))
    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(document.documentElement.dataset.printMode).toBeUndefined()
    expect(document.title).toBe('Chorraum')

    // Unmount während aktivem Druck räumt zuverlässig auf
    const manualImgs = [...document.querySelectorAll<HTMLImageElement>('.help-article img')]
    for (const img of manualImgs) {
      Object.defineProperty(img, 'complete', { value: true, configurable: true })
      Object.defineProperty(img, 'naturalWidth', { value: 640, configurable: true })
      img.decode = vi.fn(async () => {})
    }
    await user.click(screen.getByRole('button', { name: 'Drucken oder als PDF sichern' }))
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(2))
    expect(seenTitle).toBe('Chorraum – Handbuch')

    view.unmount()
    expect(document.documentElement.dataset.printMode).toBeUndefined()
    expect(document.title).toBe('Chorraum')

    document.title = origTitle
    vi.restoreAllMocks()
  })
})
