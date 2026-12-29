import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Camera, ChevronRight, Crop, Images, RotateCw, ScanLine, Trash2 } from 'lucide-react'
import { fullPage, reorder, scanResult, type Corners, type Point } from '../core/scan'
import { readEnsemble, type ChoirTrack } from '../core/musicXmlParser'
import type { OmrQualityReport } from '../core/types'
import { mergeScan } from '../core/editor'
import type { SingingVoice } from '../core/pitchSmoothing'
import { readVoice } from '../storage/voiceProfile'
import { editablePiece } from '../storage/pieces'
import { BottomSheet } from './BottomSheet'
import { ScanGuide } from './LibraryTools'
import type { Piece } from './Library'
import { maxPages, preparePages, renderPage, type ScanPage } from './scanImages'
import './scan.css'

function Preview({blob}:{blob:Blob}) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(()=>{
    const url = URL.createObjectURL(blob)
    ref.current!.src = url
    return ()=>URL.revokeObjectURL(url)
  },[blob])
  return <img ref={ref} alt="" draggable={false}/>
}

const cornerNames = ['oben links','oben rechts','unten rechts','unten links']
const clamp = (n:number) => Math.max(0,Math.min(1,n))

function CropPage({page,save,cancel}:{page:ScanPage,save:(corners:Corners,contrast:boolean)=>void,cancel:()=>void}) {
  const [corners,setCorners] = useState(page.corners)
  const [contrast,setContrast] = useState(page.contrast)
  function move(i:number, point:Point) {
    const next:Corners = [...corners]
    next[i] = point
    setCorners(next)
  }
  return <>
    <p>Ziehe die vier Punkte an die Blattecken. Die Vorschau zeigt danach die entzerrte Seite.</p>
    <div className="scan-crop" style={{width:'min(100%, '+(page.width/page.height*47)+'dvh)'}}>
      <Preview blob={page.source}/>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={corners.map(p=>p.map(n=>n*100).join(',')).join(' ')}/>
      </svg>
      {corners.map(([x,y],i)=><button key={i} style={{left:x*100+'%',top:y*100+'%'}}
        aria-label={'Ecke '+cornerNames[i]}
        onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e=>{
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const box=e.currentTarget.parentElement!.getBoundingClientRect()
          move(i,[clamp((e.clientX-box.x)/box.width),clamp((e.clientY-box.y)/box.height)])
        }}
        onKeyDown={e=>{
          if (!e.key.startsWith('Arrow')) return
          e.preventDefault()
          move(i,[clamp(x+(e.key==='ArrowRight'?.01:e.key==='ArrowLeft'?-.01:0)),
            clamp(y+(e.key==='ArrowDown'?.01:e.key==='ArrowUp'?-.01:0))])
        }}/>)}
    </div>
    <div className="scan-tools">
      <label><input type="checkbox" checked={contrast} onChange={e=>setContrast(e.target.checked)}/> Kontrast für die Erkennung verstärken</label>
      <button onClick={()=>setCorners(fullPage)}>Ganzes Blatt</button>
    </div>
    <div className="scan-tools">
      <button onClick={cancel}>Abbrechen</button>
      <button className="primary" onClick={()=>save(corners,contrast)}>Übernehmen</button>
    </div>
  </>
}

export function ScanReport({report,tracks}:{report:OmrQualityReport,tracks:ChoirTrack[]}) {
  const partName = (id?:string) => id ? tracks.filter(track=>track.sourcePartId===id).map(t=>t.label).join(' / ') : ''
  const notes = [...new Set(report.flaggedMeasures.map(item=>
    'Seite '+item.page+' · Takt '+item.measure+' · '+(partName(item.voiceId) ? partName(item.voiceId)+' · ' : '')+item.reason))]
  return <details className="scan-report">
    <summary>Scan prüfen · {notes.length ? 'Gelbe Takte' : 'Keine Auffälligkeiten'}</summary>
    {report.pages.map(range=><p key={range.page}>Seite {range.page} · Takt {range.from}{range.to!==range.from?'–'+range.to:''}</p>)}
    <ul>{notes.map(note=><li key={note}>{note}</li>)}</ul>
    <p>Vergleiche das Notenbild beim Anhören mit deiner Vorlage.</p>
  </details>
}

type Scope = NonNullable<Piece['scanScope']>

const scanHint = 'Neue Blätter scannst du in der lokalen App mit dem Scan-Dienst auf deinem PC. Üben, Offline-Wiedergabe und MusicXML-Import funktionieren auch ohne diesen Dienst.'

