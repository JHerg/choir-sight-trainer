import {automaticRest,musicTree,type XmlElement as Node} from './musicXmlParser'
import {detachExpression,splitTiesAtMeasure} from './expression'
import type {OmrQualityReport,ScoreAnnotation} from './types'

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

export function createChoirSheet(title:string,fifths:number,meter:string,voices:readonly ChoirName[]=choirNames) {
  const names=choirNames.filter(n=>voices.includes(n))
  if (names.length<2) throw Error('Bitte mindestens zwei Stimmen auswählen.')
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
    score.push({part:[{measure:[{attributes}],':@':{'@_number':'1'}}],':@':ids[i]})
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
    for (let m=bars.length;m<index;m++) {
      body.push({measure:[],':@':{'@_number':String(m+1),'@_id':'chorraum-bar-'+p+'-'+m}})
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
    renumberPart(part,p,index)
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
    const removed=bars[index]!,next=bars[index+1]
    if (next) {
      // Preserve inherited key, clef, meter and divisions across a cut.
      const following=children([next],'measure')
      const carry=children([removed],'measure').filter(n=>n.attributes)
      following.unshift(...carry)
    }
    body.splice(body.indexOf(removed),1)
    renumberPart(part,p,index)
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
