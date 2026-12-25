import type { Ensemble } from './musicXmlParser'
import type { NoteStampId, ScoreAnnotation } from './types'

export const MAX_NOTE_TEXT = 20
export const MAX_BAR_TEXT = 48

export interface NoteStampDef {
  id: NoteStampId
  symbol: string
  label: string
  hint: string
}

export const NOTE_STAMPS: readonly NoteStampDef[] = [
  { id: 'up', symbol: '↑', label: 'höher', hint: 'Höher / heller intonieren' },
  { id: 'down', symbol: '↓', label: 'tiefer', hint: 'Tiefer / dunkler intonieren' },
  { id: 'no_breath', symbol: '—', label: 'nicht atmen', hint: 'Nicht atmen / binden' },
  { id: 'caesura', symbol: '//', label: 'Zäsur', hint: 'Kurze Zäsur / Schnitt' },
  { id: 'alert', symbol: '!', label: 'Achtung', hint: 'Heikle Stelle / Vorzeichen' },
  { id: 'accent', symbol: '*', label: 'Betonung', hint: 'Betonung / Akzent' },
  { id: 'look', symbol: '◎', label: 'Dirigat', hint: 'Zum Dirigat schauen' },
] as const

export interface PaletteStampItem {
  kind: 'stamp' | 'breath'
  id: NoteStampId | 'breath'
  symbol: string
  label: string
  hint: string
}

/**
 * Full 8-button stamp palette in practice order:
 * ↑, ↓, V, —, //, !, *, ◎
 */
export const PALETTE_STAMPS: readonly PaletteStampItem[] = [
  { kind: 'stamp', ...NOTE_STAMPS[0]! },
  { kind: 'stamp', ...NOTE_STAMPS[1]! },
  { kind: 'breath', id: 'breath', symbol: 'V', label: 'atmen', hint: 'Atemzeichen' },
  { kind: 'stamp', ...NOTE_STAMPS[2]! },
  { kind: 'stamp', ...NOTE_STAMPS[3]! },
  { kind: 'stamp', ...NOTE_STAMPS[4]! },
  { kind: 'stamp', ...NOTE_STAMPS[5]! },
  { kind: 'stamp', ...NOTE_STAMPS[6]! },
] as const

const STAMP_BY_ID = new Map<NoteStampId, NoteStampDef>(NOTE_STAMPS.map(s => [s.id, s]))

export function isValidStampId(value: unknown): value is NoteStampId {
  return typeof value === 'string' && STAMP_BY_ID.has(value as NoteStampId)
}

export function stampById(id: NoteStampId): NoteStampDef {
  return STAMP_BY_ID.get(id)!
}

export function makeNoteId(trackId: string, entryIndex: number): string {
  return `${trackId}:${entryIndex}`
}

export function parseNoteId(noteId: string | undefined): { trackId: string; entryIndex: number } | undefined {
  if (!noteId) return undefined
  const sep = noteId.lastIndexOf(':')
  if (sep <= 0) return undefined
  const trackId = noteId.slice(0, sep)
  const rawIdx = noteId.slice(sep + 1)
  if (!/^\d+$/.test(rawIdx)) return undefined
  const entryIndex = Number(rawIdx)
  if (!Number.isSafeInteger(entryIndex) || entryIndex < 0) return undefined
  return { trackId, entryIndex }
}

export function isNoteAnnotation(mark: Pick<ScoreAnnotation, 'noteId'>): boolean {
  return typeof mark.noteId === 'string' && mark.noteId.length > 0
}

export function isBarNote(mark: Pick<ScoreAnnotation, 'type' | 'noteId'>): boolean {
  return mark.type === 'pencil_note' && !isNoteAnnotation(mark)
}

export function isNoteText(mark: Pick<ScoreAnnotation, 'type' | 'noteId'>): boolean {
  return mark.type === 'pencil_note' && isNoteAnnotation(mark)
}

export function isPrintAppendixMark(mark: Pick<ScoreAnnotation, 'type'>): boolean {
  return mark.type === 'bookmark' || mark.type === 'pencil_note'
}

