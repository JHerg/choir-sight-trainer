import { useLayoutEffect, type RefObject } from 'react'
import { ArrowLeft, ArrowRight, Copy, Delete, KeyboardOff, Plus, Undo2 } from 'lucide-react'
import type { Delimiter } from '../core/lyricEditor'

interface Props {
  input:RefObject<HTMLInputElement|null>
  verse:string
  verses:string[]
  position:string
  value:string
  present:boolean
  previous:boolean
  next:boolean
  canUndo:boolean
  change:(value:string)=>void
  move:(direction:number,delimiter?:Delimiter,value?:string)=>void
  choose:(verse:string)=>void
  clear:()=>void
  undo:()=>void
  copy?:()=>void
}

export function LyricPanel({input,verse,verses,position,value,present,previous,next,canUndo,
  change,move,choose,clear,undo,copy}:Props) {
  useLayoutEffect(()=>{
    // Keep the same input mounted across bar changes, also on iOS.
    if (input.current===document.activeElement) input.current?.select()
  },[position,verse,input])
  const newVerse=String(1+Math.max(...verses.map(v=>Number.isSafeInteger(Number(v))?Number(v):0)))
  return <div className="lyric-panel" onMouseDown={e=>{
    if ((e.target as Element).closest('button')) e.preventDefault()
  }}>
    <div className="verse-choice">
      <select aria-label="Strophe" value={verse} onChange={e=>{
        if (e.target.value) choose(e.target.value)
        else if (window.confirm('Strophe '+verse+' für diese Stimme löschen? Gemeinsam genutzter Text wird ebenfalls entfernt.')) clear()
      }}>
        {verses.map(v=><option key={v} value={v}>Strophe {v}</option>)}
        <option value="">Strophe {verse} löschen …</option>
      </select>
      <button aria-label="Strophe hinzufügen" onClick={()=>choose(newVerse)}><Plus size={19}/></button>
    </div>
    <input ref={input} aria-label="Silbe" placeholder="Silbe" value={value}
      spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" lang="de" enterKeyHint="next"
      onFocus={e=>e.currentTarget.select()}
      onKeyDown={e=>{
        if (e.nativeEvent.isComposing) return
        if (e.key===' '||e.key==='-'||e.key==='_') {
          e.preventDefault()
          move(1,e.key)
        } else if (e.key==='Enter') {
          e.preventDefault()
          if (next) move(1)
          else e.currentTarget.blur()
        } else if (e.key==='Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const direction=e.shiftKey?-1:1
          if (direction>0?next:previous) {
            e.preventDefault()
            move(direction)
          } else move(0)
        } else if (e.key==='Escape') {
          e.preventDefault()
          move(0)
          e.currentTarget.blur()
        }
      }}
      onChange={e=>{
        // Some virtual keyboards only send an input event for punctuation.
        const raw=e.target.value
        const last=raw.at(-1)
        if (!(e.nativeEvent as InputEvent).isComposing && (last===' '||last==='-'||last==='_'))
          move(1,last,raw.slice(0,-1))
        else change(raw)
      }}/>
    <button className="lyric-hold" aria-label="Halten" onClick={()=>move(1,'_')}>— <span>Halten</span></button>
    <div className="lyric-navigation">
      <button aria-label="Zurück" disabled={!previous} onClick={()=>move(-1)}><ArrowLeft size={17}/><span>Zurück</span></button>
      <button aria-label="Weiter" disabled={!next} onClick={()=>move(1)}><span>Weiter</span><ArrowRight size={17}/></button>
      <button aria-label="Silbe löschen" disabled={!present&&!value} onClick={()=>move(0,undefined,'')}><Delete size={18}/><span>Silbe löschen</span></button>
      {copy && <button title="Text auf alle Stimmen kopieren" aria-label="Text auf alle Stimmen kopieren" onClick={copy}><Copy size={17}/><span>Kopieren</span></button>}
      <button aria-label="Rückgängig" disabled={!canUndo} onClick={undo}><Undo2 size={18}/><span>Rückgängig</span></button>
    </div>
    <button className="keyboard-close" aria-label="Tastatur schließen" onClick={()=>input.current?.blur()}><KeyboardOff size={20}/></button>
  </div>
}
