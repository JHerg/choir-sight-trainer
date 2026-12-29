import { useState } from 'react'
import { Activity, Archive, Bookmark, Download, Ellipsis, FileAudio, Lock, Maximize, Music, Pencil, Printer, Share2, Stamp, Trash2, Volume2 } from 'lucide-react'
import { isDirectorAnnotation, isValidStampId, parseNoteId, stampById } from '../core/annotations'
import type { LoopRange } from '../core/choirEditor'
import type { ChoirTrack } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import { editablePiece, ownPiece, type Piece } from '../storage/pieces'
import { AudioExportForm, type AudioExportConfig } from './AudioExportForm'
import { BatchExportSheet } from './BatchExportSheet'
import { BottomSheet } from './BottomSheet'
import { AmbitusPanel, ChordAuditionBox, TapTempoBox } from './ConductorControls'
import { ScanSheet } from './ScanSheet'
import { PrintOptions, type PrintSelection } from './PrintOptions'
import { ScoreSignatureForm } from './ScoreSignatureForm'
import { MusicStand, type StandEnsembleOptions, type StandSetlistNav } from './MusicStand'
import { download, musicFile, shareOrDownload } from './libraryFiles'
import { useConductorTools } from './useConductorTools'
import './editor.css'

type Mark = ScoreAnnotation
export interface Tools {
  legacyScan?:boolean
  piece:Piece
  marks:Mark[]
  editing:boolean
  edit:(enabled:boolean)=>void
  pencilMode?:boolean
  togglePencil?:(enabled:boolean)=>void
  save:(next:Piece,marks:Mark[],loop?:LoopRange)=>Promise<void>
}

function menuMarkLabel(mark: Mark) {
  const suffix = isDirectorAnnotation(mark) ? ' · Chorleitung' : ''
  if (mark.type === 'note_stamp') {
    const def = isValidStampId(mark.stamp) ? stampById(mark.stamp) : undefined
    return (def ? `${def.symbol} ${def.label}` : mark.label) + suffix
  }
  if (mark.type === 'breath_mark') return 'V · Atemzeichen' + suffix
  const parsed = parseNoteId(mark.noteId)
  if (mark.type === 'pencil_note' && parsed) return `Note ${parsed.entryIndex + 1} · ${mark.label}${suffix}`
  return mark.label + suffix
}

