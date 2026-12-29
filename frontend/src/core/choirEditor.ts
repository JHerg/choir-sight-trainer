import {automaticRest,musicTree,type XmlElement as Node} from './musicXmlParser'
import {beamMeasureAt} from './beaming'
import {detachExpression,normalizePartEndings,normalizeScoreEndings,readPartEndingMembership,splitTiesAtMeasure,stripBoundaryExpressions,stripRangeBoundaryExpressions} from './expression'
import type {ClefType,OmrQualityReport,ScoreAnnotation} from './types'

const {parse,children,attr,text,field,build,lanes}=musicTree
export const choirNames=['Sopran','Alt','Tenor','Bass'] as const
export type ChoirName=typeof choirNames[number]
export type LoopRange={from:number,to?:number}
const measures=(part:Node)=>children([part],'part').filter(n=>n.measure)

function rescalePart(nodes:Node[],factor:number) {
  for (const node of nodes) for (const [key,value] of Object.entries(node)) {
    if (!Array.isArray(value)) continue
    if (['duration','divisions','offset'].includes(key) && value[0]?.['#text']!==undefined)
      value[0]['#text']=String(Number(value[0]['#text'])*factor)
    else rescalePart(value,factor)
  }
}

function ensureIntegralSpan(part:Node,divisions:number,span:number) {
  const factor=[1,2,4,8].find(f=>Number.isSafeInteger(span*divisions*f))
  if (!factor || factor===1) return factor??1
  const first=children(children([part],'part'),'measure')
  if (!first.some(n=>n.attributes)) first.unshift({attributes:[]})
  const attrs=children(first,'attributes')
  if (!text(attrs,'divisions')) attrs.unshift(field('divisions',1))
  rescalePart([part],factor)
  return factor
}

export function createChoirSheet(title:string,fifths:number,meter:string,voices:readonly ChoirName[]=choirNames,initialBars=1) {
  const names=choirNames.filter(n=>voices.includes(n))
  if (names.length<2) throw Error('Bitte mindestens zwei Stimmen auswählen.')
  const count=Number.isFinite(initialBars)?Math.min(128,Math.max(1,Math.floor(initialBars))):1
  const [beats,unit]=meter.split('/')
  const ids=names.map((_,i)=>({'@_id':'P'+(i+1)}))
  const score:Node[]=[
    {work:[field('work-title',title.trim())]},
    {identification:[{encoding:[field('software','Chorraum')]}]},
    {'part-list':names.map((name,i)=>({'score-part':[field('part-name',name)],':@':ids[i]}))},
  ]
  names.forEach((name,i)=>{
    const bass=name==='Bass'
    const attributes=[
      field('divisions',24),{key:[field('fifths',fifths)]},
      {time:[field('beats',beats!),field('beat-type',unit!)]},
      {clef:[field('sign',bass?'F':'G'),field('line',bass?4:2),...(name==='Tenor'?[field('clef-octave-change',-1)]:[])]},
    ]
    const partBars:Node[]=[{measure:[{attributes}],':@':{'@_number':'1'}}]
    for (let m=2;m<=count;m++) {
      partBars.push({measure:[],':@':{'@_number':String(m),'@_id':'chorraum-bar-'+i+'-'+(m-1)}})
    }
    score.push({part:partBars,':@':ids[i]})
  })
  return completeChoir(build([{'score-partwise':score,':@':{'@_version':'4.0'}}]))
}

export function draftVoices(xml:string) {
  return lanes(children(parse(xml),'score-partwise')).map(l=>({id:l.id,label:l.name||'Stimme'}))
}

// Generated rests occupy time in the exported score but stay writable in
// the focus bar. Never replace a pause entered by the singer or importer.
export function completeChoir(xml:string) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const parts=score.filter(n=>n.part)
  if (!parts.length) return xml
  const multi=parts.length>1
  const created=multi && xml.includes('<software>Chorraum</software>')
  let changed=false
  for (const [p,part] of parts.entries()) {
    let divisions=1,span=4
    const firstNote=measures(part).flatMap(b=>children([b],'measure')).find(n=>n.note && !automaticRest(n))
    let voice=(firstNote && text(children([firstNote],'note'),'voice'))||'1'
    for (const [m,bar] of measures(part).entries()) {
      const row=children([bar],'measure')
      for (const node of row) if (node.attributes) {
        const attrs=children([node],'attributes')
        divisions=Number(text(attrs,'divisions'))||divisions
        const time=children(attrs,'time')
        if (time.length) {
          const beats=text(time,'beats').split('+').reduce((n,s)=>n+Number(s),0)
          span=beats*4/Number(text(time,'beat-type'))
        }
      }
      const automatic=row.findIndex(automaticRest)
      for (const n of row) if (n.note && !automaticRest(n)) voice=text(children([n],'note'),'voice')||'1'
      const generated=attr(bar,'id')?.startsWith('chorraum-bar-')
      if (!multi && automatic<0 && !generated) continue
      if (!created && automatic<0 && !generated && row.some(n=>n.note)) continue
      if (row.some(n=>n.backup||n.forward||children([n],'note').some(e=>e.chord))) continue
      if (automatic>=0) {row.splice(automatic,1);changed=true}
      const factor=ensureIntegralSpan(part,divisions,span)
      if (factor>1) {divisions*=factor;changed=true}
      const used=row.reduce((sum,n)=>sum+Number(text(children([n],'note'),'duration')),0)
      const gap=span*divisions-used
      if (!Number.isSafeInteger(gap) || gap<=0) continue
      const rest:Node=used?{rest:[]}:{rest:[],':@':{'@_measure':'yes'}}
      const before=row.findIndex(n=>n.barline && attr(n,'location')!=='left')
      row.splice(before<0?row.length:before,0,{note:[rest,field('duration',gap),field('voice',voice)],
        ':@':{'@_id':'chorraum-fill-'+p+'-'+m}})
      changed=true
    }
  }
  return changed?build(root):xml
}