async function recognize(pages:ScanPage[], title:string, signal:AbortSignal,
                         scanVoice:SingingVoice, scanScope:Scope, existing?:Piece):Promise<Piece> {
  if (pages.reduce((total,page)=>total+page.image.size,0)>48*1024*1024)
    throw Error('Der Stapel ist zu groß. Bitte weniger Seiten zusammen scannen.')
  const body = new FormData()
  if (existing) {
    if (!editablePiece(existing)) throw Error('Dieses Stück ist schreibgeschützt.')
    body.append('existing',new Blob([existing.xml],{type:'application/xml'}),'partitur.musicxml')
  }
  body.append('target',scanVoice)
  body.append('scope',scanScope)
  pages.forEach(({image,contrast},i)=>{
    body.append('contrast',String(contrast))
    body.append('pages',image,'Seite-'+(i+1)+(image.type==='image/png'?'.png':'.jpg'))
  })
  const response = await fetch('/api/omr/scan',{method:'POST',body,signal}).catch(error=>{
    if (signal.aborted) throw error
    throw Error(scanHint)
  })
  const data = await response.json().catch(()=>null)
  if (!response.ok || !data?.musicXml) throw Error(typeof data?.detail==='string' ? data.detail :
    scanHint)
  const score = readEnsemble(data.musicXml,{scan:true})
  const report = scanResult(data,pages.length+(existing?1:0),score.bars.length)
  if (existing) {
    const count=readEnsemble(existing.xml).bars.length
    const combined=mergeScan(existing.report,report,count)
    scanResult({report:combined},combined.pages.length,score.bars.length)
    return {...existing,xml:data.musicXml,report:combined}
  }
  return {id:'sheet:'+crypto.randomUUID(),title:title.trim() || score.title || 'Notenscan',
    xml:data.musicXml, builtIn:false, report, scanVoice, scanScope}
}

interface ScanProps {
  existing?:Piece
  onImport?:()=>void
  open:(piece:Piece)=>Promise<void>
  disabled:boolean
  dialogOpen?:boolean
  onDialogOpenChange?:(open:boolean)=>void
}

export function ScanSheet(props:ScanProps) {
  const action=props.existing?'Seiten ergänzen':'Noten scannen'
  const controlled=props.dialogOpen!==undefined
  const trigger=controlled?undefined:<button className="piece-row" disabled={props.disabled}><ScanLine size={20}/><span>{action}</span><ChevronRight size={18}/></button>
  if (import.meta.env.PROD) return <BottomSheet title={action} open={props.dialogOpen} onOpenChange={props.onDialogOpenChange} trigger={trigger}>
    <p>{scanHint}</p>
    {props.onImport && <ScanGuide onImport={props.onImport}/>}
  </BottomSheet>
  return <LocalScan {...props} action={action} trigger={trigger}/>
}

