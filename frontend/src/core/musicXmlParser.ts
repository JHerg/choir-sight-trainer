import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import { strFromU8, unzipSync } from 'fflate'
import type { ClefTrainingMode, SingingOctaveMode, TargetNote, VoiceTrack, ClefType } from './types'
import type { SingingVoice } from './pitchSmoothing'
import type { HintMode } from './reading'
import type { Bar, TimeSignature } from './counting'
import { filterPartMeasures, listScoreVerses, normalizeVerses } from './verseFilter'

export const maxScoreBytes = 5 * 1024 * 1024
const invalid = 'Bitte wähle eine gültige MusicXML-Partitur mit mindestens einer singbaren Stimme.'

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
  showLyrics?: boolean
  verses?: number[] | null
  transpose?: number
  layout?: ClefTrainingMode
  voice?: SingingVoice
  octave?: SingingOctaveMode
  hints?: Exclude<HintMode,'auto_fade_hints'>
}

export interface ReadingNote extends TargetNote {
  cursor:number
  segments?:ReadingNote[]
  tieStart?:boolean
  tieStop?:boolean
  slurred?:boolean
  fermata?:boolean
  dynamic?:string
  wedges?:string[]
}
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

// Reserve one verse across the whole line, even where individual stanzas
// have gaps. This applies to the display copy only.
function hintVerse(measures:Element[]) {
  let last=0
  for (const bar of measures) for (const item of children([bar],'measure')) {
    const lyrics=children([item],'note').filter(n=>n.lyric)
    last=Math.max(last,lyrics.length)
    for (const lyric of lyrics) {
      const number=Number(attr(lyric,'number'))
      if (Number.isSafeInteger(number)) last=Math.max(last,number)
    }
  }
  return String(last+1)
}

// Integral ticks cover thirds and dotted sixteenths even across changes of divisions.
export function scoreTicks(measures:Element[]) {
  let rate=48
  for (const measure of measures) for (const item of children([measure],'measure')) {
    if (!item.attributes) continue
    const d=Number(text(children([item],'attributes'),'divisions'))
    if (!Number.isSafeInteger(d) || d<=0 || rate%d===0) continue
    let a=rate,b=d
    while (b) [a,b]=[b,a%b]
    rate=rate/a*d
    if (!Number.isSafeInteger(rate)) throw Error(invalid)
  }
  return rate
}

export function parseSimpleEndingNumber(raw?: string): { num?: 1 | 2; complex: boolean } {
  const clean = (raw ?? '').trim().replace(/\.$/, '')
  if (clean === '1') return { num: 1, complex: false }
  if (clean === '2') return { num: 2, complex: false }
  return { complex: true }
}

