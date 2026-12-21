import { maxScoreBytes } from '../core/musicXmlParser'

export function searchSources(input:string,choir:boolean) {
  const title=input.trim()
  const query=(extra:string)=>[title,choir?extra:''].filter(Boolean).join(' ')
  return [
    {name:'CPDL / ChoralWiki',hint:'Kostenlos, oft MusicXML',
      href:'https://www.cpdl.org/wiki/index.php?'+new URLSearchParams({title:'Special:Search',search:query('SATB')})},
    {name:'Web-Suche',hint:'Kostenlose MXL-, MusicXML- und XML-Dateien',
      href:'https://www.google.com/search?'+new URLSearchParams({q:query('SATB')+' kostenlos (filetype:mxl OR filetype:musicxml OR filetype:xml)'})},
    {name:'IMSLP',hint:'Überwiegend PDF, teils MusicXML',
      href:'https://imslp.org/index.php?'+new URLSearchParams({title:'Special:Search',search:query('choir')})},
    {name:'MuseScore',hint:'Konto / oft kostenpflichtig',
      href:'https://musescore.com/sheetmusic?'+new URLSearchParams({text:query('SATB')})},
  ]
}

const corpus='https://raw.githubusercontent.com/Chorale-Corpus/Bach_JS/main/'
export type ScoreFile={id:string,title:string}
type Work={name:string,hint:string,href:string}

async function request(url:string,signal:AbortSignal) {
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
  if (!response.ok) throw Error('Quelle nicht erreichbar')
  return response
}

function normalize(text:string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').replace(/[^\p{L}\d]+/gu,' ').trim()
}

async function chorales(input:string,choir:boolean,signal:AbortSignal) {
  const response=await request(corpus+'metadata.tsv',signal)
  // Quoted TSV fields can contain line breaks, tabs and doubled quotes.
  const table=(await response.text()).replace(/"((?:[^"]|"")*)"/g,(_,s:string)=>s.replace(/""/g,'"').replace(/[\r\n\t]+/g,' '))
  const [header,...rows]=table.split(/\r?\n/).map(line=>line.split('\t'))
  if (!header?.includes('piece') || !header.includes('movementTitle')) throw Error('Unbekannter Katalog')
  const terms=normalize(input).split(' ').filter(Boolean)
  const files:ScoreFile[]=[]
  for (const row of rows) {
    const field=(key:string)=>row[header.indexOf(key)]?.trim()??''
    const id=field('piece')
    const title=field('movementTitle') || field('title_text') || field('workTitle')
    if (!/^B\d{3}$/.test(id) || !title || !terms.length) continue
    const voices=[1,2,3,4].map(i=>field('staff_'+i+'_instrument')).filter(Boolean).join('/')
    const satb=voices==='Soprano/Alto/Tenor/Bass'
    if (choir && !satb) continue
    const keywords=normalize([title,field('workTitle'),field('composer'),id,'Bach Choral',satb?'SATB':''].join(' '))
    if (terms.every(term=>keywords.includes(term))) files.push({id,title})
  }
  return files
}

type Claim={rank?:string,mainsnak?:{datavalue?:{value?:unknown}}}
type Entity={claims?:Record<string,Claim[]>}

async function works(input:string,choir:boolean,signal:AbortSignal) {
  async function wikidata(params:Record<string,string>) {
    const response=await request('https://www.wikidata.org/w/api.php?'+new URLSearchParams({...params,format:'json',origin:'*'}),signal)
    return response.json()
  }
  // P86 requires a composer. Select works with a CPDL or IMSLP ID and,
  // in choir mode, require a CPDL entry or explicit choir instrumentation.
  const filter=' haswbstatement:P86 haswbstatement:P839|P2000'+(choir?' haswbstatement:P2000|P870=Q131186':'')
  const data=await wikidata({action:'query',list:'search',srsearch:input+filter,srlimit:'6',srprop:''})
  if (!Array.isArray(data?.query?.search)) throw Error('Ungültige Werkliste')
  const ids:string[]=data.query.search.map((item:{title:string})=>item.title).filter((id:string)=>/^Q\d+$/.test(id))
  if (!ids.length) return []
  const {entities}=await wikidata({action:'wbgetentities',ids:ids.join('|'),props:'claims'})
  if (!entities) throw Error('Werkseiten fehlen')
  const pages=new Map<string,Work>()
  for (const id of ids) {
    const entity:Entity|undefined=entities[id]
    for (const [property,hint,base] of [
      ['P2000','CPDL / ChoralWiki','https://www.cpdl.org/wiki/index.php/'],
      ['P839','IMSLP','https://imslp.org/wiki/'],
    ] as const) {
      const claim=entity?.claims?.[property]?.find(c=>c.rank!=='deprecated')
      const slug=claim?.mainsnak?.datavalue?.value
      if (typeof slug!=='string' || !slug.trim() || /^\.{1,2}$/.test(slug)) continue
      const href=base+encodeURIComponent(slug.replaceAll(' ','_'))
      pages.set(href,{name:slug.replaceAll('_',' '),hint,href})
      break
    }
  }
  return [...pages.values()]
}

export async function searchScores(query:string,choir:boolean,signal:AbortSignal) {
  const [files,pages]=await Promise.allSettled([chorales(query,choir,signal),works(query,choir,signal)])
  if (files.status==='rejected' && pages.status==='rejected') throw Error('Suche fehlgeschlagen')
  return {
    files:files.status==='fulfilled'?files.value:[],
    pages:pages.status==='fulfilled'?pages.value:[],
    unavailable:files.status==='rejected'?'Chorale-Corpus':pages.status==='rejected'?'Wikidata':null,
  }
}

export async function downloadScore(file:ScoreFile,signal:AbortSignal) {
  if (!/^B\d{3}$/.test(file.id)) throw Error('Ungültige Werknummer')
  const response=await request(corpus+'musicXML/'+file.id+'.musicxml',signal)
  if (Number(response.headers.get('content-length'))>maxScoreBytes) throw Error('Datei zu groß')
  const blob=await response.blob()
  if (!blob.size || blob.size>maxScoreBytes) throw Error('Ungültige Dateigröße')
  return new File([blob],file.title+'.musicxml',{type:'application/vnd.recordare.musicxml+xml'})
}
