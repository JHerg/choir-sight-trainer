import { useEffect, useRef, useState } from 'react'

type Store<T> = {read:()=>Promise<T>,save:(value:T)=>Promise<void>}

// Only user actions write. A pending read must never undo a newer selection
// or overwrite a different store after switching pieces in a setlist.
export function usePreference<T>(store:Store<T>,initial:T) {
  const [state,setState]=useState<{store:Store<T>,value:T,ready:boolean,failed:boolean}>(
    ()=>({store,value:initial,ready:false,failed:false}),
  )
  const [hydrated,setHydrated]=useState(false)
  const activeStore=useRef(store)
  const current=useRef(initial)
  const revision=useRef(0)

  if (activeStore.current!==store) {
    activeStore.current=store
    current.current=initial
    revision.current++
  }

  const sameStore=state.store===store
  const value=sameStore?state.value:initial
  const failed=sameStore?state.failed:false
  const storeReady=sameStore?state.ready:false

  useEffect(()=>{
    let closed=false
    const version=revision.current
    const target=store
    setState(prev=>prev.store===target?prev:{store:target,value:initial,ready:false,failed:false})
    void target.read().then(saved=>{
      if (!closed && activeStore.current===target && revision.current===version) {
        current.current=saved
        setState({store:target,value:saved,ready:true,failed:false})
      }
    }).catch(()=>{
      if (!closed && activeStore.current===target) {
        setState(prev=>({store:target,value:prev.store===target?prev.value:initial,ready:true,failed:true}))
      }
    }).finally(()=>{
      if (!closed && activeStore.current===target) {
        setHydrated(true)
        setState(prev=>prev.store===target&&prev.ready?prev:{
          store:target,
          value:prev.store===target?prev.value:initial,
          ready:true,
          failed:prev.store===target?prev.failed:false,
        })
      }
    })
    return ()=>{ closed=true }
  // initial is the static default fallback per caller; re-read only when store changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[store])

  function save(next:T) {
    const target=store
    const version=++revision.current
    activeStore.current=target
    current.current=next
    setState(prev=>({store:target,value:next,ready:prev.store===target?prev.ready:false,failed:false}))
    void target.save(next).then(()=>{
      if (activeStore.current===target && revision.current===version) {
        setState(prev=>prev.store===target?{...prev,failed:false}:prev)
      }
    }).catch(()=>{
      if (activeStore.current===target && revision.current===version) {
        setState(prev=>prev.store===target?{...prev,failed:true}:prev)
      }
    })
  }
  function change(patch:Partial<T>) {
    const base=activeStore.current===store?current.current:initial
    save({...base,...patch})
  }
  return {value,ready:hydrated,storeReady,failed,save,change}
}
