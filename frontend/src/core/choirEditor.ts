import {automaticRest,musicTree,type XmlElement as Node} from './musicXmlParser'
import {detachExpression} from './expression'
import type {OmrQualityReport} from './types'

const {parse,children,attr,text,field,build,lanes}=musicTree
export const choirNames=['Sopran','Alt','Tenor','Bass'] as const
export type ChoirName=typeof choirNames[number]
const measures=(part:Node)=>children([part],'part').filter(n=>n.measure)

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
  if (parts.length<2) return xml
  const created=xml.includes('<software>Chorraum</software>')
  let changed=false
  for (const [p,part] of parts.entries()) {
    let divisions=1,span=4,voice='1'
    for (const [m,bar] of measures(part).entries()) {
      const row=children([bar],'measure')
      for (const node of row) if (node.attributes) {
        const attrs=children([node],'attributes')
        divisions=Number(text(attrs,'divisions'))||divisions
        const time=children(attrs,'time')
        if (time.length) span=Number(text(time,'beats'))*4/Number(text(time,'beat-type'))
      }
      const automatic=row.findIndex(automaticRest)
      for (const n of row) if (n.note && !automaticRest(n)) voice=text(children([n],'note'),'voice')||'1'
      if (!created && automatic<0 && !attr(bar,'id')?.startsWith('chorraum-bar-') && row.some(n=>n.note)) continue
      if (row.some(n=>n.backup||n.forward||children([n],'note').some(e=>e.chord))) continue
      if (automatic>=0) {row.splice(automatic,1);changed=true}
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

export function removeChoirBar(xml:string,measure:number) {
  const root=parse(xml)
  const score=children(root,'score-partwise')
  const parts=score.filter(n=>n.part)
  const index=measure-1
  if (parts.length<2 || parts.some(p=>measures(p).length<2 || !measures(p)[index]))
    throw Error('Mindestens ein gemeinsamer Takt muss bleiben.')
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
    measures(part).forEach((bar,i)=>{
      if (i<index) return
      const generated=attr(bar,'id')?.startsWith('chorraum-bar-')
      bar[':@']={...bar[':@'] as Record<string,string>,'@_number':String(i+1),
        ...(generated?{'@_id':'chorraum-bar-'+p+'-'+i}:{})}
    })
  })
  return completeChoir(build(root))
}

export function resizeReport(report:OmrQualityReport|undefined,removed?:number) {
  if (!report) return
  const pages=report.pages.map(page=>({...page}))
  if (removed===undefined) {
    pages.at(-1)!.to++
    return {...report,pages}
  }
  for (const page of pages) {
    if (page.from>removed) page.from--
    if (page.to>=removed) page.to--
  }
  const kept=pages.filter(p=>p.from<=p.to).map((p,i)=>({...p,page:i+1}))
  const flaggedMeasures=report.flaggedMeasures.filter(f=>f.measure!==removed).map(f=>{
    const measure=f.measure>removed?f.measure-1:f.measure
    const page=kept.find(p=>p.from<=measure&&p.to>=measure)!
    return {...f,measure,page:page.page,pageMeasure:measure-page.from+1}
  })
  return {...report,pages:kept,flaggedMeasures}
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
