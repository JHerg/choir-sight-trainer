import { createStore, entries, promisifyRequest, type UseStore } from 'idb-keyval'
import { isValidStampId } from '../core/annotations'
import { readEnsemble } from '../core/musicXmlParser'
import { firstPosition, inspectBar, isDraft } from '../core/editor'
import { scanResult } from '../core/scan'
import { pruneSetlists, validateSetlistRecord, type Setlist } from '../core/setlists'
import type { ScoreAnnotation } from '../core/types'
import { listScoreVerses } from '../core/verseFilter'
import { ownPiece, type Piece } from './pieces'
import { pieceSettings, type PieceSettings } from './preferences'
import { decodeSetlists, SETLISTS_KEY } from './setlists'

export type LibraryRows = [IDBValidKey,unknown][]
interface BackupItem {
  piece: Piece & {id:string}
  annotations: ScoreAnnotation[]
  settings?: PieceSettings
}

export function buildBackup(rows:LibraryRows) {
  const values = new Map(rows)
  const pieces:BackupItem[]=[]
  for(const [key,value] of rows){
    if(typeof key!=='string' || !key.startsWith('sheet:')) continue
    const piece={...value as Piece,id:key}
    if(!ownPiece(piece)) continue
    const annotations=(values.get('marks:'+key)??[]) as ScoreAnnotation[]
    const raw=values.get('choir-piece-v1:'+key)
    const settings=raw===undefined ? undefined : pieceSettings(raw,readEnsemble(piece.xml,{scan:!!piece.report}),listScoreVerses(piece.xml))
    pieces.push({piece,annotations,settings})
  }
  const rawSetlists = values.get(SETLISTS_KEY)
  const setlists = decodeSetlists(rawSetlists)
  return {
    schemaVersion:1,
    exportedAt:new Date().toISOString(),
    pieces,
    ...(setlists.length ? { setlists } : {}),
  }
}

function valid(condition:unknown):asserts condition {
  if(!condition) throw Error('Ungültiger Eintrag')
}

function validateItem(item:BackupItem):BackupItem {
  const {piece,annotations,settings}=item
  const {id,title,xml,builtIn,readOnly,report,scanVoice,scanScope}=piece
  valid(builtIn===false && typeof id==='string' && /^sheet:[^\s]+$/.test(id))
  valid(typeof title==='string' && title.trim() && typeof xml==='string')
  valid(readOnly===undefined || typeof readOnly==='boolean')
  valid(scanVoice===undefined || ['bass','tenor','alto','soprano'].includes(scanVoice))
  valid(scanScope===undefined || scanScope==='all' || scanScope==='target')
  const score=isDraft(xml)?undefined:readEnsemble(xml,{scan:!!report})
  // A new sheet is saved before its first singable pitch exists.
  if (!score) {
    const bar=inspectBar(xml,firstPosition)
    valid(!report && settings===undefined && bar.expected>0 && xml.includes('<part-list>'))
  }
  const count=score?.bars.length??inspectBar(xml,firstPosition).count
  if(report!==undefined){
    valid(typeof report.sourceFilename==='string' && typeof report.manuallyVerified==='boolean')
    scanResult({report},report.pages.length,count)
    for(const flag of report.flaggedMeasures) valid(flag.voiceId===undefined || typeof flag.voiceId==='string')
  }
  valid(Array.isArray(annotations))
  for(const mark of annotations){
    valid(typeof mark.id==='string' && typeof mark.label==='string' &&
      ['bookmark','breath_mark','pencil_note','note_stamp'].includes(mark.type) &&
      Number.isInteger(mark.measure) && mark.measure>=1 && mark.measure<=count &&
      (mark.noteId===undefined || typeof mark.noteId==='string') &&
      (mark.layer===undefined || mark.layer==='personal' || mark.layer==='director') &&
      (mark.type==='note_stamp'
        ? isValidStampId(mark.stamp) && typeof mark.noteId==='string'
        : mark.stamp===undefined))
  }
  const normalized=settings===undefined || !score ? undefined : pieceSettings(settings,score,listScoreVerses(xml))
  if(normalized){
    valid(settings && typeof settings.record==='boolean')
    for(const key of ['trackId','voice','from','to','transpose'] as const) valid(settings[key]===normalized[key])
    if(settings.custom!==undefined) {
      valid(normalized.custom && settings.custom.every(c=>typeof c.muted==='boolean' && typeof c.solo==='boolean'))
    }
  }
  return {piece:{id,title,xml,builtIn,...(readOnly===undefined?{}:{readOnly}),report,scanVoice,scanScope},annotations,settings:normalized}
}

