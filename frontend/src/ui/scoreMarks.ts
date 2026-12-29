import type { OmrQualityReport, ScoreAnnotation } from '../core/types'
import { isBarNote, isDirectorAnnotation, isNoteText, parseNoteId } from '../core/annotations'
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
  const svgOwner=first.ownerSVGElement
  // Match OSMD's own rendered measure-number typography (upright serif, same size) so 1 matches 2, 3, 4, 5.
  let refText:SVGTextElement|undefined
  if (svgOwner) {
    for (const el of svgOwner.querySelectorAll<SVGTextElement>('text')) {
      if (el.closest('.vf-stavenote, .vf-stave, .osmd-lyrics, .pencil-mark, .count-label')) continue
      const txt=(el.textContent??'').trim()
      if (!/^\d+$/.test(txt)) continue
      const b=el.getBBox()
      // Avoid duplicating if OSMD already drew measure number 1 above measure 0.
      if (txt==='1' && Math.abs(b.x-stave.x)<28 && b.y<stave.y && b.y>stave.y-40) return
      if (!refText && Number(txt)>=2 && b.height>6 && b.height<22) refText=el
    }
  }
  const label=document.createElementNS('http://www.w3.org/2000/svg','text')
  label.setAttribute('class','measure-number-1')
  label.setAttribute('x',String(stave.x+2))
  label.setAttribute('y',String(stave.y-10))
  label.setAttribute('fill',color)
  label.setAttribute('font-size',refText?.getAttribute('font-size')||'13')
  const refFamily=refText?.getAttribute('font-family')
  if (refFamily) label.setAttribute('font-family',refFamily)
  const refWeight=refText?.getAttribute('font-weight')
  if (refWeight) label.setAttribute('font-weight',refWeight)
  const refStyle=refText?.getAttribute('font-style')
  if (refStyle && refStyle!=='normal') label.setAttribute('font-style',refStyle)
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
  interface PendingCountBar {
    top: SVGGraphicsElement
    stave: DOMRect
    anchors: Array<{ beat: number; x: number }>
    grid: ReturnType<typeof countGrid>
    sysKey: string
  }
  const pendingCounts: PendingCountBar[] = []
  const systemCountY = new Map<string, number>()
  const svgKeyMap = new Map<SVGSVGElement, number>()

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
    // Skip collapsed multi-measure rests so the large rest counter (e.g. "6") stays completely unobstructed.
    const isMultiMeasureRest =
      !!group.querySelector('.vf-multimeasurerest, .vf-multirest') ||
      (symbols.length === 0 && index + 1 < bars.length && !host.querySelector('#osmd-m'+(index+1)+'-0'))
    if (isMultiMeasureRest) return
    const top = host.querySelector<SVGGraphicsElement>('#osmd-m'+index+'-0')
    const stave = top?.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
    if (!stave || !top) return
    const end = stave.x + stave.width - 6
    let y = Math.min(stave.y-24,...Array.from(top.querySelectorAll<SVGGraphicsElement>('.vf-note'),n=>n.getBBox().y-8))
    // Keep count labels above Volta brackets, tuplets, and measure numbers in this bar.
    top.querySelectorAll<SVGGraphicsElement>('.vf-volta, .vf-tuplet, .measure-number-1').forEach(el => {
      const b = el.getBBox()
      if (b.height > 0 && b.y < stave.y) y = Math.min(y, b.y - 7)
    })
    const svgOwner = top.ownerSVGElement
    if (svgOwner) {
      svgOwner.querySelectorAll<SVGGraphicsElement>('.vf-volta, text').forEach(el => {
        if (el.closest('.vf-stavenote, .vf-stave, .osmd-lyrics, .pencil-mark, .count-label')) return
        if (el.classList.contains('count-label') || el.classList.contains('pencil-mark')) return
        const b = el.getBBox()
        if (b.width <= 0 || b.height <= 0 || b.height > 44) return
        if (b.x + b.width >= stave.x - 4 && b.x <= stave.x + stave.width + 4 && b.y + b.height <= stave.y + 2 && b.y >= stave.y - 54) {
          y = Math.min(y, b.y - 6)
        }
      })
    }
    // Interpolate inside held notes and rests, keeping every actual onset at its printed position.
    anchors.push({beat:bar.beats,x:end})
    const grid = countGrid([{start:0,beats:bar.beats,time:bar.time}],counts)
    let pageId = 0
    if (svgOwner) {
      const existing = svgKeyMap.get(svgOwner)
      if (existing !== undefined) pageId = existing
      else {
        pageId = svgKeyMap.size + 1
        svgKeyMap.set(svgOwner, pageId)
      }
    }
    const sysKey = pageId + ':' + Math.round(stave.y / 16)
    systemCountY.set(sysKey, Math.min(systemCountY.get(sysKey) ?? Infinity, y))
    pendingCounts.push({ top, stave, anchors, grid, sysKey })
  })

  // Render every system's count labels on one shared calm horizontal baseline.
  for (const { top, stave, anchors, grid, sysKey } of pendingCounts) {
    const end = stave.x + stave.width - 6
    const y = systemCountY.get(sysKey) ?? (stave.y - 24)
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
      label.setAttribute('font-size','12')
      label.setAttribute('font-weight',pulse.accent?'700':'400')
      label.setAttribute('fill',pulse.accent?'var(--accent-primary)':'var(--text-secondary)')
      label.textContent = pulse.label
      top.appendChild(label)
    })
  }
}

