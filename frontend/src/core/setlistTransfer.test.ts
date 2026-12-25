import { describe, expect, it } from 'vitest'
import { addSetlistItem, createSetlist } from './setlists'
import {
  buildSetlistExport,
  formatSetlistImportSummary,
  parseSetlistExport,
  planSetlistImport,
  sanitizeSetlistFilename,
  SETLIST_EXPORT_FORMAT,
  SETLIST_FORMAT_VERSION,
  xmlContentHash,
} from './setlistTransfer'

const makeXml = (title: string, step: string, octave: number, verses = 2) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>${title}</work-title></work>
  <part-list><score-part id="P1"><part-name>${octave <= 3 ? 'Bass' : 'Sopran'}</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${octave <= 3 ? 'F' : 'G'}</sign><line>${octave <= 3 ? 4 : 2}</line></clef></attributes>
      <note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type>
        <lyric number="1"><syllabic>single</syllabic><text>Eins</text></lyric>
        ${verses >= 2 ? '<lyric number="2"><syllabic>single</syllabic><text>Zwei</text></lyric>' : ''}
      </note>
    </measure>
  </part>
</score-partwise>`

describe('setlistTransfer (Pure Core)', () => {
  it('erzeugt deterministische synchrone Hashes unabhängig von CRLF/LF und Whitespace', () => {
    const lf = makeXml('Abendlied', 'G', 2)
    const crlf = '\uFEFF' + lf.replace(/\n/g, '\r\n') + '   \r\n'
    const compact = lf.replace(/>\s+</g, '><')
    expect(xmlContentHash(lf)).toBe(xmlContentHash(crlf))
    expect(xmlContentHash(lf)).toBe(xmlContentHash(compact))
    expect(xmlContentHash(lf)).not.toBe(xmlContentHash(makeXml('Abendlied', 'C', 3)))
    expect(sanitizeSetlistFilename('Weihnachts:konzert / 2026?')).toBe('Weihnachts konzert 2026.chorraum-mappe.json')
  })

  it('exportiert vollständige MusicXML + Filter ohne private Daten und prüft formatVersion/Fehldateien', () => {
    let list = createSetlist('setlist:xmas', 'Weihnachtskonzert')
    list = addSetlistItem(list, 'sheet:bass', [2])
    list = addSetlistItem(list, 'sheet:sopran')

    const exported = buildSetlistExport(list, [
      { id: 'sheet:bass', title: 'Stille Nacht', xml: makeXml('Stille Nacht', 'G', 2) },
      { id: 'sheet:sopran', title: 'O du fröhliche', xml: makeXml('O du fröhliche', 'G', 5, 1) },
    ])

    expect(exported.format).toBe(SETLIST_EXPORT_FORMAT)
    expect(exported.formatVersion).toBe(SETLIST_FORMAT_VERSION)
    // Vollständiges XML (alle Strophen enthalten!), Filter getrennt
    expect(exported.pieces[0]!.xml).toContain('Eins')
    expect(exported.pieces[0]!.xml).toContain('Zwei')
    expect(exported.setlist.items[0]!.verses).toEqual([2])
    // Keine privaten Daten im JSON
    const serialized = JSON.stringify(exported)
    expect(serialized).not.toMatch(/marks:|choir-piece-v1|zoom|voice|from|loop/)

    const parsed = parseSetlistExport(serialized)
    expect(parsed.setlist.name).toBe('Weihnachtskonzert')
    expect(parsed.pieces).toHaveLength(2)

    // Bibliotheks-Sicherung liefert klaren Hinweis
    expect(() => parseSetlistExport(JSON.stringify({ schemaVersion: 1, exportedAt: '2026-12-25T10:00:00Z', pieces: [] })))
      .toThrow(/Bibliotheks-Sicherung/)
    // Neuere formatVersion wird sauber abgewiesen
    expect(() => parseSetlistExport(JSON.stringify({ ...exported, formatVersion: 2 })))
      .toThrow(/neueren Version/)
    expect(() => parseSetlistExport('{kaputt')).toThrow(/keine gültige Chorraum-Auftrittsmappe/)
  })

  it('erkennt Hash-Treffer, ID-/Titel-Konflikte, schützt demo:abend und trennt setlist.id vs. Namensgleichheit', () => {
    const xmlSame = makeXml('Gleich', 'G', 2)
    const xmlIdOld = makeXml('GleichID', 'A', 2)
    const xmlIdNew = makeXml('GleichID', 'C', 3)
    const xmlTitleOld = makeXml('Gleicher Titel', 'C', 5)
    const xmlTitleNew = makeXml('Gleicher Titel', 'G', 5)
    const xmlDemoOrig = makeXml('Abend am Fluss', 'B', 2)
    const xmlDemoMod = makeXml('Abend am Fluss', 'C', 3)
    const xmlBrandNew = makeXml('Ganz Neu', 'E', 5)

    let list = createSetlist('setlist:concert-1', 'Weihnachtskonzert')
    list = addSetlistItem(list, 'sheet:other-id-same-hash')
    list = addSetlistItem(list, 'sheet:id-conflict')
    list = addSetlistItem(list, 'sheet:title-conflict-new-id')
    list = addSetlistItem(list, 'demo:abend')
    list = addSetlistItem(list, 'sheet:brand-new')

    const file = buildSetlistExport(list, [
      { id: 'sheet:other-id-same-hash', title: 'Gleich', xml: xmlSame },
      { id: 'sheet:id-conflict', title: 'GleichID', xml: xmlIdNew },
      { id: 'sheet:title-conflict-new-id', title: 'Gleicher Titel', xml: xmlTitleNew },
      { id: 'demo:abend', title: 'Abend am Fluss', xml: xmlDemoMod },
      { id: 'sheet:brand-new', title: 'Ganz Neu', xml: xmlBrandNew },
    ])

    const existingPieces = [
      { id: 'sheet:local-same', title: 'Gleich (lokal)', xml: xmlSame },
      { id: 'sheet:id-conflict', title: 'GleichID', xml: xmlIdOld },
      { id: 'sheet:local-title', title: 'gleicher   titel', xml: xmlTitleOld },
      { id: 'demo:abend', title: 'Abend am Fluss', xml: xmlDemoOrig },
    ]

    // 1. Gleicher Name, aber andere setlist.id -> defaultMergeMode = 'create' (kein Überschreiben!)
    const otherNameSame = createSetlist('setlist:independent', 'Weihnachtskonzert')
    const planNewList = planSetlistImport(file, existingPieces, [otherNameSame])
    expect(planNewList.matchingSetlist).toBeUndefined()
    expect(planNewList.defaultMergeMode).toBe('create')

    // 2. Exakte setlist.id -> defaultMergeMode = 'update'
    const sameIdList = createSetlist('setlist:concert-1', 'Altes Konzert')
    const planMatch = planSetlistImport(file, existingPieces, [sameIdList])
    expect(planMatch.matchingSetlist).toEqual({ id: 'setlist:concert-1', name: 'Altes Konzert' })
    expect(planMatch.defaultMergeMode).toBe('update')

    expect(planMatch.existingCount).toBe(1)
    expect(planMatch.newCount).toBe(1)
    expect(planMatch.changedCount).toBe(3)
    expect(formatSetlistImportSummary(planMatch)).toBe('Weihnachtskonzert · 5 Stücke: 1 neu · 1 bereits vorhanden · 3 geändert')

    const byId = new Map(planMatch.pieces.map(p => [p.exported.id, p]))
    expect(byId.get('sheet:other-id-same-hash')).toMatchObject({ status: 'existing', matchReason: 'hash', existingPieceId: 'sheet:local-same' })
    expect(byId.get('sheet:id-conflict')).toMatchObject({ status: 'changed', matchReason: 'id', canReplace: true, defaultAction: 'keep' })
    expect(byId.get('sheet:title-conflict-new-id')).toMatchObject({ status: 'changed', matchReason: 'title', canReplace: true, defaultAction: 'keep' })
    // demo:abend darf NICHT überschrieben werden!
    expect(byId.get('demo:abend')).toMatchObject({ status: 'changed', matchReason: 'id', canReplace: false, defaultAction: 'keep' })
    expect(byId.get('sheet:brand-new')).toMatchObject({ status: 'new' })
  })
})
