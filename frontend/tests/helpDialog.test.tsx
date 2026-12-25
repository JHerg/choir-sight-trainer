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

    // Schnelleinstieg geladen
    expect(await screen.findByRole('heading', { level: 1, name: /Schnelleinstieg/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Schnelleinstieg' }).getAttribute('aria-pressed')).toBe('true')

    // Querverweis "./handbuch.md" schaltet direkt auf den Handbuch-Tab um
    await user.click(screen.getByRole('button', { name: /ausführlichen Handbuch/i }))
    expect(await screen.findByRole('heading', { level: 1, name: /Das Handbuch/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Handbuch' }).getAttribute('aria-pressed')).toBe('true')

    // Aufklappbares Kapitelverzeichnis öffnen und zu einem Kapitel springen -> schließt <details> wieder
    const summary = screen.getByText(/Kapitel \(\d+\)/)
    const details = summary.closest('details')!
    expect(details.open).toBe(false)
    await user.click(summary)
    expect(details.open).toBe(true)

    await user.click(screen.getByRole('button', { name: /Spickzettel/i }))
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
