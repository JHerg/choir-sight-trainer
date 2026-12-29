import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ChevronRight, Copy, Ellipsis, FileMusic, FilePlus2, Import, Lock, Pencil, Plus, ScanLine, Search, Trash2, X } from 'lucide-react'
import { entries, get, set } from 'idb-keyval'
import catalog from '../exercises.json'
import { decodeScore, maxScoreBytes, readEnsemble, type Ensemble } from '../core/musicXmlParser'
import evening from '../abend.musicxml?raw'
import { Reader } from './Reader'
import { NewSheet, Draft } from './NewSheet'
import { isDraft } from '../core/editor'
import {
  ALPHABET_BUCKETS,
  availableIndexLetters,
  filterPieces,
  sortPiecesAlphabetically,
  type IndexBucket,
} from '../core/libraryIndex'
import { findMatchingVersion, isScoreReadOnly } from '../core/scoreAccess'
import { removePieceFromSetlists, resolveSetlistVerses, setlistsContainingPiece, type Setlist } from '../core/setlists'
import { libraryStore, readLastPieceId, saveLastPieceId, saveLastSetlistId } from '../storage/preferences'
import { readSetlists } from '../storage/setlists'
import { usePreference } from './usePreference'
import { BottomSheet } from './BottomSheet'
import { ScanSheet } from './ScanSheet'
import { BackupSheet, SearchSheet } from './LibraryTools'
import { SetlistsView, type SetlistNavigation } from './SetlistsView'
import { musicAccept } from './libraryFiles'
import { deletePiece, duplicatePiece, editablePiece, ownPiece, readMarks, renamePiece, replacePieceVersion, type Piece } from '../storage/pieces'
import './library.css'

export type {Piece} from '../storage/pieces'
const keys = ['C','G','F'] as const
const demoPiece: Piece & { id: string } = { id: 'demo:abend', title: 'Abend am Fluss', xml: evening, builtIn: false }

interface PendingImport {
  existing:Piece & {id:string}
  title:string
  xml:string
  readOnly?:boolean
  score:Ensemble
  markCount:number
  hasSettings:boolean
}

export type LibraryTab = 'pieces' | 'setlists' | 'exercises'