export function readMusicXml(source: string, settings: Settings = {}, allowRests=false) {
  const score = children(parse(source), 'score-partwise')
  if (settings.transpose) transposeScore(score,settings.transpose)
  const part = children(score,'part')
  const measures = part.filter(e => e.measure)
  if (!measures.length) throw Error(invalid)
  if (settings.showLyrics!==false && settings.verses?.length) {
    filterPartMeasures(measures, settings.verses)
  }
  const hints=settings.hints && settings.hints!=='off'
  const verse=hints && settings.showLyrics!==false ? hintVerse(measures) : '1'
  const notes: ReadingNote[] = []
  const bars: Bar[] = []
  const rate=source.includes('time-modification')?scoreTicks(measures):1
  let hasMidScoreClefChange = false
  if (!settings.layout && settings.octave === 'adapt_to_voice') {
    let firstClefKey = ''
    for (const bar of measures) {
      for (const item of children([bar], 'measure')) {
        if (!item.attributes) continue
        const writtenClef = children(children([item], 'attributes'), 'clef')
        const sign = text(writtenClef, 'sign')
        if (!sign) continue
        const key = sign + ':' + (Number(text(writtenClef, 'clef-octave-change')) || 0)
        if (!firstClefKey) firstClefKey = key
        else if (key !== firstClefKey) { hasMidScoreClefChange = true; break }
      }
      if (hasMidScoreClefChange) break
    }
  }
  const effectiveOctave = hasMidScoreClefChange ? 'strict' : settings.octave
  let divisions = 1, position = 0, cursor = 0, tonic = 0, fifths = 0, lower = false, clefShift = 0
  let timeSig: TimeSignature = { beats: 4, beatType: 4 }
  let voice = ''
  let openEnding: 1 | 2 | undefined
  const activeSlurs = new Set<string>()
  for (const [index, bar] of measures.entries()) {
    const measure = children([bar],'measure')
    // The single-line reader receives one isolated voice in written order.
    const backup = measure.findIndex(e => e.backup)
    if (backup >= 0) measure.splice(backup)
    if (settings.layout) lower = arrange(measure,index,settings.layout)
    const start=position
    const barInfo: Bar = { start:start/rate, beats:0, entries:[], staff:settings.layout==='combined_grand_staff' && lower ? 1 : 0, time: { ...timeSig } }
    const enteringEnding = openEnding
    const visible: Element[] = []
    let directions:Element[]=[]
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
        const timeEl = children(attributes,'time')
        if (timeEl.length) {
          const rawBeats = text(timeEl,'beats')
          const num = rawBeats ? rawBeats.split('+').reduce((sum, part) => sum + Number(part), 0) : Number.NaN
          const den = Number(text(timeEl,'beat-type'))
          if (Number.isInteger(num) && num > 0 && Number.isInteger(den) && den > 0) {
            timeSig = { beats: num, beatType: den }
            barInfo.time = { ...timeSig }
          }
        }
        const writtenClef = children(attributes,'clef')
        const sign = text(writtenClef,'sign')
        if (!settings.layout && sign) {
          clefShift = Number(text(writtenClef,'clef-octave-change')) * 12
          if (!Number.isInteger(clefShift) || Math.abs(clefShift) > 24) throw Error(invalid)
          lower = sign === 'F' || clefShift < 0
        }
        visible.push(item)
        continue
      }
      if (item.barline) {
        const barChildren = children([item],'barline')
        const repeat=barChildren.find(n=>n.repeat)
        const side=repeat && attr(repeat,'direction')
        if (side==='forward'||side==='backward') barInfo[side]=true
        for (const endNode of barChildren) {
          if (!endNode.ending) continue
          const parsed = parseSimpleEndingNumber(attr(endNode,'number'))
          const kind = attr(endNode,'type')
          if (parsed.complex || !parsed.num) {
            barInfo.complexEnding = true
            openEnding = undefined
            continue
          }
          const num = parsed.num
          if (kind === 'start') {
            if (openEnding !== undefined) barInfo.complexEnding = true
            barInfo.ending = { ...(barInfo.ending ?? { number: num }), number: num, start: true }
            openEnding = num
          } else if (kind === 'stop') {
            if (barInfo.ending && barInfo.ending.number !== num) barInfo.complexEnding = true
            barInfo.ending = { ...(barInfo.ending ?? { number: num }), number: num, stop: true }
            if (openEnding === num) openEnding = undefined
          } else if (kind === 'discontinue') {
            if (barInfo.ending && barInfo.ending.number !== num) barInfo.complexEnding = true
            barInfo.ending = { ...(barInfo.ending ?? { number: num }), number: num, discontinue: true }
            if (openEnding === num) openEnding = undefined
          } else {
            barInfo.complexEnding = true
          }
        }
        visible.push(item)
        continue
      }
      if (item.direction) {
        const kinds=children(children([item],'direction'),'direction-type')
        const expr=kinds.filter(n=>n.dynamics||n.wedge)
        const hasRehearsal=kinds.some(n=>n.rehearsal)
        if (expr.length) directions.push(...expr)
        if (expr.length || hasRehearsal) visible.push(item)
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
        beatStart:position/rate, durationBeats:duration, midi:null}
      const rest=note.some(e => e.rest)
      if (directions.length) {
        const level=children(directions,'dynamics')[0]
        if (level) target.dynamic=Object.keys(level)[0]
        const wedges=directions.filter(n=>n.wedge).map(n=>attr(n,'type')??'')
        if (wedges.length) target.wedges=wedges
        directions=[]
      }
      const notation=children(note,'notations')
      if (notation.some(n=>n.fermata)) target.fermata=true
      if (note.some(n=>n.tie && attr(n,'type')==='start') || notation.some(n=>n.tied && attr(n,'type')==='start')) target.tieStart=true
      if (note.some(n=>n.tie && attr(n,'type')==='stop') || notation.some(n=>n.tied && attr(n,'type')==='stop')) target.tieStop=true
      if (!rest) {
        const slurs=notation.filter(n=>n.slur)
        for (const s of slurs) if (attr(s,'type')==='stop') activeSlurs.delete(attr(s,'number')||'1')
        for (const s of slurs) if (attr(s,'type')==='start') activeSlurs.add(attr(s,'number')||'1')
        if (activeSlurs.size>0) target.slurred=true
      }
      const lyric = text(children(note,'lyric'),'text')
      if (settings.showLyrics===false || rest) {
        for (let i=note.length-1;i>=0;i--) if (note[i]!.lyric) note.splice(i,1)
      }
      if (!rest) {
        const info = pitchInfo(children(note,'pitch'),tonic,fifths)
        const lowVoice = settings.voice === 'bass' || settings.voice === 'tenor'
        // MusicXML <pitch> already stores sounding pitch even when <clef-octave-change> is present.
        const shift = effectiveOctave !== 'adapt_to_voice' ? 0 : lower ? (lowVoice ? 0 : 12) : (lowVoice ? -12 : 0)
        target.midi = info.midi + shift
        target.scaleDegree = info.accidental + (info.degree+1)
        if (lyric) target.lyric = lyric
        if (hints) {
          const label = settings.hints === 'numbers_1_7' ? target.scaleDegree : info.accidental + syllables[info.degree]
          note.push({ lyric:[field('text',label)], ':@':{'@_number':verse} })
        }
      }
      const previous = notes.at(-1)
      if (previous && previous.midi!==null && previous.midi === target.midi && target.tieStop &&
          (previous.segments?.at(-1)??previous).tieStart) {
        previous.segments??=[{...previous}]
        previous.segments.push(target)
        previous.durationBeats += duration
        previous.slurred = target.slurred
      } else notes.push(target)
      barInfo.entries.push({beat:(position-start)/rate,id:notes.at(-1)!.id})
      position += rate===1?duration:Number(text(note,'duration'))*(rate/divisions)
      visible.push(item)
    }
    bar.measure = visible
    if (!barInfo.ending && !barInfo.complexEnding && enteringEnding !== undefined) {
      barInfo.ending = { number: enteringEnding }
    }
    barInfo.beats = (position-start)/rate
    bars.push(barInfo)
  }
  if (!allowRests && !notes.some(n => n.midi !== null)) throw Error(invalid)
  const title = text(children(score,'work'),'work-title') || text(score,'movement-title')
  const first = children(children(score,'part-list'),'score-part')
  const result = [{ 'score-partwise':[
    { 'part-list':[{ 'score-part':first.length ? first : [field('part-name','Stimme')], ':@':{'@_id':'P1'} }] },
    { part:measures, ':@':{'@_id':'P1'} },
  ] }]
  return { notes, bars, title, xml: new XMLBuilder(options).build(result) as string }
}

