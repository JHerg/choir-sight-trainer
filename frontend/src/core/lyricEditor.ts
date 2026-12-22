import type { Selection } from './editor'
import { musicTree, type XmlElement } from './musicXmlParser'

const {parse,children,attr,field,build,text,lyricLanes}=musicTree
export type Delimiter=' '|'-'|'_'
export interface Syllable {
  text:string
  syllabic:'single'|'begin'|'middle'|'end'
  extend:boolean
}
const joinsLeft=(s?:Syllable)=>s?.syllabic==='end'||s?.syllabic==='middle'
export const joinsRight=(s?:Syllable)=>s?.syllabic==='begin'||s?.syllabic==='middle'
const kind=(left:boolean,right:boolean)=>left?(right?'middle':'end'):(right?'begin':'single')
const numberOf=(n:XmlElement)=>attr(n,'number')||'1'

function readLyric(element:XmlElement):Syllable {
  const values=children([element],'lyric')
  const type=text(values,'syllabic')
  return {
    text:text(values,'text'),
    syllabic:type==='begin'||type==='middle'||type==='end'?type:'single',
    extend:values.some(n=>n.extend)
  }
}

// Index the original part in reading order. Keep the event index including
// rests for the SVG, but navigate only the pitched entries in this voice.
function open(xml:string,track:string,verse:string,borrow=false) {
  const root=parse(xml)
  const lanes=lyricLanes(children(root,'score-partwise'),borrow)
  const verses=new Set(['1'])
  const notes=[]
  for (const lane of lanes) for (const [m,events] of lane.events) {
    for (const [index,event] of events.entries()) {
      if (!event.note.some(n=>n.pitch)) continue
      const source=event.sharedText??event.note
      const lyrics=source.filter(n=>n.lyric)
      for (const lyric of lyrics) verses.add(numberOf(lyric))
      if (lane.id!==track) continue
      const element=lyrics.find(l=>numberOf(l)===verse)
      const syllable=element?readLyric(element):undefined
      notes.push({at:{track,measure:m+1,index},source,element,syllable,shared:!!event.sharedText})
    }
  }
  return {root,notes,verses:[...verses].sort((a,b)=>a.localeCompare(b,'de',{numeric:true}))}
}

export function lyricLine(xml:string,track:string,verse:string) {
  const {notes,verses}=open(xml,track,verse,true)
  return {verses,notes:notes.map(({at,syllable,shared})=>({at,syllable,shared}))}
}

type Entry=ReturnType<typeof open>['notes'][number]

function setKind(entry:Entry,syllabic:Syllable['syllabic']) {
  if (!entry.element || entry.syllable?.syllabic===syllabic) return
  const values=children([entry.element],'lyric')
  const i=values.findIndex(n=>n.syllabic)
  values.splice(Math.max(0,i),i<0?0:1,field('syllabic',syllabic))
}

function put(entry:Entry,verse:string,syllable:Syllable) {
  const {source,element}=entry
  const fields:XmlElement[]=[]
  if (syllable.text) fields.push(field('syllabic',syllable.syllabic),field('text',syllable.text))
  if (syllable.extend) fields.push({extend:[]})
  if (!fields.length) {
    if (element) source.splice(source.indexOf(element),1)
    return
  }
  if (element) {
    // Retain layout attributes, language and editorial metadata.
    const old=children([element],'lyric')
    const originalText=old.find(n=>n.text)
    if (originalText?.[':@'] && fields[1]?.text) fields[1][':@']=originalText[':@']
    const rest=old.filter(n=>!n.text&&!n.syllabic&&!n.elision&&!n.extend)
    element.lyric=[...fields,...rest]
    element[':@']={...element[':@'] as Record<string,string>,'@_number':verse}
  } else {
    const index=source.findIndex(n=>n.play||n.listen)
    source.splice(index<0?source.length:index,0,{lyric:fields,':@':{'@_number':verse}})
  }
}

export function editLyric(xml:string,at:Selection,verse:string,value:string,delimiter?:Delimiter) {
  const {root,notes}=open(xml,at.track,verse)
  const i=notes.findIndex(n=>n.at.measure===at.measure&&n.at.index===at.index)
  const entry=notes[i]
  if (!entry) throw Error('Wähle eine klingende Note.')
  const previous=notes.slice(0,i).reverse().find(n=>n.syllable?.text)
  const next=notes.slice(i+1).find(n=>n.syllable?.text)
  const before=previous?.syllable, after=next?.syllable, current=entry.syllable
  const word=value.trim()
  const extend=delimiter==='_' || (!delimiter && !!word && !!current?.extend)
  const left=joinsRight(before)
  const reconnect=!current?.text && left && joinsLeft(after)
  const right=delimiter===undefined?joinsRight(current)||reconnect:delimiter==='-' && i+1<notes.length

  // A deleted middle syllable joins its two surviving neighbours. At a
  // word boundary only the adjacent end or beginning needs to be repaired.
  if (!word) {
    const bridge=left && joinsRight(current) && joinsLeft(after)
    if (previous && left && !bridge) setKind(previous,kind(joinsLeft(before),false))
    if (next && joinsLeft(after) && !bridge) setKind(next,kind(false,joinsRight(after)))
  } else if (next && (joinsRight(current)||next===notes[i+1]||joinsLeft(after))) {
    setKind(next,kind(right,joinsRight(after)))
  }
  put(entry,verse,{text:word,syllabic:kind(left,right),extend})
  return build(root)
}

export function removeVerse(xml:string,track:string,verse:string) {
  const {root,notes}=open(xml,track,verse)
  for (const {source,element} of notes) {
    if (element) source.splice(source.indexOf(element),1)
  }
  return build(root)
}
