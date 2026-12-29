import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { media } from './setup'

describe('App-Shell', () => {
  it('navigiert zur Bibliothek und wechselt zwischen den sechs Übungen jeder Tonart', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getByText('Probenraum').getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Abend am Fluss üben' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ton prüfen' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Einsingen' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Bibliothek' }))
    expect(screen.getByText('Bibliothek').getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('heading',{level:1}).textContent).toBe('Deine Bibliothek')
    expect(screen.getByRole('button', { name: 'Lieder' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Übungen' }))
    expect(screen.getByRole('heading',{level:2}).textContent).toBe('Beispielstück')
    for (const key of ['G-Dur','F-Dur','C-Dur']) {
      const option = screen.getByRole('button',{name:key})
      await user.click(option)
      expect(option.getAttribute('aria-pressed')).toBe('true')
      expect(screen.getAllByRole('button',{name:/^0[1-6]/})).toHaveLength(6)
    }
    await user.click(screen.getByText('Probenraum'))
    expect(screen.getByRole('heading').textContent).toBe('Dein Probenraum')
  })

  it('startet hell und behält die gewählte Darstellung beim Neuladen', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    expect(document.documentElement.dataset.theme).toBe('light')
    await user.click(screen.getByLabelText('Dunkler Modus'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    first.unmount()
    render(<App />)
    expect(screen.getByLabelText('Heller Modus')).toBeTruthy()
  })

  it('bleibt auch ohne lokalen Speicher bedienbar', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error() })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error() })
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByLabelText('Dunkler Modus'))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('öffnet das Sheet, synchronisiert den Modus und gibt den Fokus zurück', async () => {
    const user = userEvent.setup()
    render(<App />)
    const trigger = screen.getByLabelText('Einstellungen')
    await user.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Einstellungen' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Probenraum' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  it('reagiert auf Drehung und behält die aktuelle Ansicht bei', async () => {
    const user = userEvent.setup()
    const { container } = render(<App />)
    await user.click(screen.getByText('Bibliothek'))
    for (const matches of [true, false]) {
      act(() => {
        media.matches = matches
        media.dispatchEvent(new Event('change'))
      })
      expect(container.firstElementChild?.classList.contains('stand')).toBe(matches)
      expect(screen.getByRole('heading',{level:1}).textContent).toBe('Deine Bibliothek')
    }
  })
})
