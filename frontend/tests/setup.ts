import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

export const media = Object.assign(new EventTarget(), { matches: false })

beforeEach(() => {
  media.matches = false
  vi.stubGlobal('matchMedia', () => media)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
