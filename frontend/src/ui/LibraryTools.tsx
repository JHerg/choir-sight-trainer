import { useEffect, useRef, useState } from 'react'
import { Archive, Check, ChevronRight, Copy, Download, ExternalLink, Import, Search, Upload } from 'lucide-react'
import { entries } from 'idb-keyval'
import { buildBackup, previewBackup, restoreMissing } from '../storage/libraryBackup'
import type { Piece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { shareOrDownload } from './libraryFiles'
import { searchSources } from './scoreSearch'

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

function SearchForm({onImport}:ImportProps) {
  const [query,setQuery]=useState('')
  const [choir,setChoir]=useState(true)
  const [online,setOnline]=useState(navigator.onLine)
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine)
    window.addEventListener('online',update)
    window.addEventListener('offline',update)
    return ()=>{
      window.removeEventListener('online',update)
      window.removeEventListener('offline',update)
    }
  },[])
  return <div className="score-search">
    <label>Titel oder Komponist
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="z. B. Stille Nacht, Bach"/>
    </label>
    <button className="choir-filter" role="switch" aria-checked={choir} onClick={()=>setChoir(!choir)}>
      SATB / Chor<span className="switch"/>
    </button>
    {!online && <p role="status">Für die Notensuche im Netz brauchst du eine Internetverbindung.</p>}
    {searchSources(query,choir).map(source=>
      <a key={source.name} href={online?source.href:undefined} aria-disabled={!online} target="_blank" rel="noopener noreferrer">
        <span>{source.name}<small>{source.hint}</small></span><ExternalLink size={18}/>
      </a>)}
    <p>Lade dort eine .mxl-, .musicxml- oder .xml-Datei herunter und öffne sie anschließend hier über „Importieren“.</p>
    <ImportButton onImport={onImport}/>
  </div>
}

export function SearchSheet({onImport}:ImportProps) {
  return <BottomSheet title="Noten im Netz suchen" trigger={
    <button className="piece-row"><Search size={20}/><span>Noten im Netz suchen</span><ChevronRight size={18}/></button>
  }>
    <SearchForm onImport={onImport}/>
  </BottomSheet>
}

type RestoreProps={onRestore:(pieces:Piece[])=>void}
const count=(n:number)=>n===1?'1 Stück':n+' Stücke'

function BackupForm({onRestore}:RestoreProps) {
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
    if(!data.pieces.length){ setMessage('Noch keine eigenen Stücke zum Sichern vorhanden.'); return }
    const name='chorraum-bibliothek-'+data.exportedAt.slice(0,10)+'.json'
    const result=await shareOrDownload(new File([JSON.stringify(data)],name,{type:'application/json'}))
    if(result!=='cancelled') setMessage('Sicherung für '+count(data.pieces.length)+(result==='shared'?' geteilt.':' zum Download bereitgestellt.'))
  }
  async function inspect(input:File){
    try {
      const plan=await previewBackup(await input.text())
      if(!plan.add.length && !plan.skipped) setMessage('Diese Sicherung enthält keine Stücke.')
      else setPreview(plan)
    } catch (error) {
      setMessage(error instanceof Error && error.name==='Error'?error.message:'Die Sicherung konnte nicht gelesen werden.')
    }
  }
  async function restore(){
    if(!preview) return
    const added=await restoreMissing(preview.add)
    onRestore(added)
    setMessage(count(added.length)+' hinzugefügt. Bestehende Stücke bleiben unverändert.')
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
      <strong>{preview.add.length} neu · {preview.skipped} bereits vorhanden</strong>
      <p>Gleiche Stücke und bereits vorhandene Fassungen werden übersprungen.</p>
      {preview.add.length>0 && <button className="primary" onClick={()=>run(restore)}>
        {count(preview.add.length)} hinzufügen
      </button>}
      <button className="file-action" onClick={()=>setPreview(undefined)}>Abbrechen</button>
    </div>}
  </div>
}

export function BackupSheet({onRestore}:RestoreProps) {
  return <BottomSheet title="Bibliothekssicherung" trigger={
    <button className="backup-trigger"><Archive size={18}/>Sicherung</button>
  }>
    <BackupForm onRestore={onRestore}/>
  </BottomSheet>
}
