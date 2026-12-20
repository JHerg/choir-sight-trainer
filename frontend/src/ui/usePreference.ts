import { useEffect, useRef, useState } from 'react'

type Store<T> = {read:()=>Promise<T>,save:(value:T)=>Promise<void>}

// Only user actions write. A pending read must never undo a newer selection.
export function usePreference<T>(store:Store<T>,initial:T) {
  const [value,setValue]=useState(initial)
  const [ready,setReady]=useState(false)
  const [failed,setFailed]=useState(false)
  const current=useRef(initial)
  const revision=useRef(0)
  useEffect(()=>{
    let closed=false
    const version=revision.current
    void store.read().then(saved=>{
      if (!closed && revision.current===version) {
        current.current=saved
        setValue(saved)
      }
    }).catch(()=>{ if (!closed) setFailed(true) })
      .finally(()=>{ if (!closed) setReady(true) })
    return ()=>{ closed=true }
  },[store])

  function save(next:T) {
    const version=++revision.current
    current.current=next
    setValue(next)
    void store.save(next).then(()=>{
      if (revision.current===version) setFailed(false)
    }).catch(()=>{
      if (revision.current===version) setFailed(true)
    })
  }
  function change(patch:Partial<T>) {
    save({...current.current,...patch})
  }
  return {value,ready,failed,save,change}
}
