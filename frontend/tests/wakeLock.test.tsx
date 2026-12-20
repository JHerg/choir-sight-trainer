import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useScreenWakeLock } from '../src/ui/useScreenWakeLock'

function mockScreen() {
  const request = vi.fn<WakeLock['request']>()
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const lock = Object.assign(new EventTarget(), {
    release: vi.fn(async () => {}),
    released: false,
    onrelease: null,
    type: 'screen' as const,
  })
  return { request, lock }
}

it('fordert die Sperre nur bei Bedarf an und erneuert sie bei Rückkehr', async () => {
  const { request, lock } = mockScreen()
  request.mockResolvedValue(lock)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const { rerender, unmount } = renderHook(useScreenWakeLock, { initialProps: false })
  expect(request).not.toHaveBeenCalled()
  await act(async () => rerender(true))
  expect(request).toHaveBeenCalledWith('screen')
  hidden.mockReturnValue(true)
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(lock.release).toHaveBeenCalledOnce()
  hidden.mockReturnValue(false)
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(request).toHaveBeenCalledTimes(2)
  unmount()
  expect(lock.release).toHaveBeenCalledTimes(2)
})

it('gibt eine verspätete Sperre nach dem Verlassen sofort frei', async () => {
  const { request, lock } = mockScreen()
  const pending = Promise.withResolvers<WakeLockSentinel>()
  request.mockReturnValue(pending.promise)
  const { unmount } = renderHook(() => useScreenWakeLock(true))
  unmount()
  pending.resolve(lock)
  await waitFor(() => expect(lock.release).toHaveBeenCalledOnce())
})

it('meldet eine abgelehnte Sperre, ohne die Oberfläche zu blockieren', async () => {
  const { request } = mockScreen()
  request.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
  const { result } = renderHook(() => useScreenWakeLock(true))
  await waitFor(() => expect(result.current).toBe(true))
})
