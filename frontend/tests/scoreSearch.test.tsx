import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { SearchSheet } from '../src/ui/LibraryTools'

const catalog = [
  'piece\tmovementTitle\tworkTitle\tcomposer\tstaff_1_instrument\tstaff_2_instrument',
  'B001\tMorgenlied\t"BWV 1\nVariation"\tBach\tSoprano/Alto\tTenor/Bass',
  'B002\tMorgenduett\tBWV 2\tBach\tSoprano\tBaritone',
  '../bad\tMorgen\tBWV 3\tBach\tSoprano/Alto\tTenor/Bass',
].join('\n')
const results={query:{search:[{title:'Q12'},{title:'Q34'}]}}
const claim=(value:string)=>[{mainsnak:{datavalue:{value}}}]
const links={entities:{Q12:{claims:{P2000:claim('Morgenlied_(Chor)')}},Q34:{claims:{P839:claim('Morgenlied_(Bach)')}}}}

async function setup() {
  const request=vi.fn(async (url:string)=>{
    if (url.endsWith('metadata.tsv')) return new Response(catalog)
    if (url.endsWith('.musicxml')) return new Response('<score-partwise/>')
    return Response.json(url.includes('wbgetentities')?links:results)
  })
  vi.stubGlobal('fetch',request)
  const onScore=vi.fn(async (_file:File)=>true)
  const user=userEvent.setup()
  render(<SearchSheet onImport={vi.fn()} onScore={onScore}/>)
  await user.click(screen.getByText('Noten im Netz suchen'))
  return {user,request,onScore,input:screen.getByRole('searchbox'),submit:screen.getByRole('button',{name:'Suchen'}) as HTMLButtonElement}
}
afterEach(()=>{
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('sucht erst nach Enter, sortiert direkte Noten vor Werkseiten und importiert erst auf Wunsch',async()=>{
  const {user,request,input,submit,onScore}=await setup()
  expect(input.getAttribute('spellcheck')).toBe('false')
  await user.type(input,'   {Enter}')
  expect(submit.disabled).toBe(true)
  await user.type(input,'Morgen')
  expect(request).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  const file=await screen.findByRole('button',{name:/Morgenlied.*importieren/i})
  const pages=await screen.findAllByRole('link') as HTMLAnchorElement[]
  expect(file.compareDocumentPosition(pages[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(pages.map(link=>link.hostname)).toEqual(['www.cpdl.org','imslp.org','www.cpdl.org','www.google.com','imslp.org','musescore.com'])
  expect(pages.every(link=>link.target==='_blank' && link.rel==='noopener noreferrer')).toBe(true)
  expect(pages.at(-1)?.textContent).toContain('Konto / oft kostenpflichtig')
  expect(screen.queryByText('Morgenduett')).toBeNull()
  const query=request.mock.calls.map(([url])=>new URL(url).searchParams).find(p=>p.has('srsearch'))!
  expect(query.get('origin')).toBe('*')
  expect(query.get('srsearch')).toContain('Morgen')
  expect(query.get('srsearch')).toContain('P870=Q131186')
  expect(request).toHaveBeenCalledTimes(3)
  await user.click(file)
  await waitFor(()=>expect(onScore).toHaveBeenCalledOnce())
  expect(onScore.mock.calls[0]![0].name).toMatch(/\.musicxml$/)
  expect(request.mock.calls.at(-1)![0]).toMatch(/\/musicXML\/B001\.musicxml$/)
})

it('übernimmt den Chorfilter beim Klick auf Suchen und in allen externen Links',async()=>{
  const {user,input,request,submit}=await setup()
  await user.type(input,'Morgen')
  await user.click(screen.getByRole('switch'))
  for (const link of screen.getAllByRole('link')) expect(link.getAttribute('href')).not.toMatch(/SATB|choir/i)
  await user.click(submit)
  expect(await screen.findByRole('button',{name:/Morgenduett/i})).toBeTruthy()
  expect(request.mock.calls.map(([url])=>url).join(' ')).not.toContain('P870')
  expect(screen.getAllByRole('button',{name:/Morgen.*importieren/i})).toHaveLength(2)
})

it('zeigt Laden und leere Trefferliste und verwirft veraltete Antworten beim Tippen',async()=>{
  const {user,input,request}=await setup()
  const late=Promise.withResolvers<Response>()
  request.mockImplementationOnce(()=>late.promise)
  await user.type(input,'Morgen{Enter}')
  expect(await screen.findByText(/Suche läuft/)).toBeTruthy()
  await user.clear(input)
  request.mockImplementation(async url=>url.endsWith('.tsv')?new Response(catalog):Response.json({query:{search:[]}}))
  await user.type(input,'Unbekannt{Enter}')
  expect(await screen.findByText(/Keine Treffer/)).toBeTruthy()
  await act(async()=>late.resolve(new Response(catalog)))
  expect(screen.queryByRole('button',{name:/Morgenlied/})).toBeNull()
  expect(screen.getAllByRole('link')).toHaveLength(4)
})

it('behält Treffer einer erreichbaren Quelle sowie die externen Links bei Netzwerkfehlern',async()=>{
  const {user,input,request,submit}=await setup()
  request.mockImplementation(async url=>url.endsWith('.tsv')?new Response(catalog):new Response('',{status:503}))
  await user.type(input,'Morgen{Enter}')
  expect(await screen.findByText(/nicht erreichbar/)).toBeTruthy()
  expect(screen.getByRole('button',{name:/Morgenlied/i})).toBeTruthy()
  request.mockRejectedValue(new TypeError('Failed to fetch'))
  await user.click(submit)
  expect(await screen.findByText(/Suche fehlgeschlagen/)).toBeTruthy()
  expect(screen.getAllByRole('link')).toHaveLength(4)
})

it('behält bei einem fehlgeschlagenen Direktimport die Werkseiten und die erneute Auswahl',async()=>{
  const {user,input,request,onScore}=await setup()
  await user.type(input,'Morgen{Enter}')
  const file=await screen.findByRole('button',{name:/Morgenlied.*importieren/i})
  request.mockResolvedValueOnce(new Response('',{status:404}))
  await user.click(file)
  expect(await screen.findByText(/Import fehlgeschlagen/)).toBeTruthy()
  expect(onScore).not.toHaveBeenCalled()
  expect(screen.getAllByRole('link')).toHaveLength(6)
  onScore.mockResolvedValueOnce(false)
  await user.click(file)
  expect(await screen.findByText(/Notendatei ist nicht lesbar/)).toBeTruthy()
})

it('bleibt offline ohne Anfrage nutzbar und lässt nach der Rückkehr eine Suche zu',async()=>{
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false)
  const {user,input,submit,request}=await setup()
  await user.type(input,'Morgen{Enter}')
  expect(screen.getByText(/Internetverbindung/)).toBeTruthy()
  expect(submit.disabled).toBe(true)
  expect(request).not.toHaveBeenCalled()
  expect(screen.getAllByRole('link')).toHaveLength(4)
  online.mockReturnValue(true)
  act(()=>{window.dispatchEvent(new Event('online'))})
  await user.click(submit)
  expect(await screen.findByRole('button',{name:/Morgenlied/i})).toBeTruthy()
})