export function sanitizeNoteText(raw: string): string {
  return raw.trim().slice(0, MAX_NOTE_TEXT)
}

export function sanitizeBarText(raw: string): string {
  return raw.trim().slice(0, MAX_BAR_TEXT)
}

export interface NoteMarkState {
  stamp?: ScoreAnnotation
  breath?: ScoreAnnotation
  noteText?: ScoreAnnotation
}

export function noteAnnotationsAt(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
): NoteMarkState {
  let stamp: ScoreAnnotation | undefined
  let breath: ScoreAnnotation | undefined
  let noteText: ScoreAnnotation | undefined
  for (const m of marks) {
    if (m.measure !== measure || m.noteId !== noteId) continue
    if (m.type === 'note_stamp') stamp = m
    else if (m.type === 'breath_mark') breath = m
    else if (m.type === 'pencil_note') noteText = m
  }
  return { stamp, breath, noteText }
}

function sameNoteTarget(m: ScoreAnnotation, measure: number, noteId: string): boolean {
  return m.measure === measure && m.noteId === noteId
}

/**
 * Toggles one of the 7 note stamps on a specific note:
 * - Tapping the active stamp removes it.
 * - Tapping another stamp replaces any existing stamp on that note (max 1 stamp per note).
 * - Leaves breath_mark (V) and note text untouched.
 */
export function toggleNoteStamp(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  stampId: NoteStampId,
  newId: string,
): ScoreAnnotation[] {
  const def = stampById(stampId)
  const existing = marks.find(m => sameNoteTarget(m, measure, noteId) && m.type === 'note_stamp')
  const withoutStamp = marks.filter(m => !(sameNoteTarget(m, measure, noteId) && m.type === 'note_stamp'))
  if (existing && (existing.stamp === stampId || (!existing.stamp && existing.label === def.symbol))) {
    return withoutStamp
  }
  return [
    ...withoutStamp,
    { id: newId, measure, noteId, type: 'note_stamp', stamp: def.id, label: def.symbol },
  ]
}

/**
 * Toggles the breath mark (V) on a specific note (max 1 per note, independent of note_stamp).
 */
export function toggleBreathMark(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  newId: string,
): ScoreAnnotation[] {
  const existing = marks.some(m => sameNoteTarget(m, measure, noteId) && m.type === 'breath_mark')
  const withoutBreath = marks.filter(m => !(sameNoteTarget(m, measure, noteId) && m.type === 'breath_mark'))
  if (existing) return withoutBreath
  return [...withoutBreath, { id: newId, measure, noteId, type: 'breath_mark', label: 'V' }]
}

/**
 * Sets or clears the short note-level pencil text (max 20 chars, max 1 per note).
 * Empty or whitespace-only text removes the note text cleanly.
 */
export function setNoteText(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  rawText: string,
  newId: string,
): ScoreAnnotation[] {
  const clean = sanitizeNoteText(rawText)
  const withoutText = marks.filter(m => !(sameNoteTarget(m, measure, noteId) && m.type === 'pencil_note'))
  if (!clean) return withoutText
  const existing = marks.find(m => sameNoteTarget(m, measure, noteId) && m.type === 'pencil_note')
  return [
    ...withoutText,
    { id: existing?.id ?? newId, measure, noteId, type: 'pencil_note', label: clean },
  ]
}

/**
 * Removes all note-level annotations (stamp, breath_mark, note text) on a specific note.
 */
export function clearNoteAnnotations(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
): ScoreAnnotation[] {
  return marks.filter(m => !sameNoteTarget(m, measure, noteId))
}

/**
 * Computes note/entry counts per track and 1-based measure from a parsed Ensemble
 * so reconcileMarks can safely demote or prune out-of-range note-level marks.
 */
export function noteCountsFromEnsemble(score: Pick<Ensemble, 'tracks'>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const track of score.tracks) {
    for (const note of track.notes) {
      const segments = note.segments ?? [note]
      for (const seg of segments) {
        const key = `${track.id}:${seg.measure}`
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  }
  return counts
}