export function parseBackupWithSetlists(text:string):{pieces:BackupItem[],setlists:Setlist[]} {
  const invalid='Diese Datei ist keine gültige Chorraum-Sicherung oder ist beschädigt.'
  let data
  try { data=JSON.parse(text.replace(/^\uFEFF/,'')) }
  catch { throw Error(invalid) }
  if(!Number.isInteger(data?.schemaVersion)) throw Error(invalid)
  if(data.schemaVersion!==1) throw Error('Diese Version der Sicherung wird nicht unterstützt.')
  try {
    valid(typeof data.exportedAt==='string' && Number.isFinite(Date.parse(data.exportedAt)))
    valid(Array.isArray(data.pieces))
    const pieces=data.pieces.map(validateItem)
    const setlists:Setlist[]=[]
    if(data.setlists!==undefined){
      valid(Array.isArray(data.setlists))
      const seen=new Set<string>()
      for(const entry of data.setlists){
        const parsed=validateSetlistRecord(entry)
        valid(parsed && !seen.has(parsed.id))
        seen.add(parsed.id)
        setlists.push(parsed)
      }
    }
    return {pieces,setlists}
  } catch { throw Error(invalid) }
}

export function parseBackup(text:string):BackupItem[] {
  return parseBackupWithSetlists(text).pieces
}

export function planMerge(items:BackupItem[],rows:LibraryRows) {
  const keys=new Set(rows.map(([key])=>key))
  const scores=new Set(rows.filter(([key])=>String(key).startsWith('sheet:')).map(([,value])=>(value as Piece)?.xml))
  const add=items.filter(({piece:{id,xml}})=>{
    if(keys.has(id)||keys.has('marks:'+id)||keys.has('choir-piece-v1:'+id)||scores.has(xml)) return false
    keys.add(id)
    scores.add(xml)
    return true
  })
  return {add,skipped:items.length-add.length}
}

export function planSetlistsMerge(incoming:readonly Setlist[], rows:LibraryRows, addedPieces:readonly BackupItem[]=[]) {
  const values=new Map(rows)
  const existing=decodeSetlists(values.get(SETLISTS_KEY))
  const existingIds=new Set(existing.map(s=>s.id))
  const validPieceIds=new Set<string>(['demo:abend'])
  for(const [key] of rows) if(typeof key==='string' && key.startsWith('sheet:')) validPieceIds.add(key)
  for(const item of addedPieces) validPieceIds.add(item.piece.id)
  const addSetlists=pruneSetlists(
    incoming.filter(s=>!existingIds.has(s.id)),
    validPieceIds,
  )
  return {addSetlists,skippedSetlists:incoming.length-addSetlists.length}
}

export async function previewBackup(text:string) {
  const parsed=parseBackupWithSetlists(text)
  const rows=await entries()
  const merged=planMerge(parsed.pieces,rows)
  const lists=planSetlistsMerge(parsed.setlists,rows,merged.add)
  return {...merged,...lists}
}

// Same database as idb-keyval's default store. Check again under the write lock
// so an import or edit in another tab cannot be overwritten after preview.
let library:UseStore | undefined
export function restoreMissing(items:BackupItem[], incomingSetlists:readonly Setlist[]=[]) {
  library??=createStore('keyval-store','keyval')
  return library('readwrite',store=>{
    const transaction=store.transaction
    const keys=store.getAllKeys()
    const values=store.getAll()
    const added:Piece[]=[]
    values.onsuccess=()=>{
      const rows:LibraryRows=keys.result.map((key,i)=>[key,values.result[i]])
      const planned=planMerge(items,rows).add
      for(const {piece,annotations,settings} of planned){
        store.add(piece,piece.id)
        store.add(annotations,'marks:'+piece.id)
        if(settings) store.add(settings,'choir-piece-v1:'+piece.id)
        added.push(piece)
      }
      if(incomingSetlists.length){
        const existingLists=decodeSetlists(new Map(rows).get(SETLISTS_KEY))
        const {addSetlists}=planSetlistsMerge(incomingSetlists,rows,planned)
        if(addSetlists.length){
          store.put([...existingLists,...addSetlists],SETLISTS_KEY)
        }
      }
    }
    return promisifyRequest(transaction).then(()=>added)
  })
}
