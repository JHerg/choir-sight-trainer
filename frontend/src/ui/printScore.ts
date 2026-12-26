import type { Ensemble } from '../core/musicXmlParser'
import type { ScoreAnnotation } from '../core/types'
import type { PrintOrientation, PrintSize } from '../storage/preferences'
import { layoutPages } from './scorePages'

const major=['Ces','Ges','Des','As','Es','B','F','C','G','D','A','E','H','Fis','Cis']
const minor=['as','es','b','f','c','g','d','a','e','h','fis','cis','gis','dis','ais']

export const PRINT_SIZES: ReadonlyArray<{ id: PrintSize, label: string, percent: number, zoom: number }> = [
  { id: 'compact', label: 'Kompakt', percent: 85, zoom: 0.75 * 0.85 },
  { id: 'normal', label: 'Normal', percent: 100, zoom: 0.75 },
  { id: 'large', label: 'Groß', percent: 115, zoom: 0.75 * 1.15 },
  { id: 'xlarge', label: 'Sehr groß', percent: 130, zoom: 0.75 * 1.3 },
]

export function printSizeInfo(size: PrintSize) {
  return PRINT_SIZES.find(item => item.id === size) ?? PRINT_SIZES[1]!
}

const PRINT_PAGE_STYLE_ID = 'chorraum-print-page'

export function clearPrintPageRule() {
  if (typeof document === 'undefined') return
  document.getElementById(PRINT_PAGE_STYLE_ID)?.remove()
}

export function applyPrintPageRule(orientation: PrintOrientation) {
  if (typeof document === 'undefined') return
  clearPrintPageRule()
  if (orientation !== 'landscape') return
  const style = document.createElement('style')
  style.id = PRINT_PAGE_STYLE_ID
  style.textContent = '@page { size: A4 landscape; margin: 12mm; }'
  document.head.append(style)
}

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

export async function renderPrintPages(
  host:HTMLElement,
  xml:string,
  ensemble:boolean,
  signal:AbortSignal,
  options?:{ zoom?: number, orientation?: PrintOrientation, annotations?: { marks: ScoreAnnotation[], tracks: string[] } },
): Promise<number> {
  // A4 portrait: 210 × 297 mm -> 186 × 273 mm printable (12 mm margins).
  // A4 landscape: 297 × 210 mm -> 273 × 186 mm printable (12 mm margins).
  const landscape=options?.orientation==='landscape'
  const width=landscape?273:186
  const maxHeight=landscape?175:250
  const totalHeight=landscape?186:270
  const clientW=host.clientWidth||width
  const heading=host.previousElementSibling!.getBoundingClientRect().height*width/clientW
  const height=Math.min(maxHeight,totalHeight-Math.ceil(heading))
  if (height<60) throw Error('Überschrift zu lang')
  const zoom=options?.zoom??.75
  const annotations=options?.annotations?.marks.length ? { ...options.annotations, ink: '#000000' } : undefined
  const pages=await layoutPages(host,xml,{width,height,zoom,ink:'#000000',ensemble,annotations},signal)
  if (signal.aborted) return 0
  host.replaceChildren()
  for (const {svg} of pages) {
    const box=svg.viewBox.baseVal
    const page=document.createElement('div')
    page.className='print-page'
    page.style.maxWidth=Math.min(width,height*box.width/box.height)+'mm'
    page.append(svg)
    host.append(page)
  }
  return pages.length
}

let activePrintCancel: (() => void) | undefined

// Safari may return from print() immediately. Only clean up on a return
// signal, never on a short timer while the native sheet could still be open.
export function openPrintDialog(
  done: () => void,
  options?: { viewport?: HTMLElement | null; cleanup?: () => void },
): () => void {
  if (activePrintCancel) return () => {}
  const viewport = options?.viewport ?? null
  const top = viewport?.scrollTop ?? 0
  const left = viewport?.scrollLeft ?? 0
  const media = window.matchMedia('print')
  const session = new AbortController()
  const listenerOpts = { signal: session.signal }
  function restore() {
    if (viewport?.isConnected) {
      viewport.scrollTop = top
      viewport.scrollLeft = left
    }
  }
  function release() {
    if (session.signal.aborted) return false
    session.abort()
    if (activePrintCancel === cancel) activePrintCancel = undefined
    options?.cleanup?.()
    restore()
    return true
  }
  function finish() {
    if (!release()) return
    done()
    requestAnimationFrame(restore)
  }
  function returned() {
    if (!media.matches && !document.hidden) finish()
  }
  function cancel() {
    release()
  }
  activePrintCancel = cancel
  window.addEventListener('afterprint', returned, listenerOpts)
  media.addEventListener('change', returned, listenerOpts)
  window.addEventListener('focus', returned, listenerOpts)
  document.addEventListener('visibilitychange', returned, listenerOpts)
  window.addEventListener('pointerdown', returned, listenerOpts)
  window.addEventListener('keydown', returned, listenerOpts)
  try {
    window.print()
  } catch (error) {
    release()
    throw error
  }
  return cancel
}

export function printAndRestore(done:()=>void) {
  return openPrintDialog(done, {
    viewport: document.querySelector<HTMLElement>('.score-scroll'),
    cleanup: clearPrintPageRule,
  })
}