export interface PencilRenderOptions {
  ink?: string
  selected?: { measure: number; staff: number; entry: number }
}

// Group IDs are regenerated on every OSMD layout. Use the same positions as
// the engraving, including rests and tied notes, rather than screen offsets.
export function markPencil(
  host: HTMLElement,
  marks: ScoreAnnotation[],
  tracks: string[],
  editing: boolean,
  options?: PencilRenderOptions,
) {
  host.querySelectorAll('.pencil-mark,.edit-area,.pencil-focus').forEach(n => n.remove())
  const svg = 'http://www.w3.org/2000/svg'
  const ink = options?.ink ?? 'var(--accent-primary)'
  const directorInk = options?.ink ?? 'var(--director-ink, #8c3b2b)'
  const markFill = (mark: ScoreAnnotation) => isDirectorAnnotation(mark) ? directorInk : ink
  const applyLayerAttr = (el: SVGElement, mark: ScoreAnnotation) => {
    if (isDirectorAnnotation(mark)) el.setAttribute('data-mark-layer', 'director')
  }
  const systemIds = new Map<Element, number>()
  const systemBounds = new Map<number, { left: number; right: number }>()
  const svgObstacles = new Map<SVGSVGElement, DOMRect[]>()
  const placedText = new Map<string, Array<{ left: number; right: number; y: number }>>()

  function obstaclesFor(svgEl: SVGSVGElement | null): DOMRect[] {
    if (!svgEl) return []
    let list = svgObstacles.get(svgEl)
    if (!list) {
      list = []
      // Collect boxed rehearsal marks (e.g. "1. Strophe"), count labels, or overhead labels.
      svgEl.querySelectorAll<SVGGraphicsElement>('rect, text').forEach(el => {
        if (el.closest('.vf-stavenote, .vf-stave, .osmd-lyrics, .pencil-mark, .edit-area, .pencil-focus, .scan-mark')) return
        if (el.classList.contains('pencil-mark') || el.classList.contains('edit-area') || el.classList.contains('pencil-focus') || el.classList.contains('measure-number-1')) return
        const b = el.getBBox()
        const isCount = el.classList.contains('count-label')
        if ((isCount && b.width > 2 && b.height > 4) || (b.width > 14 && b.height > 8 && b.width < 260 && b.height < 48)) {
          list!.push(b)
        }
      })
      svgObstacles.set(svgEl, list)
    }
    return list
  }

  function systemInfo(group: SVGGElement, bar: DOMRect) {
    const line = group.closest('.osmd-staffline') ?? group.ownerSVGElement ?? group
    let id = systemIds.get(line)
    if (id === undefined) {
      id = systemIds.size
      systemIds.set(line, id)
      let left = Infinity
      let right = -Infinity
      line.querySelectorAll<SVGGraphicsElement>('.vf-stave').forEach(stave => {
        const b = stave.getBBox()
        if (b.width > 0) {
          left = Math.min(left, b.x)
          right = Math.max(right, b.x + b.width)
        }
      })
      const svgWidth = group.ownerSVGElement?.viewBox?.baseVal?.width ?? 0
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        left = bar.x
        right = bar.x + bar.width
      }
      if (svgWidth > 20) {
        left = Math.max(2, left)
        right = Math.min(svgWidth - 2, right)
      }
      systemBounds.set(id, { left, right })
    }
    return { id, bounds: systemBounds.get(id)! }
  }

  host.querySelectorAll<SVGGElement>('[id^="osmd-m"]').forEach(group => {
    const ids = /^osmd-m(\d+)-(\d+)$/.exec(group.id)
    if (!ids) return
    const measure = Number(ids[1]) + 1, staff = Number(ids[2])
    const bar = group.querySelector<SVGGraphicsElement>('.vf-stave')?.getBBox()
    if (!bar) return
    const notes = group.querySelectorAll<SVGGraphicsElement>('.vf-stavenote')
    let area: SVGRectElement | undefined
    if (editing || group.querySelector('.scan-mark')) {
      let areaTop = bar.y - 28
      let areaBottom = bar.y + bar.height + 16
      notes.forEach(n => {
        const nb = n.getBBox()
        if (nb.height > 0) {
          areaTop = Math.min(areaTop, nb.y - 10)
          areaBottom = Math.max(areaBottom, nb.y + nb.height + 10)
        }
      })
      area = document.createElementNS(svg, 'rect')
      area.classList.add('edit-area')
      area.setAttribute('x', String(bar.x))
      area.setAttribute('y', String(areaTop))
      area.setAttribute('width', String(bar.width))
      area.setAttribute('height', String(areaBottom - areaTop))
      area.setAttribute('fill', 'transparent')
      group.prepend(area)
      group.setAttribute('role', 'button')
      group.setAttribute('tabindex', '0')
      group.setAttribute('aria-label', 'Takt ' + measure + (editing ? ' bearbeiten' : ' prüfen'))
    } else {
      for (const key of ['role', 'tabindex', 'aria-label']) group.removeAttribute(key)
    }

    const sel = options?.selected
    if (editing && sel && sel.measure === measure && sel.staff === staff) {
      const targetNote = notes[sel.entry]
      const focusBox = (targetNote?.querySelector<SVGGraphicsElement>('.vf-notehead') ?? targetNote)?.getBBox()
      if (focusBox && focusBox.width > 0) {
        const ring = document.createElementNS(svg, 'rect')
        ring.classList.add('pencil-focus')
        ring.setAttribute('x', String(focusBox.x - 5))
        ring.setAttribute('y', String(focusBox.y - 4))
        ring.setAttribute('width', String(focusBox.width + 10))
        ring.setAttribute('height', String(focusBox.height + 8))
        ring.setAttribute('rx', '5')
        ring.setAttribute('fill', ink)
        ring.setAttribute('fill-opacity', '0.15')
        ring.setAttribute('stroke', ink)
        ring.setAttribute('stroke-width', '1.5')
        ring.setAttribute('pointer-events', 'none')
        if (area) area.after(ring)
        else group.prepend(ring)
      }
    }

    const trackId = tracks[staff]
    const { id: sysId, bounds: sys } = systemInfo(group, bar)
    const hasBounds = sys.right - sys.left >= 24
    const overhead = staff === 0 ? obstaclesFor(group.ownerSVGElement).filter(
      b => b.x + b.width >= bar.x - 4 && b.x <= bar.x + bar.width + 4 && b.y + b.height <= bar.y + 4 && b.y >= bar.y - 60,
    ) : []
    const laneKey = sysId + ':' + staff
    let placed = placedText.get(laneKey)
    if (!placed) {
      placed = []
      placedText.set(laneKey, placed)
    }

    // Group note-level marks on this (measure, staff) by entry index (preserving both personal & director layers).
    const byEntry = new Map<number, { stamps: ScoreAnnotation[]; breaths: ScoreAnnotation[]; noteTexts: ScoreAnnotation[] }>()
    for (const m of marks) {
      if (m.measure !== measure || !m.noteId) continue
      const parsed = parseNoteId(m.noteId)
      if (!parsed || parsed.trackId !== trackId) continue
      const bucket = byEntry.get(parsed.entryIndex) ?? { stamps: [], breaths: [], noteTexts: [] }
      if (m.type === 'note_stamp') bucket.stamps.push(m)
      else if (m.type === 'breath_mark') bucket.breaths.push(m)
      else if (isNoteText(m)) bucket.noteTexts.push(m)
      byEntry.set(parsed.entryIndex, bucket)
    }

    let minNoteY = bar.y - 14
    const sortedEntries = [...byEntry.keys()].sort((a, b) => a - b)
    for (const entryIndex of sortedEntries) {
      const bucket = byEntry.get(entryIndex)!
      const noteEl = notes[entryIndex]
      if (!noteEl) continue
      const noteBox = noteEl.getBBox()
      const headBox = noteEl.querySelector<SVGGraphicsElement>('.vf-notehead')?.getBBox() ?? noteBox
      const cx = headBox.x + headBox.width / 2
      let noteTop = Math.min(bar.y, noteBox.y)
      for (const box of overhead) {
        if (cx + 12 >= box.x && cx - 12 <= box.x + box.width) {
          noteTop = Math.min(noteTop, box.y - 3)
        }
      }

      // Layer 1a: breath marks (V) positioned right-above the notehead.
      bucket.breaths.forEach((breath, idx) => {
        const label = document.createElementNS(svg, 'text')
        const bx = hasBounds ? Math.min(sys.right - 10, headBox.x + headBox.width + 4 + idx * 10) : headBox.x + headBox.width + 4 + idx * 10
        const by = Math.max(13, Math.min(bar.y - 10, noteTop - 6))
        label.textContent = breath.label || 'V'
        label.setAttribute('class', 'pencil-mark pencil-breath')
        label.setAttribute('data-mark-type', 'breath_mark')
        applyLayerAttr(label, breath)
        label.setAttribute('x', String(bx))
        label.setAttribute('y', String(by))
        label.setAttribute('fill', markFill(breath))
        label.setAttribute('font-size', '13')
        label.setAttribute('font-weight', '700')
        label.setAttribute('font-style', 'italic')
        group.append(label)
        placed.push({ left: bx - 1, right: bx + 10, y: by })
        minNoteY = Math.min(minNoteY, by - 12)
      })

      // Layer 1b: note stamps centered above the notehead (stacked cleanly if personal + director coexist).
      let stampY: number | undefined
      bucket.stamps.forEach((stamp, idx) => {
        const label = document.createElementNS(svg, 'text')
        const sx = hasBounds ? Math.max(sys.left + 8, Math.min(sys.right - 8, cx)) : cx
        const sy = Math.max(14, Math.min(bar.y - 11, noteTop - 7) - idx * 15)
        stampY = stampY === undefined ? sy : Math.min(stampY, sy)
        label.textContent = stamp.label
        label.setAttribute('class', 'pencil-mark pencil-stamp')
        label.setAttribute('data-mark-type', 'note_stamp')
        applyLayerAttr(label, stamp)
        label.setAttribute('text-anchor', 'middle')
        label.setAttribute('x', String(sx))
        label.setAttribute('y', String(sy))
        label.setAttribute('fill', markFill(stamp))
        label.setAttribute('font-size', '14')
        label.setAttribute('font-weight', '700')
        group.append(label)
        const stampHalfW = Math.max(7, stamp.label.length * 4.5)
        placed.push({ left: sx - stampHalfW, right: sx + stampHalfW, y: sy })
        minNoteY = Math.min(minNoteY, sy - 13)
      })

      // Layer 2: short note texts centered above stamp/note, horizontally clamped and collision-staggered.
      for (const noteText of bucket.noteTexts) {
        const label = document.createElementNS(svg, 'text')
        label.textContent = noteText.label
        label.setAttribute('class', 'pencil-mark pencil-note-text')
        label.setAttribute('data-mark-type', 'note_text')
        applyLayerAttr(label, noteText)
        label.setAttribute('text-anchor', 'middle')
        label.setAttribute('fill', markFill(noteText))
        label.setAttribute('font-size', '12')
        label.setAttribute('font-style', 'italic')
        label.setAttribute('font-weight', '500')
        group.append(label)
        let measured = 0
        try {
          if (typeof label.getComputedTextLength === 'function') measured = label.getComputedTextLength()
        } catch { measured = 0 }
        const halfW = Math.max(measured, noteText.label.length * 6.8) / 2
        let tx = cx
        if (hasBounds) {
          const minCenter = sys.left + halfW + 2
          const maxCenter = sys.right - halfW - 2
          tx = minCenter <= maxCenter ? Math.max(minCenter, Math.min(maxCenter, cx)) : (sys.left + sys.right) / 2
        }
        let ty = stampY !== undefined ? stampY - 14 : Math.min(bar.y - 12, noteTop - 8)
        for (let step = 0; step < 4; step++) {
          const overlaps = placed.some(p =>
            tx - halfW < p.right + 4 && tx + halfW > p.left - 4 && Math.abs(ty - p.y) < 13,
          )
          if (!overlaps) break
          ty -= 14
        }
        ty = Math.max(13, ty)
        placed.push({ left: tx - halfW, right: tx + halfW, y: ty })
        label.setAttribute('x', String(tx))
        label.setAttribute('y', String(ty))
        minNoteY = Math.min(minNoteY, ty - 12)
      }
    }

    // Layer 3: bar-level notes (!noteId) and bookmarks on the top staff.
    if (staff === 0) {
      const barItems = marks.filter(m => m.measure === measure && (m.type === 'bookmark' || isBarNote(m)))
      let used = 0
      const baseY = Math.min(bar.y - 30, minNoteY - 13)
      for (const mark of barItems) {
        const label = document.createElementNS(svg, 'text')
        const name = (mark.type === 'bookmark' ? '◆ ' : '') + mark.label
        const max = Math.max(2, Math.floor((bar.width - 12) / 8))
        label.textContent = name.length > max ? name.slice(0, max - 1) + '…' : name
        label.setAttribute('class', 'pencil-mark pencil-bar')
        label.setAttribute('data-mark-type', mark.type)
        applyLayerAttr(label, mark)
        label.setAttribute('x', String(bar.x + 6))
        label.setAttribute('y', String(Math.max(13, baseY - used++ * 15)))
        label.setAttribute('fill', markFill(mark))
        label.setAttribute('font-size', '13.5')
        label.setAttribute('font-style', 'italic')
        group.append(label)
      }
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
