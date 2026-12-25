import { setScoreReadOnly } from '../core/scoreAccess'
import type { Piece } from '../storage/pieces'

const xmlType='application/vnd.recordare.musicxml+xml'

export function musicAccept(device:Pick<Navigator,'userAgent'|'maxTouchPoints'>=navigator) {
  // Files providers can give MusicXML an unknown type. Keep it selectable on iOS,
  // including iPads requesting the desktop site. The parser checks the content.
  if (/iPhone|iPad|iPod/.test(device.userAgent) ||
      (/Macintosh/.test(device.userAgent) && device.maxTouchPoints>1)) return undefined
  return '.mxl,.musicxml,.xml,application/vnd.recordare.musicxml,'+xmlType+',application/xml,text/xml,application/zip'
}

export function musicFile(piece:Piece, options?:{readOnly?:boolean}) {
  const clean=piece.title.replace(/[\u0000-\u001f<>:"/\\|?*]+/g,' ').replace(/\s+/g,' ')
    .trim().replace(/\.(musicxml|mxl|xml)$/i,'').replace(/^[. ]+|[. ]+$/g,'')
  const stem=Array.from(clean).slice(0,80).join('') || 'Partitur'
  const xml=options?.readOnly!==undefined
    ? setScoreReadOnly(piece.xml,options.readOnly)
    : piece.readOnly
      ? setScoreReadOnly(piece.xml,true)
      : piece.xml
  return new File([xml],stem+'.musicxml',{type:xmlType})
}

export function download(file:File) {
  const link=document.createElement('a')
  link.download=file.name
  link.href=URL.createObjectURL(file)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export async function shareOrDownload(file:File,api:Partial<Pick<Navigator,'canShare'|'share'>>=navigator,save=download) {
  const data={files:[file]}
  try {
    if(api.share && api.canShare?.(data)){
      await api.share(data)
      return 'shared'
    }
  } catch(error) {
    if(error && typeof error==='object' && 'name' in error && error.name==='AbortError') return 'cancelled'
  }
  save(file)
  return 'downloaded'
}

export async function tryShareOrDownload(
  file:File,
  api:Partial<Pick<Navigator,'canShare'|'share'>>=navigator,
  save=download,
):Promise<'shared'|'downloaded'|'cancelled'|'needs-gesture'> {
  const data={files:[file]}
  try {
    if(api.share && api.canShare?.(data)){
      await api.share(data)
      return 'shared'
    }
  } catch(error) {
    if(error && typeof error==='object' && 'name' in error) {
      if(error.name==='AbortError') return 'cancelled'
      if(error.name==='NotAllowedError') return 'needs-gesture'
    }
  }
  save(file)
  return 'downloaded'
}
