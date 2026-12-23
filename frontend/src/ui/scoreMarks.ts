import type { OmrQualityReport, ScoreAnnotation } from '../core/types'
import { countGrid, type Bar, type CountMode } from '../core/counting'
import type { Report } from '../core/scoringEngine'

const colors = {green:'good',yellow:'warn',red:'bad',missed:'bad'}

// OSMD omits measure number 1 at the start of system 1; add a matching label so
// every system start carries its measure number in both score view and stand mode.
export function markFirstMeasureNumber(host:HTMLElement, color:string) {
  host.querySelectorAll('.measure-number-1').forEach(node=>node.remove())
  const first=host.querySelector<SVGGElement>('#osmd-m0-0')
  const stave=first?.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
  if (!first || !stave) return
  const label=document.createElementNS('http://www.w3.org/2000/svg','text')
  label.setAttribute('class','measure-number-1')
  label.setAttribute('x',String(stave.x+2))
  label.setAttribute('y',String(stave.y-10))
  label.setAttribute('fill',color)
  label.setAttribute('font-size','13')
  label.setAttribute('font-style','italic')
  label.textContent='1'
  first.append(label)
}

// VexFlow positions the upper bracket from the stems and can draw through
// a fermata or slur. Use SVG units so the same clearance survives PDF scaling.
export function spaceTuplets(host:HTMLElement) {
  for (const group of host.querySelectorAll<SVGGElement>('.vf-tuplet')) {
    const measure=group.closest('.vf-measure')
    const staff=measure?.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
    if (!measure || !staff) continue
    const box=group.getBBox()
    if (box.y>=staff.y) continue
    let top=box.y
    const neighbors=measure.closest('.osmd-staffline')?.querySelectorAll<SVGGraphicsElement>('.vf-modifiers, .osmd-slur')
    for (const mark of neighbors??[]) {
      const b=mark.getBBox()
      if (b.x+b.width<=box.x || b.x>=box.x+box.width || b.y+b.height<=box.y || b.y>=staff.y) continue
      top=Math.min(top,b.y-box.height-3)
    }
    if (top<box.y) group.setAttribute('transform','translate(0 '+(Math.max(1,top)-box.y)+')')
  }
}

// OSMD rebuilds the SVG on rotation. Resolve every position from the new engraving.
export function markScore(host: HTMLElement, bars: Bar[], counts: CountMode, report?: Report, scan?:OmrQualityReport, parts?:Array<string|undefined>) {
  host.querySelectorAll('.count-label, .scan-mark').forEach(node => node.remove())
  const warnings = new Map<number,OmrQualityReport['flaggedMeasures']>()
  for (const item of scan?.flaggedMeasures??[]) {
    const {measure}=item
    const list = warnings.get(measure)??[]
    list.push(item)
    warnings.set(measure,list)
  }
  for (const [measure,reasons] of warnings) {
    host.querySelectorAll<SVGGElement>('[id^="osmd-m'+(measure-1)+'-"]').forEach(group=>{
      const part = parts?.[Number(group.id.split('-').at(-1))]
      const issues = reasons.filter(item=>!part || !item.voiceId || part===item.voiceId)
      if (!issues.length) return
      const bounds = group.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
      if (!bounds) return
      const mark = document.createElementNS('http://www.w3.org/2000/svg','rect')
      mark.classList.add('scan-mark')
      mark.setAttribute('x',String(bounds.x))
      mark.setAttribute('y',String(bounds.y-6))
      mark.setAttribute('width',String(bounds.width))
      mark.setAttribute('height',String(bounds.height+12))
      mark.setAttribute('rx','4')
      mark.setAttribute('fill','var(--feedback-warn)')
      mark.setAttribute('fill-opacity','.30')
      const title = document.createElementNS('http://www.w3.org/2000/svg','title')
      title.textContent = issues.map(item=>'Seite '+item.page+' · Takt '+measure+' · '+item.reason).join(' · ')
      mark.append(title)
      group.prepend(mark)
    })
  }
  const results = new Map(report?.notes.map(note => [note.noteId,note.status]))
  bars.forEach((bar,index) => {
    const group = host.querySelector<SVGGElement>('#osmd-m'+index+'-'+bar.staff)
    if (!group) return
    const symbols = group.querySelectorAll<SVGGElement>('.vf-stavenote')
    const anchors = bar.entries.map(({beat,id},i) => {
      const symbol = symbols[i]
      const head = symbol?.querySelector<SVGGraphicsElement>('.vf-notehead')
      const status = results.get(id)
      if (head) {
        head.style.fill = status ? 'var(--feedback-'+colors[status]+')' : ''
        if (status) head.dataset.assessment = status
        else delete head.dataset.assessment
      }
      const box = (head ?? symbol)?.getBBox()
      return {beat,x:box ? box.x+box.width/2 : 0}
    })
    if (!anchors.length || counts==='off') return
    const top = host.querySelector<SVGGraphicsElement>('#osmd-m'+index+'-0')
    const stave = top?.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
    if (!stave || !top) return
    const end = stave.x + stave.width - 6
    const y = Math.min(stave.y-24,...Array.from(top.querySelectorAll<SVGGraphicsElement>('.vf-note'),n=>n.getBBox().y-8))
    // Interpolate inside held notes and rests, keeping every actual onset at its printed position.
    anchors.push({beat:bar.beats,x:end})
    const grid = countGrid([{start:0,beats:bar.beats}],counts)
    let segment = 0, previous = stave.x
    grid.forEach((pulse,i) => {
      while (anchors[segment+1]!.beat <= pulse.beat) segment++
      const a = anchors[segment]!, b = anchors[segment+1]!
      const exact = a.x+(b.x-a.x)*(pulse.beat-a.beat)/(b.beat-a.beat)
      const spacing = Math.min(13, (stave.width-8)/grid.length)
      const x = Math.min(end-(grid.length-1-i)*spacing,Math.max(previous+spacing,exact))
      previous = x
      const label = document.createElementNS('http://www.w3.org/2000/svg','text')
      label.setAttribute('class','count-label')
      label.setAttribute('x',String(x))
      label.setAttribute('y',String(y))
      label.setAttribute('text-anchor','middle')
      label.setAttribute('font-weight',pulse.accent?'700':'400')
      label.setAttribute('fill',pulse.accent?'var(--accent-primary)':'var(--text-secondary)')
      label.textContent = pulse.label
      top.appendChild(label)
    })
  })
}