export function PieceMenu({piece,legacyScan,marks,visibleMarks,hasDirectorMarks=false,mapTranspose=0,editing,edit,pencilMode=false,togglePencil,save,jump,disabled,selection,standOptions,xml,tracks,scoreTracks,currentMeasure,hasSixEight,onApplyBpm,activeTrackLabel,audioExport,availableVerses,onChangeVerses,setlist,isSetlistOverride,initialStand=false,onStandClose}:Tools & {
  visibleMarks?:Mark[],hasDirectorMarks?:boolean,mapTranspose?:number,jump:(n:number)=>void,disabled:boolean,selection:PrintSelection,standOptions?:StandEnsembleOptions,xml:string,tracks:string[],scoreTracks?:ChoirTrack[],currentMeasure?:number,hasSixEight?:boolean,onApplyBpm?:(bpm:number)=>void,activeTrackLabel?:string,audioExport?:AudioExportConfig,availableVerses?:number[],onChangeVerses?:(verses:number[]|null)=>void,setlist?:StandSetlistNav,isSetlistOverride?:boolean,initialStand?:boolean,onStandClose?:()=>void
}) {
  const {enabled:conductorTools}=useConductorTools()
  const [open,setOpen]=useState(false)
  const [stand,setStand]=useState(initialStand)
  const [batchOpen,setBatchOpen]=useState(false)
  const [printing,setPrinting]=useState(false)
  const [configuring,setConfiguring]=useState(false)
  const [exportingAudio,setExportingAudio]=useState(false)
  const [conductorView,setConductorView]=useState<'ambitus'|'chord'>()
  const [exportMode,setExportMode]=useState<'share'|'download'>()
  const [error,setError]=useState('')
  const own=ownPiece(piece)
  const editable=editablePiece(piece)
  const shareable=!piece.builtIn
  function close() {setPrinting(false);setConfiguring(false);setExportingAudio(false);setConductorView(undefined);setExportMode(undefined);setError('');setOpen(false)}
  function runExport(mode:'share'|'download',readOnly?:boolean) {
    const file=musicFile(piece,readOnly===undefined?undefined:{readOnly})
    setExportMode(undefined)
    if (mode==='download') {
      download(file)
      setOpen(false)
      return
    }
    void shareOrDownload(file)
      .then(()=>setOpen(false))
      .catch(()=>setError('Die Datei konnte nicht gespeichert werden.'))
  }
  const sheetTitle=printing?'Drucken / PDF':configuring?'Tonart, Taktart & Schlüssel':exportingAudio?'Audio exportieren':conductorView==='ambitus'?'Stimmumfang prüfen':conductorView==='chord'?'Anfangsakkord & Tempo':exportMode==='share'?'Teilen':exportMode==='download'?'MusicXML exportieren':piece.title
  const effectiveStandMarks=visibleMarks??marks
  return <>
    {stand && !editing && <MusicStand title={piece.title} xml={xml} sourceXml={piece.xml} standOptions={standOptions} marks={effectiveStandMarks} tracks={tracks}
      hasDirectorMarks={hasDirectorMarks} mapTranspose={mapTranspose}
      availableVerses={availableVerses} verses={selection.verses} showLyrics={selection.showLyrics!==false}
      setlist={setlist} isSetlistOverride={isSetlistOverride}
      onChangeVerses={onChangeVerses} close={()=>{setStand(false);onStandClose?.()}}/>}
    {conductorTools && !editing && (
      <BatchExportSheet
        open={batchOpen}
        onOpenChange={setBatchOpen}
        archiveTitle={piece.title}
        defaultBpm={audioExport?.bpm ?? 80}
        onBeforeExport={audioExport?.stopPlayback}
        pieces={[{
          id: piece.id ?? piece.title,
          title: piece.title,
          xml: piece.xml,
          readOnly: piece.readOnly,
          transposeSemitones: selection.transpose || undefined,
          verses: selection.verses ?? null,
        }]}
      />
    )}
    <BottomSheet title={sheetTitle} open={open} onOpenChange={value=>value?setOpen(true):close()}
    trigger={<button className="more-button" disabled={disabled}>
      <Ellipsis size={18}/><span>Mehr</span></button>}>
    {printing && !editing?<PrintOptions piece={piece} marks={marks} selection={selection}
      availableVerses={availableVerses} isSetlistOverride={isSetlistOverride} onChangeVerses={onChangeVerses} close={close}/>:
    configuring && editable && !legacyScan && !editing?<ScoreSignatureForm xml={piece.xml} track={selection.active??tracks[0]??''}
      trackLabel={activeTrackLabel} choir={!!activeTrackLabel} onCancel={()=>setConfiguring(false)}
      onApply={async nextXml=>{await save({...piece,xml:nextXml},marks);close()}}/>:
    exportingAudio && !editing && audioExport?<AudioExportForm config={audioExport} onCancel={()=>setExportingAudio(false)}/>:
    conductorTools && conductorView==='ambitus' && !editing && scoreTracks?.length?<AmbitusPanel
      tracks={scoreTracks}
      onJump={m=>{jump(m);close()}}
      onBack={()=>setConductorView(undefined)}
    />:
    conductorTools && conductorView==='chord' && !editing && scoreTracks?.length?<div className="conductor-sheet">
      <ChordAuditionBox tracks={scoreTracks} currentMeasure={currentMeasure} onBeforePlay={audioExport?.stopPlayback}/>
      <TapTempoBox hasSixEight={hasSixEight} onApplyBpm={onApplyBpm}/>
      <button type="button" className="export-back" onClick={()=>setConductorView(undefined)}>Zurück</button>
    </div>:
    exportMode?<div className="piece-menu export-choice">
      <p>Wähle die Fassung für die Weitergabe:</p>
      <button className="export-option" onClick={()=>runExport(exportMode,false)}>
        <Pencil size={20}/>
        <span><strong>Bearbeitbar</strong><small>Lese- & Schreibrechte · Standard</small></span>
      </button>
      <button className="export-option" onClick={()=>runExport(exportMode,true)}>
        <Lock size={20}/>
        <span><strong>Schreibgeschützt</strong><small>Übe-Fassung für den Chor · Noten & Text gesperrt, eigene Notizen bleiben möglich</small></span>
      </button>
      <button className="export-back" onClick={()=>setExportMode(undefined)}>Zurück</button>
    </div>:<div className="piece-menu">
      {own && piece.readOnly && <p className="readonly-badge">
        <Lock size={15} aria-hidden="true"/> Schreibgeschützt · Noten & Text gesperrt, eigene Notizen bleiben möglich.
      </p>}
      {!editing && <button className="piece-row" onClick={()=>{togglePencil?.(false);close();setStand(true)}}>
        <Maximize size={20}/><span>Notenständer</span>
      </button>}
      {!editing && <button className="piece-row" onClick={()=>{togglePencil?.(false);setPrinting(true)}}>
        <Printer size={20}/><span>Drucken / PDF</span>
      </button>}
      {!editing && audioExport && <button className="piece-row" onClick={()=>{togglePencil?.(false);setExportingAudio(true)}}>
        <FileAudio size={20}/><span>Audio exportieren</span>
      </button>}
      {conductorTools && !editing && !!scoreTracks?.length && <>
        <h3 className="conductor-section-label">Chorleitung</h3>
        <button className="piece-row" onClick={()=>{togglePencil?.(false);setConductorView('ambitus')}}>
          <Activity size={20}/><span>Stimmumfang prüfen</span>
        </button>
        <button className="piece-row" onClick={()=>{togglePencil?.(false);setConductorView('chord')}}>
          <Volume2 size={20}/><span>Anfangsakkord &amp; Tempo</span>
        </button>
        <button className="piece-row" onClick={()=>{togglePencil?.(false);close();setBatchOpen(true)}}>
          <Archive size={20}/><span>Übe-Dateien als Paket (ZIP)</span>
        </button>
      </>}
      {legacyScan ? <p>Für Korrekturen und weitere Seiten bitte dieses ältere Stück neu scannen. Der Export enthält den ursprünglichen Scan.</p> :
      editable ? <>
        {!editing && togglePencil && <button className="piece-row" aria-pressed={pencilMode} onClick={()=>{togglePencil(!pencilMode);setOpen(false)}}>
          <Stamp size={20}/><span>{pencilMode?'Bleistift beenden':'Bleistift & Stempel'}</span>
        </button>}
        <button className="piece-row" aria-pressed={editing} onClick={()=>{edit(!editing);setOpen(false)}}>
          <Pencil size={20}/><span>{editing?'Bearbeiten beenden':'Bearbeiten'}</span>
        </button>
      </> :
      <button className="piece-row" aria-pressed={togglePencil?pencilMode:editing} onClick={()=>{
        if (togglePencil) togglePencil(!pencilMode)
        else edit(!editing)
        setOpen(false)
      }}>
        <Pencil size={20}/><span>{(togglePencil?pencilMode:editing)?'Bleistift beenden':'Bleistift & Lesezeichen'}</span>
      </button>}
      {editable && !legacyScan && !editing && <button className="piece-row" onClick={()=>setConfiguring(true)}>
        <Music size={20}/><span>Tonart, Taktart & Schlüssel</span>
      </button>}
      {shareable && <>
        <button className="piece-row" onClick={()=>editable?setExportMode('share'):runExport('share')}>
          <Share2 size={20}/><span>Teilen</span>
        </button>
        <button className="piece-row" onClick={()=>editable?setExportMode('download'):runExport('download')}>
          <Download size={20}/><span>MusicXML exportieren</span>
        </button>
        {editable && !legacyScan && <ScanSheet existing={piece} disabled={disabled} open={async next=>{await save(next,marks);setOpen(false)}}/>}
        {editable && <p>MusicXML enthält deine Notenkorrekturen. Für Markierungen und Einstellungen nutze „Bibliothek sichern“.</p>}
        {piece.report?.manuallyVerified && <p>Partitur geprüft</p>}
      </>}
      <h3>Markierungen</h3>
      {!!marks.length && <button className="piece-row" onClick={()=>{jump(1);setOpen(false)}}>Zum Anfang</button>}
      {!marks.length && <p>Aktiviere den Bleistift und tippe im Notenbild auf eine Stelle.</p>}
      {marks.map(m=><div key={m.id} className="mark-row">
        <button onClick={()=>{jump(m.measure);setOpen(false)}}><Bookmark size={18}/>Takt {m.measure} · {menuMarkLabel(m)}</button>
        <button aria-label={'Markierung löschen · '+menuMarkLabel(m)} onClick={()=>void save(piece,marks.filter(item=>item!==m))
          .catch(()=>setError('Markierung konnte nicht gelöscht werden.'))}><Trash2 size={18}/></button>
      </div>)}
      {error && <p role="alert">{error}</p>}
    </div>}
    </BottomSheet>
  </>
}
