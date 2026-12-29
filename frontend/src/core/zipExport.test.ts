import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildBatchMusicXml, planBatchExport } from './batchExportPlan'
import { readEnsemble } from './musicXmlParser'
import {
  buildZipArchive,
  crc32,
  encodeUtf8,
  makeUniqueZipFilename,
  sanitizeZipArchiveName,
  sanitizeZipSegment,
} from './zipExport'

const satbSampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Friedensgruß am Abend</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Sopran</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`

describe('zipExport (Pure Core PKZIP STORE + CRC-32 + UTF-8)', () => {
  it('berechnet den Standard-IEEE-CRC-32-Wert exakt', () => {
    // Standard test vector: CRC-32("123456789") === 0xCBF43926
    expect(crc32(encodeUtf8('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array(0))).toBe(0x00000000)
  })

  it('erzeugt gültige PKZIP-Header (LFH, CDH, EOCD), setzt UTF-8-Flag 0x0800 und entpackt verlustfrei inkl. Umlauten & Dubletten', () => {
    const fixedDate = new Date(2026, 11, 29, 18, 30, 10)
    const payloadA = encodeUtf8('Sopran-Übe-Inhalt mit Ümlauten & ß')
    const payloadB = new Uint8Array([0, 1, 2, 254, 255, 42, 99])
    const zip = buildZipArchive([
      { name: '01_Friedensgruß: Sopran?.musicxml', data: payloadA },
      { name: '01_Friedensgruß: Sopran?.musicxml', data: payloadB },
    ], fixedDate)

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    // Local File Header signature & UTF-8 flag (0x0800) & STORE method (0)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint16(6, true)).toBe(0x0800)
    expect(view.getUint16(8, true)).toBe(0)
    expect(view.getUint32(14, true)).toBe(crc32(payloadA))

    // End of Central Directory signature at the end (no archive comment -> last 22 bytes)
    const eocdOffset = zip.byteLength - 22
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50)
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2)
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2)
    const cdOffset = view.getUint32(eocdOffset + 16, true)
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50)
    expect(view.getUint16(cdOffset + 8, true)).toBe(0x0800)

    // Real third-party round-trip verification via fflate unzipSync
    const extracted = unzipSync(zip)
    const names = Object.keys(extracted).sort()
    expect(names).toEqual([
      '01_Friedensgruß_Sopran.musicxml',
      '01_Friedensgruß_Sopran_2.musicxml',
    ])
    expect(strFromU8(extracted['01_Friedensgruß_Sopran.musicxml']!)).toBe('Sopran-Übe-Inhalt mit Ümlauten & ß')
    expect(Array.from(extracted['01_Friedensgruß_Sopran_2.musicxml']!)).toEqual([0, 1, 2, 254, 255, 42, 99])
  })

  it('bereinigt Sonderzeichen, verhindert Namenskollisionen und erzeugt sichere Archivnamen', () => {
    expect(sanitizeZipSegment('  Abend / am : Fluss *?  ')).toBe('Abend_am_Fluss')
    expect(sanitizeZipSegment('...')).toBe('Datei')
    expect(sanitizeZipArchiveName('Weihnachtskonzert 2026 / Chor')).toBe('Weihnachtskonzert_2026_Chor.zip')

    const used = new Set<string>()
    expect(makeUniqueZipFilename('01_Abend_Sopran', '.wav', used)).toBe('01_Abend_Sopran.wav')
    expect(makeUniqueZipFilename('01_Abend_Sopran', '.wav', used)).toBe('01_Abend_Sopran_2.wav')
    expect(makeUniqueZipFilename('01_abend_sopran', '.wav', used)).toBe('01_abend_sopran_3.wav')
  })
})

describe('batchExportPlan (Pure Core Stapel-Planer)', () => {
  it('plant WAV- & MusicXML-Dateien für Sopran (C5–G5) und Bass (G2–C3) inkl. Mappen-Transposition kollisionsfrei', () => {
    const plan = planBatchExport(
      [
        { id: 'sheet:1', title: 'Friedensgruß am Abend', xml: satbSampleXml, transposeSemitones: 2 },
      ],
      {
        includeWav: true,
        includeMusicXml: true,
        wavQuality: 'compact',
        selectedVoices: ['soprano', 'bass'],
        applyTranspose: true,
        bpm: 80,
      },
    )

    expect(plan.hasAnyTranspose).toBe(true)
    expect(plan.wavJobCount).toBe(2)
    expect(plan.musicXmlJobCount).toBe(2)
    expect(plan.jobs.map(j => j.filename)).toEqual([
      'Friedensgruß_am_Abend_Sopran_plus2HT.wav',
      'Friedensgruß_am_Abend_Sopran_plus2HT.musicxml',
      'Friedensgruß_am_Abend_Bass_plus2HT.wav',
      'Friedensgruß_am_Abend_Bass_plus2HT.musicxml',
    ])

    // Verify exported Bass MusicXML has +2 semitones applied (G2->A2=45, C3->D3=50) without mutating source
    const bassXmlJob = plan.jobs.find(j => j.kind === 'musicxml' && j.voiceLabel === 'Bass')!
    const exportedBass = readEnsemble(buildBatchMusicXml(bassXmlJob), { octave: 'strict' })
    expect(exportedBass.notes.map(n => n.midi)).toEqual([45, 50])

    // Original source XML remains untouched (G2=43, C3=48)
    const original = readEnsemble(satbSampleXml, { octave: 'strict', active: 'P2-V1' })
    expect(original.notes.map(n => n.midi)).toEqual([43, 48])
  })
})
