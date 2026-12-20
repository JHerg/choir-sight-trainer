import type { SingingVoice } from '../core/pitchSmoothing'
import {delMany,get,set,setMany} from 'idb-keyval'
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

export async function readMarks(id:string) {
  return await get<ScoreAnnotation[]>('marks:'+id)??[]
}
export function saveMarks(id:string,marks:ScoreAnnotation[]) {
  return set('marks:'+id,marks)
}
