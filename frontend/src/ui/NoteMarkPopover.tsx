import { useEffect, useState, type FormEvent } from 'react'
import { Bookmark, Eraser, Trash2 } from 'lucide-react'
import {
  annotationLayer,
  clearNoteAnnotations,
  isBarNote,
  isDirectorAnnotation,
  isValidStampId,
  makeNoteId,
  MAX_BAR_TEXT,
  MAX_NOTE_TEXT,
  noteAnnotationsAt,
  PALETTE_STAMPS,
  sanitizeBarText,
  sanitizeNoteText,
  setNoteText,
  toggleBreathMark,
  toggleNoteStamp,
} from '../core/annotations'
import type { AnnotationLayer, ScoreAnnotation } from '../core/types'
import { BottomSheet } from './BottomSheet'
import { useConductorTools } from './useConductorTools'
import './noteMarkPopover.css'

export interface PickedNote {
  measure: number
  staff: number
  entry: number
  trackId: string
  trackLabel?: string
}

interface NoteMarkPopoverProps {
  target: PickedNote
  marks: ScoreAnnotation[]
  onChangeMarks: (next: ScoreAnnotation[]) => Promise<void>
  onClose: () => void
}

export function NoteMarkPopover({ target, marks, onChangeMarks, onClose }: NoteMarkPopoverProps) {
  const { enabled: conductorTools } = useConductorTools()
  const [selectedLayer, setSelectedLayer] = useState<AnnotationLayer>('personal')
  const activeLayer: AnnotationLayer = conductorTools ? selectedLayer : 'personal'
  const noteId = makeNoteId(target.trackId, target.entry)
  const noteState = noteAnnotationsAt(marks, target.measure, noteId, activeLayer)
  const currentText = noteState.noteText?.label ?? ''
  const [noteInput, setNoteInput] = useState(currentText)
  const [barInput, setBarInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setNoteInput(currentText)
    setError('')
  }, [target.measure, target.staff, target.entry, target.trackId, activeLayer, currentText])

  const barNotes = marks.filter(m => m.measure === target.measure && isBarNote(m) && annotationLayer(m) === activeLayer)
  const barBookmarks = marks.filter(m => m.measure === target.measure && m.type === 'bookmark')
  const allBarNotes = marks.filter(m => m.measure === target.measure && isBarNote(m))
  const barMarks = [...barBookmarks, ...allBarNotes]
  const hasNoteMarks = !!(noteState.stamp || noteState.breath || noteState.noteText)

  async function apply(next: ScoreAnnotation[]) {
    setBusy(true)
    setError('')
    try {
      await onChangeMarks(next)
    } catch {
      setError('Markierung konnte nicht gespeichert werden.')
    } finally {
      setBusy(false)
    }
  }

  function handleStampClick(kind: 'stamp' | 'breath', id: string) {
    if (busy) return
    if (kind === 'breath') {
      void apply(toggleBreathMark(marks, target.measure, noteId, crypto.randomUUID(), activeLayer))
      return
    }
    if (!isValidStampId(id)) return
    void apply(toggleNoteStamp(marks, target.measure, noteId, id, crypto.randomUUID(), activeLayer))
  }

  function handleNoteTextSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const clean = sanitizeNoteText(noteInput)
    if (clean === currentText) return
    void apply(setNoteText(marks, target.measure, noteId, clean, crypto.randomUUID(), activeLayer))
  }

  function handleClearNoteText() {
    if (busy || !noteState.noteText) return
    setNoteInput('')
    void apply(setNoteText(marks, target.measure, noteId, '', crypto.randomUUID(), activeLayer))
  }

  function handleClearAllNoteMarks() {
    if (busy || !hasNoteMarks) return
    setNoteInput('')
    void apply(clearNoteAnnotations(marks, target.measure, noteId, activeLayer))
  }

  function handleAddBarMark(type: 'pencil_note' | 'bookmark') {
    if (busy) return
    const clean = sanitizeBarText(barInput)
    if (type === 'pencil_note' && !clean) return
    const next: ScoreAnnotation = {
      id: crypto.randomUUID(),
      measure: target.measure,
      type,
      ...(activeLayer === 'director' ? { layer: 'director' } : {}),
      label: clean || 'Einstieg',
    }
    setBarInput('')
    void apply([...marks, next])
  }

  function handleRemoveBarNotes() {
    if (busy || !barNotes.length) return
    void apply(marks.filter(m => !(m.measure === target.measure && isBarNote(m) && annotationLayer(m) === activeLayer)))
  }

  function handleRemoveSingleMark(mark: ScoreAnnotation) {
    if (busy) return
    void apply(marks.filter(item => item.id !== mark.id))
  }

  const cleanDraft = sanitizeNoteText(noteInput)
  const textUnchanged = cleanDraft === currentText
  const title = `Takt ${target.measure} · Note ${target.entry + 1}${target.trackLabel ? ' · ' + target.trackLabel : ''}`

  return (
    <BottomSheet
      title={title}
      open
      onOpenChange={open => { if (!open) onClose() }}
    >
      <div className="note-mark-popover" data-layer={activeLayer}>
        {conductorTools && (
          <div className="note-layer-switch" role="group" aria-label="Notizen-Ebene">
            <button
              type="button"
              aria-pressed={activeLayer === 'personal'}
              disabled={busy}
              onClick={() => setSelectedLayer('personal')}
            >
              Eigene Notizen
            </button>
            <button
              type="button"
              className="note-layer-director"
              aria-pressed={activeLayer === 'director'}
              disabled={busy}
              onClick={() => setSelectedLayer('director')}
            >
              Chorleitung
            </button>
          </div>
        )}
        <div className="stamp-grid" role="group" aria-label="Schnell-Stempel">
          {PALETTE_STAMPS.map(item => {
            const active = item.kind === 'breath'
              ? !!noteState.breath
              : noteState.stamp?.stamp === item.id || (!noteState.stamp?.stamp && noteState.stamp?.label === item.symbol)
            return (
              <button
                key={item.id}
                type="button"
                className="stamp-btn"
                aria-label={item.label}
                aria-pressed={active}
                title={item.hint}
                disabled={busy}
                onClick={() => handleStampClick(item.kind, item.id)}
              >
                <span className="stamp-symbol" aria-hidden="true">{item.symbol}</span>
                <span className="stamp-label">{item.label}</span>
              </button>
            )
          })}
        </div>

        <form className="note-text-form" onSubmit={handleNoteTextSubmit}>
          <div className="note-text-header">
            <label htmlFor="note-short-text">Kurz-Notiz an dieser Note</label>
            <span className="note-text-count" aria-live="polite">{noteInput.length} / {MAX_NOTE_TEXT}</span>
          </div>
          <div className="note-text-row">
            <input
              id="note-short-text"
              type="text"
              maxLength={MAX_NOTE_TEXT}
              placeholder="z. B. leise, hell, stummes h"
              enterKeyHint="done"
              disabled={busy}
              value={noteInput}
              onChange={e => setNoteInput(e.target.value)}
            />
            <button
              type="button"
              className="note-text-clear"
              aria-label="Kurz-Notiz löschen"
              disabled={busy || !noteState.noteText}
              onClick={handleClearNoteText}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="note-text-actions">
            {hasNoteMarks && (
              <button
                type="button"
                className="note-clear-all"
                disabled={busy}
                onClick={handleClearAllNoteMarks}
              >
                <Eraser size={16} aria-hidden="true" />
                <span>Note leeren</span>
              </button>
            )}
            <button type="submit" className="note-text-save" disabled={busy || textUnchanged}>
              {cleanDraft ? 'Übernehmen' : 'Text entfernen'}
            </button>
          </div>
        </form>

        <details className="note-bar-details">
          <summary>
            <span>Takt {target.measure} · Takt-Notiz &amp; Lesezeichen</span>
            {barMarks.length > 0 && <span className="note-bar-count">{barMarks.length}</span>}
          </summary>
          <div className="note-bar-body">
            <input
              type="text"
              maxLength={MAX_BAR_TEXT}
              aria-label="Takt-Notiz oder Lesezeichen"
              placeholder="Refrain, langsamer …"
              enterKeyHint="done"
              disabled={busy}
              value={barInput}
              onChange={e => setBarInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            />
            <div className="note-bar-actions">
              <button
                type="button"
                disabled={busy || !sanitizeBarText(barInput)}
                onClick={() => handleAddBarMark('pencil_note')}
              >
                Taktnotiz setzen
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAddBarMark('bookmark')}
              >
                <Bookmark size={16} aria-hidden="true" />
                <span>Lesezeichen</span>
              </button>
              <button
                type="button"
                aria-label="Taktnotiz löschen"
                disabled={busy || !barNotes.length}
                onClick={handleRemoveBarNotes}
              >
                <Trash2 size={16} aria-hidden="true" />
                <span>Notiz löschen</span>
              </button>
            </div>
            {barMarks.length > 0 && (
              <ul className="note-bar-list">
                {barMarks.map(m => (
                  <li key={m.id}>
                    <span>
                      {m.type === 'bookmark' ? '◆ ' : ''}{m.label}
                      {isDirectorAnnotation(m) && <em className="note-layer-tag">Chorleitung</em>}
                    </span>
                    <button
                      type="button"
                      aria-label={'Markierung löschen · ' + m.label}
                      disabled={busy}
                      onClick={() => handleRemoveSingleMark(m)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>

        {error && <p className="note-mark-error" role="alert">{error}</p>}
      </div>
    </BottomSheet>
  )
}
