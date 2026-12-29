import { describe, expect, it } from 'vitest'
import {
  TAP_TEMPO_MAX_BPM,
  TAP_TEMPO_MIN_BPM,
  TAP_TEMPO_RESET_MS,
  analyzeEnsembleAmbitus,
  analyzeTrackAmbitus,
  calculateTapBpm,
  clampReaderBpm,
  extractChordAtMeasure,
  extractChordAtStart,
  intervalName,
  isTrickyLeap,
  recordTap,
} from './conductorTools'
import { readEnsemble, type ChoirTrack, type ReadingNote } from './musicXmlParser'

function makeNote(
  id: string,
  measure: number,
  beatStart: number,
  durationBeats: number,
  midi: number | null,
  extra: Partial<ReadingNote> = {},
): ReadingNote {
  return { id, measure, cursor: 0, beatStart, durationBeats, midi, ...extra }
}

describe('conductorTools – Ambitus & Intervallsprünge', () => {
  it('analysiert tiefen Bass (G2–C3) und hohen Sopran (C5–G5) inkl. unverbindlichem Richtwert', () => {
    const bass: ChoirTrack = {
      id: 'P4-V1',
      label: 'Bass',
      role: 'bass',
      clef: 'bass',
      notes: [
        makeNote('b1', 1, 0, 1, 43), // G2
        makeNote('b2', 1, 1, 1, 45), // A2
        makeNote('b3', 1, 2, 1, 47), // H2
        makeNote('b4', 1, 3, 1, 48), // C3
      ],
    }
    const soprano: ChoirTrack = {
      id: 'P1-V1',
      label: 'Sopran',
      role: 'soprano',
      clef: 'treble',
      notes: [
        makeNote('s1', 1, 0, 1, 72), // C5
        makeNote('s2', 1, 1, 1, 74), // D5
        makeNote('s3', 1, 2, 1, 76), // E5
        makeNote('s4', 1, 3, 1, 79), // G5
      ],
    }

    const res = analyzeEnsembleAmbitus([soprano, bass])
    expect(res.tracks[0]!.minLabel).toBe('C5')
    expect(res.tracks[0]!.maxLabel).toBe('G5')
    expect(res.tracks[0]!.spanSemitones).toBe(7)
    expect(res.tracks[0]!.spanLabel).toBe('Quinte')
    expect(res.tracks[0]!.guidance?.status).toBe('comfortable')
    expect(res.tracks[0]!.leaps).toHaveLength(0)

    expect(res.tracks[1]!.minLabel).toBe('G2')
    expect(res.tracks[1]!.maxLabel).toBe('C3')
    expect(res.tracks[1]!.spanSemitones).toBe(5)
    expect(res.tracks[1]!.spanLabel).toBe('Quarte')
    expect(res.tracks[1]!.guidance?.status).toBe('comfortable')
    expect(res.tracks[1]!.leaps).toHaveLength(0)

    expect(res.overall.minLabel).toBe('G2')
    expect(res.overall.maxLabel).toBe('G5')
    expect(res.overall.spanSemitones).toBe(36)
    expect(res.overall.spanLabel).toBe('3 Oktaven')
  })

  it('erkennt heikle Sprünge (Tritonus und ab kleiner Sexte), ignoriert Quinte, Pausen, leere Stimmen und Haltebögen', () => {
    const tenor: ChoirTrack = {
      id: 'P3-V1',
      label: 'Tenor',
      role: 'tenor',
      clef: 'treble_8vb',
      notes: [
        makeNote('t1', 1, 0, 1, 53), // F3
        makeNote('t2', 1, 1, 1, 59), // H3 -> Tritonus (+6)
        makeNote('t3', 1, 2, 1, 59, { tieStop: true }), // gebundene Fortsetzung -> kein Sprung
        makeNote('t4', 1, 3, 1, 52), // E3 -> Quinte abwärts (7) -> kein heikler Sprung
        makeNote('t5', 2, 4, 2, null), // Pause -> trennt Phrase
        makeNote('t6', 2, 6, 1, 64), // E4 nach Pause -> kein falscher Sprung über Pause
        makeNote('t7', 2, 7, 1, 56), // A♭3 -> Kleine Sexte abwärts (8)
        makeNote('t8', 3, 8, 1, 68), // A♭4 -> Oktave aufwärts (12) + über Richtwert G4
      ],
    }
    const emptyVoice: ChoirTrack = {
      id: 'P2-V1',
      label: 'Alt',
      role: 'alto',
      clef: 'treble',
      notes: [makeNote('a1', 1, 0, 4, null)],
    }
    const customVoice: ChoirTrack = {
      id: 'P5-V1',
      label: 'Solo',
      role: 'custom',
      clef: 'treble',
      notes: [makeNote('c1', 1, 0, 2, 60), makeNote('c2', 1, 2, 2, 67)],
    }

    const res = analyzeEnsembleAmbitus([tenor, emptyVoice, customVoice])
    const t = res.tracks[0]!
    expect(t.minLabel).toBe('E3')
    expect(t.maxLabel).toBe('A♭4')
    expect(t.guidance?.status).toBe('high')
    expect(t.leaps.map(l => ({ measure: l.measure, interval: l.interval, from: l.fromLabel, to: l.toLabel, dir: l.direction }))).toEqual([
      { measure: 1, interval: 'Tritonus', from: 'F3', to: 'H3', dir: 'up' },
      { measure: 2, interval: 'Kleine Sexte', from: 'E4', to: 'A♭3', dir: 'down' },
      { measure: 3, interval: 'Oktave', from: 'A♭3', to: 'A♭4', dir: 'up' },
    ])

    expect(res.tracks[1]!.empty).toBe(true)
    expect(res.tracks[1]!.minLabel).toBeNull()
    expect(res.tracks[1]!.leaps).toEqual([])
    expect(res.tracks[2]!.guidance).toBeUndefined()
  })

  it('behandelt oktavierenden Tenorschlüssel (treble_8vb), Haltebögen aus MusicXML und Transposition korrekt', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Tenor</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>
      </attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>2</duration><type>half</type><tie type="start"/></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>2</duration><type>half</type><tie type="stop"/></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`
    const base = readEnsemble(xml, { octave: 'strict' })
    const transposed = readEnsemble(xml, { octave: 'strict', transpose: 2 })

    const baseAmbitus = analyzeTrackAmbitus(base.tracks[0]!)
    expect(baseAmbitus.minLabel).toBe('C3')
    expect(baseAmbitus.maxLabel).toBe('A3')
    expect(baseAmbitus.leaps).toHaveLength(1)
    expect(baseAmbitus.leaps[0]!.interval).toBe('Große Sexte')

    const trAmbitus = analyzeTrackAmbitus(transposed.tracks[0]!)
    expect(trAmbitus.minLabel).toBe('D3')
    expect(trAmbitus.maxLabel).toBe('H3')
    expect(trAmbitus.leaps).toHaveLength(1)

    // Direct transposeSemitones parameter produces identical sounding range
    const directTr = analyzeTrackAmbitus(base.tracks[0]!, 2)
    expect(directTr.minMidi).toBe(trAmbitus.minMidi)
    expect(directTr.maxMidi).toBe(trAmbitus.maxMidi)
  })

  it('klassifiziert Schwellenwerte und Intervallnamen sauber', () => {
    expect(isTrickyLeap(5)).toBe(false)
    expect(isTrickyLeap(6)).toBe(true)
    expect(isTrickyLeap(7)).toBe(false)
    expect(isTrickyLeap(8)).toBe(true)
    expect(isTrickyLeap(12)).toBe(true)
    expect(intervalName(6)).toBe('Tritonus')
    expect(intervalName(12)).toBe('Oktave')
    expect(intervalName(14)).toBe('Große None')
  })
})

describe('conductorTools – Akkord-Extraktion', () => {
  const tracks: ChoirTrack[] = [
    {
      id: 'P1-V1', label: 'Sopran', role: 'soprano', clef: 'treble',
      notes: [
        makeNote('s0', 1, 0, 2, null),
        makeNote('s1', 1, 2, 2, 72), // C5
        makeNote('s2', 2, 4, 4, 76), // E5
      ],
    },
    {
      id: 'P2-V1', label: 'Alt', role: 'alto', clef: 'treble',
      notes: [
        makeNote('a0', 1, 0, 2, null),
        makeNote('a1', 1, 2, 2, 60), // C4 (Unisono mit Tenor)
        makeNote('a2', 2, 4, 4, 67), // G4
      ],
    },
    {
      id: 'P3-V1', label: 'Tenor', role: 'tenor', clef: 'treble_8vb',
      notes: [
        makeNote('t0', 1, 0, 2, null),
        makeNote('t1', 1, 2, 2, 60), // C4 (Unisono mit Alt)
        makeNote('t2', 2, 4, 4, 64), // E4
      ],
    },
    {
      id: 'P4-V1', label: 'Bass', role: 'bass', clef: 'bass',
      notes: [
        makeNote('b0', 1, 0, 2, null),
        makeNote('b1', 1, 2, 2, 48), // C3
        makeNote('b2', 2, 4, 4, 43), // G2
      ],
    },
  ]

  it('extrahiert den ersten klingenden Akkord sortiert von tief nach hoch und fasst Dubletten zusammen', () => {
    const start = extractChordAtStart(tracks)
    expect(start.empty).toBe(false)
    expect(start.measure).toBe(1)
    expect(start.uniqueMidis).toEqual([48, 60, 72])
    expect(start.tones.map(t => `${t.shortLabel}:${t.noteLabel}`)).toEqual([
      'B:C3',
      'A/T:C4',
      'S:C5',
    ])
  })

  it('extrahiert Akkord an Takt 2 inkl. Transposition und erkennt leeren Takt', () => {
    const bar2 = extractChordAtMeasure(tracks, 2, 2)
    expect(bar2.empty).toBe(false)
    expect(bar2.uniqueMidis).toEqual([45, 66, 69, 78]) // A2, F♯4, A4, F♯5
    expect(bar2.tones.map(t => t.noteLabel)).toEqual(['A2', 'F♯4', 'A4', 'F♯5'])

    const bar3 = extractChordAtMeasure(tracks, 3)
    expect(bar3.empty).toBe(true)
    expect(bar3.uniqueMidis).toEqual([])
  })
})

describe('conductorTools – Tap-Tempo', () => {
  it('berechnet BPM stabil, ist robust gegen einzelne Ausreißer, resettet nach Pause und klemmt Grenzen', () => {
    // 120 BPM = 500 ms interval
    let state = recordTap([], 1000)
    expect(state.bpm).toBeNull()
    state = recordTap(state.taps, 1500)
    expect(state.bpm).toBe(120)
    state = recordTap(state.taps, 2000)
    state = recordTap(state.taps, 2500)
    expect(state.bpm).toBe(120)

    // Single slow outlier (1100 ms) should be rejected by trimmed mean
    const withOutlier = recordTap(state.taps, 3600)
    expect(withOutlier.bpm).toBe(120)

    // Pause > 2.5 s resets cleanly
    const afterPause = recordTap(withOutlier.taps, 3600 + TAP_TEMPO_RESET_MS + 100)
    expect(afterPause.reset).toBe(true)
    expect(afterPause.taps).toHaveLength(1)
    expect(afterPause.bpm).toBeNull()

    // Min / max clamps
    expect(calculateTapBpm([0, 2400])).toBe(TAP_TEMPO_MIN_BPM) // 25 BPM -> 30
    expect(calculateTapBpm([0, 100])).toBe(TAP_TEMPO_MAX_BPM) // 600 BPM -> 240

    // Reader BPM clamp (40–160)
    expect(clampReaderBpm(32)).toBe(40)
    expect(clampReaderBpm(96)).toBe(96)
    expect(clampReaderBpm(210)).toBe(160)
  })
})
