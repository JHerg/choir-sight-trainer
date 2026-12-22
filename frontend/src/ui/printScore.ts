import type { Ensemble } from '../core/musicXmlParser'
import { layoutPages } from './scorePages'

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

export async function renderPrintPages(host:HTMLElement,xml:string,ensemble:boolean,signal:AbortSignal) {
  // 210 × 297 mm with 12 mm margins. Reserve room for the first page heading.
  const width=186
  const heading=host.previousElementSibling!.getBoundingClientRect().height*width/host.clientWidth
  const height=Math.min(250,270-Math.ceil(heading))
  if (height<60) throw Error('Überschrift zu lang')
  const pages=await layoutPages(host,xml,{width,height,zoom:.75,ink:'#000000',ensemble},signal)
  if (signal.aborted) return
  for (const {svg} of pages) {
    const box=svg.viewBox.baseVal
    const page=document.createElement('div')
    page.className='print-page'
    page.style.maxWidth=Math.min(width,height*box.width/box.height)+'mm'
    page.append(svg)
    host.append(page)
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
