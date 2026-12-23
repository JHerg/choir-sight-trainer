import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { decodeScore, readMusicXml } from '../src/core/musicXmlParser'
import { WaitCursor, ScoreClock, hintForRun } from '../src/core/reading'
import catalog from '../src/exercises.json'

const tone = (step: string, octave: number, duration = 2, extra = '') =>
  '<note><pitch><step>' + step + '</step><octave>' + octave + '</octave></pitch><duration>' + duration + '</duration>' + extra + '</note>'
const rest = '<note><rest/><duration>1</duration></note>'
function xml(notes: string, fifths = 0) {
  return '<score-partwise><part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>' + fifths + '</fifths></key><clef><sign>G</sign><line>2</line></clef></attributes>' + notes + '</measure></part></score-partwise>'
}
const sample = xml(tone('G',4,3) + rest + tone('A',4,2,'<lyric><text>La</text></lyric>'),1)

describe('MusicXML und Schlüsseltraining', () => {
  it('liest Viertelzeiten, Pausen, Text und relative Stufen in G-Dur', () => {
    const { notes, xml } = readMusicXml(sample, { hints:'solfege_do_re_mi' })
    expect(notes.map(n => [n.beatStart,n.durationBeats,n.midi,n.scaleDegree]))
      .toEqual([[0,1.5,67,'1'],[1.5,0.5,null,undefined],[2,1,69,'2']])
    expect(notes[2]?.lyric).toBe('La')
    expect(xml).toContain('<text>Do</text>')
    expect(xml).toContain('<text>Re</text>')
    expect(xml).toContain('<text>La</text>')
    expect(readMusicXml(sample).xml).not.toContain('<text>Do</text>')
  })

  it('erkennt die Stufen in Des-Dur und einen notierten Oktavschlüssel', () => {
    const flat = tone('D',5).replace('</step>', '</step><alter>-1</alter>')
    expect(readMusicXml(xml(flat, -5)).notes[0]?.scaleDegree).toBe('1')
    const octave = xml(tone('G',3)).replace('</clef>','<clef-octave-change>-1</clef-octave-change></clef>')
    expect(readMusicXml(octave, {octave:'strict'}).notes[0]?.midi).toBe(55)
    expect(readMusicXml(octave, {octave:'adapt_to_voice',voice:'tenor'}).notes[0]?.midi).toBe(55)
    expect(readMusicXml(octave, {octave:'adapt_to_voice',voice:'soprano'}).notes[0]?.midi).toBe(67)
  })

  it('folgt bei Partituren der ersten Linie und zählt die Zeit von Akkordtönen nicht doppelt', () => {
    const chord = tone('E',4).replace('<note>','<note><chord/>')
    const second = '<backup><duration>4</duration></backup>' + tone('A',3,4)
    const source = xml(tone('C',4)+chord+tone('G',4)+second)
    expect(readMusicXml(source).notes.map(n=>[n.beatStart,n.midi])).toEqual([[0,60],[1,67]])
  })

  it('ändert die klingende Bassoktave im Violinschlüssel und behält die Schriftlage', () => {
    const bass = readMusicXml(xml(tone('C',4)), { voice:'bass', octave:'adapt_to_voice' })
    expect(bass.notes[0]?.midi).toBe(48)
    expect(bass.xml).toContain('<octave>4</octave>')
    expect(readMusicXml(xml(tone('C',4)), { voice:'bass', octave:'strict' }).notes[0]?.midi).toBe(60)
  })

  it('liest Vorzeichen, Taktwechsel der Tonart und gehaltene Noten ohne Neuanschlag', () => {
    const tied = tone('F',5,2,'<tie type="start"/>') + '</measure><measure number="2"><attributes><key><fifths>1</fifths></key></attributes>' + tone('F',5,2,'<tie type="stop"/>') + tone('G',5)
    const {notes} = readMusicXml(xml(tied.replaceAll('</step>','</step><alter>1</alter>').replace('G</step><alter>1</alter>','G</step>')))
    expect(notes.map(n=>[n.midi,n.beatStart,n.durationBeats,n.measure])).toEqual([[78,0,2,1],[79,2,1,2]])
    expect(notes[1]!.scaleDegree).toBe('1')
  })

  it('entpackt die Partitur über den MXL-Container und weist ungültige Dateien ab', () => {
    const archive = zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="part/notes.xml"/></rootfiles></container>'),'part/notes.xml':strToU8(sample)})
    expect(decodeScore(archive)).toBe(sample)
    expect(decodeScore(strToU8(sample))).toBe(sample)
    expect(() => decodeScore(zipSync({'unknown.xml':strToU8(sample)}))).toThrow()
    for (const bad of ['<html/>',xml(rest), xml(tone('G',4,0)), '<!ENTITY x "y">' + sample]) {
      expect(() => readMusicXml(bad)).toThrow()
    }
  })

  it('enthält 18 vollständige Übungen in allen vier Lesarten mit identischen Basszielen', () => {
    expect(catalog).toHaveLength(18)
    expect(new Set(catalog.map(x=>x.key))).toEqual(new Set(['C','G','F']))
    for (const entry of catalog) {
      const source = decodeScore(readFileSync('public/exercises/' + entry.file))
      const pitches = (layout: 'treble'|'bass'|'combined_alternate'|'combined_grand_staff') => {
        const score = readMusicXml(source, {layout, voice:'bass', octave:'adapt_to_voice', hints:'numbers_1_7'})
        expect(score.xml).toContain('<text>1</text>')
        if (layout.startsWith('combined')) {
          expect(score.xml).toContain('<sign>G</sign>')
          expect(score.xml).toContain('<sign>F</sign>')
        }
        if (layout === 'combined_grand_staff') expect(score.xml).toContain('<staves>2</staves>')
        expect(score.notes.at(-1)!.beatStart + score.notes.at(-1)!.durationBeats).toBeGreaterThanOrEqual(16)
        return score.notes.map(n => n.midi)
      }
      const target = pitches('treble')
      expect(pitches('bass')).toEqual(target)
      expect(pitches('combined_alternate')).toEqual(target)
      expect(pitches('combined_grand_staff')).toEqual(target)
    }
  })
})

