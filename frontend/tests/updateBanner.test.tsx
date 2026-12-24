import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RegisterSWOptions } from 'vite-plugin-pwa/types'
import { UpdateBanner } from '../src/ui/UpdateBanner'
import { usePwaUpdate } from '../src/ui/usePwaUpdate'

const registerMock = vi.fn<(options?: RegisterSWOptions) => (reloadPage?: boolean) => Promise<void>>()

vi.mock('virtual:pwa-register', () => ({
  registerSW: (options?: RegisterSWOptions) => registerMock(options),
}))

function HookHarness() {
  const { visible, updating, update, dismiss } = usePwaUpdate()
  return <UpdateBanner visible={visible} updating={updating} onUpdate={update} onDismiss={dismiss} />
}

describe('UpdateBanner', () => {
  it('bleibt ausgeblendet, wenn kein Update vorliegt', () => {
    const { container } = render(
      <UpdateBanner visible={false} onUpdate={vi.fn()} onDismiss={vi.fn()} />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('zeigt den Hinweis barrierefrei an und löst Aktualisieren und Später aus', async () => {
    const onUpdate = vi.fn()
    const onDismiss = vi.fn()
    const user = userEvent.setup()

    render(<UpdateBanner visible onUpdate={onUpdate} onDismiss={onDismiss} />)

    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.textContent).toContain('Neue Version verfügbar')

    await user.click(screen.getByRole('button', { name: 'Aktualisieren' }))
    expect(onUpdate).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Später' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('usePwaUpdate', () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine')

  afterEach(() => {
    registerMock.mockReset()
    if (originalServiceWorker) Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker)
    else Reflect.deleteProperty(navigator, 'serviceWorker')
    if (originalOnLine) Object.defineProperty(navigator, 'onLine', originalOnLine)
    vi.restoreAllMocks()
  })

  it('reagiert auf onNeedRefresh, prüft bei visibilitychange online und räumt beim Unmount auf', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {} })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })

    let capturedOptions: RegisterSWOptions | undefined
    const updateSw = vi.fn(async () => {})
    registerMock.mockImplementation(options => {
      capturedOptions = options
      return updateSw
    })

    const updateReg = vi.fn(async () => {})
    const registration = { update: updateReg } as unknown as ServiceWorkerRegistration
    const user = userEvent.setup()

    const { unmount } = render(<HookHarness />)
    expect(screen.queryByText('Neue Version verfügbar')).toBeNull()

    act(() => {
      capturedOptions?.onRegisteredSW?.('/choir-sight-trainer/sw.js', registration)
    })
    expect(updateReg).toHaveBeenCalledTimes(1)

    // Rückkehr in den sichtbaren Tab prüft erneut (online)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateReg).toHaveBeenCalledTimes(2)

    // Offline überspringt den Update-Aufruf
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateReg).toHaveBeenCalledTimes(2)

    // Update gefunden -> Banner erscheint -> Klick auf Aktualisieren ruft updateSW(true)
    act(() => {
      capturedOptions?.onNeedRefresh?.()
    })
    expect(screen.getByText('Neue Version verfügbar')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Aktualisieren' }))
    expect(updateSw).toHaveBeenCalledWith(true)

    // Unmount entfernt den visibilitychange-Listener sauber
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    unmount()
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateReg).toHaveBeenCalledTimes(2)
  })

  it('blendet den Hinweis nach Klick auf Später für die laufende Sitzung aus', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {} })
    let capturedOptions: RegisterSWOptions | undefined
    registerMock.mockImplementation(options => {
      capturedOptions = options
      return vi.fn(async () => {})
    })

    const user = userEvent.setup()
    render(<HookHarness />)

    act(() => {
      capturedOptions?.onNeedRefresh?.()
    })
    expect(screen.getByText('Neue Version verfügbar')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Später' }))
    expect(screen.queryByText('Neue Version verfügbar')).toBeNull()
  })
})
