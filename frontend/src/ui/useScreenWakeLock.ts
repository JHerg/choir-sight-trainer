import { useEffect, useState } from 'react'

export function useScreenWakeLock(active: boolean) {
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!active) return

    let disposed = false
    let pending = false
    let lock: WakeLockSentinel | undefined

    function released() {
      lock = undefined
      if (!disposed && !document.hidden) setUnavailable(true)
    }

    async function sync() {
      if (document.hidden) {
        release()
        return
      }
      if (lock || pending) return
      pending = true
      try {
        const sentinel = await navigator.wakeLock.request('screen')
        if (disposed || document.hidden) {
          await sentinel.release()
          return
        }
        lock = sentinel
        lock.addEventListener('release', released, { once: true })
        setUnavailable(false)
      } catch {
        if (!disposed) setUnavailable(true)
      } finally {
        pending = false
      }
    }

    function release() {
      lock?.removeEventListener('release', released)
      void lock?.release().catch(() => {})
      lock = undefined
    }

    void sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', sync)
      release()
    }
  }, [active])

  return active && unavailable
}