function renumberPart(part:Node,p:number,fromIndex:number) {
  measures(part).forEach((bar,i)=>{
    if (i<fromIndex) return
    const generated=attr(bar,'id')?.startsWith('chorraum-bar-')
    bar[':@']={...bar[':@'] as Record<string,string>,'@_number':String(i+1),
      ...(generated?{'@_id':'chorraum-bar-'+p+'-'+i}:{})}
  })
}

export function appendChoirBar(xml:string) {
  const root=parse(xml)
  const parts=children(root,'score-partwise').filter(n=>n.part)
  const count=Math.max(...parts.map(p=>measures(p).length))
  parts.forEach((part,p)=>{
    const body=children([part],'part')
    for (let m=measures(part).length;m<=count;m++) {
      body.push({measure:[],':@':{'@_number':String(m+1),'@_id':'chorraum-bar-'+p+'-'+m}})
    }
  })
  return completeChoir(build(root))
}

export function insertBar(xml:string,measure:number) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const parts=score.filter(n=>n.part)
  if (!parts.length) throw Error('Stimme nicht gefunden.')
  const count=Math.max(...parts.map(p=>measures(p).length))
  const index=measure-1
  if (!Number.isInteger(measure) || measure<1 || measure>count+1) throw Error('Takt nicht gefunden.')
  for (const lane of lanes(score)) splitTiesAtMeasure(root,lane,measure)
  parts.forEach((part,p)=>{
    const body=children([part],'part'),bars=measures(part)
    const prevEndings=readPartEndingMembership(bars)
    for (let m=bars.length;m<index;m++) {
      body.push({measure:[],':@':{'@_number':String(m+1),'@_id':'chorraum-bar-'+p+'-'+m}})
      prevEndings.push(undefined)
    }
    const current=measures(part)
    const created:Node={measure:[],':@':{'@_number':String(index+1),'@_id':'chorraum-bar-'+p+'-'+index}}
    if (index===0 && current[0]) {
      // Carry initial clef, key, meter and divisions into the new measure 1,
      // while leaving any repeat barlines on the shifted original measure.
      const firstRow=children([current[0]],'measure')
      const firstEvent=firstRow.findIndex(n=>n.note||n.backup||n.forward)
      const limit=firstEvent<0?firstRow.length:firstEvent
      const moved:Node[]=[]
      for (let i=limit-1;i>=0;i--) {
        if (firstRow[i]!.attributes) moved.unshift(...firstRow.splice(i,1))
      }
      children([created],'measure').push(...moved)
    }
    if (current[index]) body.splice(body.indexOf(current[index]!),0,created)
    else body.push(created)
    const insideEnding=index>0 && index<prevEndings.length && prevEndings[index-1]!==undefined && prevEndings[index-1]===prevEndings[index]
      ? prevEndings[index-1]
      : undefined
    prevEndings.splice(index,0,insideEnding)
    renumberPart(part,p,index)
    normalizePartEndings(part,prevEndings)
  })
  return completeChoir(build(root))
}

export function removeBar(xml:string,measure:number) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const parts=score.filter(n=>n.part)
  const index=measure-1
  if (!parts.length || parts.some(p=>measures(p).length<2 || !measures(p)[index]))
    throw Error(parts.length>1?'Mindestens ein gemeinsamer Takt muss bleiben.':'Mindestens ein Takt muss bleiben.')
  for (const lane of lanes(score)) {
    for (const event of lane.events.get(index)??[]) detachExpression(root,lane,event.note,'delete')
  }
  parts.forEach((part,p)=>{
    const body=children([part],'part'),bars=measures(part)
    const nextEndings=readPartEndingMembership(bars)
    nextEndings.splice(index,1)
    const removed=bars[index]!,next=bars[index+1]
    if (next) {
      // Preserve inherited key, clef, meter and divisions across a cut.
      const following=children([next],'measure')
      const carry=children([removed],'measure').filter(n=>n.attributes)
      following.unshift(...carry)
    }
    body.splice(body.indexOf(removed),1)
    renumberPart(part,p,index)
    normalizePartEndings(part,nextEndings)
  })
  return completeChoir(build(root))
}

