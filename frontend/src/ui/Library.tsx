import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Copy, Ellipsis, FileMusic, Import, Pencil, Trash2 } from 'lucide-react'
import { entries, set } from 'idb-keyval'
import catalog from '../exercises.json'
import { decodeScore, maxScoreBytes, readEnsemble } from '../core/musicXmlParser'
import evening from '../abend.musicxml?raw'
import { Reader } from './Reader'
import { NewSheet, Draft } from './NewSheet'
import { isDraft } from '../core/editor'
import { libraryStore, readLastPieceId, saveLastPieceId } from '../storage/preferences'
import { usePreference } from './usePreference'
import { BottomSheet } from './BottomSheet'
import { ScanSheet } from './ScanSheet'
import { BackupSheet, SearchSheet } from './LibraryTools'
import { musicAccept } from './libraryFiles'
import { deletePiece, duplicatePiece, ownPiece, renamePiece, type Piece } from '../storage/pieces'
import './library.css'

export type {Piece} from '../storage/pieces'
const keys = ['C','G','F'] as const

export function Library({ back }: { back: () => void }) {
  const filter=usePreference(libraryStore,'C' as const)
  const key=filter.value
  const [selected, select] = useState<Piece>()
  const [preview,setPreview] = useState(false)
  const [saved, setSaved] = useState<Piece[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [menuPiece, setMenuPiece] = useState<Piece>()
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const pickScore=()=>file.current?.click()
  function closeMenu() {
    setMenuPiece(undefined)
    setRenaming(false)
    setRenameValue('')
    setRenameError('')
  }
  useEffect(() => {
    let closed = false
    void Promise.resolve().then(() => entries<string, Piece>()).then(items => {
      if (!closed) setSaved(items.filter(([id]) => String(id).startsWith('sheet:')).map(([id,piece]) => ({...piece,id})))
    }).catch(() => {})
    return () => { closed = true }
  }, [])

  function openPiece(piece:Piece, isPreview=false) {
    if (!piece.builtIn && piece.id) saveLastPieceId(piece.id)
    setPreview(isPreview)
    select(piece)
  }

  async function open(item: File | typeof catalog[number],fromSearch=false) {
    setLoading(true)
    setMessage('')
    try {
      const builtIn = 'file' in item
      if (!builtIn && item.size > maxScoreBytes) throw Error('Bitte wähle eine Datei bis 5 MB.')
      const data = builtIn ? await fetch(import.meta.env.BASE_URL+'exercises/'+item.file) : item
      const xml = decodeScore(new Uint8Array(await data.arrayBuffer()))
      const score = readEnsemble(xml)
      const title = builtIn ? item.title + ' · ' + key + '-Dur' : score.title || item.name.replace(/\.[^.]+$/, '')
      const previous=!builtIn && saved.find(p=>p.xml===xml)
      if (previous) { openPiece(previous); return true }
      const id=builtIn?'exercise:'+item.file:'sheet:'+crypto.randomUUID()
      const piece = {id,xml, title, builtIn}
      if (!builtIn) {
        setSaved(previous => [piece,...previous])
        try { await set(id,piece) }
        catch { setMessage('Diese Partitur bleibt nur bis zum Verlassen der Bibliothek verfügbar.') }
      }
      openPiece(piece)
      return true
    } catch (reason) {
      if (!fromSearch) setMessage(reason instanceof Error && reason.message.startsWith('Bitte') ? reason.message :
        'Partitur nicht lesbar. Bitte wähle eine MusicXML-Datei im Format XML oder MXL.')
      return false
    } finally { setLoading(false) }
  }

  async function openScan(piece:Piece, scanned=true) {
    try { await set(piece.id!,piece) }
    catch { throw Error('Speichern fehlgeschlagen. Prüfe den freien Speicher und versuche es erneut.') }
    setMessage('')
    setSaved(previous=>[piece,...previous])
    openPiece(piece,scanned)
  }

  function updated(piece:Piece) {
    setSaved(list=>list.map(p=>p.id===piece.id?piece:p))
    select(piece)
  }
  async function submitRename(piece:Piece) {
    const trimmed=renameValue.trim()
    if (!trimmed) { setRenameError('Bitte gib einen Titel ein.'); return }
    setLoading(true)
    setRenameError('')
    try {
      const next=await renamePiece(piece,trimmed)
      setSaved(list=>list.map(p=>p.id===next.id?next:p))
      setMessage('')
      closeMenu()
    } catch (reason) {
      setRenameError(reason instanceof Error?reason.message:'Das Stück konnte nicht umbenannt werden.')
    } finally { setLoading(false) }
  }
  async function duplicate(piece:Piece) {
    setLoading(true)
    try {
      const copy=await duplicatePiece(piece,saved.map(p=>p.title))
      setSaved(list=>[copy,...list])
      setMessage('')
      closeMenu()
    } catch {
      setMessage('Das Stück konnte nicht dupliziert werden.')
      closeMenu()
    } finally { setLoading(false) }
  }
  async function remove(piece:Piece) {
    if (!window.confirm('„'+piece.title+'“ mit allen Markierungen dauerhaft löschen?')) return
    setLoading(true)
    try {
      await deletePiece(piece)
      if (piece.id && readLastPieceId() === piece.id) saveLastPieceId(undefined)
      setSaved(list=>list.filter(p=>p.id!==piece.id))
      setMessage('')
      closeMenu()
    } catch { setMessage('Das Stück konnte nicht gelöscht werden.') }
    finally { setLoading(false) }
  }

  if (selected && ownPiece(selected) && isDraft(selected.xml))
    return <Draft piece={selected} updated={updated} back={()=>select(undefined)}/>
  if (selected) return <Reader piece={selected} updated={updated} preview={preview} back={() => {setPreview(false); select(undefined)}} resetFilter={()=>filter.save('C')} />
  return (
    <main className="library">
      <div className="library-head">
        <button className="icon-button" aria-label="Zum Probenraum" onClick={back}><ArrowLeft /></button>
        <h1 className="font-editorial">Deine Bibliothek</h1>
        <button className="import" aria-label="MusicXML importieren" disabled={loading} onClick={pickScore}>
          <Import size={20} /><span>Importieren</span>
        </button>
        <input ref={file} type="file" hidden accept={musicAccept()} onChange={event => {
          const picked = event.target.files?.[0]
          event.target.value = ''
          if (picked) void open(picked)
        }} />
      </div>
      {(loading || message) && <p role="status">{loading ? 'Partitur wird geöffnet …' : message}</p>}
      <h2 className="font-editorial">Chorprobe</h2>
      <button className="piece-row" disabled={loading} onClick={()=>openPiece({id:'demo:abend',title:'Abend am Fluss',xml:evening,builtIn:false})}>
        <FileMusic size={20}/><span>Abend am Fluss · SATB</span><ChevronRight size={18}/>
      </button>
      <div className="owned-heading">
        <h2 className="font-editorial">Eigene Partituren</h2>
        <BackupSheet onRestore={pieces=>setSaved(items=>[...pieces,...items])}/>
      </div>
      <NewSheet disabled={loading} open={piece=>openScan(piece,false)}/>
      <ScanSheet open={openScan} disabled={loading} onImport={pickScore}/>
      <SearchSheet onImport={pickScore} onScore={file=>open(file,true)}/>
      {!saved.length && <p>Über „Importieren“ öffnest du .mxl-, .musicxml- oder .xml-Dateien.</p>}
      {saved.map(item => <div className="own-row" key={item.id}>
        <button className="piece-row" disabled={loading} onClick={() => openPiece(item)}>
        <FileMusic size={20} /><span>{item.title}</span><ChevronRight size={18} />
        </button>
        {ownPiece(item) && <button className="icon-button" disabled={loading} aria-label={item.title+' verwalten'}
          onClick={()=>{setMenuPiece(item);setRenaming(false);setRenameValue(item.title);setRenameError('')}}>
          <Ellipsis size={19}/>
        </button>}
      </div>)}
      <BottomSheet title={renaming?'Partitur umbenennen':menuPiece?.title??''}
        open={!!menuPiece} onOpenChange={open=>{if(!open && !loading) closeMenu()}}>
        {menuPiece && (renaming ? (
          <form className="rename-form" onSubmit={event=>{event.preventDefault();void submitRename(menuPiece)}}>
            <input aria-label="Neuer Titel" autoFocus maxLength={120} placeholder="Titel deines Stücks"
              value={renameValue} onChange={e=>{setRenameValue(e.target.value);setRenameError('')}}/>
            {renameError && <p role="alert">{renameError}</p>}
            <div className="rename-actions">
              <button type="button" disabled={loading} onClick={()=>{setRenaming(false);setRenameError('')}}>Abbrechen</button>
              <button type="submit" className="primary" disabled={!renameValue.trim()||loading}>Speichern</button>
            </div>
          </form>
        ) : (
          <div className="piece-menu">
            <button className="piece-row" disabled={loading} onClick={()=>{setRenameValue(menuPiece.title);setRenameError('');setRenaming(true)}}>
              <Pencil size={20}/><span>Umbenennen</span>
            </button>
            <button className="piece-row" disabled={loading} onClick={()=>void duplicate(menuPiece)}>
              <Copy size={20}/><span>Duplizieren</span>
            </button>
            <button className="piece-row" disabled={loading} onClick={()=>void remove(menuPiece)}>
              <Trash2 size={20}/><span>Löschen</span>
            </button>
          </div>
        ))}
      </BottomSheet>
      <h2 className="font-editorial">Übungen</h2>
      <div className="key-choice" role="group" aria-label="Tonart">
        {keys.map(k => <button key={k} aria-pressed={key === k} disabled={loading}
          onClick={() => filter.save(k)}>{k}-Dur</button>)}
      </div>
      {catalog.filter(item => item.key === key).map(item =>
        <button className="piece-row" key={item.file} disabled={loading} onClick={() => void open(item)}>
          <span className="level">0{item.level}</span>
          <span>{item.title}</span>
          <ChevronRight size={18} />
        </button>
      )}
    </main>
  )
}
