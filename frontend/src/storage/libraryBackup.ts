import { createStore, entries, promisifyRequest, type UseStore } from 'idb-keyval'
import { readEnsemble } from '../core/musicXmlParser'
import { firstPosition, inspectBar, isDraft } from '../core/editor'
import { scanResult } from '../core/scan'
import type { ScoreAnnotation } from '../core/types'
import { ownPiece, type Piece } from './pieces'
import { pieceSettings, type PieceSettings } from './preferences'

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
    const settings=raw===undefined ? undefined : pieceSettings(raw,readEnsemble(piece.xml,{scan:!!piece.report}))
    pieces.push({piece,annotations,settings})
  }
  return {schemaVersion:1,exportedAt:new Date().toISOString(),pieces}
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
      ['bookmark','breath_mark','pencil_note'].includes(mark.type) &&
      Number.isInteger(mark.measure) && mark.measure>=1 && mark.measure<=count &&
      (mark.noteId===undefined || typeof mark.noteId==='string'))
  }
  const normalized=settings===undefined || !score ? undefined : pieceSettings(settings,score)
  if(normalized){
    valid(settings && typeof settings.record==='boolean')
    for(const key of ['trackId','voice','from','to','transpose'] as const) valid(settings[key]===normalized[key])
    if(settings.custom!==undefined) {
      valid(normalized.custom && settings.custom.every(c=>typeof c.muted==='boolean' && typeof c.solo==='boolean'))
    }
  }
  return {piece:{id,title,xml,builtIn,...(readOnly===undefined?{}:{readOnly}),report,scanVoice,scanScope},annotations,settings:normalized}
}

export function parseBackup(text:string):BackupItem[] {
  const invalid='Diese Datei ist keine gültige Chorraum-Sicherung oder ist beschädigt.'
  let data
  try { data=JSON.parse(text.replace(/^\uFEFF/,'')) }
  catch { throw Error(invalid) }
  if(!Number.isInteger(data?.schemaVersion)) throw Error(invalid)
  if(data.schemaVersion!==1) throw Error('Diese Version der Sicherung wird nicht unterstützt.')
  try {
    valid(typeof data.exportedAt==='string' && Number.isFinite(Date.parse(data.exportedAt)))
    valid(Array.isArray(data.pieces))
    return data.pieces.map(validateItem)
  } catch { throw Error(invalid) }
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

export async function previewBackup(text:string) {
  return planMerge(parseBackup(text),await entries())
}

// Same database as idb-keyval's default store. Check again under the write lock
// so an import or edit in another tab cannot be overwritten after preview.
let library:UseStore | undefined
export function restoreMissing(items:BackupItem[]) {
  library??=createStore('keyval-store','keyval')
  return library('readwrite',store=>{
    const transaction=store.transaction
    const keys=store.getAllKeys()
    const values=store.getAll()
    const added:Piece[]=[]
    values.onsuccess=()=>{
      const rows:LibraryRows=keys.result.map((key,i)=>[key,values.result[i]])
      for(const {piece,annotations,settings} of planMerge(items,rows).add){
        store.add(piece,piece.id)
        store.add(annotations,'marks:'+piece.id)
        if(settings) store.add(settings,'choir-piece-v1:'+piece.id)
        added.push(piece)
      }
    }
    return promisifyRequest(transaction).then(()=>added)
  })
}