export const removeChoirBar=removeBar

export function resizeReport(report:OmrQualityReport|undefined,measure?:number,action:'insert'|'remove'='remove') {
  if (!report) return
  const pages=report.pages.map(page=>({...page}))
  if (measure===undefined) {
    pages.at(-1)!.to++
    return {...report,pages}
  }
  if (action==='insert') {
    const lastTo=pages.at(-1)!.to
    if (measure>lastTo) pages.at(-1)!.to++
    else {
      for (const page of pages) {
        if (page.from>measure) {page.from++;page.to++}
        else if (page.to>=measure) page.to++
      }
    }
    const flaggedMeasures=report.flaggedMeasures.map(f=>{
      const shifted=f.measure>=measure?f.measure+1:f.measure
      const page=pages.find(p=>p.from<=shifted&&p.to>=shifted)!
      return {...f,measure:shifted,page:page.page,pageMeasure:shifted-page.from+1}
    })
    return {...report,pages,flaggedMeasures}
  }
  for (const page of pages) {
    if (page.from>measure) page.from--
    if (page.to>=measure) page.to--
  }
  const kept=pages.filter(p=>p.from<=p.to).map((p,i)=>({...p,page:i+1}))
  const flaggedMeasures=report.flaggedMeasures.filter(f=>f.measure!==measure).map(f=>{
    const shifted=f.measure>measure?f.measure-1:f.measure
    const page=kept.find(p=>p.from<=shifted&&p.to>=shifted)!
    return {...f,measure:shifted,page:page.page,pageMeasure:shifted-page.from+1}
  })
  return {...report,pages:kept,flaggedMeasures}
}

export function shiftMarks(marks:ScoreAnnotation[],measure:number,action:'insert'|'remove'):ScoreAnnotation[] {
  if (action==='insert') return marks.map(m=>m.measure>=measure?{...m,measure:m.measure+1}:m)
  return marks.filter(m=>m.measure!==measure).map(m=>m.measure>measure?{...m,measure:m.measure-1}:m)
}

export function shiftMarksRange(marks:ScoreAnnotation[],fromMeasure:number,delta:number):ScoreAnnotation[] {
  if (delta<=0) return marks
  return marks.map(m=>m.measure>=fromMeasure?{...m,measure:m.measure+delta}:m)
}

export function shiftLoop(loop:LoopRange,measure:number,action:'insert'|'remove',nextCount:number):LoopRange {
  if (action==='insert') {
    if (loop.from===1 && loop.to===undefined) return loop
    return {
      from:loop.from>=measure?loop.from+1:loop.from,
      to:loop.to===undefined?undefined:loop.to>=measure?loop.to+1:loop.to,
    }
  }
  const from=Math.max(1,Math.min(nextCount,loop.from>measure?loop.from-1:loop.from))
  if (loop.to===undefined) return {from,to:undefined}
  const to=Math.max(from,Math.min(nextCount,loop.to>=measure?loop.to-1:loop.to))
  return {from,to}
}

export function shiftLoopRange(loop:LoopRange,fromMeasure:number,delta:number):LoopRange {
  if (delta<=0 || (loop.from===1 && loop.to===undefined)) return loop
  return {
    from:loop.from>=fromMeasure?loop.from+delta:loop.from,
    to:loop.to===undefined?undefined:loop.to>=fromMeasure?loop.to+delta:loop.to,
  }
}

export function resizeReportRange(report:OmrQualityReport|undefined,fromMeasure:number,delta:number):OmrQualityReport|undefined {
  if (!report || delta<=0) return report
  let next:OmrQualityReport|undefined=report
  for (let i=0;i<delta;i++) next=resizeReport(next,fromMeasure,'insert')
  return next
}

// Copy the selected verse only at matching musical onsets. Different rhythms,
// rests, unmatched syllables and other verses remain intact.
export function copyVerse(xml:string,track:string,verse:string) {
  const root=parse(xml)
  const voices=lanes(children(root,'score-partwise'))
  const from=voices.find(l=>l.id===track)
  if (!from) throw Error('Stimme nicht gefunden.')
  const matches=(n:Node)=>n.lyric && (attr(n,'number')||'1')===verse
  let copied=0
  for (const [m,events] of from.events) for (const event of events) {
    const lyric=event.note.find(matches)
    if (!lyric || !event.note.some(n=>n.pitch)) continue
    for (const voice of voices) {
      if (voice===from) continue
      const note=voice.events.get(m)?.find(n=>n.start===event.start && n.note.some(item=>item.pitch))?.note
      if (!note) continue
      const existing=note.findIndex(matches)
      const tail=note.findIndex(n=>n.play||n.listen)
      const clone=structuredClone(lyric)
      if (clone[':@']) delete (clone[':@'] as Record<string,string>)['@_id']
      note.splice(existing>=0?existing:tail<0?note.length:tail,existing>=0?1:0,clone)
      copied++
    }
  }
  if (!copied) throw Error('Keine passenden Einsätze mit Text zum Kopieren.')
  return build(root)
}

