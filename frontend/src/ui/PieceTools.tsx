import { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronDown, Download, Pencil, Share2, Trash2, Volume2 } from 'lucide-react'
import { annotationAfterDelete, checkReport, correct, durations, inspectBar, pitchMidi, pitchName, shiftPitch,
  type Change, type Pitch, type Selection } from '../core/editor'
import type { ChoirTrack } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import { NotePreview } from '../audio/notePreview'
import { ownPiece, type Piece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { ScanSheet } from './ScanSheet'
import { download, musicFile, shareOrDownload } from './libraryFiles'
import './editor.css'

type Mark = ScoreAnnotation
interface Tools {
  legacyScan?:boolean
  piece:Piece
  marks:Mark[]
  editing:boolean
  edit:(enabled:boolean)=>void
  save:(next:Piece,marks:Mark[])=>Promise<void>
}

export function PieceMenu({piece,legacyScan,marks,editing,edit,save,jump,disabled}:Tools & {jump:(n:number)=>void,disabled:boolean}) {
  const [open,setOpen]=useState(false)
  const [error,setError]=useState('')
  const own=ownPiece(piece)
  return <BottomSheet title="Stück" open={open} onOpenChange={setOpen}
    trigger={<button className="piece-title" aria-label="Stück-Menü" disabled={disabled}>
      <span className="font-editorial">{piece.title}</span><ChevronDown size={18}/></button>}>
    <div className="piece-menu">
      {legacyScan ? <p>Für Korrekturen und weitere Seiten bitte dieses ältere Stück neu scannen. Der Export enthält den ursprünglichen Scan.</p> :
      <button className="piece-row" aria-pressed={editing} onClick={()=>{edit(!editing);setOpen(false)}}>
        <Pencil size={20}/><span>{editing?'Bearbeiten beenden':own?'Korrektur & Bleistift':'Bleistift & Lesezeichen'}</span>
      </button>}
      {own && <>
        {!legacyScan && <ScanSheet existing={piece} disabled={disabled} open={async next=>{await save(next,marks);setOpen(false)}}/>}
        <button className="piece-row" onClick={()=>download(musicFile(piece))}><Download size={20}/><span>MusicXML exportieren</span></button>
        <button className="piece-row" onClick={()=>void shareOrDownload(musicFile(piece))
          .catch(()=>setError('Die Datei konnte nicht gespeichert werden.'))}>
          <Share2 size={20}/><span>Teilen</span>
        </button>
        <p>MusicXML enthält deine Notenkorrekturen. Für Markierungen und Einstellungen nutze „Bibliothek sichern“.</p>
        {piece.report?.manuallyVerified && <p>Partitur geprüft</p>}
      </>}
      <h3>Markierungen</h3>
      {!!marks.length && <button className="piece-row" onClick={()=>{jump(1);setOpen(false)}}>Zum Anfang</button>}
      {!marks.length && <p>Aktiviere den Bleistift und tippe im Notenbild auf eine Stelle.</p>}
      {marks.map(m=><div key={m.id} className="mark-row">
        <button onClick={()=>{jump(m.measure);setOpen(false)}}><Bookmark size={18}/>Takt {m.measure} · {m.label}</button>
        <button aria-label={'Markierung löschen · '+m.label} onClick={()=>void save(piece,marks.filter(item=>item!==m))
          .catch(()=>setError('Markierung konnte nicht gelöscht werden.'))}><Trash2 size={18}/></button>
      </div>)}
      {error && <p role="alert">{error}</p>}
    </div>
  </BottomSheet>
}

interface EditorProps extends Tools {
  at:Selection
  tracks:ChoirTrack[]
  close:()=>void
}

export function BarEditor({at,piece,tracks,marks,editing,edit,save,close}:EditorProps) {
  const [open,setOpen]=useState(true)
  const bar=useMemo(()=>inspectBar(piece.xml,at),[piece.xml,at])
  const [index,select]=useState(Math.max(0,bar.items.findIndex(n=>n.slot===at.index)))
  const [change,setChange]=useState<Change>({})
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [label,setLabel]=useState('')
  const audio=useRef(new NotePreview())
  useEffect(()=>()=>audio.current.close(),[])
  const item=bar.items[index]
  const after=item && change.beats ? bar.actual+(change.beats-item.beats)*bar.unit/4 : undefined
  const pitch=change.pitch===undefined ? item?.pitch : change.pitch
  const track=tracks.find(t=>t.id===at.track)!
  const warnings=piece.report?.flaggedMeasures.filter(i=>i.measure===at.measure && (!i.voiceId||i.voiceId===bar.part))??[]
  const reasons=warnings.map(i=>/Taktsumme|statt .*Schläge/.test(i.reason) && bar.mismatch ? bar.message : i.reason)
  const atNote={...at,index}
  const own=ownPiece(piece)
  const action=own?'Korrektur aktivieren':'Bleistift aktivieren'
  const audition=(p:Pitch)=>void audio.current.play(pitchMidi(p)).catch(()=>setError('Ton konnte nicht abgespielt werden.'))
  function adjust(p:Pitch|null) {
    setChange({...change,pitch:p})
    if (p) audition(p)
  }
  async function commit(job:()=>Promise<void>) {
    setBusy(true)
    setError('')
    try { await job(); setOpen(false) }
    catch (e) { setError(e instanceof Error?e.message:'Speichern fehlgeschlagen.'); setBusy(false) }
  }
  function apply(remove=false) {
    void commit(async()=>{
      const xml=remove || Object.keys(change).length ? correct(piece.xml,atNote,remove?{remove:true}:change) : piece.xml
      const report=piece.report?checkReport(piece.report,xml,atNote,true):undefined
      await save({...piece,xml,report},remove?annotationAfterDelete(marks,atNote):marks)
    })
  }
  function annotate(type:Mark['type']) {
    const noteId=type==='breath_mark' ? at.track+':'+index : undefined
    const mark:Mark={id:crypto.randomUUID(),type,measure:at.measure,noteId,
      label:type==='breath_mark'?'V':label.trim()||'Einstieg'}
    void commit(()=>save(piece,[...marks,mark]))
  }

  return <BottomSheet title={'Takt '+at.measure+' · '+track.label} open={open}
    onOpenChange={value=>{if(!busy)setOpen(value)}} onClosed={close}>
    <fieldset className="editor" disabled={busy}>
      {reasons.map((r,i)=><p key={i} className="bar-issue">{r}</p>)}
      {!editing ? <button className="primary" onClick={()=>edit(true)}><Pencil size={18}/>{action}</button> : <>
        {bar.expected>0 && !reasons.includes(bar.message) && <p className={bar.mismatch?'bar-issue':''}>{bar.message}</p>}
        {item && <label>Auswahl<select value={index} onChange={e=>{select(Number(e.target.value));setChange({});setError('')}}>
          {bar.items.map((n,i)=><option key={i} value={i}>{i+1} · {pitchName(n.pitch)}</option>)}
        </select></label>}
        {own && item && <>
          {pitch && <div className="pitch-edit">
            <button aria-label="Halbton tiefer" onClick={()=>adjust(shiftPitch(pitch,-1))}>−</button>
            <button aria-label="Ton vorhören" onClick={()=>audition(pitch)}><Volume2 size={20}/>{pitchName(pitch)}</button>
            <button aria-label="Halbton höher" onClick={()=>adjust(shiftPitch(pitch,1))}>+</button>
          </div>}
          {pitch && <label>Vorzeichen<select value={pitch.alter} onChange={e=>adjust({...pitch,alter:Number(e.target.value)})}>
            <option value="-2">𝄫 Doppel-B</option><option value="-1">♭ B</option>
            <option value="0">♮ Auflösen</option><option value="1">♯ Kreuz</option><option value="2">𝄪 Doppelkreuz</option>
          </select></label>}
          <label>Notenwert<select value={change.beats??item.beats} onChange={e=>setChange({...change,beats:Number(e.target.value)})}>
            {!durations.some(([n])=>n===item.beats||n*1.5===item.beats) && <option value={item.beats}>Originalwert</option>}
            {durations.flatMap(([n,,name])=>[<option key={n} value={n}>{name}</option>,
              <option key={n*1.5} value={n*1.5}>{name} · punktiert</option>])}
          </select></label>
          {after!==undefined && <p role="status">Neue Taktsumme · {after.toLocaleString('de-DE')} von {bar.expected} Schlägen</p>}
          {tracks.length>1 && <label>Stimme<select value={change.swap??''} onChange={e=>setChange({...change,swap:e.target.value})}>
            <option value="">{track.label}</option>
            {tracks.filter(t=>item.swaps.includes(t.id)).map(t=><option key={t.id} value={t.id}>Tauschen mit {t.label}</option>)}
          </select></label>}
          {change.swap && <p>Beim Tausch wechseln Ton oder Pause mit der anderen Stimme am gleichen Einsatz. Die Notenwerte bleiben am jeweiligen Platz.</p>}
          <div className="editor-pair">
            <button onClick={()=>adjust(pitch?null:{step:'C',octave:track.clef==='bass'?3:4,alter:0})}>
              {pitch?'In Pause ändern':'In Note ändern'}</button>
            <button className="remove-event" onClick={()=>apply(true)}><Trash2 size={16}/>Löschen</button>
          </div>
          <button className="primary" onClick={()=>apply()}>Geprüft speichern</button>
        </>}
        {!item && <p>In dieser Stimme liegt hier kein eigener Einsatz.</p>}
        <div className="editor-pair">
          <button disabled={!item} onClick={()=>annotate('breath_mark')}>V · Atemzeichen</button>
          <button onClick={()=>annotate('bookmark')}><Bookmark size={16}/>Lesezeichen</button>
        </div>
        <input aria-label="Text der Markierung" placeholder="Refrain, leiser singen …" maxLength={48} value={label} onChange={e=>setLabel(e.target.value)}/>
        <button disabled={!label.trim()} onClick={()=>annotate('pencil_note')}>Taktnotiz setzen</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </BottomSheet>
}
