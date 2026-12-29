import { extractDirectorAnnotations, isValidStampId } from './annotations'
import { maxScoreBytes, readEnsemble } from './musicXmlParser'
import { isScoreReadOnly, normalizePieceTitle } from './scoreAccess'
import {
  normalizeSetlistDate,
  normalizeSetlistName,
  normalizeSetlistTranspose,
  SETLIST_TRANSPOSE_MAX,
  SETLIST_TRANSPOSE_MIN,
  type Setlist,
  type SetlistItem,
} from './setlists'
import type { ScoreAnnotation } from './types'
import { listScoreVerses, normalizeVerses } from './verseFilter'

export const SETLIST_EXPORT_FORMAT = 'chorraum-setlist' as const
export const SETLIST_FORMAT_VERSION = 1 as const

export interface ExportedSetlistPiece {
  id: string
  title: string
  xml: string
  readOnly?: boolean
  contentHash: string
  directorMarks?: ScoreAnnotation[]
}

export interface BuildSetlistExportOptions {
  includeDirectorMarks?: boolean
  marksByPieceId?: ReadonlyMap<string, readonly ScoreAnnotation[]>
}

export interface SetlistExportFile {
  format: typeof SETLIST_EXPORT_FORMAT
  formatVersion: typeof SETLIST_FORMAT_VERSION
  exportedAt: string
  setlist: {
    id: string
    name: string
    date?: string
    items: SetlistItem[]
  }
  pieces: ExportedSetlistPiece[]
}

export interface SetlistPieceInput {
  id: string
  title: string
  xml: string
  builtIn?: boolean
  readOnly?: boolean
}

export type ConflictAction = 'keep' | 'replace' | 'copy'
export type SetlistMergeMode = 'update' | 'create'

export interface PlannedSetlistPiece {
  exported: ExportedSetlistPiece
  status: 'existing' | 'new' | 'changed'
  matchReason?: 'hash' | 'id' | 'title'
  existingPieceId?: string
  existingTitle?: string
  canReplace: boolean
  defaultAction: ConflictAction
}

export interface SetlistImportPlan {
  file: SetlistExportFile
  pieces: PlannedSetlistPiece[]
  newCount: number
  existingCount: number
  changedCount: number
  directorMarkCount: number
  transposedItemCount: number
  matchingSetlist?: { id: string; name: string }
  defaultMergeMode: SetlistMergeMode
}

/**
 * Normalizes line endings and inter-tag whitespace so identical MusicXML exported from
 * Windows, macOS, or iOS always produces the exact same hash.
 */
export function normalizeXmlForHash(xml: string): string {
  return xml
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/>\s+</g, '><')
    .trim()
}

/**
 * Synchronous, deterministic 64-bit FNV-1a hex hash (two independent 32-bit lanes)
 * over normalized XML — 100 % pure, zero WebCrypto / DOM dependencies.
 */
export function xmlContentHash(xml: string): string {
  const input = normalizeXmlForHash(xml)
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

export function sanitizeSetlistFilename(name: string): string {
  const clean = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\.chorraum-mappe)?\.json$/i, '')
    .replace(/^[. ]+|[. ]+$/g, '')
  const stem = Array.from(clean).slice(0, 80).join('') || 'Auftrittsmappe'
  return stem + '.chorraum-mappe.json'
}

/**
 * Builds a clean, privacy-safe share file containing full MusicXML scores and the setlist
 * definition (order, verse filters, optional map-level transposition, and optional director-layer hints).
 * Never includes personal singer notes, piece settings, zoom, or voice profile.
 */
