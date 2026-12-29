import type { Bar, CountMode } from '../core/counting'
import type { ScoreAnnotation } from '../core/types'
import { markFirstMeasureNumber, markPencil, markScore, spaceTuplets } from './scoreMarks'

export type ScorePage={svg:SVGSVGElement, first:number}
interface Format {
  width:number
  height:number
  zoom:number
  ink:string
  ensemble:boolean
  compact?:boolean
  largeLyrics?:boolean
  allMeasureNumbers?:boolean
  counts?:{mode:CountMode,bars:Bar[]}
  annotations?:{marks:ScoreAnnotation[],tracks:string[],ink?:string}
}

export function parseScoreDocument(xml:string, compact:boolean) {
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if (compact) {
    for (const part of doc.querySelectorAll('part-list > score-part')) {
      const short=part.querySelector('part-abbreviation')?.textContent?.trim()
      const name=part.querySelector('part-name')
      if (short && name) name.textContent=short
    }
  }
  return doc
}

// Let OSMD break between complete systems. Labels and lyrics can be
// siblings of the stave groups, so keep each SVG page intact.
export async function layoutPages(host:HTMLElement,xml:string,format:Format,signal:AbortSignal):Promise<ScorePage[]> {
  const {width,height,zoom,ink,ensemble,compact=false,largeLyrics=false,allMeasureNumbers=false,counts,annotations}=format
  const hasCounts=!!counts && counts.mode!=='off' && counts.bars.length>0
  const {OpenSheetMusicDisplay}=await import('opensheetmusicdisplay')
  if (signal.aborted) return []
  const work=document.createElement('div')
  work.style.visibility='hidden'
  host.append(work)
  const view=new OpenSheetMusicDisplay(work,{
    backend:'svg',autoResize:false,disableCursor:true,drawTitle:false,drawCredits:false,
    drawSubtitle:false,drawComposer:false,drawLyricist:false,drawPartNames:ensemble,
    drawPartAbbreviations:ensemble,drawMeasureNumbers:true,
    drawMeasureNumbersOnlyAtSystemStart:!allMeasureNumbers,
    measureNumberInterval:allMeasureNumbers?1:2,
    autoBeam:true,autoBeamOptions:{beam_rests:false,maintain_stem_directions:false},
    stretchLastSystemLine:true,newSystemFromXML:false,newPageFromXML:false,newSystemFromNewPageInXML:false,
    coloringEnabled:false,defaultColorMusic:ink,defaultColorLabel:ink,
  })
  try {
    view.setCustomPageFormat(width,height)
    const rules=view.EngravingRules
    rules.PageLeftMargin=rules.PageRightMargin=compact?1:2
    rules.PageTopMargin=3
    rules.PageBottomMargin=2
    if (xml.includes('<tuplet')) rules.PageTopMargin=4
    if (xml.includes('<rehearsal')) {
      rules.PageTopMargin=Math.max(rules.PageTopMargin,5.5)
      rules.MinimumDistanceBetweenSystems=Math.max(rules.MinimumDistanceBetweenSystems??7,8.5)
    }
    if (hasCounts) {
      rules.PageTopMargin=Math.max(rules.PageTopMargin,8.5)
      rules.MinimumDistanceBetweenSystems=Math.max(rules.MinimumDistanceBetweenSystems??7,11.5)
      rules.MinSkyBottomDistBetweenSystems=Math.max(rules.MinSkyBottomDistBetweenSystems,5.5)
    } else if (allMeasureNumbers) {
      rules.PageTopMargin=Math.max(rules.PageTopMargin,4.5)
    }
    if (annotations?.marks.length) {
      rules.PageTopMargin=Math.max(rules.PageTopMargin,hasCounts?11:9.5)
      rules.MinimumDistanceBetweenSystems=Math.max(rules.MinimumDistanceBetweenSystems??7,hasCounts?13.5:12)
      rules.StaffDistance=Math.max(rules.StaffDistance,9.5)
      rules.BetweenStaffDistance=Math.max(rules.BetweenStaffDistance,9.5)
      rules.MinSkyBottomDistBetweenStaves=Math.max(rules.MinSkyBottomDistBetweenStaves,4.5)
      rules.MinSkyBottomDistBetweenSystems=Math.max(rules.MinSkyBottomDistBetweenSystems,hasCounts?6.5:5.5)
    }
    rules.RenderLyrics=true
    rules.DefaultColorLyrics=ink
    rules.LyricsHeight=largeLyrics?2.1:1.65
    rules.VerticalBetweenLyricsDistance=largeLyrics?.85:.6
    if (largeLyrics) {
      rules.MinimumDistanceBetweenSystems=Math.max(rules.MinimumDistanceBetweenSystems??7,hasCounts?12.5:10.5)
      rules.MinSkyBottomDistBetweenSystems=Math.max(rules.MinSkyBottomDistBetweenSystems,hasCounts?6:4.5)
    }
    rules.LyricsUseXPaddingForLongLyrics=true
    rules.LyricsXPaddingForLastNoteInMeasure=true
    await view.load(parseScoreDocument(xml,compact))
    if (signal.aborted) return []
    view.Zoom=zoom
    view.render()
    spaceTuplets(work)
    markFirstMeasureNumber(work,ink)
    if (hasCounts) markScore(work,counts.bars,counts.mode)
    if (annotations?.marks.length) markPencil(work,annotations.marks,annotations.tracks,false,{ink:annotations.ink})
    const pages:ScorePage[]=[]
    for (const svg of work.querySelectorAll<SVGSVGElement>('svg[id^="osmdSvgPage"]')) {
      if (!svg.querySelector('.osmd-staffline')) continue
      const id=svg.querySelector('[id^="osmd-m"]')?.id
      const first=Number(id?.match(/^osmd-m(\d+)-/)?.[1]??0)+1
      const box=svg.getBBox()
      // Preserve the full stave width, including any protruding text or ledger
      // lines. Remove unused bottom space so notes may follow the last system.
      const left=Math.min(0,box.x-6), top=Math.min(0,box.y-6)
      const w=Math.max(svg.viewBox.baseVal.width,box.x+box.width+6)-left
      const h=box.y+box.height+6-top
      const copy=svg.cloneNode(true) as SVGSVGElement
      copy.setAttribute('viewBox',[left,top,w,h].join(' '))
      copy.setAttribute('width',String(w))
      copy.setAttribute('height',String(h))
      copy.removeAttribute('id')
      copy.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'))
      pages.push({svg:copy,first})
    }
    if (!pages.length) throw Error('Keine Notensysteme')
    return pages
  } finally {
    view.destroy()
    work.remove()
  }
}
