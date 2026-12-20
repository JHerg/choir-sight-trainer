import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import { strFromU8, unzipSync } from 'fflate'
import type { ClefTrainingMode, SingingOctaveMode, TargetNote } from './types'
import type { SingingVoice } from './pitchSmoothing'
import type { HintMode } from './reading'
import type { Bar } from './counting'

export const maxScoreBytes = 5 * 1024 * 1024
const invalid = 'Bitte wähle eine gültige MusicXML-Partitur mit einer singbaren ersten Stimme.'

// Keep ordering, including mid-score changes of key, clef and divisions.
type Element = { [name: string]: Element[] | string | Record<string,string> | undefined }
const options = { preserveOrder: true, ignoreAttributes: false, parseTagValue: false,
  ignoreDeclaration: true, ignorePiTags: true, removeNSPrefix: true }

function parse(xml: string): Element[] {
  if (xml.length > maxScoreBytes || /<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw Error(invalid)
  return new XMLParser(options).parse(xml)
}

function children(items: Element[], name: string): Element[] {
  const value = items.find(e => name in e)?.[name]
  return Array.isArray(value) ? value : []
}

function text(items: Element[], name: string) {
  return String(children(items,name)[0]?.['#text'] ?? '')
}

function field(name: string, value: string | number): Element {
  return { [name]: [{ '#text': String(value) }] }
}

function attr(element: Element | undefined, key: string) {
  return (element?.[':@'] as Record<string,string> | undefined)?.['@_' + key]
}

export function decodeScore(bytes: Uint8Array): string {
  if (bytes.length > maxScoreBytes) throw Error('Die Datei ist größer als 5 MB.')
  if (bytes[0] !== 80 || bytes[1] !== 75) return strFromU8(bytes)
  function extract(path: string) {
    const files = unzipSync(bytes, {filter: file => file.name === path && file.originalSize <= maxScoreBytes})
    if (!files[path]) throw Error(invalid)
    return strFromU8(files[path])
  }
  const container = children(parse(extract('META-INF/container.xml')), 'container')
  const root = children(container, 'rootfiles').find(e => e.rootfile)
  const path = attr(root,'full-path')
  if (!path) throw Error(invalid)
  return extract(path)
}

interface Settings {
  layout?: ClefTrainingMode
  voice?: SingingVoice
  octave?: SingingOctaveMode
  hints?: Exclude<HintMode,'auto_fade_hints'>
}

export interface ReadingNote extends TargetNote { cursor: number }
const syllables = ['Do','Re','Mi','Fa','Sol','La','Ti']
const letters = 'CDEFGAB'
const semitones = [0,2,4,5,7,9,11]

function clef(bass: boolean, staff?: number): Element {
  const element: Element = { clef: [field('sign',bass?'F':'G'), field('line',bass?4:2)] }
  if (staff) element[':@'] = { '@_number': String(staff) }
  return element
}

// The built-in exercises are single treble lines. Re-engrave from the original on each change.
function arrange(measure: Element[], index: number, layout: ClefTrainingMode) {
  const grand = layout === 'combined_grand_staff'
  const lower = layout === 'bass' || (layout !== 'treble' && index % 2 === 1)
  if (index === 0) {
    const attributes = children(measure,'attributes')
    const replacement = grand ? [field('staves',2), clef(false,1), clef(true,2)] : [clef(lower)]
    attributes.splice(attributes.findIndex(e => e.clef), 1, ...replacement)
  } else if (layout === 'combined_alternate') {
    measure.unshift({attributes:[clef(lower)]})
  }
  let duration = 0
  for (const item of measure) {
    if (!item.note) continue
    const note = children([item],'note')
    duration += Number(text(note,'duration'))
    const pitch = children(note,'pitch')
    if (lower && pitch.length) {
      const octave = Number(text(pitch,'octave'))
      pitch.splice(pitch.findIndex(e => e.octave),1,field('octave',octave-1))
    }
    if (grand) note.push(field('staff',lower?2:1))
  }
  if (grand) {
    measure.push({backup:[field('duration',duration)]}, {
      note:[{rest:[],':@':{'@_measure':'yes'}},field('duration',duration),field('voice',2),field('staff',lower?1:2)],
    })
  }
  return lower
}

function pitchInfo(pitch: Element[], tonic: number, fifths: number) {
  const step = letters.indexOf(text(pitch,'step'))
  const octave = Number(text(pitch,'octave'))
  const alter = Number(text(pitch,'alter'))
  if (!/^[A-G]$/.test(text(pitch,'step')) || !text(pitch,'octave') || !Number.isInteger(octave)
    || !Number.isInteger(alter)) throw Error(invalid)
  const midi = 12 * (octave + 1) + semitones[step]! + alter
  if (midi < 0 || midi > 127) throw Error(invalid)
  const degree = (step - tonic + 7) % 7
  const signature = (fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0,Math.abs(fifths))
  const difference = alter - (signature.includes(letters[step]!) ? Math.sign(fifths) : 0)
  const accidental = difference === -1 ? '♭' : difference === 1 ? '♯' : ''
  return { midi, degree, accidental }
}

export function readMusicXml(source: string, settings: Settings = {}) {
  const score = children(parse(source), 'score-partwise')
  const part = children(score,'part')
  const measures = part.filter(e => e.measure)
  if (!measures.length) throw Error(invalid)
  const notes: ReadingNote[] = []
  const bars: Bar[] = []
  let divisions = 1, position = 0, cursor = 0, tonic = 0, fifths = 0, lower = false, clefShift = 0
  let voice = ''
  for (const [index, bar] of measures.entries()) {
    const measure = children([bar],'measure')
    // Gate 3 follows the first melodic line in written order, without unrolling repeats.
    const backup = measure.findIndex(e => e.backup)
    if (backup >= 0) measure.splice(backup)
    if (settings.layout) lower = arrange(measure,index,settings.layout)
    const barInfo: Bar = { start:position, beats:0, entries:[], staff:settings.layout==='combined_grand_staff' && lower ? 1 : 0 }
    const visible: Element[] = []
    for (const item of measure) {
      if (item.attributes) {
        const attributes = children([item],'attributes')
        const key = children(attributes,'key')
        if (key.length) {
          const minor = text(key,'mode') === 'minor'
          fifths = Number(text(key,'fifths'))
          if (!Number.isInteger(fifths) || Math.abs(fifths)>7) throw Error(invalid)
          tonic = (4*fifths + (minor?5:0) + 35) % 7
        }
        if (text(attributes,'divisions')) divisions = Number(text(attributes,'divisions'))
        if (!Number.isFinite(divisions) || divisions <= 0) throw Error(invalid)
        const writtenClef = children(attributes,'clef')
        const sign = text(writtenClef,'sign')
        if (!settings.layout && sign) {
          lower = sign === 'F'
          clefShift = Number(text(writtenClef,'clef-octave-change')) * 12
          if (!Number.isInteger(clefShift) || Math.abs(clefShift) > 24) throw Error(invalid)
        }
        visible.push(item)
        continue
      }
      if (item.backup) { visible.push(item); continue }
      if (item.forward) {
        item.note = [{rest:[]},field('duration',text(children([item],'forward'),'duration'))]
        delete item.forward
      }
      if (!item.note) continue
      const note = children([item],'note')
      if (note.some(e => e.chord || e.grace)) continue
      const lane = text(note,'voice')
      if (lane && voice && lane !== voice) continue
      if (settings.layout === 'combined_grand_staff' && lane === '2') { visible.push(item); continue }
      if (lane) voice = lane
      const duration = Number(text(note,'duration')) / divisions
      if (!Number.isFinite(duration) || duration <= 0 || duration > 256) throw Error(invalid)
      const target: ReadingNote = {id:'m'+(index+1)+'n'+cursor, measure:index+1, cursor:cursor++,
        beatStart:position, durationBeats:duration, midi:null}
      if (!note.some(e => e.rest)) {
        const info = pitchInfo(children(note,'pitch'),tonic,fifths)
        const lowVoice = settings.voice === 'bass' || settings.voice === 'tenor'
        const shift = settings.octave !== 'adapt_to_voice' ? clefShift : lower ? (lowVoice ? 0 : 12) : (lowVoice ? -12 : 0)
        target.midi = info.midi + shift
        target.scaleDegree = info.accidental + (info.degree+1)
        const lyric = text(children(note,'lyric'),'text')
        if (lyric) target.lyric = lyric
        if (settings.hints && settings.hints !== 'off') {
          const label = settings.hints === 'numbers_1_7' ? target.scaleDegree : info.accidental + syllables[info.degree]
          note.push({ lyric:[field('text',label)], ':@':{'@_number':lyric?'2':'1'} })
        }
      }
      const previous = notes.at(-1)
      if (previous && previous.midi === target.midi && note.some(e=>e.tie && attr(e,'type')==='stop')) {
        previous.durationBeats += duration
      } else notes.push(target)
      barInfo.entries.push({beat:position-barInfo.start,id:notes.at(-1)!.id})
      position += duration
      visible.push(item)
    }
    bar.measure = visible
    barInfo.beats = position - barInfo.start
    bars.push(barInfo)
  }
  if (!notes.some(n => n.midi !== null)) throw Error(invalid)
  const title = text(children(score,'work'),'work-title') || text(score,'movement-title')
  const first = children(children(score,'part-list'),'score-part')
  const result = [{ 'score-partwise':[
    { 'part-list':[{ 'score-part':first.length ? first : [field('part-name','Stimme')], ':@':{'@_id':'P1'} }] },
    { part:measures, ':@':{'@_id':'P1'} },
  ] }]
  return { notes, bars, title, xml: new XMLBuilder(options).build(result) as string }
}