export function buildSetlistExport(
  setlist: Setlist,
  availablePieces: readonly SetlistPieceInput[],
  exportedAt = new Date().toISOString(),
  options?: BuildSetlistExportOptions,
): SetlistExportFile {
  const byId = new Map(availablePieces.map(p => [p.id, p]))
  const exportedPieces = new Map<string, ExportedSetlistPiece>()
  const items: SetlistItem[] = []
  const includeDirector = !!options?.includeDirectorMarks

  for (const item of setlist.items) {
    const piece = byId.get(item.pieceId)
    if (!piece) continue
    if (!exportedPieces.has(piece.id)) {
      const readOnly = piece.readOnly || isScoreReadOnly(piece.xml) ? true : undefined
      const rawMarks = includeDirector ? options?.marksByPieceId?.get(piece.id) : undefined
      const directorMarks = rawMarks ? extractDirectorAnnotations(rawMarks) : []
      exportedPieces.set(piece.id, {
        id: piece.id,
        title: piece.title,
        xml: piece.xml,
        ...(readOnly ? { readOnly } : {}),
        contentHash: xmlContentHash(piece.xml),
        ...(directorMarks.length ? { directorMarks } : {}),
      })
    }
    const available = listScoreVerses(piece.xml)
    const verses = normalizeVerses(item.verses, available)
    const transpose = normalizeSetlistTranspose(item.transposeSemitones)
    items.push({
      pieceId: piece.id,
      ...(verses ? { verses } : {}),
      ...(transpose ? { transposeSemitones: transpose } : {}),
    })
  }

  return {
    format: SETLIST_EXPORT_FORMAT,
    formatVersion: SETLIST_FORMAT_VERSION,
    exportedAt,
    setlist: {
      id: setlist.id,
      name: normalizeSetlistName(setlist.name) || 'Auftrittsmappe',
      ...(setlist.date && normalizeSetlistDate(setlist.date) ? { date: normalizeSetlistDate(setlist.date) } : {}),
      items,
    },
    pieces: [...exportedPieces.values()],
  }
}