describe('Warte-Modus', () => {
  it.each([43,48,72,79])('wartet bei MIDI %i auf durchgehend 300 ms, überspringt Pausen', midi => {
    const wait = new WaitCursor([null,midi,null,midi+2])
    expect(wait.index).toBe(1)
    function hold(start: number, ms: number) {
      for (let t=0;t<=ms;t+=10) wait.push(start + t/1000,midi + 0.1)
    }
    hold(0,290)
    wait.push(0.30,midi+1)
    hold(0.31,290)
    wait.push(0.61,null)
    hold(0.62,290)
    hold(2,290)
    expect(wait.index).toBe(1)
    wait.push(2.3,midi)
    expect(wait.index).toBe(3)
    for (let i=0;i<=30;i++) wait.push(3 + i/100,midi+2)
    expect(wait.done).toBe(true)
  })
  it('blendet die automatische Hilfe erst beim zweiten Durchlauf aus', () => {
    expect(hintForRun('auto_fade_hints',1)).toBe('numbers_1_7')
    expect(hintForRun('auto_fade_hints',2)).toBe('off')
    expect(hintForRun('solfege_do_re_mi',2)).toBe('solfege_do_re_mi')
  })
})

it('plant punktierte Noten und Cursor aus derselben Audiouhr', () => {
  const {notes} = readMusicXml(sample)
  const clock = new ScoreClock(notes,80,10)
  expect(clock.due(9.92)).toEqual([{time:10, midi:67, duration:1.125}])
  expect(clock.due(9.98)).toEqual([])
  expect(clock.indexAt(11.124)).toBe(0)
  expect(clock.indexAt(11.125)).toBe(1)
  expect(clock.due(11.45)).toEqual([{time:11.5,midi:69,duration:0.75}])
  expect(clock.indexAt(11.5)).toBe(2)
  expect(clock.indexAt(12.25)).toBe(3)
})