function transposeScore(score: Element[], shift: number) {
  if (!Number.isInteger(shift) || Math.abs(shift)>6) throw Error(invalid)
  for (const part of score.filter(e=>e.part)) {
    let fifths = 0
    for (const bar of children([part],'part').filter(e=>e.measure)) {
      for (const item of children([bar],'measure')) {
        const key = children(children([item],'attributes'),'key')
        if (key.length) {
          fifths = Number(text(key,'fifths'))
          if (!Number.isInteger(fifths) || Math.abs(fifths)>7) throw Error(invalid)
          fifths += shift*7
          while (fifths>6) fifths -= 12
          while (fifths< -6) fifths += 12
          key.splice(0,key.length,field('fifths',fifths),...key.filter(e=>e.mode))
        }
        const note = children([item],'note')
        const pitch = children(note,'pitch')
        if (!pitch.length) continue
        const midi = pitchInfo(pitch,0,0).midi + shift
        // Prefer spellings native to the destination key, including E♯ and C♭.
        const spelling = semitones.map((base,i)=>{
          const step = letters[i]!
          const alter = ((midi-base+126)%12)-6
          const signature = (fifths<0?'BEADGCF':'FCGDAEB').slice(0,Math.abs(fifths))
          const expected = signature.includes(step) ? Math.sign(fifths) : 0
          const cost = Math.abs(alter-expected)*4 + Math.abs(alter) + (alter*(fifths<0?-1:1)<0 ? .5 : 0)
          return {step,alter,cost,octave:(midi-base-alter)/12-1}
        }).sort((a,b)=>a.cost-b.cost)[0]!
        pitch.splice(0,pitch.length,field('step',spelling.step),field('alter',spelling.alter),field('octave',spelling.octave))
        item.note = note.filter(e=>!e.accidental)
      }
    }
  }
}