export function parseSetlistExport(text: string): SetlistExportFile {
  const invalid = 'Diese Datei ist keine gültige Chorraum-Auftrittsmappe oder ist beschädigt.'
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw Error(invalid)
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(invalid)
  const data = raw as Record<string, unknown>

  if (typeof data.schemaVersion === 'number' && data.format !== SETLIST_EXPORT_FORMAT) {
    throw Error('Das ist eine Bibliotheks-Sicherung, keine Auftrittsmappe. Nutze dafür „Sicherung → Bibliothek wiederherstellen“.')
  }
  if (data.format !== SETLIST_EXPORT_FORMAT) throw Error(invalid)
  if (!Number.isInteger(data.formatVersion)) throw Error(invalid)
  if ((data.formatVersion as number) !== SETLIST_FORMAT_VERSION) {
    throw Error('Diese Auftrittsmappe stammt aus einer neueren Version von Chorraum. Bitte aktualisiere die App.')
  }

  if (typeof data.exportedAt !== 'string' || !Number.isFinite(Date.parse(data.exportedAt))) throw Error(invalid)
  if (!data.setlist || typeof data.setlist !== 'object' || Array.isArray(data.setlist)) throw Error(invalid)
  if (!Array.isArray(data.pieces)) throw Error(invalid)

  const setlistRaw = data.setlist as Record<string, unknown>
  const setlistId = typeof setlistRaw.id === 'string' && /^setlist:[^\s]+$/.test(setlistRaw.id) ? setlistRaw.id : ''
  const setlistName = typeof setlistRaw.name === 'string' ? normalizeSetlistName(setlistRaw.name) : ''
  let setlistDate: string | undefined
  if (setlistRaw.date !== undefined && setlistRaw.date !== null && setlistRaw.date !== '') {
    setlistDate = normalizeSetlistDate(setlistRaw.date)
    if (!setlistDate) throw Error(invalid)
  }
  if (!setlistId || !setlistName || !Array.isArray(setlistRaw.items)) throw Error(invalid)

  const pieces: ExportedSetlistPiece[] = []
  const seenPieceIds = new Set<string>()
  for (const entry of data.pieces) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw Error(invalid)
    const p = entry as Record<string, unknown>
    if (typeof p.id !== 'string' || !p.id.trim() || seenPieceIds.has(p.id)) throw Error(invalid)
    if (typeof p.title !== 'string' || !p.title.trim()) throw Error(invalid)
    if (typeof p.xml !== 'string' || !p.xml.trim() || p.xml.length > maxScoreBytes) throw Error(invalid)
    if (p.readOnly !== undefined && typeof p.readOnly !== 'boolean') throw Error(invalid)
    // Validate MusicXML integrity before accepting.
    let barCount = 0
    try {
      barCount = readEnsemble(p.xml).bars.length
    } catch {
      throw Error(invalid)
    }
    let directorMarks: ScoreAnnotation[] | undefined
    if (p.directorMarks !== undefined) {
      if (!Array.isArray(p.directorMarks)) throw Error(invalid)
      const parsedMarks: ScoreAnnotation[] = []
      for (const rawMark of p.directorMarks) {
        if (!rawMark || typeof rawMark !== 'object' || Array.isArray(rawMark)) throw Error(invalid)
        const m = rawMark as Record<string, unknown>
        if (typeof m.id !== 'string' || !m.id.trim()) throw Error(invalid)
        if (typeof m.label !== 'string') throw Error(invalid)
        if (m.type !== 'bookmark' && m.type !== 'breath_mark' && m.type !== 'pencil_note' && m.type !== 'note_stamp') throw Error(invalid)
        if (typeof m.measure !== 'number' || !Number.isInteger(m.measure) || m.measure < 1 || m.measure > barCount) throw Error(invalid)
        if (m.noteId !== undefined && typeof m.noteId !== 'string') throw Error(invalid)
        if (m.type === 'note_stamp' && (!isValidStampId(m.stamp) || typeof m.noteId !== 'string')) throw Error(invalid)
        if (m.type !== 'note_stamp' && m.stamp !== undefined) throw Error(invalid)
        parsedMarks.push({
          id: m.id,
          measure: m.measure,
          ...(typeof m.noteId === 'string' ? { noteId: m.noteId } : {}),
          type: m.type,
          ...(m.type === 'note_stamp' && isValidStampId(m.stamp) ? { stamp: m.stamp } : {}),
          layer: 'director',
          label: m.label,
        })
      }
      if (parsedMarks.length) directorMarks = parsedMarks
    }
    const readOnly = p.readOnly || isScoreReadOnly(p.xml) ? true : undefined
    const computedHash = xmlContentHash(p.xml)
    seenPieceIds.add(p.id)
    pieces.push({
      id: p.id,
      title: p.title.trim(),
      xml: p.xml,
      ...(readOnly ? { readOnly } : {}),
      contentHash: computedHash,
      ...(directorMarks ? { directorMarks } : {}),
    })
  }

  const pieceById = new Map(pieces.map(p => [p.id, p]))
  const items: SetlistItem[] = []
  for (const rawItem of setlistRaw.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) throw Error(invalid)
    const item = rawItem as Record<string, unknown>
    if (typeof item.pieceId !== 'string' || !pieceById.has(item.pieceId)) throw Error(invalid)
    let verses: number[] | null = null
    if (item.verses !== undefined && item.verses !== null) {
      if (!Array.isArray(item.verses)) throw Error(invalid)
      const nums = item.verses.filter((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1)
      if (nums.length !== item.verses.length) throw Error(invalid)
      const available = listScoreVerses(pieceById.get(item.pieceId)!.xml)
      verses = normalizeVerses(nums, available)
    }
    let transposeSemitones: number | undefined
    if (item.transposeSemitones !== undefined && item.transposeSemitones !== null) {
      if (typeof item.transposeSemitones !== 'number' || !Number.isInteger(item.transposeSemitones)) throw Error(invalid)
      if (item.transposeSemitones < SETLIST_TRANSPOSE_MIN || item.transposeSemitones > SETLIST_TRANSPOSE_MAX) throw Error(invalid)
      transposeSemitones = normalizeSetlistTranspose(item.transposeSemitones)
    }
    items.push({
      pieceId: item.pieceId,
      ...(verses ? { verses } : {}),
      ...(transposeSemitones ? { transposeSemitones } : {}),
    })
  }

  return {
    format: SETLIST_EXPORT_FORMAT,
    formatVersion: SETLIST_FORMAT_VERSION,
    exportedAt: data.exportedAt,
    setlist: {
      id: setlistId,
      name: setlistName,
      ...(setlistDate ? { date: setlistDate } : {}),
      items,
    },
    pieces,
  }
}

