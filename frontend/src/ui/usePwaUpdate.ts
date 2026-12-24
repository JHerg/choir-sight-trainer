import { useCallback, useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

export function usePwaUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [updating, setUpdating] = useState(false)
  const updater = useRef<((reloadPage?: boolean) => Promise<void>) | undefined>(undefined)

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    let closed = false
    let registration: ServiceWorkerRegistration | undefined

    function checkForUpdate() {
      if (closed || !registration) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      void registration.update().catch(() => {})
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') checkForUpdate()
    }

    updater.current = registerSW({
      immediate: true,
      onNeedRefresh() {
        if (!closed) setNeedRefresh(true)
      },
      onRegisteredSW(_swUrl, reg) {
        if (closed) return
        registration = reg
        checkForUpdate()
      },
    })

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const update = useCallback(() => {
    if (!updater.current) return
    setUpdating(true)
    void updater.current(true).catch(() => setUpdating(false))
  }, [])

  const dismiss = useCallback(() => {
    setDismissed(true)
  }, [])

  return {
    visible: needRefresh && !dismissed,
    updating,
    update,
    dismiss,
  }
}
