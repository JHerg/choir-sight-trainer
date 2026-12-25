import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Copy, Ellipsis, FileMusic, Import, Lock, Pencil, Trash2 } from 'lucide-react'
import { entries, get, set } from 'idb-keyval'
import catalog from '../exercises.json'
import { decodeScore, maxScoreBytes, readEnsemble, type Ensemble } from '../core/musicXmlParser'
import evening from '../abend.musicxml?raw'
import { Reader } from './Reader'
import { NewSheet, Draft } from './NewSheet'
import { isDraft } from '../core/editor'
import { findMatchingVersion, isScoreReadOnly } from '../core/scoreAccess'
import { libraryStore, readLastPieceId, saveLastPieceId } from '../storage/preferences'
import { usePreference } from './usePreference'
import { BottomSheet } from './BottomSheet'
import { ScanSheet } from './ScanSheet'
import { BackupSheet, SearchSheet } from './LibraryTools'
import { musicAccept } from './libraryFiles'
import { deletePiece, duplicatePiece, editablePiece, ownPiece, readMarks, renamePiece, replacePieceVersion, type Piece } from '../storage/pieces'
import './library.css'

export type {Piece} from '../storage/pieces'
const keys = ['C','G','F'] as const

interface PendingImport {
  existing:Piece & {id:string}
  title:string
  xml:string
  readOnly?:boolean
  score:Ensemble
  markCount:number
  hasSettings:boolean
}

