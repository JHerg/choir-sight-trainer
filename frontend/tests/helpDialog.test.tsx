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

describe('In-App-Hilfe (Schnelleinstieg & Handbuch)', () => {
  it('öffnet Hilfe aus der Fußzeile, wechselt per Querverweis ins Handbuch, nutzt das Kapitelverzeichnis und schließt per Escape', async () => {
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoView

    render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false} />)

    await user.click(screen.getByRole('button', { name: 'Hilfe und Handbuch öffnen' }))

    // Schnelleinstieg geladen inkl. Bildern, Bildunterschriften und Tipp-Kasten
    expect(await screen.findByRole('heading', { level: 1, name: /Schnelleinstieg/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Schnelleinstieg' }).getAttribute('aria-pressed')).toBe('true')
    const quickFigures = document.querySelectorAll('.help-figure')
    expect(quickFigures.length).toBeGreaterThanOrEqual(4)
    const firstImg = quickFigures[0]?.querySelector('img')
    expect(firstImg?.getAttribute('loading')).toBe('lazy')
    expect(firstImg?.getAttribute('decoding')).toBe('async')
    expect(quickFigures[0]?.querySelector('figcaption')?.textContent?.trim().length).toBeGreaterThan(10)
    expect(document.querySelector('blockquote[data-tone="tip"]')).toBeTruthy()

    // Querverweis "./handbuch.md" schaltet direkt auf den Handbuch-Tab um
    await user.click(screen.getByRole('button', { name: /ausführlichen Handbuch/i }))
    expect(await screen.findByRole('heading', { level: 1, name: /Das Handbuch/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Handbuch' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('.help-figure').length).toBeGreaterThanOrEqual(7)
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
    expect(await screen.findByRole('heading', { level: 1, name: /Schnelleinstieg/i })).toBeTruthy()
    // Einstellungen-Sheet wurde vorher sauber geschlossen
    expect(screen.queryByRole('heading', { name: 'Einstellungen' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Hilfe schließen' }))
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: /Schnelleinstieg/i })).toBeNull()
    })
  })
})