function LocalScan({open,existing,action,trigger,dialogOpen,onDialogOpenChange}:ScanProps & {action:string,trigger?:React.ReactElement}) {
  const [pages,setPages] = useState<ScanPage[]>([])
  const [profile,setProfile] = useState<SingingVoice>('bass')
  const [voice,setVoice] = useState<SingingVoice>()
  const [scope,setScope] = useState<Scope>(existing?.scanScope??'all')
  const target = existing?.scanVoice??voice??profile
  const [title,setTitle] = useState('')
  const [editing,edit] = useState<number>()
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const replace = useRef<number>(undefined)
  const request = useRef<AbortController>(undefined)
  useEffect(()=>()=>request.current?.abort(),[])

  async function work(message:string, job:()=>Promise<void>) {
    setStatus(message)
    setError('')
    try { await job() }
    catch (e) {
      if (e instanceof Error && e.name==='AbortError') return
      setError(e instanceof Error && e.name==='Error' ? e.message :
        message.startsWith('Noten') ? 'Bitte prüfe die Verbindung zum lokalen Scan-Dienst.' :
        'Diese Datei konnte nicht gelesen werden. Bitte wähle ein Foto oder ein ungeschütztes PDF.')
    } finally { setStatus('') }
  }
  function pick(input:HTMLInputElement,index?:number) {
    const files = Array.from(input.files??[])
    input.value=''
    if (!files.length) return
    void work('Seiten werden vorbereitet …', async()=>{
      const next = await preparePages(files,index===undefined ? maxPages-pages.length : 1)
      if (index!==undefined) setPages(pages.map((p,i)=>index===i?next[0]!:p))
      else {
        setPages([...pages,...next])
        if (!pages.length && !title && files[0]?.type==='application/pdf') setTitle(files[0].name.replace(/\.pdf$/i,''))
      }
    })
  }
  function update(i:number,corners:Corners,contrast:boolean,turn:number) {
    void work('Seite wird ausgerichtet …',async()=>{
      const next = await renderPage(pages[i]!.source,corners,turn,contrast)
      setPages(pages.map((p,n)=>n===i?next:p))
      edit(undefined)
    })
  }
  function scan() {
    void work('Noten werden erkannt …',async()=>{
      const controller = new AbortController()
      request.current = controller
      try {
        const piece = await recognize(pages,title,controller.signal,target,scope,existing)
        if (!controller.signal.aborted) await open(piece)
      } finally { request.current = undefined }
    })
  }

  useEffect(()=>{
    if (dialogOpen && !existing) void readVoice().then(saved=>setProfile(saved?.voice??'bass')).catch(()=>{})
    if (dialogOpen===false) request.current?.abort()
  },[dialogOpen,existing])

  return <BottomSheet open={dialogOpen} onOpenChange={visible=>{
    if (!visible) request.current?.abort()
    else if (!existing) void readVoice().then(saved=>setProfile(saved?.voice??'bass')).catch(()=>{})
    onDialogOpenChange?.(visible)
  }} title={editing===undefined?action:'Seite '+(editing+1)+' zuschneiden'}
    trigger={trigger}>
    <fieldset className="scan" disabled={!!status}>
      {editing!==undefined ? <CropPage page={pages[editing]!} cancel={()=>{edit(undefined);setError('')}}
        save={(c,k)=>update(editing,c,k,pages[editing]!.turn)}/> : <>
        <p>{pages.length ? 'Prüfe Ausschnitt und Reihenfolge. Alle Seiten ergeben eine Partitur.' :
          'Fotografiere jede Seite einzeln oder wähle Fotos und PDFs. Bis zu zwölf Seiten passen in eine Partitur.'}</p>
        <input hidden type="file" ref={camera} accept="image/*" capture="environment" aria-label="Kamera"
          onChange={e=>pick(e.target,replace.current)}/>
        <input hidden type="file" ref={gallery} multiple accept="image/*,application/pdf,.pdf" aria-label="Dateien"
          onChange={e=>pick(e.target)}/>
        {pages.length<maxPages && <div className="scan-tools">
          <button onClick={()=>{replace.current=undefined;camera.current?.click()}}><Camera size={20}/>Foto</button>
          <button onClick={()=>gallery.current?.click()}><Images size={20}/>Galerie / PDF</button>
        </div>}
        {!existing && <div className="scan-voices">
          <label>Ziel-Stimme
            <select value={target} onChange={e=>setVoice(e.target.value as SingingVoice)}>
              <option value="soprano">Sopran</option>
              <option value="alto">Alt</option>
              <option value="tenor">Tenor</option>
              <option value="bass">Bass</option>
            </select>
          </label>
          <label>Scan-Umfang
            <select value={scope} onChange={e=>setScope(e.target.value as Scope)}>
              <option value="all">Alle Stimmen (SATB für Mixer)</option>
              <option value="target">Nur Ziel-Stimme extrahieren</option>
            </select>
          </label>
        </div>}
        {pages.length>0 && <>
          {existing ? <p>Die neuen Takte folgen am Ende von „{existing.title}“. Verwende dieselbe Stimmenreihenfolge.</p> : <input type="text" aria-label="Titel der Partitur" placeholder="Titel der Partitur" maxLength={100}
            value={title} onChange={e=>setTitle(e.target.value)}/>}
          <ol>{pages.map((page,i)=>{
            const label = 'Seite '+(i+1)
            return <li key={i}>
              <button className="scan-preview" aria-label={label+' zuschneiden'} onClick={()=>{edit(i);setError('')}}>
                <Preview blob={page.preview}/><Crop size={16}/>
              </button>
              <div>
                <div className="scan-order">
                  <strong>{label}</strong>
                  <button disabled={!i} aria-label={label+' nach oben'} onClick={()=>setPages(reorder(pages,i,i-1))}><ArrowUp/></button>
                  <button disabled={i===pages.length-1} aria-label={label+' nach unten'} onClick={()=>setPages(reorder(pages,i,i+1))}><ArrowDown/></button>
                </div>
                <button aria-label={label+' drehen'} onClick={()=>update(i,page.corners,page.contrast,(page.turn+1)%4)}><RotateCw/></button>
                <button aria-label={label+' neu aufnehmen'} onClick={()=>{replace.current=i;camera.current?.click()}}><Camera/></button>
                <button aria-label={label+' löschen'} onClick={()=>{setPages(pages.filter(p=>p!==page));setError('')}}><Trash2/></button>
              </div>
            </li>
          })}</ol>
          <p>Die Seiten gehen zum lokalen Scan-Dienst auf deinem Computer. Die Partitur bleibt in dieser Bibliothek.</p>
          <button className="primary" onClick={scan}>{existing?'Hinten anfügen':'Partitur erkennen'}</button>
        </>}
      </>}
    </fieldset>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </BottomSheet>
}
