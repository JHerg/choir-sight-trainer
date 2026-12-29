import { get, set } from 'idb-keyval'
import { copyTitle, renameScoreXml } from '../core/editor'
import { readEnsemble } from '../core/musicXmlParser'
import { setScoreReadOnly } from '../core/scoreAccess'
import {
  validateSetlistRecord,
  type Setlist,
  type SetlistItem,
} from '../core/setlists'
import type {
  ConflictAction,
  SetlistImportPlan,
  SetlistMergeMode,
} from '../core/setlistTransfer'
import { listScoreVerses, normalizeVerses } from '../core/verseFilter'
import { ownPiece, replacePieceVersion, type Piece } from './pieces'

export const SETLISTS_KEY = 'choir-setlists-v1'

export function decodeSetlists(raw: unknown): Setlist[] {
  if (!Array.isArray(raw)) return []
  const result: Setlist[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const valid = validateSetlistRecord(entry)
    if (valid && !seen.has(valid.id)) {
      seen.add(valid.id)
      result.push(valid)
    }
  }
  return result
}

export async function readSetlists(): Promise<Setlist[]> {
  return decodeSetlists(await get<unknown>(SETLISTS_KEY))
}

export async function saveSetlists(setlists: readonly Setlist[]): Promise<void> {
  await set(SETLISTS_KEY, [...setlists])
}

export interface AppliedSetlistImport {
  setlist: Setlist
  setlists: Setlist[]
  addedPieces: Piece[]
  updatedPieces: Piece[]
}

export async function applySetlistImport(
  plan: SetlistImportPlan,
  existingPieces: readonly Piece[],
  existingSetlists: readonly Setlist[],
  choices: Readonly<Record<string, ConflictAction>>,
  mergeMode: SetlistMergeMode,
): Promise<AppliedSetlistImport> {
  const existingById = new Map(existingPieces.filter(p => p.id).map(p => [p.id!, p]))
  const knownIds = new Set(existingById.keys())
  const allTitles = existingPieces.map(p => p.title)
  const idMap = new Map<string, { id: string; xml: string }>()
  const addedPieces: Piece[] = []
  const updatedPieces: Piece[] = []

  for (const entry of plan.pieces) {
    const { exported } = entry
    if (entry.status === 'existing' && entry.existingPieceId) {
      const target = existingById.get(entry.existingPieceId)
      idMap.set(exported.id, { id: entry.existingPieceId, xml: target?.xml ?? exported.xml })
      continue
    }

    if (entry.status === 'changed' && entry.existingPieceId) {
      const requested = choices[exported.id] ?? entry.defaultAction
      const action: ConflictAction = requested === 'replace' && !entry.canReplace ? 'keep' : requested
      const existing = existingById.get(entry.existingPieceId)

      if (action === 'keep' || !existing) {
        idMap.set(exported.id, { id: entry.existingPieceId, xml: existing?.xml ?? exported.xml })
        continue
      }

      if (action === 'replace' && ownPiece(existing)) {
        const score = readEnsemble(exported.xml)
        const replaced = await replacePieceVersion(
          existing,
          { title: exported.title, xml: exported.xml, readOnly: exported.readOnly },
          score,
        )
        updatedPieces.push(replaced.piece)
        existingById.set(replaced.piece.id, replaced.piece)
        idMap.set(exported.id, { id: replaced.piece.id, xml: replaced.piece.xml })
        continue
      }

      // action === 'copy'
      const title = copyTitle(exported.title, allTitles)
      allTitles.push(title)
      const baseXml = renameScoreXml(exported.xml, title)
      const xml = exported.readOnly ? setScoreReadOnly(baseXml, true) : baseXml
      const id = 'sheet:' + crypto.randomUUID()
      knownIds.add(id)
      const copy: Piece & { id: string } = {
        id,
        title,
        xml,
        builtIn: false,
        ...(exported.readOnly ? { readOnly: true } : {}),
      }
      await set(id, copy)
      addedPieces.push(copy)
      existingById.set(id, copy)
      idMap.set(exported.id, { id, xml })
      continue
    }

    // status === 'new'
    const id = exported.id.startsWith('sheet:') && !knownIds.has(exported.id)
      ? exported.id
      : 'sheet:' + crypto.randomUUID()
    knownIds.add(id)
    allTitles.push(exported.title)
    const piece: Piece & { id: string } = {
      id,
      title: exported.title,
      xml: exported.xml,
      builtIn: false,
      ...(exported.readOnly ? { readOnly: true } : {}),
    }
    await set(id, piece)
    addedPieces.push(piece)
    existingById.set(id, piece)
    idMap.set(exported.id, { id, xml: piece.xml })
  }

  const mappedItems: SetlistItem[] = []
  for (const item of plan.file.setlist.items) {
    const resolved = idMap.get(item.pieceId)
    if (!resolved) continue
    const available = listScoreVerses(resolved.xml)
    const verses = normalizeVerses(item.verses, available)
    mappedItems.push(verses ? { pieceId: resolved.id, verses } : { pieceId: resolved.id })
  }

  const now = new Date().toISOString()
  let nextSetlist: Setlist
  let nextSetlists: Setlist[]

  const importedDate = plan.file.setlist.date
  if (mergeMode === 'update' && plan.matchingSetlist) {
    nextSetlist = {
      id: plan.matchingSetlist.id,
      name: plan.file.setlist.name,
      ...(importedDate ? { date: importedDate } : {}),
      updatedAt: now,
      items: mappedItems,
    }
    nextSetlists = existingSetlists.map(s => s.id === nextSetlist.id ? nextSetlist : s)
  } else {
    const id = existingSetlists.some(s => s.id === plan.file.setlist.id)
      ? 'setlist:' + crypto.randomUUID()
      : plan.file.setlist.id
    const name = plan.matchingSetlist
      ? copyTitle(plan.file.setlist.name, existingSetlists.map(s => s.name))
      : plan.file.setlist.name
    nextSetlist = {
      id,
      name,
      ...(importedDate ? { date: importedDate } : {}),
      updatedAt: now,
      items: mappedItems,
    }
    nextSetlists = [nextSetlist, ...existingSetlists]
  }

  await saveSetlists(nextSetlists)
  return { setlist: nextSetlist, setlists: nextSetlists, addedPieces, updatedPieces }
}
