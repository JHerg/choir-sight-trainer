import { normalizeSetlistDate, type Setlist } from './setlists'

export const ALPHABET_BUCKETS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  '#',
] as const

export type IndexBucket = (typeof ALPHABET_BUCKETS)[number]

const GERMAN_MONTHS_SHORT = [
  'Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni',
  'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.',
] as const

const GERMAN_WEEKDAYS_SHORT = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'] as const

const titleCollator = new Intl.Collator('de', { sensitivity: 'base', numeric: true })

export function compareTitlesDe(a: string, b: string): number {
  return titleCollator.compare(a.trim(), b.trim())
}

/**
 * Maps a title's first visible character into A–Z (Ä->A, Ö->O, Ü->U, ß->S) or '#' for digits/symbols.
 */
export function indexLetter(title: string): IndexBucket {
  const trimmed = title.trim()
  if (!trimmed) return '#'
  const first = Array.from(trimmed)[0]!
  if (first === 'ß' || first === 'ẞ') return 'S'
  const base = first.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  if (base >= 'A' && base <= 'Z' && base.length === 1) {
    return base as IndexBucket
  }
  return '#'
}

export function sortPiecesAlphabetically<T extends { title: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareTitlesDe(a.title, b.title))
}

export function availableIndexLetters<T extends { title: string }>(items: readonly T[]): Set<IndexBucket> {
  const buckets = new Set<IndexBucket>()
  for (const item of items) buckets.add(indexLetter(item.title))
  return buckets
}

export function filterPieces<T extends { title: string }>(
  items: readonly T[],
  query: string,
  letter: IndexBucket | null,
): T[] {
  const needle = query.trim().toLocaleLowerCase('de')
  return sortPiecesAlphabetically(items).filter(item => {
    if (letter && indexLetter(item.title) !== letter) return false
    if (needle && !item.title.toLocaleLowerCase('de').includes(needle)) return false
    return true
  })
}

export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Pure, deterministic German date formatting for ISO YYYY-MM-DD (e.g. "Do., 24. Dez. 2026").
 */
export function formatSetlistDate(iso: string | undefined): string {
  const clean = normalizeSetlistDate(iso)
  if (!clean) return ''
  const [yStr, mStr, dStr] = clean.split('-')
  const year = Number(yStr)
  const month = Number(mStr)
  const day = Number(dStr)
  const dt = new Date(Date.UTC(year, month - 1, day))
  const weekday = GERMAN_WEEKDAYS_SHORT[dt.getUTCDay()]!
  const monthLabel = GERMAN_MONTHS_SHORT[month - 1]!
  return `${weekday}, ${day}. ${monthLabel} ${year}`
}

export interface GroupedSetlists {
  upcoming: Setlist[]
  past: Setlist[]
  undated: Setlist[]
}

/**
 * Groups performances chronologically:
 * 1. upcoming (date >= today): nearest date first (ascending)
 * 2. past (date < today): most recent past first (descending)
 * 3. undated: most recently updated first (descending)
 */
export function groupSetlistsByDate(
  setlists: readonly Setlist[],
  todayIso: string,
): GroupedSetlists {
  const upcoming: Setlist[] = []
  const past: Setlist[] = []
  const undated: Setlist[] = []

  for (const list of setlists) {
    const clean = normalizeSetlistDate(list.date)
    if (!clean) {
      undated.push(list)
    } else if (clean >= todayIso) {
      upcoming.push(list)
    } else {
      past.push(list)
    }
  }

  upcoming.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || compareTitlesDe(a.name, b.name))
  past.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || compareTitlesDe(a.name, b.name))
  undated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || compareTitlesDe(a.name, b.name))

  return { upcoming, past, undated }
}

/**
 * Picks the featured performance card for the Home screen:
 * 1. Nearest upcoming non-empty setlist (date >= today)
 * 2. Otherwise the most recently opened non-empty setlist (lastSetlistId)
 * 3. Otherwise the first non-empty setlist (newest past, then undated)
 */
export function pickFeaturedSetlist(
  setlists: readonly Setlist[],
  validPieceIds: ReadonlySet<string>,
  todayIso: string,
  lastSetlistId?: string,
): Setlist | undefined {
  const nonEmpty = setlists.filter(list => list.items.some(item => validPieceIds.has(item.pieceId)))
  if (!nonEmpty.length) return undefined

  const grouped = groupSetlistsByDate(nonEmpty, todayIso)
  if (grouped.upcoming.length > 0) return grouped.upcoming[0]

  if (lastSetlistId) {
    const recent = nonEmpty.find(list => list.id === lastSetlistId)
    if (recent) return recent
  }

  return grouped.past[0] ?? grouped.undated[0]
}
