import { describe, expect, it } from 'vitest'
import {
  addSetlistItem,
  createSetlist,
  moveSetlistItem,
  pruneSetlists,
  removePieceFromSetlists,
  removeSetlistItem,
  renameSetlist,
  resolveSetlistVerses,
  setlistsContainingPiece,
  setSetlistItemVerses,
  validateSetlistRecord,
} from './setlists'

const bassTwoVerseXml = `<score-partwise><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list><part id="P1">
  <measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
    <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><type>whole</type>
      <lyric number="1"><syllabic>single</syllabic><text>Eins</text></lyric>
      <lyric number="2"><syllabic>single</syllabic><text>Zwei</text></lyric>
    </note>
  </measure>
</part></score-partwise>`

const sopranoOneVerseXml = `<score-partwise><part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list><part id="P1">
  <measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type>
      <lyric number="1"><syllabic>single</syllabic><text>Hell</text></lyric>
    </note>
    <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
  </measure>
</part></score-partwise>`

describe('setlists (Pure Core)', () => {
  it('erstellt, benennt um, fügt Stücke ohne Duplikate hinzu, sortiert per Index und entfernt sauber', () => {
    let list = createSetlist('setlist:1', '  Weihnachtskonzert  ', '2026-12-25T10:00:00Z')
    expect(list.name).toBe('Weihnachtskonzert')

    list = renameSetlist(list, 'Adventssingen', '2026-12-25T10:01:00Z')
    expect(list.name).toBe('Adventssingen')

    list = addSetlistItem(list, 'sheet:a')
    list = addSetlistItem(list, 'sheet:b', [2])
    list = addSetlistItem(list, 'sheet:a') // Duplikat wird ignoriert
    expect(list.items).toEqual([{ pieceId: 'sheet:a' }, { pieceId: 'sheet:b', verses: [2] }])

    // Hoch-/Runter-Sortierung per Index
    list = moveSetlistItem(list, 1, -1)
    expect(list.items.map(i => i.pieceId)).toEqual(['sheet:b', 'sheet:a'])
    expect(moveSetlistItem(list, 0, -1)).toBe(list) // am Anfang unverändert

    // Entfernen per Index
    list = removeSetlistItem(list, 0)
    expect(list.items.map(i => i.pieceId)).toEqual(['sheet:a'])
  })

  it('normalisiert Strophen (inkl. gelöschter Strophen) für Bass (G2–C3) und Sopran (C5–G5)', () => {
    let list = createSetlist('setlist:1', 'Probe')
    list = addSetlistItem(list, 'sheet:bass')
    list = setSetlistItemVerses(list, 0, [2], [1, 2])
    expect(list.items[0]!.verses).toEqual([2])

    // Alle ausgewählt -> verses entfällt (= Alle)
    list = setSetlistItemVerses(list, 0, [1, 2], [1, 2])
    expect(list.items[0]!.verses).toBeUndefined()

    // Ungültige / gelöschte Strophe 3 fällt über normalizeVerses auf null zurück
    expect(resolveSetlistVerses({ verses: [3] }, bassTwoVerseXml)).toEqual({ available: [1, 2], verses: null })
    expect(resolveSetlistVerses({ verses: [2] }, bassTwoVerseXml)).toEqual({ available: [1, 2], verses: [2] })
    expect(resolveSetlistVerses({ verses: [1] }, sopranoOneVerseXml)).toEqual({ available: [1], verses: null })
  })

  it('findet betroffene Mappen, entfernt gelöschte Stücke und bereinigt verwaiste Referenzen', () => {
    const a = addSetlistItem(addSetlistItem(createSetlist('setlist:a', 'Konzert'), 'sheet:1'), 'sheet:2')
    const b = addSetlistItem(createSetlist('setlist:b', 'Sommer'), 'sheet:1')
    expect(setlistsContainingPiece([a, b], 'sheet:1').map(s => s.id)).toEqual(['setlist:a', 'setlist:b'])

    const cleaned = removePieceFromSetlists([a, b], 'sheet:1')
    expect(cleaned[0]!.items.map(i => i.pieceId)).toEqual(['sheet:2'])
    expect(cleaned[1]!.items).toEqual([])

    const pruned = pruneSetlists([a, b], new Set(['sheet:2']))
    expect(pruned[0]!.items.map(i => i.pieceId)).toEqual(['sheet:2'])
    expect(pruned[1]!.items).toEqual([])

    expect(validateSetlistRecord(a)?.id).toBe('setlist:a')
    expect(validateSetlistRecord({ id: 'bad', name: 'x', updatedAt: 'now', items: [] })).toBeUndefined()
  })
})