export interface BarClipboard {
  sourceMeasure:number
  sourceTrack:string
  divisions:number
  beats:number
  beatType:number
  meter:string
  fifths:number
  items:Node[]
}

function gcd(a:number,b:number):number {
  return b?gcd(b,a%b):a
}

function keyAlter(step:string,fifths:number) {
  return (fifths<0?'BEADGCF':'FCGDAEB').slice(0,Math.abs(fifths)).includes(step)?Math.sign(fifths):0
}

function clefFromNode(node:Node):ClefType {
  const c=children([node],'clef')
  return text(c,'sign')==='F'?'bass':text(c,'clef-octave-change')==='-1'?'treble_8vb':'treble'
}

function makeRangeClefNode(clef:ClefType,staffAttr?:string):Node {
  const bass=clef==='bass'
  const body:Node[]=[
    field('sign',bass?'F':'G'),
    field('line',bass?4:2),
    ...(clef==='treble_8vb'?[field('clef-octave-change',-1)]:[]),
  ]
  return staffAttr?{clef:body,':@':{'@_number':staffAttr}}:{clef:body}
}

function leadingAttrsInRow(row:Node[]):Node|undefined {
  const firstEvent=row.findIndex(n=>n.note||n.backup||n.forward)
  const limit=firstEvent<0?row.length:firstEvent
  for (let i=0;i<limit;i++) if (row[i]!.attributes) return row[i]
  return undefined
}

function explicitClefInRow(row:Node[],staff:string):{clef:ClefType,staffAttr?:string}|undefined {
  const attrsNode=leadingAttrsInRow(row)
  if (!attrsNode) return undefined
  for (const item of children([attrsNode],'attributes')) {
    if (!item.clef) continue
    const num=attr(item,'number')
    if (num && num!==staff) continue
    return {clef:clefFromNode(item),staffAttr:num}
  }
  return undefined
}

function setRowClef(row:Node[],staff:string,clef:ClefType|undefined,staffAttr?:string) {
  let attrsNode=leadingAttrsInRow(row)
  if (clef===undefined) {
    if (!attrsNode) return
    const attrs=children([attrsNode],'attributes')
    const idx=attrs.findIndex(n=>n.clef && (!attr(n,'number')||attr(n,'number')===staff))
    if (idx>=0) {
      attrs.splice(idx,1)
      if (!attrs.length) {
        const pos=row.indexOf(attrsNode)
        if (pos>=0) row.splice(pos,1)
      }
    }
    return
  }
  if (!attrsNode) {
    attrsNode={attributes:[]}
    const afterLeft=row[0]?.barline && attr(row[0],'location')==='left'?1:0
    row.splice(afterLeft,0,attrsNode)
  }
  const attrs=children([attrsNode],'attributes')
  const idx=attrs.findIndex(n=>n.clef && (!attr(n,'number')||attr(n,'number')===staff))
  const existingAttr=idx>=0?attr(attrs[idx],'number'):staffAttr
  const nextNode=makeRangeClefNode(clef,existingAttr)
  if (idx>=0) attrs.splice(idx,1,nextNode)
  else attrs.push(nextNode)
}

function barContext(lane:ReturnType<typeof lanes>[number],measure:number) {
  let divisions=1,beats=0,beatType=4,fifths=0
  let clef:ClefType='treble'
  let staffAttr:string|undefined
  for (const attrs of lane.attributes.slice(0,measure)) {
    for (const item of attrs) {
      if (item.divisions) divisions=Number(text([item],'divisions'))||divisions
      const staff=attr(item,'number')
      if (staff && staff!==lane.staff) continue
      if (item.key) fifths=Number(text(children([item],'key'),'fifths'))||0
      if (item.time) {
        const time=children([item],'time')
        beatType=Number(text(time,'beat-type'))||4
        beats=text(time,'beats').split('+').reduce((sum,s)=>sum+Number(s),0)
      }
      if (item.clef) {
        clef=clefFromNode(item)
        if (staff) staffAttr=staff
      }
    }
  }
  return {divisions,beats,beatType,fifths,meter:beats+'/'+beatType,clef,staffAttr}
}

function isRehearsalDirection(node:Node):boolean {
  if (!node.direction) return false
  const dir=children([node],'direction')
  return dir.some(d=>d['direction-type'] && children([d],'direction-type').some(k=>!!k.rehearsal))
}

function stripLyricsFromItems(items:Node[]) {
  for (const node of items) {
    if (!node.note) continue
    const body=children([node],'note')
    for (let i=body.length-1;i>=0;i--) {
      if (body[i]!.lyric) body.splice(i,1)
    }
  }
}

export interface CopiedMeasure {
  sourceMeasure:number
  divisions:number
  beats:number
  beatType:number
  meter:string
  fifths:number
  explicitClef?:ClefType
  endClef:ClefType
  items:Node[]
}

export interface BarRangeClipboard {
  fromMeasure:number
  toMeasure:number
  sourceTrack:string
  includeLyrics:boolean
  startClef:ClefType
  endClef:ClefType
  measures:CopiedMeasure[]
}

