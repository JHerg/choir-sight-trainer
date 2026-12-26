import type { Selection } from './editor'
import { musicTree, parseSimpleEndingNumber, type XmlElement as Node } from './musicXmlParser'

const {parse,children,attr,field,build,text}=musicTree
export const dynamics=['pp','p','mp','mf','f','ff'] as const
export type Dynamic=typeof dynamics[number]
type Wedge='crescendo'|'diminuendo'
type Link='tie'|'slur'|'wedge'
type Repeat='forward'|'backward'
export type Expression=Dynamic|Wedge|Repeat|'ending1'|'ending2'|'tie'|'slur'|'fermata'
type Lane=ReturnType<typeof musicTree.lanes>[number]
type Point={note:Node[],bar:Node[],measure:number,index:number,directions:Node[]}
type Pair={from:Point,to:Point,kind:Link,start:Node,stop:Node,number:string}

function drop(list:Node[],node:Node) {
  const i=list.indexOf(node)
  if (i>=0) list.splice(i,1)
}
function insert(list:Node[],node:Node,before:(item:Node)=>unknown) {
  const index=list.findIndex(before)
  list.splice(index<0?list.length:index,0,node)
}
function symbol(tag:string,type:string,number?:string):Node {
  return {[tag]:[],':@':{'@_type':type,...(number?{'@_number':number}:{})}}
}
const notation=(p:Point)=>children(p.note,'notations')
function add(p:Point,item:Node) {
  if (!p.note.some(n=>n.notations)) insert(p.note,{notations:[]},n=>n.lyric||n.play||n.listen)
  notation(p).push(item)
}
const directionType=(d:Node)=>children(children([d],'direction'),'direction-type')
const wedge=(d:Node)=>directionType(d).find(n=>n.wedge)
function direction(p:Point,type:Node) {
  const body:Node[]=[{'direction-type':[type]},...p.note.filter(n=>n.voice||n.staff)]
  const first=attr(type,'type')==='stop'?p.directions.find(d=>wedge(d) && p.bar.includes(d)):undefined
  p.bar.splice(first?p.bar.indexOf(first):p.bar.findIndex(n=>n.note===p.note),0,{direction:body,':@':{'@_placement':'below'}})
}
function pitch(p:Point) {
  const data=children(p.note,'pitch')
  return text(data,'step')+Number(text(data,'alter'))+':'+text(data,'octave')
}
function points(root:Node[],lane:Lane) {
  const parts=children(root,'score-partwise').filter(n=>n.part)
  const measures=children([parts[lane.partIndex]!],'part').filter(n=>n.measure)
  const result:Point[]=[]
  for (const [m,events] of lane.events) {
    const bar=children([measures[m]!],'measure')
    for (const [index,e] of events.entries()) {
      result.push({note:e.note,bar,measure:m+1,index,directions:e.directions??[]})
    }
  }
  return result
}

// Pair by voice, kind and MusicXML number, including stops followed by new
// starts on the same note. Never remove unrelated notation or lyric nodes.
function pairs(all:Point[]) {
  const links:Pair[]=[]
  const pending=new Map<string,{from:Point,start:Node}>()
  for (const p of all) {
    function visit(kind:Link,node:Node) {
      const item=kind==='wedge'?wedge(node)!:node
      const type=attr(item,'type')
      const number=attr(item,'number')||'1'
      const key=kind+number
      if (type==='stop') {
        const open=pending.get(key)
        if (open) links.push({...open,kind,number,to:p,stop:node})
        pending.delete(key)
      } else if (type==='start'||type==='crescendo'||type==='diminuendo') pending.set(key,{from:p,start:node})
    }
    for (const d of p.directions) if (wedge(d)) visit('wedge',d)
    for (const n of p.note) if (n.tie) visit('tie',n)
    for (const n of notation(p)) if (n.slur) visit('slur',n)
  }
  return links
}

function removePair(link:Pair) {
  for (const [p,item] of [[link.from,link.start],[link.to,link.stop]] as const) {
    if (link.kind==='wedge') drop(p.bar,item)
    else {
      const list=notation(p)
      if (link.kind==='tie') {
        drop(p.note,item)
        const tied=list.find(n=>n.tied && attr(n,'type')===attr(item,'type'))
        if (tied) drop(list,tied)
      } else drop(list,item)
      if (!list.length) {
        const holder=p.note.find(n=>n.notations===list)
        if (holder) drop(p.note,holder)
      }
    }
  }
}

export function detachExpression(root:Node[],lane:Lane,note:Node[],reason:'delete'|'pitch'|'rest'|'insert') {
  const all=points(root,lane)
  const point=all.find(p=>p.note===note)
  if (!point) return
  for (const link of pairs(all)) {
    if (reason==='insert' && link.from===point) continue
    if (link.from!==point && link.to!==point) continue
    if (link.kind==='tie'||reason==='delete'||reason==='rest') removePair(link)
  }
  if (reason==='delete') for (const d of point.directions) {
    if (directionType(d).some(n=>n.dynamics)) drop(point.bar,d)
  }
}

