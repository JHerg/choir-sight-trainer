import { countGrid, type Bar, type CountMode } from '../core/counting'
import type { Report } from '../core/scoringEngine'

const colors = {green:'good',yellow:'warn',red:'bad',missed:'bad'}

// OSMD rebuilds the SVG on rotation. Resolve every position from the new engraving.
export function markScore(host: HTMLElement, bars: Bar[], counts: CountMode, report?: Report) {
  host.querySelectorAll('.count-label').forEach(node => node.remove())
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