export function Library({ back }: { back: () => void }) {
  const filter=usePreference(libraryStore,'C' as const)
  const key=filter.value
  const [selected, select] = useState<Piece>()
  const [preview,setPreview] = useState(false)
  const [readerNotice, setReaderNotice] = useState('')
  const [saved, setSaved] = useState<Piece[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [menuPiece, setMenuPiece] = useState<Piece>()
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState('')
  const [pendingImport, setPendingImport] = useState<PendingImport>()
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

  function openPiece(piece:Piece, isPreview=false, notice='') {
    if (!piece.builtIn && piece.id) saveLastPieceId(piece.id)
    setPreview(isPreview)
    setReaderNotice(notice)
    select(piece)
  }

  async function saveNewPiece(title:string, xml:string, readOnly?:boolean) {
    const id='sheet:'+crypto.randomUUID()
    const piece:Piece={id,xml,title,builtIn:false,...(readOnly?{readOnly:true}:{})}
    setSaved(previous=>[piece,...previous])
    try { await set(id,piece) }
    catch { setMessage('Diese Partitur bleibt nur bis zum Verlassen der Bibliothek verfügbar.') }
    openPiece(piece)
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
      const readOnly=!builtIn && isScoreReadOnly(xml)?true:undefined
      if (!builtIn) {
        const match=findMatchingVersion(saved.filter(ownPiece),title,xml)
        if (match) {
          const [existingMarks,existingSettings]=await Promise.all([
            readMarks(match.id).catch(()=>[]),
            get<unknown>('choir-piece-v1:'+match.id).catch(()=>undefined),
          ])
          setPendingImport({
            existing:match,title,xml,readOnly,score,
            markCount:existingMarks.length,
            hasSettings:existingSettings!==undefined,
          })
          return true
        }
        await saveNewPiece(title,xml,readOnly)
        return true
      }
      const id='exercise:'+item.file
      openPiece({id,xml,title,builtIn:true})
      return true
    } catch (reason) {
      if (!fromSearch) setMessage(reason instanceof Error && reason.message.startsWith('Bitte') ? reason.message :
        'Partitur nicht lesbar. Bitte wähle eine MusicXML-Datei im Format XML oder MXL.')
      return false
    } finally { setLoading(false) }
  }

  async function confirmReplaceVersion() {
    if (!pendingImport) return
    setLoading(true)
    try {
      const {existing,title,xml,readOnly,score}=pendingImport
      const result=await replacePieceVersion(existing,{title,xml,readOnly},score)
      setSaved(list=>list.map(p=>p.id===result.piece.id?result.piece:p))
      setPendingImport(undefined)
      const keptLabel=result.keptMarks===1?'1 Markierung übernommen':result.keptMarks+' Markierungen übernommen'
      const notice=result.removedMarks>0
        ? keptLabel+', '+result.removedMarks+' außerhalb der neuen Taktzahl entfernt.'
        : result.keptMarks>0
          ? 'Neue Fassung übernommen · '+(result.keptMarks===1?'1 Markierung behalten.':result.keptMarks+' Markierungen behalten.')
          : 'Neue Fassung übernommen.'
      setMessage('')
      openPiece(result.piece,false,notice)
    } catch {
      setMessage('Die neue Fassung konnte nicht gespeichert werden.')
      setPendingImport(undefined)
    } finally { setLoading(false) }
  }

  async function confirmImportAsNew() {
    if (!pendingImport) return
    setLoading(true)
    try {
      const {title,xml,readOnly}=pendingImport
      setPendingImport(undefined)
      await saveNewPiece(title,xml,readOnly)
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

  if (selected && editablePiece(selected) && isDraft(selected.xml))
    return <Draft piece={selected} updated={updated} back={()=>select(undefined)}/>
  if (selected) return <Reader piece={selected} updated={updated} preview={preview} notice={readerNotice}
    back={() => {setPreview(false); setReaderNotice(''); select(undefined)}} resetFilter={()=>filter.save('C')} />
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
        <FileMusic size={20} /><span>{item.title}</span>
        {item.readOnly && <Lock size={15} className="piece-lock" aria-label="Schreibgeschützt"/>}
        <ChevronRight size={18} />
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
            {menuPiece.readOnly && <p className="readonly-badge">
              <Lock size={15} aria-hidden="true"/> Schreibgeschützt · Duplizieren erstellt eine bearbeitbare Kopie.
            </p>}
            {editablePiece(menuPiece) && <button className="piece-row" disabled={loading} onClick={()=>{setRenameValue(menuPiece.title);setRenameError('');setRenaming(true)}}>
              <Pencil size={20}/><span>Umbenennen</span>
            </button>}
            <button className="piece-row" disabled={loading} onClick={()=>void duplicate(menuPiece)}>
              <Copy size={20}/><span>Duplizieren</span>
            </button>
            <button className="piece-row" disabled={loading} onClick={()=>void remove(menuPiece)}>
              <Trash2 size={20}/><span>Löschen</span>
            </button>
          </div>
        ))}
      </BottomSheet>
      <BottomSheet title="Neue Fassung erkannt"
        open={!!pendingImport} onOpenChange={open=>{if(!open && !loading) setPendingImport(undefined)}}>
        {pendingImport && <div className="version-sheet">
          <p>„{pendingImport.existing.title}“ ist bereits in deiner Bibliothek.</p>
          <p className="version-detail">
            {pendingImport.markCount>0 && pendingImport.hasSettings
              ? (pendingImport.markCount===1?'Deine Markierung':'Deine '+pendingImport.markCount+' Markierungen')+' und Stück-Einstellungen bleiben erhalten.'
              : pendingImport.markCount>0
                ? (pendingImport.markCount===1?'Deine Markierung bleibt':'Deine '+pendingImport.markCount+' Markierungen bleiben')+' erhalten.'
                : pendingImport.hasSettings
                  ? 'Deine Stück-Einstellungen (Stimme, Mixer, Loop) bleiben erhalten.'
                  : 'Ersetzt die bisherige Fassung ohne doppelten Eintrag.'}
          </p>
          <button type="button" className="primary" disabled={loading} onClick={()=>void confirmReplaceVersion()}>
            {pendingImport.markCount>0?'Bestehendes Stück ersetzen & Markierungen behalten':'Bestehendes Stück ersetzen'}
          </button>
          <button type="button" className="file-action" disabled={loading} onClick={()=>void confirmImportAsNew()}>
            Als neues Stück anlegen
          </button>
          <button type="button" className="version-cancel" disabled={loading} onClick={()=>setPendingImport(undefined)}>
            Abbrechen
          </button>
        </div>}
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