export function splitTiesAtMeasure(root:Node[],lane:Lane,insertMeasure:number) {
  for (const link of pairs(points(root,lane))) {
    if (link.kind==='tie' && link.from.measure<insertMeasure && link.to.measure>=insertMeasure) removePair(link)
  }
}

// Remove ties, slurs and wedges that cross the start or end boundary of `[fromMeasure, toMeasure]`.
export function stripRangeBoundaryExpressions(root:Node[],lane:Lane,fromMeasure:number,toMeasure:number) {
  const all=points(root,lane)
  const internal=new Set<Node>()
  for (const link of pairs(all)) {
    const insideFrom=link.from.measure>=fromMeasure && link.from.measure<=toMeasure
    const insideTo=link.to.measure>=fromMeasure && link.to.measure<=toMeasure
    if (insideFrom && insideTo) {
      internal.add(link.start)
      internal.add(link.stop)
    } else if (insideFrom || insideTo) {
      removePair(link)
    }
  }
  // Drop any remaining unpaired tie/tied/slur/wedge inside `[fromMeasure, toMeasure]`.
  for (const p of all) {
    if (p.measure<fromMeasure || p.measure>toMeasure) continue
    for (const d of [...p.directions]) {
      if (wedge(d) && !internal.has(d)) drop(p.bar,d)
    }
    const list=notation(p)
    for (const n of [...p.note]) {
      if (n.tie && !internal.has(n)) drop(p.note,n)
    }
    for (const n of [...list]) {
      if (n.slur && !internal.has(n)) drop(list,n)
      if (n.tied) {
        const type=attr(n,'type')
        const hasMatchingTie=p.note.some(t=>t.tie && attr(t,'type')===type && internal.has(t))
        if (!hasMatchingTie) drop(list,n)
      }
    }
    if (!list.length) {
      const holder=p.note.find(n=>n.notations===list)
      if (holder) drop(p.note,holder)
    }
  }
}

export function stripBoundaryExpressions(root:Node[],lane:Lane,measure:number) {
  stripRangeBoundaryExpressions(root,lane,measure,measure)
}

function hasRepeat(bar:Node[],side:Repeat) {
  return bar.some(item=>children([item],'barline').some(n=>n.repeat && attr(n,'direction')===side))
}
function repeat(bar:Node[],side:Repeat,enable:boolean) {
  const left=side==='forward',location=left?'left':'right'
  if (enable===hasRepeat(bar,side)) return
  let node=bar.find(n=>n.barline && (attr(n,'location')||'right')===location)
  if (!node) {
    node={barline:[],':@':{'@_location':location}}
    if (left) bar.unshift(node)
    else bar.push(node)
  }
  const content=children([node],'barline')
  const style=left?'heavy-light':'light-heavy'
  for (const n of [...content]) if (n.repeat || (n['bar-style'] && (enable||text([n],'bar-style')===style))) drop(content,n)
  if (enable) {
    content.unshift(field('bar-style',style))
    content.push({repeat:[],':@':{'@_direction':side}})
  } else if (!content.length) drop(bar,node)
}

export function readPartEndingMembership(partMeasures:Node[]):Array<1|2|undefined> {
  const membership:Array<1|2|undefined>=new Array(partMeasures.length).fill(undefined)
  let open:1|2|undefined
  for (let m=0;m<partMeasures.length;m++) {
    const row=children([partMeasures[m]!],'measure')
    let started:1|2|undefined
    let ended:1|2|undefined
    for (const item of row) {
      if (!item.barline) continue
      for (const child of children([item],'barline')) {
        if (!child.ending) continue
        const parsed=parseSimpleEndingNumber(attr(child,'number'))
        if (parsed.complex || !parsed.num) continue
        const kind=attr(child,'type')
        if (kind==='start') { started=parsed.num; open=parsed.num }
        else if (kind==='stop' || kind==='discontinue') { ended=parsed.num; if (open===parsed.num) open=undefined }
      }
    }
    membership[m]=started ?? ended ?? open
  }
  return membership
}

function ensureBarline(bar:Node[],location:'left'|'right'):Node[] {
  let node=bar.find(n=>n.barline && (attr(n,'location')||'right')===location)
  if (!node) {
    node={barline:[],':@':{'@_location':location}}
    if (location==='left') bar.unshift(node)
    else bar.push(node)
  }
  return children([node],'barline')
}

