import type { Ensemble } from '../core/musicXmlParser'

const major=['Ces','Ges','Des','As','Es','B','F','C','G','D','A','E','H','Fis','Cis']
const minor=['as','es','b','f','c','g','d','a','e','h','fis','cis','gis','dis','ais']

export function printHeading(score:Ensemble,all:boolean) {
  const parts=all?score.tracks:score.tracks.filter(t=>t.id===score.active)
  const voices=parts.map(t=>t.role).join(',')==='soprano,alto,tenor,bass'
    ?'SATB':parts.map(t=>t.label).filter(label=>label!=='Stimme').join(' · ')
  // Use the selected, transposed score rather than the original key.
  const xml=new DOMParser().parseFromString(score.xml,'application/xml')
  const attrs=xml.querySelector('part > measure > attributes')
  const key=attrs?.querySelector('key > fifths')?.textContent
  const mode=attrs?.querySelector('key > mode')?.textContent
  const index=Number(key)+7
  const tonic=mode==='minor'?minor[index]:major[index]
  const keyName=key && tonic && (!mode||mode==='major'||mode==='minor')?tonic+(mode==='minor'?'-Moll':'-Dur'):''
  const beats=attrs?.querySelector('time > beats')?.textContent
  const unit=attrs?.querySelector('time > beat-type')?.textContent
  return [voices,keyName,beats && unit?beats+'/'+unit:''].filter(Boolean).join(' · ')
}

// The reader uses an endless SVG and a zoom-dependent width. Let OSMD paginate
// a separate copy at A4 width, keeping all staves of each system together.
export async function renderPrintPages(host:HTMLElement,xml:string,ensemble:boolean,signal:AbortSignal) {
  const {OpenSheetMusicDisplay}=await import('opensheetmusicdisplay')
  if (signal.aborted) return
  const work=document.createElement('div')
  host.append(work)
  const view=new OpenSheetMusicDisplay(work,{
    backend:'svg',autoResize:false,disableCursor:true,drawTitle:false,drawCredits:false,
    drawSubtitle:false,drawComposer:false,drawLyricist:false,drawPartNames:ensemble,
    drawPartAbbreviations:false,drawMeasureNumbers:true,drawMeasureNumbersOnlyAtSystemStart:true,
    stretchLastSystemLine:true,newSystemFromXML:false,newPageFromXML:false,newSystemFromNewPageInXML:false,
    coloringEnabled:false,defaultColorMusic:'#000000',defaultColorLabel:'#000000',
  })
  try {
    // 210 × 297 mm with 12 mm margins. Reserve room for the first page heading.
    const width=186
    const heading=host.previousElementSibling!.getBoundingClientRect().height*width/host.clientWidth
    const height=Math.min(250,270-Math.ceil(heading))
    if (height<60) throw Error('Überschrift zu lang')
    view.setCustomPageFormat(width,height)
    const rules=view.EngravingRules
    rules.PageLeftMargin=rules.PageRightMargin=2
    rules.PageTopMargin=rules.PageBottomMargin=2
    rules.RenderLyrics=true
    rules.DefaultColorLyrics='#000000'
    rules.LyricsHeight=1.65
    rules.VerticalBetweenLyricsDistance=.6
    rules.LyricsUseXPaddingForLongLyrics=true
    rules.LyricsXPaddingForLastNoteInMeasure=true
    await view.load(new DOMParser().parseFromString(xml,'application/xml'))
    if (signal.aborted) return
    view.Zoom=.75
    view.render()
    const pages=document.createDocumentFragment()
    for (const svg of work.querySelectorAll<SVGSVGElement>('svg[id^="osmdSvgPage"]')) {
      if (!svg.querySelector('.osmd-staffline')) continue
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
      const page=document.createElement('div')
      page.className='print-page'
      page.style.maxWidth=Math.min(width,height*w/h)+'mm'
      page.append(copy)
      pages.append(page)
    }
    if (!pages.childElementCount) throw Error('Keine Notensysteme')
    host.append(pages)
  } finally {
    view.destroy()
    work.remove()
  }
}

// Safari may return from print() immediately. Only clean up on a return
// signal, never on a short timer while the native sheet could still be open.
export function printAndRestore(done:()=>void) {
  const viewport=document.querySelector<HTMLElement>('.score-scroll')
  const top=viewport?.scrollTop??0, left=viewport?.scrollLeft??0
  const media=window.matchMedia('print')
  const session=new AbortController()
  const options={signal:session.signal}
  function restore() {
    if (viewport?.isConnected) {
      viewport.scrollTop=top
      viewport.scrollLeft=left
    }
  }
  function finish() {
    if (session.signal.aborted) return
    session.abort()
    restore()
    done()
    requestAnimationFrame(restore)
  }
  function returned() {
    if (!media.matches && !document.hidden) finish()
  }
  window.addEventListener('afterprint',returned,options)
  media.addEventListener('change',returned,options)
  window.addEventListener('focus',returned,options)
  document.addEventListener('visibilitychange',returned,options)
  window.addEventListener('pointerdown',returned,options)
  window.addEventListener('keydown',returned,options)
  try {window.print()}
  catch (error) {session.abort();restore();throw error}
  return ()=>session.abort()
}
