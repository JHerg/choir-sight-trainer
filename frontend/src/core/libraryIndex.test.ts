import { describe, expect, it } from 'vitest'
import {
  availableIndexLetters,
  filterPieces,
  formatSetlistDate,
  groupSetlistsByDate,
  indexLetter,
  pickFeaturedSetlist,
  sortPiecesAlphabetically,
} from './libraryIndex'
import {
  addSetlistItem,
  createSetlist,
  normalizeSetlistDate,
  updateSetlistMeta,
  validateSetlistRecord,
} from './setlists'
import { buildSetlistExport, parseSetlistExport } from './setlistTransfer'

const bassXml = '<score-partwise version="4.0"><part-list><score-part id="B"><part-name>Bass</part-name></score-part></part-list>' +
  '<part id="B"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
  '<clef><sign>F</sign><line>4</line></clef></attributes>' +
  '<note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>' +
  '<note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note></measure></part></score-partwise>'

const sopranoXml = '<score-partwise version="4.0"><part-list><score-part id="S"><part-name>Sopran</part-name></score-part></part-list>' +
  '<part id="S"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>' +
  '<clef><sign>G</sign><line>2</line></clef></attributes>' +
  '<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>' +
  '<note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note></measure></part></score-partwise>'

describe('libraryIndex & Setlist-Datum (Pure Core)', () => {
  it('sortiert Lieder deutsch alphabetisch inkl. Ä/Ö/Ü unter A/O/U, ß unter S und # für Ziffern/Sonderzeichen', () => {
    expect(indexLetter('Ährenfeld')).toBe('A')
    expect(indexLetter('Öffnet die Tore')).toBe('O')
    expect(indexLetter('Über den Wolken')).toBe('U')
    expect(indexLetter('ß-Test')).toBe('S')
    expect(indexLetter('23. Psalm')).toBe('#')
    expect(indexLetter('   ')).toBe('#')

    const pieces = [
      { id: '1', title: 'Über den Wolken' },
      { id: '2', title: 'Abend am Fluss' },
      { id: '3', title: 'Ährenfeld' },
      { id: '4', title: '23. Psalm' },
      { id: '5', title: 'Morgenlied 10' },
      { id: '6', title: 'Morgenlied 2' },
    ]
    expect(sortPiecesAlphabetically(pieces).map(p => p.title)).toEqual([
      '23. Psalm',
      'Abend am Fluss',
      'Ährenfeld',
      'Morgenlied 2',
      'Morgenlied 10',
      'Über den Wolken',
    ])

    const letters = availableIndexLetters(pieces)
    expect([...letters].sort()).toEqual(['#', 'A', 'M', 'U'])

    expect(filterPieces(pieces, '', 'A').map(p => p.title)).toEqual(['Abend am Fluss', 'Ährenfeld'])
    expect(filterPieces(pieces, 'morgen', null).map(p => p.title)).toEqual(['Morgenlied 2', 'Morgenlied 10'])
    expect(filterPieces(pieces, 'fluss', 'A').map(p => p.title)).toEqual(['Abend am Fluss'])
    expect(filterPieces(pieces, 'fluss', 'M')).toEqual([])
  })

  it('validiert ISO-Kalenderdaten streng (inkl. Schaltjahr & Verwerfen von 2026-02-31) und rund-tript über .chorraum-mappe.json', () => {
    expect(normalizeSetlistDate('2026-12-24')).toBe('2026-12-24')
    expect(normalizeSetlistDate('2028-02-29')).toBe('2028-02-29')
    expect(normalizeSetlistDate('2026-02-29')).toBeUndefined()
    expect(normalizeSetlistDate('2026-02-31')).toBeUndefined()
    expect(normalizeSetlistDate('2026-13-01')).toBeUndefined()
    expect(normalizeSetlistDate('24.12.2026')).toBeUndefined()
    expect(normalizeSetlistDate('')).toBeUndefined()

    expect(formatSetlistDate('2026-12-24')).toBe('Do., 24. Dez. 2026')
    expect(formatSetlistDate('invalid')).toBe('')

    let list = createSetlist('setlist:k1', 'Weihnachtskonzert', '2026-12-01T10:00:00Z', '2026-12-24')
    expect(list.date).toBe('2026-12-24')
    list = addSetlistItem(list, 'sheet:bass')
    list = addSetlistItem(list, 'sheet:soprano')

    // Export & Re-Import erhält date (mit Bass G2-C3 und Sopran C5-G5)
    const exported = buildSetlistExport(list, [
      { id: 'sheet:bass', title: 'Basslied', xml: bassXml },
      { id: 'sheet:soprano', title: 'Sopranlied', xml: sopranoXml },
    ])
    expect(exported.setlist.date).toBe('2026-12-24')
    const parsed = parseSetlistExport(JSON.stringify(exported))
    expect(parsed.setlist.date).toBe('2026-12-24')

    // Abwärtskompatibilität: ältere Mappen ohne date bleiben gültig
    const legacyRecord = validateSetlistRecord({
      id: 'setlist:old',
      name: 'Ohne Datum',
      updatedAt: '2026-12-01T10:00:00Z',
      items: [{ pieceId: 'sheet:bass' }],
    })
    expect(legacyRecord?.date).toBeUndefined()
    expect(validateSetlistRecord({
      id: 'setlist:bad',
      name: 'Defekt',
      date: '2026-02-31',
      updatedAt: '2026-12-01T10:00:00Z',
      items: [],
    })).toBeUndefined()

    // Datum nachträglich ändern & entfernen über updateSetlistMeta
    const cleared = updateSetlistMeta(list, { name: 'Weihnachtskonzert Neu', date: '' })
    expect(cleared.name).toBe('Weihnachtskonzert Neu')
    expect(cleared.date).toBeUndefined()
  })

  it('gruppiert Auftritte chronologisch (Kommende aufsteigend, Vergangene absteigend, Ohne Termin) und wählt die richtige Startseiten-Mappe', () => {
    const validIds = new Set(['sheet:bass', 'sheet:soprano'])
    const today = '2026-12-15'

    const pastOld = addSetlistItem(createSetlist('setlist:p1', 'Herbstkonzert', '2026-10-01T10:00:00Z', '2026-10-10'), 'sheet:bass')
    const pastRecent = addSetlistItem(createSetlist('setlist:p2', 'Advent 1', '2026-11-20T10:00:00Z', '2026-11-29'), 'sheet:soprano')
    const upcomingNear = addSetlistItem(createSetlist('setlist:u1', 'Weihnachtsfeier', '2026-12-02T10:00:00Z', '2026-12-15'), 'sheet:bass')
    const upcomingFar = addSetlistItem(createSetlist('setlist:u2', 'Neujahr', '2026-12-03T10:00:00Z', '2027-01-01'), 'sheet:soprano')
    const undated = addSetlistItem(createSetlist('setlist:nd', 'Proben-Sammlung', '2026-12-14T10:00:00Z'), 'sheet:bass')
    const emptyUpcoming = createSetlist('setlist:empty', 'Leere Mappe', '2026-12-14T10:00:00Z', '2026-12-15')

    const grouped = groupSetlistsByDate([pastOld, upcomingFar, undated, pastRecent, upcomingNear], today)
    expect(grouped.upcoming.map(s => s.id)).toEqual(['setlist:u1', 'setlist:u2'])
    expect(grouped.past.map(s => s.id)).toEqual(['setlist:p2', 'setlist:p1'])
    expect(grouped.undated.map(s => s.id)).toEqual(['setlist:nd'])

    // Nächster kommender nicht-leerer Auftritt gewinnt (leere Mappe wird übersprungen)
    expect(pickFeaturedSetlist([emptyUpcoming, pastRecent, upcomingFar, upcomingNear, undated], validIds, today, 'setlist:nd')?.id)
      .toBe('setlist:u1')

    // Ohne kommenden Auftritt gewinnt lastSetlistId (sofern nicht leer)
    expect(pickFeaturedSetlist([pastOld, pastRecent, undated], validIds, today, 'setlist:nd')?.id)
      .toBe('setlist:nd')

    // Ohne kommende & ohne lastSetlistId: Fallback auf erste nicht-leere Mappe
    expect(pickFeaturedSetlist([pastOld, pastRecent, undated], validIds, today)?.id)
      .toBe('setlist:p2')

    // Nur leere Mappen -> undefined (Startseiten-Karte bleibt ausgeblendet)
    expect(pickFeaturedSetlist([emptyUpcoming], validIds, today)).toBeUndefined()
  })
})
