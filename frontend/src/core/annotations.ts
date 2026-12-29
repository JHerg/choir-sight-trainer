import type { Ensemble } from './musicXmlParser'
import type { AnnotationLayer, NoteStampId, ScoreAnnotation } from './types'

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

export function annotationLayer(mark: Pick<ScoreAnnotation, 'layer'>): AnnotationLayer {
  return mark.layer === 'director' ? 'director' : 'personal'
}

export function isDirectorAnnotation(mark: Pick<ScoreAnnotation, 'layer'>): boolean {
  return annotationLayer(mark) === 'director'
}

export function isPersonalAnnotation(mark: Pick<ScoreAnnotation, 'layer'>): boolean {
  return annotationLayer(mark) === 'personal'
}

export function hasDirectorAnnotations(marks: readonly ScoreAnnotation[]): boolean {
  return marks.some(isDirectorAnnotation)
}

export function filterAnnotationsForDisplay(
  marks: readonly ScoreAnnotation[],
  showDirector: boolean,
): ScoreAnnotation[] {
  return showDirector ? [...marks] : marks.filter(isPersonalAnnotation)
}

export function extractDirectorAnnotations(marks: readonly ScoreAnnotation[]): ScoreAnnotation[] {
  return marks.filter(isDirectorAnnotation).map(m => ({ ...m, layer: 'director' }))
}

/**
 * Replaces ONLY director-layer annotations on a piece while preserving 100 % of
 * the recipient's personal annotations untouched.
 */
export function mergeDirectorAnnotations(
  existing: readonly ScoreAnnotation[],
  incomingDirector: readonly ScoreAnnotation[],
): ScoreAnnotation[] {
  const personal = existing.filter(isPersonalAnnotation)
  const director = incomingDirector.map(m => ({ ...m, layer: 'director' as const }))
  return [...personal, ...director]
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
  layer: AnnotationLayer = 'personal',
): NoteMarkState {
  let stamp: ScoreAnnotation | undefined
  let breath: ScoreAnnotation | undefined
  let noteText: ScoreAnnotation | undefined
  for (const m of marks) {
    if (m.measure !== measure || m.noteId !== noteId || annotationLayer(m) !== layer) continue
    if (m.type === 'note_stamp') stamp = m
    else if (m.type === 'breath_mark') breath = m
    else if (m.type === 'pencil_note') noteText = m
  }
  return { stamp, breath, noteText }
}

function sameNoteTarget(
  m: ScoreAnnotation,
  measure: number,
  noteId: string,
  layer: AnnotationLayer = 'personal',
): boolean {
  return m.measure === measure && m.noteId === noteId && annotationLayer(m) === layer
}

function withLayer(mark: ScoreAnnotation, layer: AnnotationLayer): ScoreAnnotation {
  return layer === 'director' ? { ...mark, layer: 'director' } : mark
}

/**
 * Toggles one of the 7 note stamps on a specific note and layer:
 * - Tapping the active stamp removes it.
 * - Tapping another stamp replaces any existing stamp on that note & layer (max 1 per layer).
 * - Leaves breath_mark (V), note text, and the other layer untouched.
 */
export function toggleNoteStamp(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  stampId: NoteStampId,
  newId: string,
  layer: AnnotationLayer = 'personal',
): ScoreAnnotation[] {
  const def = stampById(stampId)
  const existing = marks.find(m => sameNoteTarget(m, measure, noteId, layer) && m.type === 'note_stamp')
  const withoutStamp = marks.filter(m => !(sameNoteTarget(m, measure, noteId, layer) && m.type === 'note_stamp'))
  if (existing && (existing.stamp === stampId || (!existing.stamp && existing.label === def.symbol))) {
    return withoutStamp
  }
  return [
    ...withoutStamp,
    withLayer({ id: newId, measure, noteId, type: 'note_stamp', stamp: def.id, label: def.symbol }, layer),
  ]
}

/**
 * Toggles the breath mark (V) on a specific note and layer (max 1 per note & layer).
 */
export function toggleBreathMark(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  newId: string,
  layer: AnnotationLayer = 'personal',
): ScoreAnnotation[] {
  const existing = marks.some(m => sameNoteTarget(m, measure, noteId, layer) && m.type === 'breath_mark')
  const withoutBreath = marks.filter(m => !(sameNoteTarget(m, measure, noteId, layer) && m.type === 'breath_mark'))
  if (existing) return withoutBreath
  return [...withoutBreath, withLayer({ id: newId, measure, noteId, type: 'breath_mark', label: 'V' }, layer)]
}

/**
 * Sets or clears the short note-level pencil text (max 20 chars, max 1 per note & layer).
 * Empty or whitespace-only text removes the note text cleanly.
 */
export function setNoteText(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  rawText: string,
  newId: string,
  layer: AnnotationLayer = 'personal',
): ScoreAnnotation[] {
  const clean = sanitizeNoteText(rawText)
  const withoutText = marks.filter(m => !(sameNoteTarget(m, measure, noteId, layer) && m.type === 'pencil_note'))
  if (!clean) return withoutText
  const existing = marks.find(m => sameNoteTarget(m, measure, noteId, layer) && m.type === 'pencil_note')
  return [
    ...withoutText,
    withLayer({ id: existing?.id ?? newId, measure, noteId, type: 'pencil_note', label: clean }, layer),
  ]
}

/**
 * Removes all note-level annotations (stamp, breath_mark, note text) on a specific note & layer.
 */
export function clearNoteAnnotations(
  marks: readonly ScoreAnnotation[],
  measure: number,
  noteId: string,
  layer: AnnotationLayer = 'personal',
): ScoreAnnotation[] {
  return marks.filter(m => !sameNoteTarget(m, measure, noteId, layer))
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
