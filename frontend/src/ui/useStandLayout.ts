import { useSyncExternalStore } from 'react'

export const standQuery = [
  '(orientation: landscape) and (max-height: 540px)',
  '(orientation: landscape) and (pointer: coarse)',
].join(', ')

function subscribe(onChange: () => void) {
  const media = window.matchMedia(standQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function useStandLayout() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(standQuery).matches)
}
