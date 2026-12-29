import { useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calendar,
  Check,
  ChevronRight,
  Ellipsis,
  FileMusic,
  FolderPlus,
  ListMusic,
  Maximize,
  Minus,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { extractDirectorAnnotations } from '../core/annotations'
import type { BatchExportPieceInput } from '../core/batchExportPlan'
import { formatSetlistDate, groupSetlistsByDate, todayIsoDate } from '../core/libraryIndex'
import {
  addSetlistItem,
  createSetlist,
  formatTransposeSemitones,
  formatTransposeShort,
  moveSetlistItem,
  normalizeSetlistTranspose,
  removeSetlistItem,
  resetAllSetlistTranspose,
  resolveSetlistVerses,
  SETLIST_TRANSPOSE_MAX,
  SETLIST_TRANSPOSE_MIN,
  setSetlistItemTranspose,
  setSetlistItemVerses,
  shiftAllSetlistTranspose,
  transposedKeyPreview,
  updateSetlistMeta,
  type Setlist,
} from '../core/setlists'
import {
  buildSetlistExport,
  parseSetlistExport,
  planSetlistImport,
  sanitizeSetlistFilename,
  type ConflictAction,
  type SetlistImportPlan,
  type SetlistMergeMode,
} from '../core/setlistTransfer'
import type { ScoreAnnotation } from '../core/types'
import { toggleVerse } from '../core/verseFilter'
import { readMarks, type Piece } from '../storage/pieces'
import { applySetlistImport, saveSetlists } from '../storage/setlists'
import { BatchExportSheet } from './BatchExportSheet'
import { BottomSheet } from './BottomSheet'
import { shareOrDownload } from './libraryFiles'
import { useConductorTools } from './useConductorTools'
import './setlists.css'

export interface SetlistNavigation {
  setlistId: string
  setlistName: string
  index: number
  total: number
  verses: number[] | null
  transposeSemitones?: number
  onNavigate: (nextIndex: number) => void
}

interface SetlistsViewProps {
  setlists: Setlist[]
  allPieces: Piece[]
  activeSetlistId?: string
  onSelectSetlist: (id?: string) => void
  onChangeSetlists: (next: Setlist[]) => void
  onPiecesImported: (added: Piece[], updated: Piece[]) => void
  onOpenFromSetlist: (setlist: Setlist, index: number, initialStand?: boolean) => void
}

const pieceCountLabel = (n: number) => (n === 1 ? '1 Lied' : n + ' Lieder')

function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('Datei konnte nicht gelesen werden.'))
    reader.readAsText(file)
  })
}

