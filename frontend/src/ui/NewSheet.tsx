import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FilePlus2 } from 'lucide-react'
import { createSheet, firstPosition, isDraft } from '../core/editor'
import { choirNames, createChoirSheet, draftVoices, type ChoirName } from '../core/choirEditor'
import type { ScoreAnnotation } from '../core/types'
import { readMarks, savePiece, type Piece } from '../storage/pieces'
import { readerDefaults, readerStore, sheetClefStore } from '../storage/preferences'
import { usePreference } from './usePreference'
import { BottomSheet } from './BottomSheet'
import { BarEditor } from './BarEditor'
import { Signature } from './FocusBar'

const keys=['Ces','Ges','Des','As','Es','B','F','C','G','D','A','E','H','Fis','Cis']
const steps=['Titel','Schlüssel','Tonart','Taktart']

export function NewSheet({open,disabled}:{open:(piece:Piece)=>Promise<void>,disabled:boolean}) {
  const [visible,show]=useState(false)
  const [step,go]=useState(0)
  const [title,name]=useState('')
  const [choir,setChoir]=useState(false)
  const [voices,setVoices]=useState<readonly ChoirName[]>(choirNames)
  const clef=usePreference(sheetClefStore,'treble' as const)
  const [key,choose]=useState(0)
  const [meter,time]=useState('4/4')
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  async function next() {
    if (!title.trim() || busy) return
    if (step<3) {go(step+1);return}
    wait(true)
    try {
      await open({id:'sheet:'+crypto.randomUUID(),title:title.trim(),builtIn:false,
        xml:choir?createChoirSheet(title,key,meter,voices):createSheet(title,clef.value,key,meter)})
    } catch {warn('Speichern fehlgeschlagen. Prüfe den freien Speicher.')}
    finally {wait(false)}
  }
  return <BottomSheet title="Neues Blatt" open={visible} onOpenChange={value=>{
    if (busy) return
    if (value) {go(0);name('');choose(0);time('4/4');warn('');setChoir(false);setVoices(choirNames)}
    show(value)
  }} trigger={<button disabled={disabled} className="piece-row"><FilePlus2 size={20}/><span>Neues Blatt</span><ChevronRight size={18}/></button>}>
    <form className="sheet-wizard" onSubmit={event=>{event.preventDefault();void next()}}>
      <h3>Schritt {step+1} von 4 · {choir && step===1?'Stimmen':steps[step]}</h3>
      {step===0 && <>
        <input aria-label="Titel" autoFocus maxLength={120} placeholder="Titel deines Stücks" value={title} onChange={e=>name(e.target.value)}/>
        <div className="wizard-options" role="group" aria-label="Besetzung">
          <button type="button" aria-pressed={!choir} onClick={()=>setChoir(false)}>Einstimmig</button>
          <button type="button" aria-pressed={choir} onClick={()=>setChoir(true)}>SATB (4-stimmig)</button>
        </div>
      </>}
      {step===1 && choir && <>
        <div className="wizard-options" role="group" aria-label="Chorstimmen">
          {choirNames.map(v=><button type="button" key={v} aria-pressed={voices.includes(v)}
            onClick={()=>setVoices(voices.includes(v)?voices.filter(n=>n!==v):[...voices,v])}>
            {v}<small>{v==='Bass'?'Bassschlüssel':v==='Tenor'?'Violinschlüssel 8↓':'Violinschlüssel'}</small>
          </button>)}
        </div>
        <p>Wähle mindestens zwei Stimmen für dein Chorblatt.</p>
      </>}
      {step===1 && !choir && <div className="wizard-options">
        {(['bass','treble'] as const).map(c=><button type="button" key={c} aria-label={c==='bass'?'Bassschlüssel tief':'Violinschlüssel hoch'} aria-pressed={c===clef.value} onClick={()=>clef.save(c)}>
          <svg aria-hidden="true" viewBox="0 20 72 115"><Signature clef={c} fifths={0}/></svg>
          <span>{c==='bass'?'Bassschlüssel':'Violinschlüssel'}</span><small>{c==='bass'?'tief':'hoch'}</small>
        </button>)}
      </div>}
      {step===2 && <>
        <svg className="key-preview" aria-hidden="true" viewBox="0 20 196 115">
          {[52,64,76,88,100].map(y=><path key={y} d={'M0 '+y+'h196'} stroke="currentColor" opacity=".55"/>)}
          <Signature clef={choir?voices.includes('Bass')?'bass':'treble':clef.value} fifths={key}/>
        </svg>
        <select aria-label="Tonart des Blatts" value={key} onChange={e=>choose(Number(e.target.value))}>
          {[0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6,7,-7].map(n=>
            <option key={n} value={n}>{Math.abs(n)}{n>0?' ♯':n<0?' ♭':''} · {keys[n+7]}-Dur</option>)}
        </select>
      </>}
      {step===3 && <div className="wizard-options meters">
        {['4/4','3/4','2/4','6/8'].map(m=><button key={m} type="button" aria-pressed={m===meter} onClick={()=>time(m)}>{m}</button>)}
      </div>}
      {clef.failed && <p>Der Schlüssel kann gerade nicht gespeichert werden.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="wizard-actions">
        {step>0 && <button type="button" disabled={busy} onClick={()=>go(step-1)}><ArrowLeft size={18}/>Zurück</button>}
        <button type="submit" className="primary" disabled={!title.trim()||busy||!clef.ready||(step===1&&choir&&voices.length<2)}>{step===3?'Blatt anlegen':'Weiter'}</button>
      </div>
    </form>
  </BottomSheet>
}

// Until the first pitch exists, reopen the saved sheet directly in the editor.
export function Draft({piece,updated,back}:{piece:Piece & {id:string},updated:(piece:Piece)=>void,back:()=>void}) {
  const reader=usePreference(readerStore,readerDefaults)
  const [marks,setMarks]=useState<ScoreAnnotation[]>()
  const [failed,fail]=useState(false)
  useEffect(()=>{void readMarks(piece.id).then(setMarks).catch(()=>fail(true))},[piece.id])
  if (failed) return <main><p>Markierungen konnten nicht geladen werden.</p><button onClick={back}>Zur Bibliothek</button></main>
  if (!marks) return null
  const tracks=draftVoices(piece.xml)
  const track=tracks.find(t=>t.label==='Bass')??tracks[0]!
  return <BarEditor piece={piece} bpm={reader.value.bpm} showLyrics={reader.value.showLyrics} at={{...firstPosition,track:track.id}} tracks={tracks} marks={marks}
    editing edit={()=>{}} close={saved=>{if(!saved)back()}} save={async(next,items)=>{
      await savePiece(next,items)
      updated(next)
      if (isDraft(next.xml)) back()
    }}/>
}