export function normalizePartEndings(part:Node,customMembership?:Array<1|2|undefined>) {
  const partMeasures=children([part],'part').filter(n=>n.measure)
  const membership=customMembership ?? readPartEndingMembership(partMeasures)
  // Strip existing simple 1/2 ending tags without touching repeat or bar-style nodes.
  for (const mNode of partMeasures) {
    const row=children([mNode],'measure')
    for (let i=row.length-1;i>=0;i--) {
      const item=row[i]!
      if (!item.barline) continue
      const content=children([item],'barline')
      for (let j=content.length-1;j>=0;j--) {
        const child=content[j]!
        if (!child.ending) continue
        const parsed=parseSimpleEndingNumber(attr(child,'number'))
        if (!parsed.complex && parsed.num) content.splice(j,1)
      }
      if (!content.length) row.splice(i,1)
    }
  }
  // Write clean start/stop/discontinue tags only at the boundaries of contiguous runs.
  let m=0
  while (m<partMeasures.length) {
    const num=membership[m]
    if (num!==1 && num!==2) { m++; continue }
    let end=m
    while (end+1<partMeasures.length && membership[end+1]===num) end++
    const leftBarline=ensureBarline(children([partMeasures[m]!],'measure'),'left')
    const leftRepeatIdx=leftBarline.findIndex(n=>n.repeat)
    const startTag:Node={ending:[],':@':{'@_number':String(num),'@_type':'start'}}
    if (leftRepeatIdx>=0) leftBarline.splice(leftRepeatIdx,0,startTag)
    else leftBarline.push(startTag)

    const rightBarline=ensureBarline(children([partMeasures[end]!],'measure'),'right')
    const rightRepeatIdx=rightBarline.findIndex(n=>n.repeat)
    const endType=num===1?'stop':'discontinue'
    const endTag:Node={ending:[],':@':{'@_number':String(num),'@_type':endType}}
    if (rightRepeatIdx>=0) rightBarline.splice(rightRepeatIdx,0,endTag)
    else rightBarline.push(endTag)

    m=end+1
  }
}

export function normalizeScoreEndings(root:Node[]) {
  const parts=children(root,'score-partwise').filter(n=>n.part)
  for (const part of parts) normalizePartEndings(part)
}

function open(xml:string,at:Selection) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const lane=musicTree.lanes(score,at.track).find(l=>l.id===at.track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const parts=score.filter(n=>n.part)
  const partMeasuresList=parts.map(part=>children([part],'part').filter(n=>n.measure))
  const bars=partMeasuresList.map(ms=>ms[at.measure-1]).filter((n):n is Node=>!!n).map(n=>children([n],'measure'))
  const all=points(root,lane)
  const i=all.findIndex(p=>p.measure===at.measure && p.index===at.index)
  const here=all[i]
  const targets=here?all.slice(i+1).filter(p=>p.note.some(n=>n.pitch)):[]
  const links=pairs(all)
  const starting=(kind:Link)=>links.find(l=>l.kind===kind && l.from===here)
  const dynamic=here?.directions.find(d=>directionType(d).some(n=>n.dynamics))
  const fermata=here && notation(here).find(n=>n.fermata)
  const has=(side:Repeat)=>bars.some(bar=>hasRepeat(bar,side))
  const refMeasures=partMeasuresList[lane.partIndex] ?? partMeasuresList[0] ?? []
  const endings=readPartEndingMembership(refMeasures)
  return {root,parts,partMeasuresList,here,all,links,starting,targets,dynamic,fermata,bars,has,endings}
}

export function expressionAt(xml:string,at:Selection) {
  const {partMeasuresList,here,starting,targets,all,links,has,endings}=open(xml,at)
  const span=starting('wedge')
  const slurSpan=starting('slur')
  const tieSpan=starting('tie')
  const nextTarget=targets[0]
  const samePitchNext=!!here && here.note.some(n=>n.pitch) && !!nextTarget &&
    all[all.indexOf(here)+1]===nextTarget && nextTarget.measure<=here.measure+1 && pitch(here)===pitch(nextTarget)
  // The focus staff needs the whole written measure, even when the editor
  // has no active note. A null endpoint continues across a barline.
  const symbols=all.filter(p=>p.measure===at.measure).map(p=>{
    const dynamic=p.directions.find(d=>directionType(d).some(n=>n.dynamics))
    return {
      fermata:notation(p).some(n=>n.fermata),
      dynamic:dynamic && dynamics.find(d=>children(directionType(dynamic),'dynamics').some(n=>n[d])),
    }
  })
  const spans=links.filter(l=>l.from.measure<=at.measure && l.to.measure>=at.measure).map(l=>({
    from:l.from.measure===at.measure?l.from.index:null,
    to:l.to.measure===at.measure?l.to.index:null,
    kind:l.kind==='wedge'?attr(wedge(l.start)!,'type') as Wedge:l.kind,
  }))
  const idx=at.measure-1
  const ending=endings[idx]
  const endingStart=ending!==undefined && (idx===0 || endings[idx-1]!==ending)
  const endingEnd=ending!==undefined && (idx===endings.length-1 || endings[idx+1]!==ending)
  let ending1MissingRepeat=false
  if (ending===1) {
    let runEnd=idx
    while (runEnd+1<endings.length && endings[runEnd+1]===1) runEnd++
    ending1MissingRepeat=!partMeasuresList.some(ms=>ms[runEnd] && hasRepeat(children([ms[runEnd]!],'measure'),'backward'))
  }
  return {
    symbols,spans,
    tie:!!tieSpan,canTie:!!tieSpan || samePitchNext,samePitchNext,
    slur:!!slurSpan,slurEnd:slurSpan?targets.indexOf(slurSpan.to)+1:1,
    fermata:!!symbols[at.index]?.fermata,
    forward:has('forward'),backward:has('backward'),
    ending,endingStart,endingEnd,ending1MissingRepeat,
    dynamic:symbols[at.index]?.dynamic,
    wedge:span && attr(wedge(span.start)!,'type'),end:span?targets.indexOf(span.to)+1:1,
    targets:targets.map(p=>'T'+p.measure+' · Note '+(p.index+1)),
  }
}

