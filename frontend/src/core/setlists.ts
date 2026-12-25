import { listScoreVerses, normalizeVerses } from './verseFilter'

export interface SetlistItem {
  pieceId: string
  verses?: number[] | null
}

export interface Setlist {
  id: string
  name: string
  updatedAt: string
  items: SetlistItem[]
}

export function normalizeSetlistName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

export function createSetlist(id: string, name: string, now = new Date().toISOString()): Setlist {
  const clean = normalizeSetlistName(name)
  if (!clean) throw Error('Bitte gib einen Namen für die Mappe ein.')
  return { id, name: clean, updatedAt: now, items: [] }
}

export function renameSetlist(setlist: Setlist, name: string, now = new Date().toISOString()): Setlist {
  const clean = normalizeSetlistName(name)
  if (!clean) throw Error('Bitte gib einen Namen für die Mappe ein.')
  return { ...setlist, name: clean, updatedAt: now }
}

export function addSetlistItem(
  setlist: Setlist,
  pieceId: string,
  verses?: number[] | null,
  now = new Date().toISOString(),
): Setlist {
  if (!pieceId.trim()) return setlist
  if (setlist.items.some(item => item.pieceId === pieceId)) return setlist
  const entry: SetlistItem = verses?.length ? { pieceId, verses: [...verses] } : { pieceId }
  return {
    ...setlist,
    updatedAt: now,
    items: [...setlist.items, entry],
  }
}

export function removeSetlistItem(
  setlist: Setlist,
  index: number,
  now = new Date().toISOString(),
): Setlist {
  if (index < 0 || index >= setlist.items.length) return setlist
  return {
    ...setlist,
    updatedAt: now,
    items: setlist.items.filter((_, i) => i !== index),
  }
}

export function moveSetlistItem(
  setlist: Setlist,
  index: number,
  delta: -1 | 1,
  now = new Date().toISOString(),
): Setlist {
  const target = index + delta
  if (index < 0 || index >= setlist.items.length || target < 0 || target >= setlist.items.length) {
    return setlist
  }
  const items = [...setlist.items]
  const [moved] = items.splice(index, 1)
  items.splice(target, 0, moved!)
  return { ...setlist, updatedAt: now, items }
}

export function setSetlistItemVerses(
  setlist: Setlist,
  index: number,
  verses: number[] | null,
  availableVerses: readonly number[],
  now = new Date().toISOString(),
): Setlist {
  if (index < 0 || index >= setlist.items.length) return setlist
  const normalized = normalizeVerses(verses, availableVerses)
  const items = setlist.items.map((item, i) => {
    if (i !== index) return item
    return normalized ? { pieceId: item.pieceId, verses: normalized } : { pieceId: item.pieceId }
  })
  return { ...setlist, updatedAt: now, items }
}

export function setlistsContainingPiece(setlists: readonly Setlist[], pieceId: string): Setlist[] {
  return setlists.filter(list => list.items.some(item => item.pieceId === pieceId))
}

export function removePieceFromSetlists(
  setlists: readonly Setlist[],
  pieceId: string,
  now = new Date().toISOString(),
): Setlist[] {
  let changed = false
  const next = setlists.map(list => {
    const filtered = list.items.filter(item => item.pieceId !== pieceId)
    if (filtered.length === list.items.length) return list
    changed = true
    return { ...list, updatedAt: now, items: filtered }
  })
  return changed ? next : [...setlists]
}

export function pruneSetlists(
  setlists: readonly Setlist[],
  validPieceIds: ReadonlySet<string>,
): Setlist[] {
  return setlists.map(list => {
    const items = list.items.filter(item => validPieceIds.has(item.pieceId))
    return items.length === list.items.length ? list : { ...list, items }
  })
}

export function resolveSetlistVerses(
  item: Pick<SetlistItem, 'verses'> | undefined,
  xml: string,
): { available: number[]; verses: number[] | null } {
  const available = listScoreVerses(xml)
  return {
    available,
    verses: normalizeVerses(item?.verses ?? null, available),
  }
}

export function validateSetlistRecord(raw: unknown): Setlist | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const data = raw as Record<string, unknown>
  if (typeof data.id !== 'string' || !/^setlist:[^\s]+$/.test(data.id)) return undefined
  if (typeof data.name !== 'string' || !normalizeSetlistName(data.name)) return undefined
  if (typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))) return undefined
  if (!Array.isArray(data.items)) return undefined
  const items: SetlistItem[] = []
  for (const entry of data.items) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const item = entry as Record<string, unknown>
    if (typeof item.pieceId !== 'string' || !item.pieceId.trim()) return undefined
    let verses: number[] | undefined
    if (item.verses !== undefined && item.verses !== null) {
      if (!Array.isArray(item.verses)) return undefined
      const clean = [...new Set(item.verses.filter((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1))]
        .sort((a, b) => a - b)
      if (clean.length !== item.verses.length) return undefined
      if (clean.length) verses = clean
    }
    items.push(verses ? { pieceId: item.pieceId, verses } : { pieceId: item.pieceId })
  }
  return {
    id: data.id,
    name: normalizeSetlistName(data.name),
    updatedAt: data.updatedAt,
    items,
  }
}