export interface ChoirTrack extends VoiceTrack { sourcePartId?:string, notes: ReadingNote[] }
export type Ensemble = ReturnType<typeof readMusicXml> & {tracks:ChoirTrack[], active:string, legacyScan?:boolean}
type LaneEvent = {start:number,beats:number,note:Element[],divisions:number,sharedText?:Element[],directions?:Element[]}
type Lane = {
  id:string, part:string, name:string, staff:string, voice:string, partIndex:number,
  sum:number, count:number,
  events:Map<number,LaneEvent[]>,
  attributes:Element[][]
  barlines?:Element[][]
  rehearsals?:Element[][]
}
const ticks = 10080
const satb = ['soprano','alto','tenor','bass'] as const
const labels = {soprano:'Sopran',alto:'Alt',tenor:'Tenor',bass:'Bass',custom:'Stimme',piano:'Klavier'}
const shortLabels = {soprano:'S',alto:'A',tenor:'T',bass:'B',custom:'St.',piano:'Kl.'}

function separate(score:Element[], scan=false, includeRests=false, editableTrack?:string) {
  const lanes = new Map<string,Lane>()
  const lengths:number[] = []
  const votes = new Map<number,number[]>()
  const parts = score.filter(e=>e.part)
  const list = children(score,'part-list')
  for (const [p,part] of parts.entries()) {
    const id = attr(part,'id') || 'P'+(p+1)
    const name = text(children(list.filter(e=>e['score-part'] && attr(e,'id')===id),'score-part'),'part-name')
    let divisions = 1, meter = 0
    const attributes:Element[][] = []
    const barlines:Element[][]=[]
    const rehearsals:Element[][]=[]
    const measures=children([part],'part').filter(e=>e.measure)
    const rate=includeRests?scoreTicks(measures):1
    for (const [m,bar] of measures.entries()) {
      let time=0, chordStart=0, chordIndex=0, extent=0
      attributes[m]=[]
      let previous:{voice:string,staff:string}|undefined
      const contents=children([bar],'measure')
      barlines[m]=contents.filter(n=>n.barline)
      rehearsals[m]=contents.filter(n=>n.direction && children(children([n],'direction'),'direction-type').some(k=>k.rehearsal))
      let pending:Element[]=[]
      for (const [position,item] of contents.entries()) {
        if (item.direction) {
          const kinds=children(children([item],'direction'),'direction-type')
          if (kinds.some(n=>n.dynamics||n.wedge)) pending.push(item)
          continue
        }
        if (item.attributes) {
          const attrs=children([item],'attributes')
          if (text(attrs,'divisions')) divisions=Number(text(attrs,'divisions'))
          if (!(divisions>0 && Number.isFinite(divisions))) throw Error(invalid)
          const signature = children(attrs,'time')
          if (signature.length) meter = 4*Number(text(signature,'beats'))/Number(text(signature,'beat-type'))
          attributes[m]!.push(...attrs.filter(a=>a.key||a.time||a.clef))
          continue
        }
        if (!item.note && !item.forward && !item.backup) continue
        const note=children([item],item.note?'note':item.forward?'forward':'backup')
        if (note.some(n=>n.grace)) continue
        const beats=Number(text(note,'duration'))/divisions
        if (!(beats>0 && beats<=256)) throw Error(invalid)
        if (includeRests && automaticRest(item)) continue
        const span=includeRests?Number(text(note,'duration'))*(rate/divisions):beats
        if (item.backup) { time=Math.max(0,time-span); previous=undefined; continue }
        if (note.some(n=>n.chord)) chordIndex++
        else { chordStart=time/rate; time+=span; chordIndex=0 }
        extent=Math.max(extent,chordStart+beats)
        if (item.forward) {
          // A trailing forward is the gap rest shown by the reader. Materialize
          // it only in the editable tree, never collapse interior timing gaps.
          if (!editableTrack?.startsWith(id+'-V') || !previous ||
              contents.slice(position+1).find(n=>n.note||n.backup||n.forward)?.note) continue
          note.unshift({rest:[]})
          item.note=note
          delete item.forward
        }
        const inherit=note.some(n=>n.rest)?previous:undefined
        const staff:string=text(note,'staff')||inherit?.staff||'1'
        const voice:string=text(note,'voice')||(staff===inherit?.staff?inherit.voice:'1')
        previous={voice,staff}
        const base=id+'-V'+voice+(staff==='1'?'':'-S'+staff)
        let index=chordIndex
        // Unnumbered overlapping voices after a backup also need distinct lanes.
        for (;;) {
          const key=base+(index?'-'+(index+1):'')
          if (!lanes.has(key)) lanes.set(key,{id:key,part:id,name,staff,voice,partIndex:p,attributes,barlines,rehearsals,events:new Map(),sum:0,count:0})
          const lane=lanes.get(key)!
          const events=lane.events.get(m)??[]
          const last=events.at(-1)
          if (last && last.start+last.beats>chordStart+1e-6) { index++; continue }
          const directions=pending.filter(d=>{
            const body=children([d],'direction')
            return (text(body,'voice')||voice)===voice && (text(body,'staff')||staff)===staff
          })
          pending=pending.filter(d=>!directions.includes(d))
          events.push({start:chordStart,beats,note,divisions,directions})
          lane.events.set(m,events)
          if (note.some(n=>n.pitch)) {
            lane.sum+=pitchInfo(children(note,'pitch'),0,0).midi
            lane.count++
          }
          break
        }
      }
      lengths[m]=Math.max(lengths[m]??0,extent)
      if (scan && meter>0 && Math.abs(extent-meter)<1e-6) {
        const matches = votes.get(m)??[]
        matches.push(meter)
        votes.set(m,matches)
      }
    }
    if (includeRests && attributes.length && ![...lanes.values()].some(l=>l.partIndex===p)) {
      const key=id+'-V1'
      lanes.set(key,{id:key,part:id,name,staff:'1',voice:'1',partIndex:p,attributes,events:new Map(),sum:0,count:0})
    }
  }
  // A single stray OMR event must not add rests to all other voices.
  // Limit playback only when a strict majority actually fills the printed meter.
  for (const [m,meters] of votes) {
    const agreed=meters.find(value=>meters.filter(v=>v===value).length>parts.length/2)
    if (agreed) lengths[m]=agreed
  }
  // Keep explicit staff and voice numbers. For chords sharing both, use the
  // average register across the piece, so a crossing doesn't swap singers.
  // Keep a silent choral part while it is being composed. Auxiliary rest
  // lanes in a sounding part are still omitted from the mixer.
  const sounding=new Set([...lanes.values()].filter(l=>l.count).map(l=>l.partIndex))
  const voices=[...lanes.values()].filter(l=>l.count || includeRests ||
    (parts.length>1 && !sounding.has(l.partIndex) && !scan))
  voices.sort((a,b)=>a.partIndex-b.partIndex || Number(a.staff)-Number(b.staff) ||
    a.voice.localeCompare(b.voice,'de',{numeric:true}) || b.sum/b.count-a.sum/a.count)
  return {lanes:voices,lengths}
}