// Group IDs are regenerated on every OSMD layout. Use the same positions as
// the engraving, including rests and tied notes, rather than screen offsets.
export function markPencil(host:HTMLElement, marks:ScoreAnnotation[], tracks:string[], editing:boolean) {
  host.querySelectorAll('.pencil-mark,.edit-area').forEach(n=>n.remove())
  const svg='http://www.w3.org/2000/svg'
  host.querySelectorAll<SVGGElement>('[id^="osmd-m"]').forEach(group=>{
    const ids=/^osmd-m(\d+)-(\d+)$/.exec(group.id)
    if (!ids) return
    const measure=Number(ids[1])+1, staff=Number(ids[2])
    const bar=group.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
    if (!bar) return
    if (editing || group.querySelector('.scan-mark')) {
      const area=document.createElementNS(svg,'rect')
      area.classList.add('edit-area')
      area.setAttribute('x',String(bar.x))
      area.setAttribute('y',String(bar.y-12))
      area.setAttribute('width',String(bar.width))
      area.setAttribute('height',String(bar.height+24))
      area.setAttribute('fill','transparent')
      group.prepend(area)
      group.setAttribute('role','button')
      group.setAttribute('tabindex','0')
      group.setAttribute('aria-label','Takt '+measure+(editing?' bearbeiten':' prüfen'))
    } else {
      for (const key of ['role','tabindex','aria-label']) group.removeAttribute(key)
    }
    const notes=group.querySelectorAll<SVGGraphicsElement>('.vf-stavenote')
    const items=marks.filter(m=>m.measure===measure &&
      (m.noteId?m.noteId.startsWith(tracks[staff]+':'):staff===0))
    let used=0
    for (const mark of items) {
      const label=document.createElementNS(svg,'text')
      const box=mark.noteId?notes[Number(mark.noteId.split(':').at(-1))]?.getBBox():undefined
      const x=box?box.x+box.width+2:bar.x+6
      const name=(mark.type==='bookmark'?'◆ ':'')+mark.label
      const max=Math.max(2,Math.floor((bar.width-12)/8))
      label.textContent=name.length>max?name.slice(0,max-1)+'…':name
      label.setAttribute('class','pencil-mark')
      label.setAttribute('x',String(x))
      label.setAttribute('y',String(bar.y-(box?12:30+used++*15)))
      label.setAttribute('fill','var(--accent-primary)')
      label.setAttribute('font-size','14')
      label.setAttribute('font-style','italic')
      group.append(label)
    }
  })
}

export function scoreHit(target:EventTarget,x:number) {
  if (!(target instanceof Element)) return
  const group=target.closest<SVGGElement>('[id^="osmd-m"]')
  const ids=group && /^osmd-m(\d+)-(\d+)$/.exec(group.id)
  if (!group || !ids || !group.querySelector('.edit-area')) return
  const notes=[...group.querySelectorAll('.vf-stavenote')]
  let entry=notes.findIndex(n=>n.contains(target))
  if (entry<0) {
    let best=Infinity
    notes.forEach((note,i)=>{
      const rect=(note.querySelector('.vf-notehead')??note).getBoundingClientRect()
      const distance=Math.abs(x-rect.left-rect.width/2)
      if (distance<best) { best=distance; entry=i }
    })
  }
  return {measure:Number(ids[1])+1,staff:Number(ids[2]),entry:Math.max(entry,0)}
}