export function SetlistsView({
  setlists,
  allPieces,
  activeSetlistId,
  onSelectSetlist,
  onChangeSetlists,
  onPiecesImported,
  onOpenFromSetlist,
}: SetlistsViewProps) {
  const { enabled: conductorTools } = useConductorTools()
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDate, setNewDate] = useState('')
  const [nameError, setNameError] = useState('')
  const [menuSetlist, setMenuSetlist] = useState<Setlist>()
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameDate, setRenameDate] = useState('')
  const [addingPiece, setAddingPiece] = useState(false)
  const [shareDraft, setShareDraft] = useState<{ setlist: Setlist; directorCount: number; includeDirector: boolean }>()
  const [batchOpen, setBatchOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [importPlan, setImportPlan] = useState<SetlistImportPlan>()
  const [conflictChoices, setConflictChoices] = useState<Record<string, ConflictAction>>({})
  const [mergeMode, setMergeMode] = useState<SetlistMergeMode>('create')
  const fileInput = useRef<HTMLInputElement>(null)

  const pieceById = useMemo(
    () => new Map(allPieces.filter(p => p.id).map(p => [p.id!, p])),
    [allPieces],
  )
  const activeSetlist = useMemo(
    () => (activeSetlistId ? setlists.find(s => s.id === activeSetlistId) : undefined),
    [activeSetlistId, setlists],
  )
  const grouped = useMemo(
    () => groupSetlistsByDate(setlists, todayIsoDate()),
    [setlists],
  )

  async function persist(next: Setlist[]) {
    onChangeSetlists(next)
    try {
      await saveSetlists(next)
    } catch {
      setStatus('Die Mappe konnte nicht dauerhaft gespeichert werden.')
    }
  }

  async function handleCreate() {
    try {
      const created = createSetlist('setlist:' + crypto.randomUUID(), newName, undefined, newDate || undefined)
      const next = [created, ...setlists]
      await persist(next)
      setCreating(false)
      setNewName('')
      setNewDate('')
      setNameError('')
      setStatus('')
      onSelectSetlist(created.id)
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Bitte gib einen Namen ein.')
    }
  }

  async function handleRename(target: Setlist) {
    try {
      const updated = updateSetlistMeta(target, { name: renameValue, date: renameDate || undefined })
      const next = setlists.map(s => (s.id === target.id ? updated : s))
      await persist(next)
      setMenuSetlist(undefined)
      setRenaming(false)
      setRenameValue('')
      setRenameDate('')
      setNameError('')
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Bitte gib einen Namen ein.')
    }
  }

  async function handleDelete(target: Setlist) {
    if (!window.confirm('Mappe „' + target.name + '“ löschen? Alle Stücke bleiben in deiner Bibliothek erhalten.')) return
    const next = setlists.filter(s => s.id !== target.id)
    await persist(next)
    if (activeSetlistId === target.id) onSelectSetlist(undefined)
    setMenuSetlist(undefined)
    setStatus('Mappe „' + target.name + '“ gelöscht.')
  }

  async function collectMarksMap(target: Setlist): Promise<Map<string, ScoreAnnotation[]>> {
    const uniqueIds = [...new Set(target.items.map(i => i.pieceId))]
    const entries = await Promise.all(
      uniqueIds.map(async id => {
        try {
          return [id, await readMarks(id)] as const
        } catch {
          return [id, [] as ScoreAnnotation[]] as const
        }
      }),
    )
    return new Map(entries)
  }

  async function executeShare(target: Setlist, includeDirectorMarks: boolean) {
    const validInputs = allPieces
      .filter((p): p is Piece & { id: string } => !!p.id)
      .map(p => ({ id: p.id, title: p.title, xml: p.xml, builtIn: p.builtIn, readOnly: p.readOnly }))
    const marksByPieceId = includeDirectorMarks ? await collectMarksMap(target) : undefined
    const payload = buildSetlistExport(target, validInputs, undefined, {
      includeDirectorMarks,
      marksByPieceId,
    })
    if (!payload.pieces.length) {
      setStatus('Füge zuerst mindestens ein Stück hinzu, bevor du die Mappe teilst.')
      return
    }
    const file = new File([JSON.stringify(payload, null, 2)], sanitizeSetlistFilename(target.name), {
      type: 'application/json',
    })
    const result = await shareOrDownload(file)
    setMenuSetlist(undefined)
    setShareDraft(undefined)
    if (result !== 'cancelled') {
      const directorCount = payload.pieces.reduce((sum, p) => sum + (p.directorMarks?.length ?? 0), 0)
      const hintNote = directorCount > 0
        ? ` · inkl. ${directorCount} ${directorCount === 1 ? 'Hinweis' : 'Hinweise'} der Chorleitung`
        : ''
      setStatus(
        'Mappe „' + target.name + '“ (' + pieceCountLabel(payload.pieces.length) + hintNote + ') ' +
        (result === 'shared' ? 'geteilt.' : 'als Datei gespeichert.'),
      )
    }
  }

  async function handleShare(target: Setlist) {
    if (!conductorTools) {
      await executeShare(target, false)
      return
    }
    const marksMap = await collectMarksMap(target)
    let directorCount = 0
    for (const marks of marksMap.values()) {
      directorCount += extractDirectorAnnotations(marks).length
    }
    setMenuSetlist(undefined)
    setShareDraft({
      setlist: target,
      directorCount,
      includeDirector: directorCount > 0,
    })
  }

  async function handleFileSelected(picked: File) {
    setBusy(true)
    setStatus('')
    try {
      const rawText = await readFileText(picked)
      const parsed = parseSetlistExport(rawText)
      const existingInputs = allPieces
        .filter((p): p is Piece & { id: string } => !!p.id)
        .map(p => ({ id: p.id, title: p.title, xml: p.xml, builtIn: p.builtIn, readOnly: p.readOnly }))
      const plan = planSetlistImport(parsed, existingInputs, setlists)
      const defaults: Record<string, ConflictAction> = {}
      for (const entry of plan.pieces) {
        if (entry.status === 'changed') defaults[entry.exported.id] = entry.defaultAction
      }
      setConflictChoices(defaults)
      setMergeMode(plan.defaultMergeMode)
      setImportPlan(plan)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Die Mappen-Datei konnte nicht gelesen werden.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmImport() {
    if (!importPlan) return
    setBusy(true)
    setStatus('')
    try {
      const applied = await applySetlistImport(importPlan, allPieces, setlists, conflictChoices, mergeMode)
      onPiecesImported(applied.addedPieces, applied.updatedPieces)
      onChangeSetlists(applied.setlists)
      setImportPlan(undefined)
      onSelectSetlist(applied.setlist.id)
      setStatus('Mappe „' + applied.setlist.name + '“ übernommen.')
    } catch {
      setStatus('Die Auftrittsmappe konnte nicht importiert werden.')
    } finally {
      setBusy(false)
    }
  }

  function updateActive(updater: (current: Setlist) => Setlist) {
    if (!activeSetlist) return
    const nextList = updater(activeSetlist)
    if (nextList === activeSetlist) return
    void persist(setlists.map(s => (s.id === activeSetlist.id ? nextList : s)))
  }

  const importSheet = (() => {
    const plan = importPlan
    const dateLabel = plan ? formatSetlistDate(plan.file.setlist.date) : ''
    const plannedById = plan ? new Map(plan.pieces.map(p => [p.exported.id, p])) : undefined
    const importItems = plan && plannedById
      ? plan.file.setlist.items
          .map(item => {
            const entry = plannedById.get(item.pieceId)
            return entry ? { entry, transpose: normalizeSetlistTranspose(item.transposeSemitones) } : undefined
          })
          .filter((row): row is NonNullable<typeof row> => !!row)
      : []
    const songCount = importItems.length
    const breakdownParts: string[] = []
    if (plan) {
      if (plan.newCount > 0) breakdownParts.push(plan.newCount === 1 ? '1 neu' : plan.newCount + ' neu')
      if (plan.existingCount > 0) {
        breakdownParts.push(
          plan.existingCount === 1
            ? '1 bereits in deiner Bibliothek'
            : plan.existingCount + ' bereits in deiner Bibliothek',
        )
      }
      if (plan.changedCount > 0) {
        breakdownParts.push(plan.changedCount === 1 ? '1 geändert' : plan.changedCount + ' geändert')
      }
      if (plan.transposedItemCount > 0) {
        breakdownParts.push(
          plan.transposedItemCount === 1
            ? '1 Lied transponiert'
            : plan.transposedItemCount + ' Lieder transponiert',
        )
      }
    }
    return (
      <BottomSheet
        title="Auftrittsmappe hinzufügen"
        open={!!plan}
        onOpenChange={open => { if (!open && !busy) setImportPlan(undefined) }}
      >
        {plan && (
          <div className="setlist-import-sheet">
            <div className="setlist-import-head">
              <h3 className="font-editorial">{plan.file.setlist.name}</h3>
              {dateLabel && (
                <span className="setlist-detail-date">
                  <Calendar size={14} aria-hidden="true" />
                  {dateLabel}
                </span>
              )}
            </div>

            <p className="setlist-import-summary" role="status">
              Enthält {pieceCountLabel(songCount)} für „{plan.file.setlist.name}“ – jetzt hinzufügen?
            </p>

            {breakdownParts.length > 0 && (
              <p className="setlist-import-breakdown">{breakdownParts.join(' · ')}</p>
            )}

            {plan.directorMarkCount > 0 && (
              <p className="setlist-director-note">
                Enthält {plan.directorMarkCount} {plan.directorMarkCount === 1 ? 'Hinweis' : 'Hinweise'} der Chorleitung – deine eigenen Notizen bleiben unverändert.
              </p>
            )}

            {importItems.length > 0 && (
              <ol className="setlist-import-list" aria-label="Enthaltene Lieder">
                {importItems.map(({ entry, transpose }, idx) => (
                  <li key={`${entry.exported.id}-${idx}`} className="setlist-import-item">
                    <span className="setlist-item-num" aria-hidden="true">{idx + 1}</span>
                    <span className="setlist-import-item-title">{entry.exported.title}</span>
                    {transpose && (
                      <span className="setlist-transpose-pill">{formatTransposeSemitones(transpose)}</span>
                    )}
                    <span className="setlist-import-badge" data-status={entry.status}>
                      {entry.status === 'new' ? 'Neu' : entry.status === 'existing' ? 'Vorhanden' : 'Geändert'}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {plan.matchingSetlist && (
              <div className="setlist-merge-group" role="group" aria-label="Vorhandene Mappe">
                <p className="setlist-import-hint">
                  Diese Mappe ist bereits als „{plan.matchingSetlist.name}“ vorhanden.
                </p>
                <div className="setlist-choice-row">
                  <button
                    type="button"
                    aria-pressed={mergeMode === 'update'}
                    onClick={() => setMergeMode('update')}
                  >
                    Bestehende aktualisieren
                  </button>
                  <button
                    type="button"
                    aria-pressed={mergeMode === 'create'}
                    onClick={() => setMergeMode('create')}
                  >
                    Als neue Mappe
                  </button>
                </div>
              </div>
            )}

            {plan.changedCount > 0 && (
              <div className="setlist-conflicts">
                <h3>Geänderte Stücke</h3>
                {plan.pieces
                  .filter(p => p.status === 'changed')
                  .map(entry => {
                    const chosen = conflictChoices[entry.exported.id] ?? entry.defaultAction
                    return (
                      <div className="setlist-conflict-card" key={entry.exported.id}>
                        <strong>{entry.exported.title}</strong>
                        <small>
                          {entry.matchReason === 'title'
                            ? 'Gleicher Titel, anderer Inhalt'
                            : !entry.canReplace
                              ? 'Abweichende Fassung des Beispielstücks'
                              : 'Geänderte Fassung zu vorhandenem Stück'}
                        </small>
                        <div className="setlist-choice-row" role="group" aria-label={'Konflikt für ' + entry.exported.title}>
                          <button
                            type="button"
                            aria-pressed={chosen === 'keep'}
                            onClick={() => setConflictChoices(prev => ({ ...prev, [entry.exported.id]: 'keep' }))}
                          >
                            Bestehendes behalten
                          </button>
                          {entry.canReplace && (
                            <button
                              type="button"
                              aria-pressed={chosen === 'replace'}
                              onClick={() => setConflictChoices(prev => ({ ...prev, [entry.exported.id]: 'replace' }))}
                            >
                              Aktualisieren
                            </button>
                          )}
                          <button
                            type="button"
                            aria-pressed={chosen === 'copy'}
                            onClick={() => setConflictChoices(prev => ({ ...prev, [entry.exported.id]: 'copy' }))}
                          >
                            Als Kopie
                          </button>
                        </div>
                      </div>
                    )
                  })}
              </div>
            )}

            <div className="setlist-import-actions">
              <button type="button" className="primary" disabled={busy} onClick={() => void confirmImport()}>
                Mappe hinzufügen
              </button>
              <button type="button" className="version-cancel" disabled={busy} onClick={() => setImportPlan(undefined)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    )
  })()

  const shareSheet = (
    <BottomSheet
      title="Mappe teilen"
      open={!!shareDraft}
      onOpenChange={open => { if (!open) setShareDraft(undefined) }}
    >
      {shareDraft && (
        <div className="conductor-sheet">
          <p className="conductor-note">
            Teilt „{shareDraft.setlist.name}“ als eine Datei inkl. Strophenauswahl und Mappen-Transposition. Persönliche Notizen werden niemals mitgegeben.
          </p>
          <button
            type="button"
            className="stand-unroll-row batch-switch-row"
            role="switch"
            aria-checked={shareDraft.includeDirector}
            disabled={shareDraft.directorCount === 0}
            onClick={() => setShareDraft(prev => prev ? { ...prev, includeDirector: !prev.includeDirector } : prev)}
          >
            <span>
              Chorleitungs-Hinweise mitgeben
              <small style={{ display: 'block', color: 'var(--text-secondary)', fontWeight: 400 }}>
                {shareDraft.directorCount === 0
                  ? 'Noch keine Chorleitungs-Hinweise in dieser Mappe.'
                  : `${shareDraft.directorCount} ${shareDraft.directorCount === 1 ? 'Hinweis' : 'Hinweise'} in dieser Mappe`}
              </small>
            </span>
            <span className="switch" />
          </button>
          <div className="batch-actions">
            <button
              type="button"
              className="primary batch-start-btn"
              onClick={() => void executeShare(shareDraft.setlist, shareDraft.includeDirector)}
            >
              <Share2 size={18} aria-hidden="true" />
              <span>Mappe teilen</span>
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  )

  if (activeSetlist) {
    const resolvedItems = activeSetlist.items
      .map((item, index) => ({ item, index, piece: pieceById.get(item.pieceId) }))
      .filter((entry): entry is { item: Setlist['items'][number]; index: number; piece: Piece } => !!entry.piece)
    const existingIds = new Set(activeSetlist.items.map(i => i.pieceId))
    const anyTransposed = resolvedItems.some(({ item }) => !!normalizeSetlistTranspose(item.transposeSemitones))
    const batchPieces: BatchExportPieceInput[] = resolvedItems.map(({ item, piece }) => ({
      id: piece.id ?? piece.title,
      title: piece.title,
      xml: piece.xml,
      readOnly: piece.readOnly,
      transposeSemitones: normalizeSetlistTranspose(item.transposeSemitones),
      verses: resolveSetlistVerses(item, piece.xml).verses,
    }))

    return (
      <section className="setlist-detail" aria-label={'Auftrittsmappe ' + activeSetlist.name}>
        <div className="setlist-detail-head">
          <button
            type="button"
            className="setlist-back"
            aria-label="Zurück zu allen Auftritten"
            onClick={() => { setStatus(''); onSelectSetlist(undefined) }}
          >
            <ArrowLeft size={18} />
            <span>Auftritte</span>
          </button>
          <div className="setlist-detail-actions">
            <button
              type="button"
              className="setlist-pill-action"
              disabled={!resolvedItems.length}
              onClick={() => void handleShare(activeSetlist)}
            >
              <Share2 size={17} />
              <span>Teilen</span>
            </button>
            <button
              type="button"
              className="setlist-pill-action primary-subtle"
              onClick={() => setAddingPiece(true)}
            >
              <Plus size={18} />
              <span>Stück</span>
            </button>
          </div>
        </div>

        <div className="setlist-title-row">
          <div className="setlist-title-stack">
            <h2 className="font-editorial">{activeSetlist.name}</h2>
            {activeSetlist.date && (
              <span className="setlist-detail-date">
                <Calendar size={14} aria-hidden="true" />
                {formatSetlistDate(activeSetlist.date)}
              </span>
            )}
          </div>
          <span className="setlist-count">{pieceCountLabel(resolvedItems.length)}</span>
        </div>

        {resolvedItems.length > 0 && (
          <div className="setlist-detail-stand-row">
            <button
              type="button"
              className="setlist-pill-action primary-subtle setlist-detail-stand"
              aria-label={'Notenständer für „' + activeSetlist.name + '“ öffnen'}
              onClick={() => { setStatus(''); onOpenFromSetlist(activeSetlist, resolvedItems[0]!.index, true) }}
            >
              <Maximize size={17} aria-hidden="true" />
              <span>Notenständer</span>
            </button>
            {conductorTools && (
              <button
                type="button"
                className="setlist-pill-action"
                onClick={() => setBatchOpen(true)}
              >
                <Archive size={17} aria-hidden="true" />
                <span>Übe-Dateien als Paket (ZIP)</span>
              </button>
            )}
          </div>
        )}

        {conductorTools && resolvedItems.length > 1 && (
          <div className="setlist-conductor-toolbar" role="group" aria-label="Alle Lieder dieser Mappe transponieren">
            <span className="setlist-transpose-label">Alle Lieder:</span>
            <button
              type="button"
              className="setlist-transpose-reset"
              aria-label="Alle Lieder 1 Halbton tiefer"
              onClick={() => updateActive(list => shiftAllSetlistTranspose(list, -1))}
            >
              −1 HT
            </button>
            <button
              type="button"
              className="setlist-transpose-reset"
              aria-label="Alle Lieder 1 Halbton höher"
              onClick={() => updateActive(list => shiftAllSetlistTranspose(list, 1))}
            >
              +1 HT
            </button>
            {anyTransposed && (
              <button
                type="button"
                className="setlist-transpose-reset"
                onClick={() => updateActive(list => resetAllSetlistTranspose(list))}
              >
                Alle auf Original
              </button>
            )}
          </div>
        )}

        {status && <p className="setlist-status" role="status">{status}</p>}

        {!resolvedItems.length ? (
          <div className="setlist-empty">
            <p>Noch keine Stücke in dieser Mappe. Tippe auf „+ Stück“, um Lieder aus deiner Bibliothek hinzuzufügen.</p>
          </div>
        ) : (
          <ol className="setlist-items">
            {resolvedItems.map(({ item, index, piece }, displayIdx) => {
              const { available, verses } = resolveSetlistVerses(item, piece.xml)
              return (
                <li className="setlist-item-card" key={`${item.pieceId}-${index}`}>
                  <div className="setlist-item-top">
                    <button
                      type="button"
                      className="setlist-item-open"
                      onClick={() => onOpenFromSetlist(activeSetlist, index)}
                    >
                      <span className="setlist-item-num">{displayIdx + 1}</span>
                      <span className="setlist-item-title">{piece.title}</span>
                      {!conductorTools && normalizeSetlistTranspose(item.transposeSemitones) && (
                        <span className="setlist-transpose-pill">
                          {formatTransposeShort(item.transposeSemitones)}
                        </span>
                      )}
                      <ChevronRight size={18} className="setlist-item-chevron" />
                    </button>
                    <div className="setlist-item-controls">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={piece.title + ' nach oben'}
                        disabled={index === 0}
                        onClick={() => updateActive(list => moveSetlistItem(list, index, -1))}
                      >
                        <ArrowUp size={17} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={piece.title + ' nach unten'}
                        disabled={index >= activeSetlist.items.length - 1}
                        onClick={() => updateActive(list => moveSetlistItem(list, index, 1))}
                      >
                        <ArrowDown size={17} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={piece.title + ' aus Mappe entfernen'}
                        onClick={() => updateActive(list => removeSetlistItem(list, index))}
                      >
                        <X size={17} />
                      </button>
                    </div>
                  </div>
                  {available.length >= 2 && (
                    <div className="setlist-item-verses">
                      <span className="setlist-verses-label">Strophen</span>
                      <div className="verse-pills" role="group" aria-label={'Strophen für ' + piece.title}>
                        <button
                          type="button"
                          aria-pressed={verses === null}
                          onClick={() => updateActive(list => setSetlistItemVerses(list, index, null, available))}
                        >
                          Alle
                        </button>
                        {available.map(v => (
                          <button
                            key={v}
                            type="button"
                            aria-label={'Strophe ' + v}
                            aria-pressed={verses !== null && verses.includes(v)}
                            onClick={() =>
                              updateActive(list =>
                                setSetlistItemVerses(list, index, toggleVerse(verses, v, available), available),
                              )
                            }
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {conductorTools && (() => {
                    const shift = normalizeSetlistTranspose(item.transposeSemitones) ?? 0
                    const keyInfo = transposedKeyPreview(piece.xml, shift)
                    return (
                      <div className="setlist-item-transpose">
                        <div className="setlist-transpose-info">
                          <span className="setlist-transpose-label">Mappen-Transposition</span>
                          {keyInfo && (
                            <span className="setlist-transpose-key">
                              {shift === 0 ? keyInfo.base : `${keyInfo.base} → ${keyInfo.transposed}`}
                            </span>
                          )}
                        </div>
                        <div className="setlist-transpose-controls" role="group" aria-label={'Transposition für ' + piece.title}>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={piece.title + ' 1 Halbton tiefer'}
                            disabled={shift <= SETLIST_TRANSPOSE_MIN}
                            onClick={() => updateActive(list => setSetlistItemTranspose(list, index, shift - 1))}
                          >
                            <Minus size={17} />
                          </button>
                          <span className="setlist-transpose-val">{formatTransposeShort(shift)}</span>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={piece.title + ' 1 Halbton höher'}
                            disabled={shift >= SETLIST_TRANSPOSE_MAX}
                            onClick={() => updateActive(list => setSetlistItemTranspose(list, index, shift + 1))}
                          >
                            <Plus size={17} />
                          </button>
                          {shift !== 0 && (
                            <button
                              type="button"
                              className="setlist-transpose-reset"
                              onClick={() => updateActive(list => setSetlistItemTranspose(list, index, 0))}
                            >
                              Auf Original
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })()}
                </li>
              )
            })}
          </ol>
        )}

        <BottomSheet title="Stück zur Mappe hinzufügen" open={addingPiece} onOpenChange={setAddingPiece}>
          <div className="setlist-picker">
            {!allPieces.length ? (
              <p>Deine Bibliothek enthält noch keine Stücke.</p>
            ) : (
              allPieces.map(piece => {
                const included = !!piece.id && existingIds.has(piece.id)
                return (
                  <button
                    key={piece.id}
                    type="button"
                    className="piece-row setlist-picker-row"
                    disabled={included || !piece.id}
                    onClick={() => {
                      if (!piece.id) return
                      updateActive(list => addSetlistItem(list, piece.id!))
                    }}
                  >
                    <FileMusic size={19} />
                    <span>{piece.title}</span>
                    {included ? (
                      <span className="setlist-added-badge">
                        <Check size={16} aria-hidden="true" />
                        Enthalten
                      </span>
                    ) : (
                      <Plus size={18} />
                    )}
                  </button>
                )
              })
            )}
          </div>
        </BottomSheet>
        {importSheet}
        {shareSheet}
        {conductorTools && (
          <BatchExportSheet
            open={batchOpen}
            onOpenChange={setBatchOpen}
            archiveTitle={activeSetlist.name}
            pieces={batchPieces}
          />
        )}
      </section>
    )
  }

  const renderSetlistCard = (list: Setlist) => {
    const firstValidIndex = list.items.findIndex(item => pieceById.has(item.pieceId))
    const count = list.items.filter(item => pieceById.has(item.pieceId)).length
    const dateLabel = formatSetlistDate(list.date)
    return (
      <div className="setlist-card" key={list.id}>
        <button
          type="button"
          className="setlist-card-open"
          onClick={() => { setStatus(''); onSelectSetlist(list.id) }}
        >
          <span className="setlist-card-icon" aria-hidden="true">
            {dateLabel ? <Calendar size={19} /> : <ListMusic size={20} />}
          </span>
          <span className="setlist-card-meta">
            <strong className="font-editorial">{list.name}</strong>
            <span>
              {dateLabel ? `${dateLabel} · ${pieceCountLabel(count)}` : pieceCountLabel(count)}
            </span>
          </span>
        </button>
        {firstValidIndex >= 0 && (
          <button
            type="button"
            className="setlist-pill-action setlist-card-stand"
            aria-label={'Notenständer für „' + list.name + '“ öffnen'}
            onClick={() => { setStatus(''); onOpenFromSetlist(list, firstValidIndex, true) }}
          >
            <Maximize size={16} aria-hidden="true" />
            <span>Notenständer</span>
          </button>
        )}
        <ChevronRight size={18} className="setlist-item-chevron setlist-card-chevron" aria-hidden="true" />
        <button
          type="button"
          className="icon-button setlist-card-menu"
          aria-label={list.name + ' verwalten'}
          onClick={() => {
            setMenuSetlist(list)
            setRenaming(false)
            setRenameValue(list.name)
            setRenameDate(list.date ?? '')
            setNameError('')
          }}
        >
          <Ellipsis size={19} />
        </button>
      </div>
    )
  }

  return (
    <section className="setlists-overview" aria-label="Auftritte und Mappen">
      <div className="setlists-actions">
        <button
          type="button"
          className="setlist-pill-action primary-subtle"
          disabled={busy}
          onClick={() => { setNewName(''); setNewDate(''); setNameError(''); setCreating(true) }}
        >
          <FolderPlus size={18} />
          <span>Neue Mappe</span>
        </button>
        <button
          type="button"
          className="setlist-pill-action"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <Upload size={18} />
          <span>Mappe importieren</span>
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          accept=".json,application/json"
          aria-label="Auftrittsmappe importieren"
          onChange={event => {
            const picked = event.target.files?.[0]
            event.target.value = ''
            if (picked) void handleFileSelected(picked)
          }}
        />
      </div>

      {status && <p className="setlist-status" role="status">{status}</p>}

      {!setlists.length ? (
        <div className="setlist-empty">
          <ListMusic size={28} aria-hidden="true" />
          <p>Lege eine Auftrittsmappe für Konzerte oder Gottesdienste an – oder importiere eine geteilte Chor-Mappe.</p>
        </div>
      ) : (
        <div className="setlist-groups">
          {grouped.upcoming.length > 0 && (
            <div className="setlist-group">
              <h3 className="setlist-group-heading">Kommende Auftritte</h3>
              <div className="setlist-cards">
                {grouped.upcoming.map(renderSetlistCard)}
              </div>
            </div>
          )}
          {grouped.past.length > 0 && (
            <div className="setlist-group">
              <h3 className="setlist-group-heading">Vergangene Auftritte</h3>
              <div className="setlist-cards">
                {grouped.past.map(renderSetlistCard)}
              </div>
            </div>
          )}
          {grouped.undated.length > 0 && (
            <div className="setlist-group">
              <h3 className="setlist-group-heading">Ohne Termin</h3>
              <div className="setlist-cards">
                {grouped.undated.map(renderSetlistCard)}
              </div>
            </div>
          )}
        </div>
      )}

      <BottomSheet
        title="Neue Auftrittsmappe"
        open={creating}
        onOpenChange={open => { if (!open) { setCreating(false); setNameError('') } }}
      >
        <form
          className="rename-form"
          onSubmit={event => { event.preventDefault(); void handleCreate() }}
        >
          <label className="setlist-field">
            <span>Name der Mappe</span>
            <input
              aria-label="Name der Auftrittsmappe"
              autoFocus
              maxLength={100}
              placeholder="z. B. Weihnachtskonzert"
              value={newName}
              onChange={e => { setNewName(e.target.value); setNameError('') }}
            />
          </label>
          <label className="setlist-field">
            <span>Auftrittsdatum (optional)</span>
            <div className="setlist-date-row">
              <input
                type="date"
                aria-label="Auftrittsdatum (optional)"
                value={newDate}
                onChange={e => { setNewDate(e.target.value); setNameError('') }}
              />
              {newDate && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Datum entfernen"
                  onClick={() => setNewDate('')}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </label>
          {nameError && <p role="alert">{nameError}</p>}
          <div className="rename-actions">
            <button type="button" onClick={() => setCreating(false)}>Abbrechen</button>
            <button type="submit" className="primary" disabled={!newName.trim()}>Anlegen</button>
          </div>
        </form>
      </BottomSheet>

      <BottomSheet
        title={renaming ? 'Mappe bearbeiten' : menuSetlist?.name ?? ''}
        open={!!menuSetlist}
        onOpenChange={open => { if (!open) { setMenuSetlist(undefined); setRenaming(false); setNameError('') } }}
      >
        {menuSetlist && (renaming ? (
          <form
            className="rename-form"
            onSubmit={event => { event.preventDefault(); void handleRename(menuSetlist) }}
          >
            <label className="setlist-field">
              <span>Name der Mappe</span>
              <input
                aria-label="Neuer Mappen-Name"
                autoFocus
                maxLength={100}
                value={renameValue}
                onChange={e => { setRenameValue(e.target.value); setNameError('') }}
              />
            </label>
            <label className="setlist-field">
              <span>Auftrittsdatum (optional)</span>
              <div className="setlist-date-row">
                <input
                  type="date"
                  aria-label="Auftrittsdatum (optional)"
                  value={renameDate}
                  onChange={e => { setRenameDate(e.target.value); setNameError('') }}
                />
                {renameDate && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Datum entfernen"
                    onClick={() => setRenameDate('')}
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            </label>
            {nameError && <p role="alert">{nameError}</p>}
            <div className="rename-actions">
              <button type="button" onClick={() => setRenaming(false)}>Abbrechen</button>
              <button type="submit" className="primary" disabled={!renameValue.trim()}>Speichern</button>
            </div>
          </form>
        ) : (
          <div className="piece-menu">
            <button
              type="button"
              className="piece-row"
              onClick={() => {
                setRenameValue(menuSetlist.name)
                setRenameDate(menuSetlist.date ?? '')
                setNameError('')
                setRenaming(true)
              }}
            >
              <Pencil size={20} /><span>Name &amp; Datum bearbeiten</span>
            </button>
            <button
              type="button"
              className="piece-row"
              onClick={() => void handleShare(menuSetlist)}
            >
              <Share2 size={20} /><span>Mappe teilen / exportieren</span>
            </button>
            <button
              type="button"
              className="piece-row"
              onClick={() => void handleDelete(menuSetlist)}
            >
              <Trash2 size={20} /><span>Mappe löschen</span>
            </button>
          </div>
        ))}
      </BottomSheet>

      {importSheet}
      {shareSheet}
    </section>
  )
}
