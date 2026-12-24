import { useState } from 'react'
import { Bookmark, Download, Ellipsis, Maximize, Pencil, Printer, Share2, Trash2 } from 'lucide-react'
import type { LoopRange } from '../core/choirEditor'
import type { ScoreAnnotation } from '../core/types'
import { ownPiece, type Piece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { ScanSheet } from './ScanSheet'
import { PrintOptions, type PrintSelection } from './PrintOptions'
import { MusicStand } from './MusicStand'
import { download, musicFile, shareOrDownload } from './libraryFiles'
import './editor.css'

type Mark = ScoreAnnotation
export interface Tools {
  legacyScan?:boolean
  piece:Piece
  marks:Mark[]
  editing:boolean
  edit:(enabled:boolean)=>void
  save:(next:Piece,marks:Mark[],loop?:LoopRange)=>Promise<void>
}

export function PieceMenu({piece,legacyScan,marks,editing,edit,save,jump,disabled,selection,xml,tracks}:Tools & {
  jump:(n:number)=>void,disabled:boolean,selection:PrintSelection,xml:string,tracks:string[]
}) {
  const [open,setOpen]=useState(false)
  const [stand,setStand]=useState(false)
  const [printing,setPrinting]=useState(false)
  const [error,setError]=useState('')
  const own=ownPiece(piece)
  const shareable=!piece.builtIn
  function close() {setPrinting(false);setOpen(false)}
  return <>
    {stand && !editing && <MusicStand xml={xml} marks={marks} tracks={tracks} close={()=>setStand(false)}/>}
    <BottomSheet title={printing?'Drucken / PDF':piece.title} open={open} onOpenChange={value=>value?setOpen(true):close()}
    trigger={<button className="more-button" disabled={disabled}>
      <Ellipsis size={18}/><span>Mehr</span></button>}>
    {printing && !editing?<PrintOptions piece={piece} marks={marks} selection={selection} close={close}/>:<div className="piece-menu">
      {!editing && <button className="piece-row" onClick={()=>{close();setStand(true)}}>
        <Maximize size={20}/><span>Notenständer</span>
      </button>}
      {!editing && <button className="piece-row" onClick={()=>setPrinting(true)}>
        <Printer size={20}/><span>Drucken / PDF</span>
      </button>}
      {legacyScan ? <p>Für Korrekturen und weitere Seiten bitte dieses ältere Stück neu scannen. Der Export enthält den ursprünglichen Scan.</p> :
      <button className="piece-row" aria-pressed={editing} onClick={()=>{edit(!editing);setOpen(false)}}>
        <Pencil size={20}/><span>{editing?'Bearbeiten beenden':own?'Bearbeiten':'Bleistift & Lesezeichen'}</span>
      </button>}
      {shareable && <>
        <button className="piece-row" onClick={()=>void shareOrDownload(musicFile(piece))
          .catch(()=>setError('Die Datei konnte nicht gespeichert werden.'))}>
          <Share2 size={20}/><span>Teilen</span>
        </button>
        <button className="piece-row" onClick={()=>download(musicFile(piece))}><Download size={20}/><span>MusicXML exportieren</span></button>
        {own && !legacyScan && <ScanSheet existing={piece} disabled={disabled} open={async next=>{await save(next,marks);setOpen(false)}}/>}
        {own && <p>MusicXML enthält deine Notenkorrekturen. Für Markierungen und Einstellungen nutze „Bibliothek sichern“.</p>}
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
    </div>}
    </BottomSheet>
  </>
}