/**
 * Matches imported pieces against existing library pieces in strict priority order:
 * 1. Exact contentHash -> link existing (no duplicate)
 * 2. Exact pieceId with different content -> changed (keep / replace / copy; demo:abend cannot be replaced)
 * 3. Same normalized title with different id & content -> changed (titleMatch, keep / replace / copy; demo protected)
 * 4. Otherwise -> new piece
 *
 * Existing setlist matching uses setlist.id exclusively (same name + different id defaults to creating a new setlist).
 */
export function planSetlistImport(
  file: SetlistExportFile,
  existingPieces: readonly SetlistPieceInput[],
  existingSetlists: readonly Setlist[],
): SetlistImportPlan {
  const hashed = existingPieces.map(p => ({
    piece: p,
    hash: xmlContentHash(p.xml),
    titleKey: normalizePieceTitle(p.title),
  }))

  const planned: PlannedSetlistPiece[] = file.pieces.map(exported => {
    const byHash = hashed.find(e => e.hash === exported.contentHash)
    if (byHash) {
      return {
        exported,
        status: 'existing',
        matchReason: 'hash',
        existingPieceId: byHash.piece.id,
        existingTitle: byHash.piece.title,
        canReplace: false,
        defaultAction: 'keep',
      }
    }

    const byId = hashed.find(e => e.piece.id === exported.id)
    if (byId) {
      const isProtected = !byId.piece.id.startsWith('sheet:') || !!byId.piece.builtIn
      return {
        exported,
        status: 'changed',
        matchReason: 'id',
        existingPieceId: byId.piece.id,
        existingTitle: byId.piece.title,
        canReplace: !isProtected,
        defaultAction: 'keep',
      }
    }

    const titleKey = normalizePieceTitle(exported.title)
    const byTitle = titleKey ? hashed.find(e => e.titleKey === titleKey) : undefined
    if (byTitle) {
      const isProtected = !byTitle.piece.id.startsWith('sheet:') || !!byTitle.piece.builtIn
      return {
        exported,
        status: 'changed',
        matchReason: 'title',
        existingPieceId: byTitle.piece.id,
        existingTitle: byTitle.piece.title,
        canReplace: !isProtected,
        defaultAction: 'keep',
      }
    }

    return {
      exported,
      status: 'new',
      canReplace: false,
      defaultAction: 'keep',
    }
  })

  const matching = existingSetlists.find(s => s.id === file.setlist.id)
  const directorMarkCount = file.pieces.reduce((sum, p) => sum + (p.directorMarks?.length ?? 0), 0)
  const transposedItemCount = file.setlist.items.filter(item => !!normalizeSetlistTranspose(item.transposeSemitones)).length
  return {
    file,
    pieces: planned,
    newCount: planned.filter(p => p.status === 'new').length,
    existingCount: planned.filter(p => p.status === 'existing').length,
    changedCount: planned.filter(p => p.status === 'changed').length,
    directorMarkCount,
    transposedItemCount,
    matchingSetlist: matching ? { id: matching.id, name: matching.name } : undefined,
    defaultMergeMode: matching ? 'update' : 'create',
  }
}

export function formatSetlistImportSummary(plan: SetlistImportPlan): string {
  const total = plan.pieces.length
  const totalLabel = total === 1 ? '1 Stück' : total + ' Stücke'
  return `${plan.file.setlist.name} · ${totalLabel}: ${plan.newCount} neu · ${plan.existingCount} bereits vorhanden · ${plan.changedCount} geändert`
}
