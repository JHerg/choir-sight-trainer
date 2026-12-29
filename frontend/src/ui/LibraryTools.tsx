import { useEffect, useRef, useState } from 'react'
import { Archive, Check, ChevronRight, Copy, Download, ExternalLink, Import, Search, Upload } from 'lucide-react'
import { entries } from 'idb-keyval'
import { buildBackup, previewBackup, restoreMissing } from '../storage/libraryBackup'
import type { Piece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { shareOrDownload } from './libraryFiles'
import { downloadScore, searchScores, searchSources, type ScoreFile } from './scoreSearch'

type ImportProps={onImport:()=>void}

function ImportButton({onImport}:ImportProps) {
  return <button className="file-action" onClick={onImport}><Import size={18}/>Importieren</button>
}

function Command({text}:{text:string}) {
  const [feedback,setFeedback]=useState('')
  useEffect(()=>{
    if(!feedback) return
    const timer=setTimeout(()=>setFeedback(''),2200)
    return ()=>clearTimeout(timer)
  },[feedback])
  async function copy(){
    try { await navigator.clipboard.writeText(text); setFeedback('Kopiert') }
    catch { setFeedback('Zum Kopieren den Befehl gedrückt halten.') }
  }
  return <>
    <div className="scan-command">
      <code>{text}</code>
      <button aria-label={text+' kopieren'} onClick={copy}>
        {feedback==='Kopiert'?<Check size={18}/>:<Copy size={18}/>}
      </button>
    </div>
    <span role="status">{feedback}</span>
  </>
}

export function ScanGuide({onImport}:ImportProps) {
  return <div className="scan-guide">
    <details>
      <summary>So scannst du neue Blätter am PC</summary>
      <ol>
        <li>Starte Docker Desktop. Öffne im <strong>Hauptordner des Projekts</strong> ein Terminal oder die Eingabeaufforderung. Starte dort den Scan-Dienst.
          <Command text="docker compose up -d"/>
        </li>
        <li>Starte die lokale App im selben Terminal und lass es geöffnet.
          <Command text="npm --prefix frontend run dev:lan"/>
        </li>
        <li>Öffne die App <strong>im Browser</strong>. Am PC funktioniert meist dieser Link.
          <a className="scan-local-link" href="https://localhost:5173/" target="_blank" rel="noopener noreferrer">
            https://localhost:5173/ <ExternalLink size={16} aria-hidden="true"/>
          </a>
          Falls im Terminal unter „Local“ eine andere Adresse steht, öffne diese. Am Smartphone im selben WLAN öffnest du im Browser die WLAN-Adresse unter „Network“. Wähle in der Bibliothek „Noten scannen“.
        </li>
        <li>Wähle im Stück-Menü „Teilen“ oder „MusicXML exportieren“. Öffne die Datei hier über „Importieren“. Für mehrere Stücke nutze „Sicherung“ in beiden Bibliotheken.</li>
      </ol>
    </details>
    <ImportButton onImport={onImport}/>
  </div>
}

type SearchProps=ImportProps & {onScore:(file:File)=>Promise<boolean>}
type Matches=Awaited<ReturnType<typeof searchScores>>

function SearchForm({onImport,onScore}:SearchProps) {
  const [query,setQuery]=useState('')
  const [choir,setChoir]=useState(true)
  const [online,setOnline]=useState(navigator.onLine)
  const [matches,setMatches]=useState<Matches>()
  const [limit,setLimit]=useState(5)
  const [busy,setBusy]=useState<'search'|'import'>()
  const [message,setMessage]=useState('')
  const pending=useRef<AbortController|null>(null)
  const box=useRef<HTMLInputElement>(null)

  function clearResults() {
    pending.current?.abort()
    pending.current=null
    setBusy(undefined)
    setMessage('')
    setMatches(undefined)
    setLimit(5)
  }

  useEffect(()=>{
    function update() {
      if (!navigator.onLine) clearResults()
      setOnline(navigator.onLine)
    }
    window.addEventListener('online',update)
    window.addEventListener('offline',update)
    return ()=>{
      pending.current?.abort()
      window.removeEventListener('online',update)
      window.removeEventListener('offline',update)
    }
  },[])

  async function run(file?:ScoreFile) {
    const title=query.trim()
    if (!online || !title || pending.current) return
    if (!file) clearResults()
    box.current?.blur()
    const controller=new AbortController()
    pending.current=controller
    const timeout=setTimeout(()=>controller.abort(),12000)
    setBusy(file?'import':'search')
    setMessage('')
    try {
      if (file) {
        const score=await downloadScore(file,controller.signal)
        if (pending.current===controller && !await onScore(score)) setMessage('Die Notendatei ist nicht lesbar.')
      } else {
        const result=await searchScores(title,choir,controller.signal)
        if (pending.current!==controller) return
        setMatches(result)
        if (result.unavailable) setMessage(result.unavailable+' ist gerade nicht erreichbar. Die externen Links bleiben verfügbar.')
        else if (!result.files.length && !result.pages.length)
          setMessage('Keine Treffer. '+(choir?'Versuche es ohne Chorfilter oder über die Links unten.':'Probiere die Links unten.'))
      }
    } catch {
      if (pending.current===controller) setMessage(file?'Import fehlgeschlagen. Bitte versuche es erneut.':
        'Suche fehlgeschlagen. Versuche es erneut oder nutze die Links unten.')
    } finally {
      clearTimeout(timeout)
      if (pending.current===controller) {
        pending.current=null
        setBusy(undefined)
      }
    }
  }

  const links=(sources:ReturnType<typeof searchSources>)=>sources.map(source=>
    <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer">
      <span>{source.name}<small>{source.hint}</small></span><ExternalLink size={18}/>
    </a>)

  return <div className="score-search">
    <form onSubmit={event=>{event.preventDefault(); void run()}}>
      <label htmlFor="score-query">Titel oder Komponist</label>
      <div className="search-entry">
        <input ref={box} id="score-query" type="search" enterKeyHint="search" spellCheck={false}
          value={query} disabled={busy==='import'} placeholder="z. B. Bach"
          onChange={event=>{clearResults(); setQuery(event.target.value)}}/>
        <button type="submit" disabled={!online || !query.trim() || !!busy}>Suchen</button>
      </div>
      <button type="button" className="choir-filter" role="switch" aria-checked={choir} disabled={busy==='import'}
        onClick={()=>{clearResults(); setChoir(!choir)}}>
        SATB / Chor<span className="switch"/>
      </button>
    </form>
    <p role="status">{!online?'Für die Suche und die externen Seiten brauchst du eine Internetverbindung.':
      busy==='search'?'Suche läuft …':busy==='import'?'Partitur wird importiert …':message ||
      (!matches?'Die Suche prüft Bachs Choräle und sendet den Suchbegriff für weitere Werkseiten an Wikidata.':'')}</p>
    {matches && matches.files.length>0 && <>
      <h3>Kostenlose MusicXML-Dateien</h3>
      {matches.files.slice(0,limit).map(file=>
        <button key={file.id} className="search-file" disabled={!!busy} onClick={()=>void run(file)}>
          <span>{file.title}<small>J. S. Bach · Chorale-Corpus · {file.id}</small></span>
          <span>Importieren</span>
        </button>)}
      {matches.files.length>limit && <button className="search-more" onClick={()=>setLimit(limit+5)}>Weitere Treffer anzeigen</button>}
    </>}
    {matches && matches.pages.length>0 && <>
      <h3>Werkseiten</h3>
      {links(matches.pages)}
    </>}
    <h3>Extern weitersuchen</h3>
    {links(searchSources(query,choir))}
    <p>Lade dort eine .mxl-, .musicxml- oder .xml-Datei herunter und öffne sie anschließend hier über „Importieren“.</p>
    <ImportButton onImport={onImport}/>
  </div>
}

export function SearchSheet({dialogOpen,onDialogOpenChange,...props}:SearchProps & {dialogOpen?:boolean,onDialogOpenChange?:(open:boolean)=>void}) {
  const controlled=dialogOpen!==undefined
  return <BottomSheet title="Noten im Netz suchen" open={dialogOpen} onOpenChange={onDialogOpenChange} trigger={
    controlled?undefined:<button className="piece-row"><Search size={20}/><span>Noten im Netz suchen</span><ChevronRight size={18}/></button>
  }>
    <SearchForm {...props}/>
  </BottomSheet>
}

type RestoreProps={onRestore:(pieces:Piece[])=>void,onRestoreSetlists?:()=>void}
const count=(n:number)=>n===1?'1 Stück':n+' Stücke'

function BackupForm({onRestore,onRestoreSetlists}:RestoreProps) {
  const file=useRef<HTMLInputElement>(null)
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof previewBackup>>>()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  async function run(task:()=>Promise<void>){
    setBusy(true)
    setMessage('')
    setPreview(undefined)
    try { await task() }
    catch { setMessage('Zugriff auf die Bibliothek fehlgeschlagen. Prüfe den freien Speicher und versuche es erneut.') }
    finally { setBusy(false) }
  }
  async function backup(){
    const data=buildBackup(await entries())
    if(!data.pieces.length && !data.setlists?.length){ setMessage('Noch keine eigenen Stücke zum Sichern vorhanden.'); return }
    const name='chorraum-bibliothek-'+data.exportedAt.slice(0,10)+'.json'
    const result=await shareOrDownload(new File([JSON.stringify(data)],name,{type:'application/json'}))
    if(result!=='cancelled') setMessage('Sicherung für '+count(data.pieces.length)+(result==='shared'?' geteilt.':' zum Download bereitgestellt.'))
  }
  async function inspect(input:File){
    try {
      const plan=await previewBackup(await input.text())
      if(!plan.add.length && !plan.skipped && !plan.addSetlists.length && !plan.skippedSetlists) setMessage('Diese Sicherung enthält keine Stücke.')
      else setPreview(plan)
    } catch (error) {
      setMessage(error instanceof Error && error.name==='Error'?error.message:'Die Sicherung konnte nicht gelesen werden.')
    }
  }
  async function restore(){
    if(!preview) return
    const added=await restoreMissing(preview.add,preview.addSetlists)
    onRestore(added)
    if(preview.addSetlists.length) onRestoreSetlists?.()
    const listNote=preview.addSetlists.length
      ? ' · '+(preview.addSetlists.length===1?'1 Mappe':preview.addSetlists.length+' Mappen')+' ergänzt.'
      : '.'
    setMessage(count(added.length)+' hinzugefügt'+listNote+' Bestehende Stücke bleiben unverändert.')
  }
  return <div className="library-backup">
    <p>Die Sicherung enthält eigene Noten, Korrekturen, Markierungen und Einstellungen pro Stück.</p>
    <button className="piece-row" disabled={busy} onClick={()=>run(backup)}><Download size={20}/>Bibliothek sichern</button>
    <button className="piece-row" disabled={busy} onClick={()=>file.current?.click()}><Upload size={20}/>Bibliothek wiederherstellen</button>
    <input hidden ref={file} type="file" accept=".json,application/json" aria-label="Sicherungsdatei" onChange={event=>{
      const picked=event.target.files?.[0]
      event.target.value=''
      if(picked) void run(()=>inspect(picked))
    }}/>
    <p role="status">{busy?'Einen Moment …':message}</p>
    {preview && <div>
      <strong>{preview.add.length} neu · {preview.skipped} bereits vorhanden{preview.addSetlists.length>0 ? ' · '+(preview.addSetlists.length===1?'1 Mappe neu':preview.addSetlists.length+' Mappen neu') : ''}</strong>
      <p>Gleiche Stücke und bereits vorhandene Fassungen werden übersprungen.</p>
      {(preview.add.length>0 || preview.addSetlists.length>0) && <button className="primary" onClick={()=>run(restore)}>
        {preview.add.length>0?count(preview.add.length)+' hinzufügen':'Mappen hinzufügen'}
      </button>}
      <button className="file-action" onClick={()=>setPreview(undefined)}>Abbrechen</button>
    </div>}
  </div>
}

export function BackupSheet(props:RestoreProps) {
  return <BottomSheet title="Bibliothekssicherung" trigger={
    <button type="button" className="backup-trigger"><Archive size={17} aria-hidden="true"/><span>Sicherung</span></button>
  }>
    <BackupForm {...props}/>
  </BottomSheet>
}
