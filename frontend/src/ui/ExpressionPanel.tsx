import { useState, type ReactNode } from 'react'
import { dynamics, type expressionAt, type Dynamic, type Expression } from '../core/expression'
import type { Selection } from '../core/editor'

interface Props {
  signs:ReturnType<typeof expressionAt>
  at:Selection
  pitched:boolean
  apply:(kind:Expression,target?:number)=>void
  undo:ReactNode
}

export function ExpressionPanel({signs,at,pitched,apply,undo}:Props) {
  const [target,setTarget]=useState(1)
  const end=signs.wedge?signs.end:signs.slur?signs.slurEnd:target
  const hintText=signs.ending1MissingRepeat
    ?'Hinweis: Am letzten Takt des 1. Hauses noch „Ende :|“ setzen.'
    :signs.ending
      ?'Für mehrtaktige Häuser einfach jeden zugehörigen Takt markieren.'
      :'Haltebogen = gleicher Ton durchgehalten · Bindebogen = verschiedene Töne gebunden'
  return <div className="bar-rows expression-panel">
    <p className="expression-hint">{hintText}</p>
    <div>
      <button disabled={!pitched || !signs.canTie} aria-pressed={signs.tie} onClick={()=>apply('tie')}>Haltebogen</button>
      <button disabled={!pitched || (!signs.slur && !signs.targets.length)} aria-pressed={signs.slur} onClick={()=>apply('slur',end)}>Bindebogen</button>
      <button disabled={at.index<0} aria-pressed={signs.fermata} onClick={()=>apply('fermata')}>Fermate</button>
    </div>
    <div>
      <button aria-pressed={signs.forward} aria-label="Wiederholung Anfang" onClick={()=>apply('forward')}>
        <strong>|:</strong> Anfang
      </button>
      <button aria-pressed={signs.backward} aria-label="Wiederholung Ende" onClick={()=>apply('backward')}>
        Ende <strong>:|</strong>
      </button>
      <select aria-label="Dynamik" disabled={!pitched} value={signs.dynamic??''}
        onChange={e=>apply((e.target.value||signs.dynamic) as Dynamic)}>
        <option value="">{signs.dynamic?'Entfernen':'Dynamik'}</option>
        {dynamics.map(d=><option key={d}>{d}</option>)}
      </select>
    </div>
    <div>
      <button type="button" aria-pressed={signs.ending===1} aria-label="1. Haus" onClick={()=>apply('ending1')}>
        <strong>1.</strong> Haus
      </button>
      <button type="button" aria-pressed={signs.ending===2} aria-label="2. Haus" onClick={()=>apply('ending2')}>
        <strong>2.</strong> Haus
      </button>
    </div>
    <div>
      {(['crescendo','diminuendo'] as const).map(kind=>
        <button key={kind} aria-label={kind==='crescendo'?'Crescendo':'Decrescendo'}
          aria-pressed={signs.wedge===kind} disabled={!pitched || !signs.targets.length}
          onClick={()=>apply(kind,end)}>
          <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
            <path d={kind==='crescendo'?'M21 1L1 7L21 13':'M1 1L21 7L1 13'} fill="none" stroke="currentColor" strokeWidth="1.5"/>
          </svg>
          {kind==='crescendo'?'Lauter':'Leiser'}
        </button>)}
      <select aria-label="Zielnote für Bogen und Gabel" disabled={!pitched||!signs.targets.length} value={end}
        onChange={e=>{
          const next=Number(e.target.value)
          if (signs.wedge==='crescendo'||signs.wedge==='diminuendo') apply(signs.wedge,next)
          else if (signs.slur) apply('slur',next)
          setTarget(next)
        }}>
        {!signs.targets.length && <option>Zielnote</option>}
        {signs.targets.slice(0,Math.max(32,end)).map((label,i)=>
          <option value={i+1} key={label}>{i?label:'Folgenote'}</option>)}
      </select>
    </div>
    {undo}
  </div>
}