// A shared staff often carries words on just one chord member or voice.
// Borrow only at matching attacks, never across staves or over independent text.
function shareLyrics(lanes:Lane[]) {
  const attacks=new Map<string,Element[] | null>()
  const key=(lane:Lane,m:number,event:LaneEvent)=>
    [lane.part,lane.staff,m,Math.round(event.start*ticks)].join(':')
  for (const lane of lanes) for (const [m,events] of lane.events) for (const event of events) {
    const lyrics=event.note.filter(n=>n.lyric)
    if (!lyrics.length || !event.note.some(n=>n.pitch)) continue
    const id=key(lane,m,event)
    attacks.set(id,attacks.has(id)?null:event.note)
  }
  if (!attacks.size) return
  for (const lane of lanes) for (const [m,events] of lane.events) for (const event of events) {
    const source=attacks.get(key(lane,m,event))
    if (source && event.note.some(n=>n.pitch) && !event.note.some(n=>n.lyric || (n.tie && attr(n,'type')==='stop'))) {
      event.sharedText=source
      event.note=[...event.note,...source.filter(n=>n.lyric)]
    }
  }
}

function lineXml(lane:Lane,lengths:number[]) {
  const measures=lengths.map((length,m)=>{
    const attrs=(lane.attributes[m]??[]).filter(a=>!attr(a,'number')||attr(a,'number')===lane.staff)
      .map(a=>a.clef?{clef:a.clef}:a)
    if (!m) attrs.unshift(field('divisions',ticks))
    const measure:Element[]=attrs.length?[{attributes:attrs}]:[]
    const barlines=lane.barlines?.[m]??[]
    measure.unshift(...barlines.filter(n=>attr(n,'location')==='left'))
    for (const r of lane.rehearsals?.[m]??[]) {
      measure.push({...r,direction:children([r],'direction').filter(n=>!n.staff&&!n.voice)})
    }
    let cursor=0
    function fill(to:number) {
      const gap=Math.round(to*ticks)-cursor
      if (gap>0) measure.push({note:[{rest:[]},field('duration',gap)]})
    }
    for (const event of lane.events.get(m)??[]) {
      if (event.start>=length-1e-6) continue
      fill(event.start)
      const clipped=event.start+event.beats>length+1e-6
      const note=event.note.filter(n=>!n.chord&&!n.staff&&!n.voice&&!n.stem && !(clipped && (n.type||n.dot)))
      const end=Math.round(Math.min(length,event.start+event.beats)*ticks)
      note.splice(note.findIndex(n=>n.duration),1,field('duration',end-Math.round(event.start*ticks)))
      for (const d of event.directions??[]) measure.push({...d,direction:children([d],'direction').filter(n=>!n.staff&&!n.voice)})
      measure.push({note})
      cursor=end
    }
    fill(length)
    measure.push(...barlines.filter(n=>attr(n,'location')!=='left'))
    return {measure,':@':{'@_number':String(m+1)}}
  })
  return new XMLBuilder(options).build([{'score-partwise':[{part:measures}]}]) as string
}

