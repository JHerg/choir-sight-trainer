import { expect, it, vi } from 'vitest'
import { musicAccept, musicFile, shareOrDownload } from '../src/ui/libraryFiles'
import { searchSources } from '../src/ui/scoreSearch'

const file=musicFile({title:' /Abend: am Fluss? ',xml:'<score-partwise/>',builtIn:false})

it('akzeptiert die drei Formate und vermeidet ausgegraute Dateien bei unbekanntem iOS-Dateityp',()=>{
  expect(musicAccept({userAgent:'Chrome',maxTouchPoints:0})?.split(',')).toEqual(
    expect.arrayContaining(['.mxl','.musicxml','.xml']))
  for(const userAgent of ['iPhone','iPad','Macintosh']){
    expect(musicAccept({userAgent,maxTouchPoints:5})).toBeUndefined()
  }
})

it('teilt eine benannte MusicXML-Datei nativ und respektiert einen Abbruch',async()=>{
  expect(file.name).toBe('Abend am Fluss.musicxml')
  const share=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new DOMException('Cancel','AbortError'))
  const save=vi.fn()
  const api={canShare:()=>true,share}
  expect(await shareOrDownload(file,api,save)).toBe('shared')
  expect(share).toHaveBeenCalledWith({files:[file]})
  expect(await shareOrDownload(file,api,save)).toBe('cancelled')
  expect(save).not.toHaveBeenCalled()
})

it('lädt die Datei bei fehlender Unterstützung oder abgelehntem Format genau einmal herunter',async()=>{
  const share=vi.fn().mockRejectedValue(new TypeError())
  for(const api of [{},{share},{share,canShare:()=>false},{share,canShare:()=>true},
    {share,canShare:()=>{throw new TypeError()}}]){
    const save=vi.fn()
    expect(await shareOrDownload(file,api,save)).toBe('downloaded')
    expect(save).toHaveBeenCalledExactlyOnceWith(file)
  }
  expect(share).toHaveBeenCalledTimes(1)
})

it('kodiert Sonderzeichen in vier Suchzielen und schaltet den Chorfilter ab',()=>{
  const query='Bach & Söhne #1?'
  const sources=searchSources(query,true).map(item=>new URL(item.href))
  expect(sources.map(url=>url.hostname)).toEqual(['www.cpdl.org','www.google.com','imslp.org','musescore.com'])
  expect(sources[0]!.searchParams.get('search')).toContain(query)
  expect(sources[3]!.searchParams.get('text')).toBe(query+' SATB')
  expect(sources[2]!.searchParams.get('search')).toContain('choir')
  expect(sources[1]!.searchParams.get('q')).toContain(query+' SATB kostenlos (filetype:mxl OR filetype:musicxml OR filetype:xml)')
  for (const {href} of searchSources(query,false)){
    expect(href).not.toMatch(/SATB|choir/i)
    expect(new URL(href).hash).toBe('')
  }
})