export function copyBarRange(
  xml:string,
  options:{track:string,from:number,to:number,includeLyrics?:boolean},
):BarRangeClipboard {
  const {track,from,to,includeLyrics=true}=options
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const lane=lanes(score,track).find(l=>l.id===track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const part=score.filter(n=>n.part)[lane.partIndex]!
  const bars=measures(part)
  if (!Number.isInteger(from) || !Number.isInteger(to) || from<1 || to<from || to>bars.length) {
    throw Error('Ungültiger Taktbereich.')
  }
  for (let m=from;m<=to;m++) {
    const row=children([bars[m-1]!],'measure')
    if (row.some(n=>n.backup||n.forward)) {
      throw Error('Takte mit mehreren Stimmen in einem System können nicht kopiert werden.')
    }
  }
  // Keep internal ties/slurs/wedges inside [from..to]; clean crossing edges on the snapshot tree.
  stripRangeBoundaryExpressions(root,lane,from,to)
  const copied:CopiedMeasure[]=[]
  for (let m=from;m<=to;m++) {
    const row=children([bars[m-1]!],'measure')
    const ctx=barContext(lane,m)
    const exp=explicitClefInRow(row,lane.staff)
    const items:Node[]=[]
    for (const node of row) {
      if (node.note && !automaticRest(node)) {
        const clone=structuredClone(node)
        if (clone[':@']) delete (clone[':@'] as Record<string,string>)['@_id']
        items.push(clone)
      } else if (node.direction && !isRehearsalDirection(node)) {
        items.push(structuredClone(node))
      }
    }
    if (!includeLyrics) stripLyricsFromItems(items)
    copied.push({
      sourceMeasure:m,
      divisions:ctx.divisions,
      beats:ctx.beats,
      beatType:ctx.beatType,
      meter:ctx.meter,
      fifths:ctx.fifths,
      explicitClef:exp?.clef,
      endClef:ctx.clef,
      items,
    })
  }
  return {
    fromMeasure:from,
    toMeasure:to,
    sourceTrack:track,
    includeLyrics,
    startClef:copied[0]!.endClef,
    endClef:copied.at(-1)!.endClef,
    measures:copied,
  }
}

export function pasteBarRange(
  xml:string,
  options:{track:string,targetMeasure:number,mode:'overwrite'|'insert_after',clip:BarRangeClipboard},
):string {
  const {track,targetMeasure,mode,clip}=options
  if (!clip.measures.length) throw Error('Kein Taktbereich kopiert.')
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const allLanes=lanes(score,track)
  const lane=allLanes.find(l=>l.id===track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const parts=score.filter(n=>n.part)
  const part=parts[lane.partIndex]!
  const count=clip.measures.length
  const maxBars=Math.max(...parts.map(p=>measures(p).length))
  if (!Number.isInteger(targetMeasure) || targetMeasure<1 || targetMeasure>maxBars) {
    throw Error('Zieltakt nicht gefunden.')
  }

  const startMeasure=mode==='insert_after'?targetMeasure+1:targetMeasure
  const endMeasure=startMeasure+count-1

  // Read clef context before mutating the tree.
  const clefBefore=startMeasure>1?barContext(lane,Math.min(startMeasure-1,measures(part).length)).clef:undefined
  const staffAttr=barContext(lane,Math.min(targetMeasure,measures(part).length)).staffAttr
  let origAfterClef:ClefType|undefined
  let afterHadExplicitClef=false

  if (mode==='insert_after') {
    const partBars=measures(part)
    if (startMeasure<=partBars.length) {
      origAfterClef=barContext(lane,startMeasure).clef
      afterHadExplicitClef=!!explicitClefInRow(children([partBars[startMeasure-1]!],'measure'),lane.staff)
    }
    // Split ties crossing the insertion boundary across all voices.
    for (const l of lanes(score)) splitTiesAtMeasure(root,l,startMeasure)
    // Insert `count` synchronized empty measures across all parts.
    const insertIdx=startMeasure-1
    parts.forEach((pNode,p)=>{
      const body=children([pNode],'part')
      const pBars=measures(pNode)
      const prevEndings=readPartEndingMembership(pBars)
      for (let m=pBars.length;m<insertIdx;m++) {
        body.push({measure:[],':@':{'@_number':String(m+1),'@_id':'chorraum-bar-'+p+'-'+m}})
        prevEndings.push(undefined)
      }
      const refreshed=measures(pNode)
      const created:Node[]=[]
      for (let k=0;k<count;k++) {
        created.push({measure:[],':@':{'@_number':String(insertIdx+k+1),'@_id':'chorraum-bar-'+p+'-'+(insertIdx+k)}})
      }
      if (refreshed[insertIdx]) body.splice(body.indexOf(refreshed[insertIdx]!),0,...created)
      else body.push(...created)
      const insideEnding=insertIdx>0 && insertIdx<prevEndings.length && prevEndings[insertIdx-1]!==undefined && prevEndings[insertIdx-1]===prevEndings[insertIdx]
        ? prevEndings[insertIdx-1]
        : undefined
      prevEndings.splice(insertIdx,0,...new Array<1|2|undefined>(count).fill(insideEnding))
      renumberPart(pNode,p,insertIdx)
      normalizePartEndings(pNode,prevEndings)
    })
  } else {
    // Overwrite mode: validate existing target bars and snapshot post-block clef.
    const partBars=measures(part)
    if (endMeasure<partBars.length) {
      origAfterClef=barContext(lane,endMeasure+1).clef
      afterHadExplicitClef=!!explicitClefInRow(children([partBars[endMeasure]!],'measure'),lane.staff)
    }
    for (let k=0;k<count;k++) {
      const m=startMeasure+k
      if (m>partBars.length) continue
      const row=children([partBars[m-1]!],'measure')
      if (row.some(n=>n.backup||n.forward)) {
        throw Error('Takte mit mehreren Stimmen in einem System können nicht überschrieben werden.')
      }
      const targetCtx=barContext(lane,m)
      const cm=clip.measures[k]!
      if (targetCtx.beats>0 && cm.beats>0 && (targetCtx.beats!==cm.beats || targetCtx.beatType!==cm.beatType)) {
        throw Error('Taktart passt nicht: '+cm.meter+' kann nicht in '+targetCtx.meter+' eingefügt werden.')
      }
    }
    // Clean any ties/slurs/wedges attached to overwritten notes on the active track.
    for (let m=startMeasure;m<=Math.min(endMeasure,partBars.length);m++) {
      for (const event of lane.events.get(m-1)??[]) {
        detachExpression(root,lane,event.note,'delete')
      }
    }
    // Extend all parts cleanly if overwriting beyond the current end of the piece.
    if (endMeasure>maxBars) {
      parts.forEach((pNode,p)=>{
        const body=children([pNode],'part')
        for (let m=measures(pNode).length;m<endMeasure;m++) {
          body.push({measure:[],':@':{'@_number':String(m+1),'@_id':'chorraum-bar-'+p+'-'+m}})
        }
        renumberPart(pNode,p,maxBars)
      })
    }
  }

  // Recompute lane context on the resized tree (measures are now at exact target indices).
  const updatedBars=measures(part)
  const targetCtxRef=lanes(score,track).find(l=>l.id===track)!
  // Compute one common divisions factor for the entire pasted block on this part.
  let targetDiv=barContext(targetCtxRef,startMeasure).divisions
  let common=targetDiv
  for (const cm of clip.measures) {
    common=(common*cm.divisions)/gcd(common,cm.divisions)
  }
  const targetScale=common/targetDiv
  if (targetScale>1) {
    const first=children(updatedBars[0]?[updatedBars[0]]:[],'measure')
    if (!first.some(n=>n.attributes)) first.unshift({attributes:[]})
    const attrs=children(first,'attributes')
    if (!text(attrs,'divisions')) attrs.unshift(field('divisions',1))
    rescalePart([part],targetScale)
    targetDiv=common
  }

  // Check meter compatibility for insert_after against the target context too.
  if (mode==='insert_after') {
    const refCtx=barContext(targetCtxRef,Math.max(1,targetMeasure))
    for (const cm of clip.measures) {
      if (refCtx.beats>0 && cm.beats>0 && (refCtx.beats!==cm.beats || refCtx.beatType!==cm.beatType)) {
        throw Error('Taktart passt nicht: '+cm.meter+' kann nicht in '+refCtx.meter+' eingefügt werden.')
      }
    }
  }

  // Write each copied measure into [startMeasure..endMeasure].
  const targetFifthsBase=barContext(targetCtxRef,Math.min(startMeasure,updatedBars.length)).fifths
  let runningClef:ClefType|undefined=clefBefore
  for (let k=0;k<count;k++) {
    const m=startMeasure+k
    const barNode=updatedBars[m-1]!
    const row=children([barNode],'measure')
    const cm=clip.measures[k]!
    const cloned=structuredClone(cm.items)
    const sourceScale=targetDiv/cm.divisions
    if (sourceScale>1) rescalePart(cloned,sourceScale)
    retargetVoice(cloned,lane.voice,lane.staff)
    const barFifths=mode==='overwrite'?barContext(targetCtxRef,m).fifths:targetFifthsBase
    if (cm.fifths!==barFifths) retargetAccidentals(cloned,barFifths)

    for (let i=row.length-1;i>=0;i--) {
      if (row[i]!.note || (row[i]!.direction && !isRehearsalDirection(row[i]!))) row.splice(i,1)
    }
    const before=row.findIndex(n=>n.barline && attr(n,'location')!=='left')
    row.splice(before<0?row.length:before,0,...cloned)
    if (parts.length===1 && !cloned.length) {
      barNode[':@']={...barNode[':@'] as Record<string,string>,'@_id':'chorraum-bar-0-'+(m-1)}
    }

    // Apply clef rules for this measure.
    if (k===0) {
      if (m===1 || runningClef!==clip.startClef) {
        setRowClef(row,lane.staff,clip.startClef,staffAttr)
      } else {
        setRowClef(row,lane.staff,undefined)
      }
      runningClef=clip.startClef
    } else {
      if (cm.explicitClef && cm.explicitClef!==runningClef) {
        setRowClef(row,lane.staff,cm.explicitClef,staffAttr)
        runningClef=cm.explicitClef
      } else {
        setRowClef(row,lane.staff,undefined)
      }
    }
    beamMeasureAt(root,lane.partIndex,m-1,lane.voice,lane.staff)
  }

  // Ensure the first untouched measure after the block preserves its original effective clef without duplicates.
  const afterIdx=endMeasure
  if (afterIdx<updatedBars.length && origAfterClef) {
    const afterRow=children([updatedBars[afterIdx]!],'measure')
    if (origAfterClef!==clip.endClef) {
      setRowClef(afterRow,lane.staff,origAfterClef,staffAttr)
    } else if (afterHadExplicitClef) {
      setRowClef(afterRow,lane.staff,undefined)
    }
  }

  normalizeScoreEndings(root)
  return completeChoir(build(root))
}

export function clearBarRangeNoteMarks(
  marks:ScoreAnnotation[],
  track:string,
  fromMeasure:number,
  toMeasure:number,
):ScoreAnnotation[] {
  let next=marks
  for (let m=fromMeasure;m<=toMeasure;m++) {
    next=clearBarNoteMarks(next,track,m)
  }
  return next
}

export function copyBar(xml:string,at:{track:string,measure:number}):BarClipboard {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const lane=lanes(score,at.track).find(l=>l.id===at.track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const part=score.filter(n=>n.part)[lane.partIndex]!
  const barNode=measures(part)[at.measure-1]
  if (!barNode) throw Error('Takt nicht gefunden.')
  const row=children([barNode],'measure')
  if (row.some(n=>n.backup||n.forward))
    throw Error('Takte mit mehreren Stimmen in einem System können nicht kopiert werden.')
  stripBoundaryExpressions(root,lane,at.measure)
  const ctx=barContext(lane,at.measure)
  const items:Node[]=[]
  for (const node of row) {
    if (node.note && !automaticRest(node)) {
      const clone=structuredClone(node)
      if (clone[':@']) delete (clone[':@'] as Record<string,string>)['@_id']
      items.push(clone)
    } else if (node.direction) {
      items.push(structuredClone(node))
    }
  }
  return {
    sourceMeasure:at.measure,
    sourceTrack:at.track,
    divisions:ctx.divisions,
    beats:ctx.beats,
    beatType:ctx.beatType,
    meter:ctx.meter,
    fifths:ctx.fifths,
    items,
  }
}

function retargetAccidentals(items:Node[],fifths:number) {
  const active=new Map<string,number>()
  const names=['flat-flat','flat','natural','sharp','double-sharp']
  for (const node of items) {
    if (!node.note) continue
    const note=children([node],'note')
    const pitch=children(note,'pitch')
    const accIdx=note.findIndex(n=>n.accidental)
    if (accIdx>=0) note.splice(accIdx,1)
    if (!pitch.length) continue
    const step=text(pitch,'step')
    const octave=text(pitch,'octave')
    const alter=Number(text(pitch,'alter'))||0
    const key=step+octave
    const expected=active.get(key)??keyAlter(step,fifths)
    if (alter!==expected) {
      const name=names[alter+2]
      if (name) {
        const before=note.findIndex(n=>n['time-modification']||n.stem||n.staff||n.beam||n.notations||n.lyric)
        note.splice(before<0?note.length:before,0,field('accidental',name))
      }
      active.set(key,alter)
    }
  }
}

function retargetVoice(items:Node[],voice:string,staff?:string) {
  for (const node of items) {
    const body=node.note?children([node],'note'):node.direction?children([node],'direction'):undefined
    if (!body) continue
    const vIdx=body.findIndex(n=>n.voice)
    if (vIdx>=0) body.splice(vIdx,1,field('voice',voice))
    else if (node.note) {
      const before=body.findIndex(n=>n.type||n.dot||n.accidental||n['time-modification']||n.stem||n.staff||n.beam||n.notations||n.lyric)
      body.splice(before<0?body.length:before,0,field('voice',voice))
    }
    if (staff) {
      const sIdx=body.findIndex(n=>n.staff)
      if (sIdx>=0) body.splice(sIdx,1,field('staff',staff))
    }
  }
}

export function pasteBar(xml:string,at:{track:string,measure:number},clip:BarClipboard) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const lane=lanes(score,at.track).find(l=>l.id===at.track)
  if (!lane) throw Error('Stimme nicht gefunden.')
  const parts=score.filter(n=>n.part)
  const part=parts[lane.partIndex]!
  const bars=measures(part)
  const barNode=bars[at.measure-1]
  if (!barNode) throw Error('Takt nicht gefunden.')
  const row=children([barNode],'measure')
  if (row.some(n=>n.backup||n.forward))
    throw Error('Takte mit mehreren Stimmen in einem System können nicht überschrieben werden.')
  const target=barContext(lane,at.measure)
  if (target.beats>0 && clip.beats>0 && (target.beats!==clip.beats || target.beatType!==clip.beatType)) {
    throw Error('Taktart passt nicht: '+clip.meter+' kann nicht in '+target.meter+' eingefügt werden.')
  }
  for (const event of lane.events.get(at.measure-1)??[]) {
    detachExpression(root,lane,event.note,'delete')
  }
  const common=(clip.divisions*target.divisions)/gcd(clip.divisions,target.divisions)
  const targetScale=common/target.divisions
  const sourceScale=common/clip.divisions
  if (targetScale>1) {
    const first=children(bars[0]?[bars[0]]:[],'measure')
    if (!first.some(n=>n.attributes)) first.unshift({attributes:[]})
    const attrs=children(first,'attributes')
    if (!text(attrs,'divisions')) attrs.unshift(field('divisions',1))
    rescalePart([part],targetScale)
  }
  const cloned=structuredClone(clip.items)
  if (sourceScale>1) rescalePart(cloned,sourceScale)
  retargetVoice(cloned,lane.voice,lane.staff)
  if (clip.fifths!==target.fifths) retargetAccidentals(cloned,target.fifths)
  for (let i=row.length-1;i>=0;i--) {
    if (row[i]!.note || row[i]!.direction) row.splice(i,1)
  }
  const before=row.findIndex(n=>n.barline && attr(n,'location')!=='left')
  row.splice(before<0?row.length:before,0,...cloned)
  if (parts.length===1 && !cloned.length) {
    barNode[':@']={...barNode[':@'] as Record<string,string>,'@_id':'chorraum-bar-0-'+(at.measure-1)}
  }
  beamMeasureAt(root,lane.partIndex,at.measure-1,lane.voice,lane.staff)
  return completeChoir(build(root))
}

/**
 * Cleans stale note-level marks after pasting a bar on a track:
 * - Removes breath_mark and note_stamp anchored to the overwritten track+measure.
 * - Demotes note-level pencil_note on that track+measure to bar level (merging with any existing bar note).
 */
export function clearBarNoteMarks(marks:ScoreAnnotation[],track:string,measure:number):ScoreAnnotation[] {
  const prefix=track+':'
  const demoted:ScoreAnnotation[]=[]
  const kept:ScoreAnnotation[]=[]
  for (const m of marks) {
    const onTarget=m.measure===measure && !!m.noteId?.startsWith(prefix)
    if (!onTarget) { kept.push(m); continue }
    if (m.type==='pencil_note') demoted.push(m)
  }
  if (!demoted.length) return kept
  const parts=demoted.map(d=>d.label.trim()).filter(Boolean)
  if (!parts.length) return kept
  const existingIdx=kept.findIndex(m=>m.measure===measure && m.type==='pencil_note' && !m.noteId)
  if (existingIdx>=0) {
    const existing=kept[existingIdx]!
    const combined=[existing.label.trim(),...parts].filter((v,i,a)=>v && a.indexOf(v)===i).join(' · ')
    kept[existingIdx]={...existing,label:combined}
  } else {
    const first=demoted[0]!
    const combined=parts.filter((v,i,a)=>a.indexOf(v)===i).join(' · ')
    const {noteId:_dropped,...rest}=first
    kept.push({...rest,label:combined})
  }
  return kept
}

export const clearBarBreathMarks=clearBarNoteMarks

/**
 * Inspects whether any measure in [from..to] (1-based, inclusive) for the given track
 * already contains sounding notes or lyrics (ignoring auto-generated fill rests and empty rests).
 */
export function inspectBarRangeContent(
  xml: string,
  track: string,
  from: number,
  to: number,
): { hasNotesOrLyrics: boolean; occupiedMeasures: number[] } {
  const occupiedMeasures: number[] = []
  try {
    const root = parse(xml)
    const score = children(root, 'score-partwise')
    const lane = lanes(score, track).find(l => l.id === track)
    if (!lane) return { hasNotesOrLyrics: false, occupiedMeasures }
    const parts = score.filter(n => n.part)
    const part = parts[lane.partIndex]
    if (!part) return { hasNotesOrLyrics: false, occupiedMeasures }
    const bars = measures(part)
    const start = Math.max(1, Math.floor(from))
    const end = Math.min(bars.length, Math.floor(to))
    for (let m = start; m <= end; m++) {
      const row = children([bars[m - 1]!], 'measure')
      let occupied = false
      for (const node of row) {
        if (!node.note || automaticRest(node)) continue
        const body = children([node], 'note')
        const v = text(body, 'voice') || '1'
        const s = text(body, 'staff') || '1'
        if (v !== lane.voice || s !== lane.staff) continue
        if (body.some(c => c.pitch || c.lyric)) {
          occupied = true
          break
        }
      }
      if (occupied) occupiedMeasures.push(m)
    }
  } catch {
    return { hasNotesOrLyrics: false, occupiedMeasures: [] }
  }
  return { hasNotesOrLyrics: occupiedMeasures.length > 0, occupiedMeasures }
}