function identify(name:string,clef:ClefType,rank:number,count:number,fallback?:VoiceTrack['role']):VoiceTrack['role'] {
  const matches = [/sopran|^s$/i,/alt|^a$/i,/tenor|^t$/i,/bass|baß|^b$/i]
  const found=satb.filter((_,i)=>matches[i]!.test(name))
  if (count===1 && found.length===1) return found[0]!
  if (count===1 && fallback) return fallback
  if (count===4) return satb[rank]!
  if (count===2) return (clef==='bass'||clef==='treble_8vb'||/T\W*B/i.test(name)) ?
    (rank===0?'tenor':'bass') : (rank===0?'soprano':'alto')
  if (clef==='treble_8vb') return 'tenor'
  return clef==='bass'?'bass':'custom'
}

// Older scans may still contain one arbitrary Voice-ID per fragment. The
// service now stores four monophonic parts. Only project legacy shared rows
// for display, leaving the original MusicXML and genuine divisi parts intact.
function sharedScan(lanes:Lane[], lengths:number[]) {
  const rows = new Map<string,Lane[]>()
  for (const lane of lanes) {
    const key=lane.part+'-'+lane.staff
    const row=rows.get(key)??[]
    row.push(lane)
    rows.set(key,row)
  }
  if (rows.size>2 || lanes.length<2) return
  const lines=[...rows.values()]
  type Source = {lanes:Lane[],index:number}
  const groups:Source[][][]=[[],[]]
  for (const line of lines) {
    const first=line[0]!
    let sign=''
    for (const [index,attrs] of first.attributes.entries()) {
      const clef=attrs.find(a=>a.clef && (!attr(a,'number') || attr(a,'number')===first.staff))
      const next=clef ? text(children([clef],'clef'),'sign') : sign
      if (next!=='G' && next!=='F') return
      const group=groups[next==='G'?0:1]!
      if (next!==sign) group.push([])
      sign=next
      group.at(-1)!.push({lanes:line,index})
    }
  }
  if (!groups[0]!.length || !groups[1]!.length) return
  if (rows.size===2 && lanes.length<=4 && groups.every(row=>row.length===1)) return
  const bars:(Source|undefined)[][]=[[],[]]
  const parallel:number[]=[]
  for (let i=0;i<Math.max(...groups.map(row=>row.length));i++) {
    const pair=groups.map(row=>row[i]??[])
    for (let j=0;j<Math.max(...pair.map(block=>block.length));j++) {
      pair.forEach((block,row)=>bars[row]!.push(block[j]))
      parallel.push(Math.max(...pair.map(block=>lengths[block[j]?.index??-1]??0)))
    }
  }
  const voices:Lane[]=[]
  for (const [row,source] of bars.entries()) {
    const base=source.find(b=>b)!.lanes[0]!
    const pair = [0,1].map(side=>{
      const role=satb[row*2+side]!
      return {...base,id:base.part+'-'+role,name:labels[role],voice:'1',
        barlines:source.map(b=>b?.lanes[0]!.barlines?.[b.index]??[]),
        attributes:source.map(b=>b?.lanes[0]!.attributes[b.index]??[]),events:new Map<number,LaneEvent[]>()}
    })
    for (const [m,bar] of source.entries()) {
      if (!bar) continue
      const events=bar.lanes.flatMap(l=>l.events.get(bar.index)??[])
      const times=[...new Set(events.flatMap(e=>[e.start,e.start+e.beats]))].sort((a,b)=>a-b)
      const sounding=events.filter(e=>e.note.some(n=>n.pitch))
        .map(e=>({...e,midi:pitchInfo(children(e.note,'pitch'),0,0).midi}))
        .sort((a,b)=>b.midi-a.midi)
      for (const [side,voice] of pair.entries()) {
        const notes:LaneEvent[]=[]
        let previous
        for (let i=0;i<times.length-1;i++) {
          const start=times[i]!, end=times[i+1]!
          const active=sounding.filter(e=>e.start<=start && e.start+e.beats>start)
          const tone=side ? active.at(-1) : active[0]
          if (tone && tone===previous) notes.at(-1)!.beats+=end-start
          else if (tone) notes.push({...tone,start,beats:end-start})
          previous=tone
        }
        voice.events.set(m,notes)
      }
    }
    voices.push(...pair)
  }
  return {lanes:voices,lengths:parallel}
}

