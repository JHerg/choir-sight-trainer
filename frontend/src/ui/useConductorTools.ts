import { useEffect, useState } from 'react'
import {
  conductorToolsStore,
  directorMarksVisibleStore,
  subscribeConductorTools,
  subscribeDirectorMarksVisible,
} from '../storage/preferences'

export function useConductorTools() {
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let closed = false
    const unsubscribe = subscribeConductorTools(next => {
      if (!closed) {
        setEnabled(next)
        setReady(true)
      }
    })
    void conductorToolsStore.read().then(saved => {
      if (!closed) {
        setEnabled(saved)
        setReady(true)
      }
    }).catch(() => {
      if (!closed) setReady(true)
    })
    return () => {
      closed = true
      unsubscribe()
    }
  }, [])

  function setConductorTools(next: boolean) {
    setEnabled(next)
    setReady(true)
    void conductorToolsStore.save(next).catch(() => {})
  }

  return { enabled, ready, setEnabled: setConductorTools }
}

export function useDirectorMarksVisible() {
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    let closed = false
    const unsubscribe = subscribeDirectorMarksVisible(next => {
      if (!closed) setVisible(next)
    })
    void directorMarksVisibleStore.read().then(saved => {
      if (!closed) setVisible(saved)
    }).catch(() => {})
    return () => {
      closed = true
      unsubscribe()
    }
  }, [])

  function setDirectorMarksVisible(next: boolean) {
    setVisible(next)
    void directorMarksVisibleStore.save(next).catch(() => {})
  }

  return { visible, setVisible: setDirectorMarksVisible }
}
