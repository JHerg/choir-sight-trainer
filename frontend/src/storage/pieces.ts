import type { SingingVoice } from '../core/pitchSmoothing'
import {delMany,get,set,setMany} from 'idb-keyval'
import { noteCountsFromEnsemble } from '../core/annotations'
import { copyTitle, renameScoreXml } from '../core/editor'
import type { Ensemble } from '../core/musicXmlParser'
import { reconcileLoop, reconcileMarks, setScoreReadOnly } from '../core/scoreAccess'
import { removePieceFromSetlists } from '../core/setlists'
import type { OmrQualityReport, ScoreAnnotation } from '../core/types'
import { pieceSettings } from './preferences'
import { decodeSetlists, SETLISTS_KEY } from './setlists'

export interface Piece {
  id?:string
  report?:OmrQualityReport
  title:string
  xml:string
  builtIn:boolean
  readOnly?:boolean
  scanVoice?:SingingVoice
  scanScope?:'all'|'target'
}

export function ownPiece(piece:Piece):piece is Piece & {id:string} {
  return !piece.builtIn && !!piece.id?.startsWith('sheet:')
}
export function editablePiece(piece:Piece):piece is Piece & {id:string} {
  return ownPiece(piece) && !piece.readOnly
}
export async function deletePiece(piece:Piece) {
  if (!ownPiece(piece)) throw Error('Eingebaute Stücke sind geschützt.')
  await delMany([piece.id,'marks:'+piece.id,'choir-piece-v1:'+piece.id])
  const current = decodeSetlists(await get<unknown>(SETLISTS_KEY))
  const next = removePieceFromSetlists(current, piece.id)
  if (next.length !== current.length || next.some((item, i) => item !== current[i])) {
    await set(SETLISTS_KEY, next)
  }
}

export async function savePiece(piece:Piece, marks:ScoreAnnotation[]) {
  if (!editablePiece(piece)) throw Error('Dieses Stück ist schreibgeschützt.')
  await setMany([[piece.id,piece],['marks:'+piece.id,marks]])
}

function cloneReport(report?:OmrQualityReport):OmrQualityReport|undefined {
  if (!report) return undefined
  return {
    ...report,
    pages:report.pages.map(p=>({...p})),
    flaggedMeasures:report.flaggedMeasures.map(f=>({...f})),
  }
}

export async function renamePiece(piece:Piece, rawTitle:string) {
  if (!editablePiece(piece)) throw Error('Schreibgeschützte Stücke können nicht umbenannt werden.')
  const title=rawTitle.trim()
  if (!title) throw Error('Bitte gib einen Titel ein.')
  const xml=renameScoreXml(piece.xml,title)
  const next:Piece & {id:string}={...piece,title,xml}
  await set(piece.id,next)
  return next
}

export async function duplicatePiece(piece:Piece, existingTitles:readonly string[]) {
  if (!ownPiece(piece)) throw Error('Eingebaute Stücke sind geschützt.')
  const title=copyTitle(piece.title,existingTitles)
  const xml=setScoreReadOnly(renameScoreXml(piece.xml,title),false)
  const id='sheet:'+crypto.randomUUID()
  const report=cloneReport(piece.report)
  const {readOnly:_ignored,...base}=piece
  const copy:Piece & {id:string}={...base,id,title,xml,builtIn:false,...(report?{report}:{})}
  const [marks,settings]=await Promise.all([
    get<ScoreAnnotation[]>('marks:'+piece.id),
    get<unknown>('choir-piece-v1:'+piece.id),
  ])
  const writes:[IDBValidKey,unknown][]=[[id,copy]]
  if (Array.isArray(marks) && marks.length)
    writes.push(['marks:'+id,marks.map(m=>({...m,id:crypto.randomUUID()}))])
  if (settings!==undefined)
    writes.push(['choir-piece-v1:'+id,JSON.parse(JSON.stringify(settings))])
  await setMany(writes)
  return copy
}

export async function replacePieceVersion(
  existing:Piece,
  incoming:{title:string,xml:string,readOnly?:boolean},
  newScore:Ensemble,
) {
  if (!ownPiece(existing)) throw Error('Eingebaute Stücke sind geschützt.')
  const measureCount=newScore.bars.length
  const [rawMarks,rawSettings]=await Promise.all([
    get<ScoreAnnotation[]>('marks:'+existing.id),
    get<unknown>('choir-piece-v1:'+existing.id),
  ])
  const {kept,removedCount}=reconcileMarks(Array.isArray(rawMarks)?rawMarks:[],measureCount,noteCountsFromEnsemble(newScore))
  const next:Piece & {id:string}={
    id:existing.id,
    title:incoming.title,
    xml:incoming.xml,
    builtIn:false,
    ...(incoming.readOnly?{readOnly:true}:{}),
  }
  const writes:[IDBValidKey,unknown][]=[[existing.id,next],['marks:'+existing.id,kept]]
  let hadSettings=false
  if (rawSettings && typeof rawSettings==='object' && !Array.isArray(rawSettings)) {
    const record=rawSettings as Record<string,unknown>
    const rawFrom=typeof record.from==='number'?record.from:1
    const rawTo=typeof record.to==='number'?record.to:undefined
    const loop=reconcileLoop(rawFrom,rawTo,measureCount)
    const normalized=pieceSettings({...record,from:loop.from,to:loop.to},newScore)
    writes.push(['choir-piece-v1:'+existing.id,normalized])
    hadSettings=true
  }
  await setMany(writes)
  return {piece:next,keptMarks:kept.length,removedMarks:removedCount,hadSettings}
}

export async function readMarks(id:string) {
  return await get<ScoreAnnotation[]>('marks:'+id)??[]
}
export function saveMarks(id:string,marks:ScoreAnnotation[]) {
  return set('marks:'+id,marks)
}
