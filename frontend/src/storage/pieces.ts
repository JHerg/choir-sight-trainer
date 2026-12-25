import type { SingingVoice } from '../core/pitchSmoothing'
import {delMany,get,set,setMany} from 'idb-keyval'
import { copyTitle, renameScoreXml } from '../core/editor'
import type { OmrQualityReport, ScoreAnnotation } from '../core/types'

export interface Piece {
  id?:string
  report?:OmrQualityReport
  title:string
  xml:string
  builtIn:boolean
  scanVoice?:SingingVoice
  scanScope?:'all'|'target'
}

export function ownPiece(piece:Piece):piece is Piece & {id:string} {
  return !piece.builtIn && !!piece.id?.startsWith('sheet:')
}
export async function deletePiece(piece:Piece) {
  if (!ownPiece(piece)) throw Error('Eingebaute Stücke sind geschützt.')
  await delMany([piece.id,'marks:'+piece.id,'choir-piece-v1:'+piece.id])
}

export async function savePiece(piece:Piece, marks:ScoreAnnotation[]) {
  if (!ownPiece(piece)) throw Error('Eingebaute Stücke sind geschützt.')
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
  if (!ownPiece(piece)) throw Error('Eingebaute Stücke sind geschützt.')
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
  const xml=renameScoreXml(piece.xml,title)
  const id='sheet:'+crypto.randomUUID()
  const report=cloneReport(piece.report)
  const copy:Piece & {id:string}={...piece,id,title,xml,builtIn:false,...(report?{report}:{})}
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

export async function readMarks(id:string) {
  return await get<ScoreAnnotation[]>('marks:'+id)??[]
}
export function saveMarks(id:string,marks:ScoreAnnotation[]) {
  return set('marks:'+id,marks)
}