export function changeExpression(xml:string,at:Selection,kind:Expression,target=1) {
  const {root,parts,here,all,links,starting,targets,dynamic,fermata,bars,has,endings}=open(xml,at)
  if (kind==='forward'||kind==='backward') {
    const enable=!has(kind)
    for (const bar of bars) repeat(bar,kind,enable)
    return build(root)
  }
  if (kind==='ending1'||kind==='ending2') {
    const num:1|2=kind==='ending1'?1:2
    const idx=at.measure-1
    const nextEndings=[...endings]
    nextEndings[idx]=nextEndings[idx]===num?undefined:num
    for (const part of parts) {
      const len=children([part],'part').filter(n=>n.measure).length
      const sized=nextEndings.slice(0,len)
      while (sized.length<len) sized.push(undefined)
      normalizePartEndings(part,sized)
    }
    return build(root)
  }
  if (!here) throw Error('Bitte eine Note oder Pause auswählen.')
  if (kind==='fermata') {
    if (fermata) {
      drop(notation(here),fermata)
      if (!notation(here).length) drop(here.note,here.note.find(n=>n.notations)!)
    } else add(here,symbol('fermata','upright'))
    return build(root)
  }
  if (!here.note.some(n=>n.pitch)) throw Error('Bitte eine klingende Note auswählen.')
  if (kind!=='tie' && kind!=='slur' && kind!=='crescendo' && kind!=='diminuendo') {
    if (dynamic) drop(here.bar,dynamic)
    if (!dynamic || !children(directionType(dynamic),'dynamics').some(n=>n[kind]))
      direction(here,{dynamics:[{[kind]:[]}]})
    return build(root)
  }
  const link=kind==='tie'||kind==='slur'?kind:'wedge'
  const existing=starting(link)
  if (existing) {
    removePair(existing)
    if (link==='tie' || (link==='slur' && existing.to===targets[target-1]) ||
      (link==='wedge' && kind===attr(wedge(existing.start)!,'type') && existing.to===targets[target-1])) return build(root)
  }
  const end=targets[link==='tie'?0:target-1]
  if (!end) throw Error('Bitte zuerst eine Folgenote einfügen.')
  if (link==='tie') {
    if (all[all.indexOf(here)+1]!==end || end.measure>here.measure+1) throw Error('Ein Haltebogen kann keine Pause überbrücken.')
    if (pitch(here)!==pitch(end)) throw Error('Ein Haltebogen braucht zwei Noten gleicher Tonhöhe.')
    for (const [p,type] of [[here,'start'],[end,'stop']] as const) {
      const note=p.note
      let i=note.findIndex(n=>n.duration)+1
      if (type==='start' && note[i]?.tie) i++
      note.splice(i,0,symbol('tie',type))
      const tied=symbol('tied',type)
      if (type==='stop' && notation(p).length) notation(p).unshift(tied)
      else add(p,tied)
    }
  } else {
    const overlap=links.filter(l=>l!==existing && l.kind===link && all.indexOf(l.from)<all.indexOf(end) && all.indexOf(l.to)>all.indexOf(here))
    if (overlap.length && link==='wedge') throw Error('Hier liegt bereits eine Gabel. Bitte diese zuerst entfernen.')
    let number=1
    while (overlap.some(l=>l.number===String(number))) number++
    if (link==='slur') {
      add(here,symbol('slur','start',String(number)))
      const stop=symbol('slur','stop',String(number))
      if (notation(end).length) notation(end).unshift(stop)
      else add(end,stop)
    } else {
      direction(here,symbol('wedge',kind,String(number)))
      direction(end,symbol('wedge','stop',String(number)))
    }
  }
  return build(root)
}