export function Library({ back, initialTab = 'pieces' }: { back: () => void; initialTab?: LibraryTab }) {
  const filter=usePreference(libraryStore,'C' as const)
  const key=filter.value
  const [selected, select] = useState<Piece>()
  const [preview,setPreview] = useState(false)
  const [readerNotice, setReaderNotice] = useState('')
  const [saved, setSaved] = useState<Piece[]>([])
  const [setlists, setSetlists] = useState<Setlist[]>([])
  const [tab, setTab] = useState<LibraryTab>(initialTab)
  const [activeSetlistId, setActiveSetlistId] = useState<string>()
  const [setlistPlay, setSetlistPlay] = useState<{ setlistId: string; index: number; initialStand?: boolean }>()
  const [searchQuery, setSearchQuery] = useState('')
  const [activeLetter, setActiveLetter] = useState<IndexBucket | null>(null)
  const [azOpen, setAzOpen] = useState(false)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [addSheet, setAddSheet] = useState<'new' | 'scan' | 'search'>()
  const addMenuRef = useRef<HTMLDivElement>(null)
  const addBtnRef = useRef<HTMLButtonElement>(null)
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
    void readSetlists().then(lists => {
      if (!closed) setSetlists(lists)
    }).catch(() => {})
    return () => { closed = true }
  }, [])

  useEffect(() => {
    if (!addMenuOpen) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAddMenuOpen(false)
        addBtnRef.current?.focus()
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setAddMenuOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [addMenuOpen])

  const allSetlistPieces = useMemo(() => sortPiecesAlphabetically([...saved, demoPiece]), [saved])
  const availableLetters = useMemo(() => availableIndexLetters(saved), [saved])
  const filteredSaved = useMemo(
    () => filterPieces(saved, searchQuery, activeLetter),
    [saved, searchQuery, activeLetter],
  )
  const pieceById = useMemo(
    () => new Map(allSetlistPieces.filter(p => p.id).map(p => [p.id!, p])),
    [allSetlistPieces],
  )

  function openPiece(piece:Piece, isPreview=false, notice='', fromSetlist?:{setlistId:string,index:number,initialStand?:boolean}) {
    if (!piece.builtIn && piece.id) saveLastPieceId(piece.id)
    if (fromSetlist) saveLastSetlistId(fromSetlist.setlistId)
    setPreview(isPreview)
    setReaderNotice(notice)
    setSetlistPlay(fromSetlist)
    select(piece)
  }

  function openFromSetlist(list:Setlist, index:number, initialStand=false) {
    const entry=list.items[index]
    const piece=entry ? pieceById.get(entry.pieceId) : undefined
    if (!piece) return
    saveLastSetlistId(list.id)
    openPiece(piece, false, '', { setlistId: list.id, index, initialStand })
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
    setAddSheet(undefined)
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
    const affected = piece.id ? setlistsContainingPiece(setlists, piece.id) : []
    const setlistNote = affected.length === 1
      ? ' Es wird auch aus der Mappe „' + affected[0]!.name + '“ entfernt.'
      : affected.length > 1
        ? ' Es wird auch aus ' + affected.length + ' Mappen (' + affected.map(s => s.name).join(', ') + ') entfernt.'
        : ''
    if (!window.confirm('„'+piece.title+'“ mit allen Markierungen dauerhaft löschen?'+setlistNote)) return
    setLoading(true)
    try {
      await deletePiece(piece)
      if (piece.id && readLastPieceId() === piece.id) saveLastPieceId(undefined)
      setSaved(list=>list.filter(p=>p.id!==piece.id))
      if (piece.id) setSetlists(lists => removePieceFromSetlists(lists, piece.id!))
      setMessage('')
      closeMenu()
    } catch { setMessage('Das Stück konnte nicht gelöscht werden.') }
    finally { setLoading(false) }
  }

  const activeSetlistContext: SetlistNavigation | undefined = useMemo(() => {
    if (!setlistPlay) return undefined
    const list = setlists.find(s => s.id === setlistPlay.setlistId)
    if (!list) return undefined
    const resolved = list.items
      .map((item, rawIdx) => ({ item, rawIdx, piece: pieceById.get(item.pieceId) }))
      .filter((e): e is { item: Setlist['items'][number]; rawIdx: number; piece: Piece } => !!e.piece)
    const currentPos = resolved.findIndex(e => e.rawIdx === setlistPlay.index)
    if (currentPos < 0) return undefined
    const current = resolved[currentPos]!
    const { verses } = resolveSetlistVerses(current.item, current.piece.xml)
    return {
      setlistId: list.id,
      setlistName: list.name,
      index: currentPos,
      total: resolved.length,
      verses,
      transposeSemitones: current.item.transposeSemitones,
      onNavigate: (nextPos: number) => {
        const target = resolved[nextPos]
        if (!target) return
        openPiece(target.piece, false, '', { setlistId: list.id, index: target.rawIdx, initialStand: setlistPlay.initialStand })
      },
    }
  }, [setlistPlay, setlists, pieceById])

  if (selected && editablePiece(selected) && isDraft(selected.xml))
    return <Draft piece={selected} updated={updated} back={()=>{setSetlistPlay(undefined);select(undefined)}}/>
  if (selected) return <Reader piece={selected} updated={updated} preview={preview} notice={readerNotice}
    setlist={activeSetlistContext}
    initialStand={!!setlistPlay?.initialStand}
    onStandClose={setlistPlay?.initialStand ? () => {setPreview(false); setReaderNotice(''); setSetlistPlay(undefined); select(undefined)} : undefined}
    back={() => {setPreview(false); setReaderNotice(''); setSetlistPlay(undefined); select(undefined)}} resetFilter={()=>filter.save('C')} />
  return (
    <main className="library">
      <div className="library-head">
        <button className="icon-button" aria-label="Zum Probenraum" onClick={back}><ArrowLeft /></button>
        <h1 className="font-editorial">Deine Bibliothek</h1>
        <BackupSheet
          onRestore={pieces => setSaved(items => [...pieces, ...items])}
          onRestoreSetlists={() => void readSetlists().then(setSetlists).catch(() => {})}
        />
        <input ref={file} type="file" hidden accept={musicAccept()} onChange={event => {
          const picked = event.target.files?.[0]
          event.target.value = ''
          if (picked) void open(picked)
        }} />
      </div>
      {(loading || message) && <p role="status">{loading ? 'Partitur wird geöffnet …' : message}</p>}
      <div
        className="library-segment"
        role="group"
        aria-label="Bibliotheksansicht"
        style={{
          '--pill-count': 3,
          '--pill-index': tab === 'pieces' ? 0 : tab === 'setlists' ? 1 : 2,
        } as CSSProperties}
      >
        <button type="button" aria-pressed={tab === 'pieces'} onClick={() => { setAddMenuOpen(false); setTab('pieces') }}>
          Lieder
        </button>
        <button type="button" aria-pressed={tab === 'setlists'} onClick={() => { setAddMenuOpen(false); setTab('setlists') }}>
          Auftritte
        </button>
        <button type="button" aria-pressed={tab === 'exercises'} onClick={() => { setAddMenuOpen(false); setTab('exercises') }}>
          Übungen
        </button>
      </div>
      {tab === 'setlists' ? (
        <SetlistsView
          setlists={setlists}
          allPieces={allSetlistPieces}
          activeSetlistId={activeSetlistId}
          onSelectSetlist={id => {
            if (id) saveLastSetlistId(id)
            setActiveSetlistId(id)
          }}
          onChangeSetlists={setSetlists}
          onPiecesImported={(added, replaced) => {
            setSaved(prev => {
              const updatedById = new Map(replaced.map(p => [p.id, p]))
              const merged = prev.map(p => updatedById.get(p.id) ?? p)
              return [...added, ...merged]
            })
          }}
          onOpenFromSetlist={openFromSetlist}
        />
      ) : tab === 'exercises' ? (
        <section className="library-exercises" aria-label="Übungen und Beispielstück">
          <div className="key-choice" role="group" aria-label="Tonart">
            {keys.map(k => (
              <button key={k} type="button" aria-pressed={key === k} disabled={loading} onClick={() => filter.save(k)}>
                {k}-Dur
              </button>
            ))}
          </div>
          <div className="exercise-list">
            {catalog.filter(item => item.key === key).map(item => (
              <button type="button" className="piece-row" key={item.file} disabled={loading} onClick={() => void open(item)}>
                <span className="level">0{item.level}</span>
                <span>{item.title}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="example-piece-section">
            <h2 className="font-editorial">Beispielstück</h2>
            <p className="example-piece-sub">Zum Ausprobieren · 4-stimmig (SATB)</p>
            <button type="button" className="piece-row example-piece-row" disabled={loading} onClick={() => openPiece(demoPiece)}>
              <FileMusic size={20} aria-hidden="true" />
              <span className="example-piece-copy">
                <strong>Abend am Fluss</strong>
                <small>4-stimmiger Chorsatz (SATB)</small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : (
        <section className="library-pieces" aria-label="Eigene Lieder">
          <div className="library-actions">
            <div className="library-add-wrap" ref={addMenuRef}>
              <button
                ref={addBtnRef}
                type="button"
                className="setlist-pill-action primary-subtle library-add-btn"
                disabled={loading}
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                aria-controls="library-add-menu"
                onClick={() => setAddMenuOpen(v => !v)}
              >
                <Plus size={18} aria-hidden="true" />
                <span>Lied hinzufügen</span>
              </button>
              {addMenuOpen && (
                <div id="library-add-menu" className="library-add-menu" role="menu" aria-label="Lied hinzufügen">
                  <button type="button" role="menuitem" disabled={loading} onClick={() => { setAddMenuOpen(false); setAddSheet('new') }}>
                    <FilePlus2 size={19} aria-hidden="true" />
                    <span>Neues Blatt</span>
                  </button>
                  <button type="button" role="menuitem" disabled={loading} onClick={() => { setAddMenuOpen(false); setAddSheet('scan') }}>
                    <ScanLine size={19} aria-hidden="true" />
                    <span>Noten scannen</span>
                  </button>
                  <button type="button" role="menuitem" disabled={loading} onClick={() => { setAddMenuOpen(false); setAddSheet('search') }}>
                    <Search size={19} aria-hidden="true" />
                    <span>Noten im Netz suchen</span>
                  </button>
                  <button type="button" role="menuitem" disabled={loading} onClick={() => { setAddMenuOpen(false); pickScore() }}>
                    <Import size={19} aria-hidden="true" />
                    <span>Datei importieren</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {saved.length === 0 ? (
            <div className="library-empty-state">
              <p className="library-empty-lead">
                Noch keine eigenen Lieder. Lege dein erstes Blatt an, scanne Noten oder importiere eine MusicXML-Datei.
              </p>
              <div className="library-start-list">
                <button type="button" className="piece-row" disabled={loading} onClick={() => setAddSheet('new')}>
                  <FilePlus2 size={20} aria-hidden="true" /><span>Neues Blatt</span><ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="piece-row" disabled={loading} onClick={() => setAddSheet('scan')}>
                  <ScanLine size={20} aria-hidden="true" /><span>Noten scannen</span><ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="piece-row" disabled={loading} onClick={pickScore}>
                  <Import size={20} aria-hidden="true" /><span>Datei importieren</span><ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="piece-row" disabled={loading} onClick={() => setAddSheet('search')}>
                  <Search size={20} aria-hidden="true" /><span>Noten im Netz suchen</span><ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
              <button type="button" className="library-try-link" onClick={() => setTab('exercises')}>
                <span>Erst einmal ausprobieren? Zu Übungen &amp; Beispielstück</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="library-filter">
                <div className="library-filter-row">
                  <div className="library-search-box">
                    <Search size={18} className="library-search-icon" aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Lieder durchsuchen"
                      placeholder="Lied suchen …"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="icon-button library-search-clear"
                        aria-label="Suche leeren"
                        onClick={() => setSearchQuery('')}
                      >
                        <X size={18} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="library-az-toggle"
                    aria-expanded={azOpen}
                    aria-pressed={azOpen || activeLetter !== null}
                    aria-label={activeLetter ? `Buchstabenfilter A–Z, aktiv ${activeLetter}` : 'Buchstabenfilter A–Z'}
                    onClick={() => setAzOpen(open => !open)}
                  >
                    <span>A–Z{activeLetter ? ` · ${activeLetter}` : ''}</span>
                  </button>
                </div>
                {azOpen && (
                  <div className="az-grid" role="group" aria-label="Nach Anfangsbuchstaben filtern">
                    <button
                      type="button"
                      className="az-tile az-all"
                      aria-pressed={activeLetter === null}
                      onClick={() => setActiveLetter(null)}
                    >
                      Alle
                    </button>
                    {ALPHABET_BUCKETS.map(bucket => {
                      const hasItems = availableLetters.has(bucket)
                      const active = activeLetter === bucket
                      return (
                        <button
                          key={bucket}
                          type="button"
                          className="az-tile"
                          disabled={!hasItems && !active}
                          aria-pressed={active}
                          onClick={() => setActiveLetter(prev => (prev === bucket ? null : bucket))}
                        >
                          {bucket}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              {filteredSaved.length === 0 && (
                <div className="library-empty-filter" role="status">
                  <p>Keine Lieder für diese Auswahl gefunden.</p>
                  <button
                    type="button"
                    className="library-reset-filter"
                    onClick={() => { setSearchQuery(''); setActiveLetter(null) }}
                  >
                    Filter zurücksetzen
                  </button>
                </div>
              )}
              {filteredSaved.map(item => (
                <div className="own-row" key={item.id}>
                  <button className="piece-row" disabled={loading} onClick={() => openPiece(item)}>
                    <FileMusic size={20} /><span>{item.title}</span>
                    {item.readOnly && <Lock size={15} className="piece-lock" aria-label="Schreibgeschützt" />}
                    <ChevronRight size={18} />
                  </button>
                  {ownPiece(item) && (
                    <button
                      className="icon-button"
                      disabled={loading}
                      aria-label={item.title + ' verwalten'}
                      onClick={() => { setMenuPiece(item); setRenaming(false); setRenameValue(item.title); setRenameError('') }}
                    >
                      <Ellipsis size={19} />
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
      )}
      <NewSheet
        disabled={loading}
        dialogOpen={addSheet === 'new'}
        onDialogOpenChange={open => { if (!open) setAddSheet(undefined) }}
        open={piece => openScan(piece, false)}
      />
      <ScanSheet
        disabled={loading}
        dialogOpen={addSheet === 'scan'}
        onDialogOpenChange={open => { if (!open) setAddSheet(undefined) }}
        open={openScan}
        onImport={() => { setAddSheet(undefined); pickScore() }}
      />
      <SearchSheet
        dialogOpen={addSheet === 'search'}
        onDialogOpenChange={open => { if (!open) setAddSheet(undefined) }}
        onImport={() => { setAddSheet(undefined); pickScore() }}
        onScore={async picked => {
          const ok = await open(picked, true)
          if (ok) setAddSheet(undefined)
          return ok
        }}
      />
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
    </main>
  )
}