export function readEnsemble(source:string, settings:Settings & {active?:string,all?:boolean,scan?:boolean,editing?:boolean}={}):Ensemble {
  const score=children(parse(source),'score-partwise')
  const raw=separate(score,settings.scan && !settings.editing)
  if (raw.lanes.length>1 && source.includes('lyric')) shareLyrics(raw.lanes)
  const projected=settings.scan && sharedScan(raw.lanes,raw.lengths)
  const {lanes,lengths}=projected || raw
  if (!lanes.length || !lanes.some(l=>l.count)) throw Error(invalid)
  const title=text(children(score,'work'),'work-title')||text(score,'movement-title')
  const selected=lanes.find(l=>l.id===settings.active)??lanes.find(l=>l.count)!
  const activeVerses=settings.showLyrics===false?null:normalizeVerses(settings.verses,listScoreVerses(source))
  const lines=lanes.map((lane,order)=>{
    const same=lanes.filter(l=>l.part===lane.part)
    const staff=lane.attributes.flat().find(a=>a.clef && (!attr(a,'number')||attr(a,'number')===lane.staff))
    const key=children(staff?[staff]:[],'clef')
    const clef:ClefType=text(key,'sign')==='F'?'bass':text(key,'clef-octave-change')==='-1'?'treble_8vb':'treble'
    const role=identify(lane.name,clef,same.indexOf(lane),same.length,lanes.length===4?satb[order]:undefined)
    const single=lanes.length===1 && score.filter(e=>e.part).length===1
    const line=readMusicXml(single?source:lineXml(lane,lengths),{
      ...settings,verses:activeVerses,layout:single?settings.layout:undefined,octave:single?settings.octave:'strict',
      hints:lane===selected?settings.hints:'off',
    },!lane.count)
    const generic= settings.scan && /^(voice|part|stimme|bass|tenor|sopran|alt)(\s*\d+)?$/i.test(lane.name.trim())
    const label=same.length===1 && lane.name && !generic ? lane.name : labels[role]
    const track:ChoirTrack={id:lane.id,label,role,clef,notes:line.notes}
    if (settings.scan) track.sourcePartId=lane.part
    return {line,track}
  })
  const index=lanes.indexOf(selected)
  const focus=lines[index]!.line
  const tracks=lines.map(l=>l.track)
  const duplicates=tracks.map(t=>t.label)
  for (const [i,t] of tracks.entries()) {
    if (duplicates.indexOf(t.label)===duplicates.lastIndexOf(t.label)) continue
    if (settings.scan && tracks.length===4) {
      t.role=satb[i]!
      t.label=labels[t.role]
    } else if (settings.scan) t.label='Stimme '+(i+1)
    else t.label+=' '+(i+1)
  }
  if (!settings.all || tracks.length===1) return {...focus,title,tracks,active:selected.id,legacyScan:!!projected}
  const parts=lines.map(({line},i)=>{
    const rawPart=children(children(parse(line.xml),'score-partwise'),'part')
    const partNodes=i===0 ? rawPart : rawPart.map(bar=>{
      if (!bar.measure) return bar
      const filtered=children([bar],'measure').filter(item=>!(
        item.direction &&
        children(children([item],'direction'),'direction-type').every(k=>!!k.rehearsal) &&
        children(children([item],'direction'),'direction-type').length>0
      ))
      return {...bar,measure:filtered}
    })
    return {part:partNodes,':@':{'@_id':'P'+(i+1)}}
  })
  const names=tracks.map((t,i)=>({'score-part':[field('part-name',t.label),field('part-abbreviation',shortLabels[t.role])],':@':{'@_id':'P'+(i+1)}}))
  const xml=new XMLBuilder(options).build([{'score-partwise':[{'part-list':names},...parts]}]) as string
  const times=[...new Set(lines.flatMap(({line})=>line.bars.flatMap(b=>b.entries.map(e=>Math.round((b.start+e.beat)*ticks)))))].sort((a,b)=>a-b)
  const cursors=new Map(times.map((time,i)=>[time,i]))
  for (const note of focus.notes) for (const segment of [note,...note.segments??[]])
    segment.cursor=cursors.get(Math.round(segment.beatStart*ticks))!
  return {xml,title,tracks,active:selected.id,legacyScan:!!projected,notes:focus.notes,bars:focus.bars.map(b=>({...b,staff:index}))}
}

// Editing uses the same ordered tree and voice IDs as rendering. Never edit
// the simplified display XML, which has already dropped unrelated parts.
export type XmlElement = Element
export const musicTree = {
  parse,children,text,field,attr,
  lanes:(score:Element[],editableTrack?:string)=>separate(score,false,true,editableTrack).lanes,
  lyricLanes(score:Element[],borrow:boolean) {
    // Sharing is a display convention. Writes always target the singer's own note.
    const {lanes}=separate(score)
    if (borrow && lanes.length>1) shareLyrics(lanes)
    return lanes
  },
  build:(root:Element[])=>new XMLBuilder(options).build(root) as string,
}

export function automaticRest(item:Element) {
  return attr(item,'id')?.startsWith('chorraum-fill-') && children([item],'note').some(n=>n.rest)
}
