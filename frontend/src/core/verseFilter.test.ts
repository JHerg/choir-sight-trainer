import { describe, expect, it } from 'vitest'
import { readEnsemble } from './musicXmlParser'
import {
  compactVerseMap,
  filterVersesXml,
  formatVerseSummary,
  listScoreVerses,
  normalizeVerses,
  toggleVerse,
} from './verseFilter'

const lyric = (num: number | null, text: string, syllabic = 'single') =>
  `<lyric${num === null ? '' : ` number="${num}"`}><syllabic>${syllabic}</syllabic><text>${text}</text></lyric>`

const note = (step: string, octave: number, lyrics = '', voice?: number) =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration>${voice ? `<voice>${voice}</voice>` : ''}<type>half</type>${lyrics}</note>`

const fourVerseBassXml = `<score-partwise><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
<part id="P1">
  <measure number="1">
    <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
    ${note('G', 2, lyric(null, 'EinsA') + lyric(2, 'ZweiA') + lyric(3, 'DreiA') + lyric(4, 'VierA'))}
    ${note('C', 3, lyric(1, 'EinsB') + lyric(4, 'VierB'))}
  </measure>
  <measure number="2">
    ${note('B', 2, lyric(null, 'RefrainA'))}
    ${note('G', 2, lyric(1, 'RefrainB'))}
  </measure>
</part></score-partwise>`

const twoVerseSharedStaffXml = `<score-partwise>
  <part-list>
    <score-part id="P1"><part-name>Sopran</part-name></score-part>
    <score-part id="TB"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      ${note('C', 5, lyric(1, 'S1') + lyric(2, 'S2'))}
      ${note('G', 5, lyric(1, 'MelismaEnde'))}
    </measure>
    <measure number="2">
      ${note('E', 5, lyric(1, 'ChorRef'))}
      ${note('C', 5, lyric(1, 'Rain'))}
    </measure>
  </part>
  <part id="TB">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      ${note('C', 4, lyric(1, 'S1') + lyric(2, 'S2'), 1)}
      ${note('G', 3, lyric(1, 'MelismaEnde'), 1)}
      <backup><duration>4</duration></backup>
      ${note('G', 2, '', 2)}
      ${note('C', 3, '', 2)}
    </measure>
    <measure number="2">
      ${note('B', 3, lyric(1, 'ChorRef'), 1)}
      ${note('A', 3, lyric(1, 'Rain'), 1)}
      <backup><duration>4</duration></backup>
      ${note('A', 2, '', 2)}
      ${note('G', 2, '', 2)}
    </measure>
  </part>
</score-partwise>`

describe('verseFilter (Pure Core)', () => {
  it('erkennt echte Strophen inkl. fehlendem number-Attribut (= 1) und ignoriert kaputtes XML', () => {
    expect(listScoreVerses(fourVerseBassXml)).toEqual([1, 2, 3, 4])
    expect(listScoreVerses(twoVerseSharedStaffXml)).toEqual([1, 2])
    expect(listScoreVerses('')).toEqual([])
    expect(listScoreVerses('<broken')).toEqual([])
  })

  it('normalisiert Auswahl-Randfälle (alle, leer, ungültige Strophen, < 2 Strophen) und schaltet per toggleVerse um', () => {
    expect(normalizeVerses(null, [1, 2, 3])).toBeNull()
    expect(normalizeVerses([], [1, 2, 3])).toBeNull()
    expect(normalizeVerses([1, 2, 3], [1, 2, 3])).toBeNull()
    expect(normalizeVerses([99], [1, 2, 3])).toBeNull()
    expect(normalizeVerses([3, 1, 99, 1], [1, 2, 3])).toEqual([1, 3])
    expect(normalizeVerses([1], [1])).toBeNull()

    // Aus "Alle" (null) isoliert ein Tipp Strophe 2; zweiter Tipp auf 3 -> [2, 3]; Abwahl der letzten -> null
    expect(toggleVerse(null, 2, [1, 2, 3])).toEqual([2])
    expect(toggleVerse([2], 3, [1, 2, 3])).toEqual([2, 3])
    expect(toggleVerse([2, 3], 1, [1, 2, 3])).toBeNull()
    expect(toggleVerse([2], 2, [1, 2, 3])).toBeNull()
    expect(formatVerseSummary(null)).toBe('Alle')
    expect(formatVerseSummary([2])).toBe('Str. 2')
    expect(formatVerseSummary([1, 3])).toBe('Str. 1, 3')
  })

  it('kompaktiert global ([2, 4] -> 1, 2), behält Refrains (nur Strophe 1) und verhindert Melisma-Leaks', () => {
    expect([...compactVerseMap([4, 2]).entries()]).toEqual([[2, 1], [4, 2]])

    const filtered = filterVersesXml(fourVerseBassXml, [2, 4])
    // Original bleibt unverändert
    expect(fourVerseBassXml).toContain('EinsA')
    expect(fourVerseBassXml).toContain('DreiA')
    // Takt 1 (mehrstrophig): 2 -> number="1", 4 -> number="2"; Strophe 1 & 3 entfernt
    expect(filtered).not.toContain('EinsA')
    expect(filtered).not.toContain('EinsB')
    expect(filtered).not.toContain('DreiA')
    expect(filtered).toContain('<lyric number="1"><syllabic>single</syllabic><text>ZweiA</text></lyric>')
    expect(filtered).toContain('<lyric number="2"><syllabic>single</syllabic><text>VierA</text></lyric>')
    // Note 2 in Takt 1 hat Lücke in Strophe 2: Strophe 4 bleibt global auf number="2" (springt NICHT auf 1!)
    expect(filtered).toContain('<lyric number="2"><syllabic>single</syllabic><text>VierB</text></lyric>')
    // Takt 2 (reiner Refrain mit fehlendem number / number="1"): komplett erhalten!
    expect(filtered).toContain('RefrainA')
    expect(filtered).toContain('RefrainB')
  })

  it('funktioniert in readEnsemble für Sopran (C5–G5) & Bass (G2–C3), schützt Stufenhilfen und respektiert showLyrics:false', () => {
    // Sopran + Bass (shared lyrics) gefiltert auf Strophe 2 mit Stufenhilfen 1–7
    const bassScore = readEnsemble(twoVerseSharedStaffXml, {
      active: 'TB-V2',
      verses: [2],
      hints: 'numbers_1_7',
    })
    expect(bassScore.xml).toContain('<lyric number="1"><syllabic>single</syllabic><text>S2</text></lyric>')
    expect(bassScore.xml).not.toContain('S1')
    // Melisma in Strophe 2 auf 2. Note von Takt 1 darf NICHT Silbe aus Strophe 1 einblenden
    expect(bassScore.xml).not.toContain('MelismaEnde')
    // Gemeinsamer Refrain in Takt 2 bleibt erhalten
    expect(bassScore.xml).toContain('ChorRef')
    expect(bassScore.xml).toContain('Rain')
    // Stufenhilfen werden NACH dem Filter auf die nächste freie Zeile (number="2") gesetzt
    expect(bassScore.xml).toContain('<lyric number="2"><text>')
    // Original-Strophenzählung zählt niemals Stufenhilfen mit
    expect(listScoreVerses(twoVerseSharedStaffXml)).toEqual([1, 2])

    // Sopran (C5–G5) mit showLyrics: false blendet alle Strophen trotz verses:[2] aus
    const hidden = readEnsemble(twoVerseSharedStaffXml, {
      active: 'P1-V1',
      verses: [2],
      showLyrics: false,
    })
    expect(hidden.xml).not.toContain('<lyric')
  })
})
