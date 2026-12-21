import { useEffect } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { entries, get, set } from 'idb-keyval'
import { Library } from '../src/ui/Library'
import { markScore } from '../src/ui/scoreMarks'
import { fullPage } from '../src/core/scan'
import evening from '../src/abend.musicxml?raw'

vi.mock('idb-keyval', () => ({ get:vi.fn(async()=>undefined), set:vi.fn(), entries:vi.fn() }))
vi.mock('../src/ui/ScoreView',()=>({ScoreView:({ready}:{ready:(v:boolean)=>void})=>{
  useEffect(()=>ready(true),[ready])
  return null
}}))
vi.mock('../src/ui/scanImages',()=>({
  maxPages:12,
  preparePages:async(files:File[])=>files.map(source=>({source,image:source,preview:source,corners:fullPage,turn:0,contrast:true})),
}))

const report = {sourceFilename:'Buch',manuallyVerified:false,
  pages:[{page:1,from:1,to:4},{page:2,from:5,to:8}],
  flaggedMeasures:[{page:2,pageMeasure:1,measure:5,reason:'Schlüssel prüfen'}]}

it('erklärt auf Pages das lokale Scannen ohne Kamera, Upload oder Dienstanfrage',async()=>{
  vi.stubEnv('PROD',true)
  try {
    const request=vi.fn()
    vi.stubGlobal('fetch',request)
    vi.mocked(entries).mockResolvedValue([])
    const user=userEvent.setup()
    const {container}=render(<Library back={vi.fn()}/>)
    await user.click(screen.getByText('Noten scannen'))
    expect(screen.getByText(/Scan-Dienst auf deinem PC.*Offline-Wiedergabe.*MusicXML-Import/)).toBeTruthy()
    expect(screen.queryByLabelText('Kamera')).toBeNull()
    expect(screen.queryByLabelText('Dateien')).toBeNull()
    await user.click(screen.getByText('So scannst du neue Blätter am PC'))
    const steps=screen.getAllByRole('listitem')
    expect(steps[0]?.textContent).toMatch(/Hauptordner des Projekts.*Terminal.*docker compose up -d/s)
    expect(steps[1]?.textContent).toContain('im selben Terminal')
    expect(steps[2]?.textContent).toMatch(/im Browser.*Local.*Smartphone.*WLAN-Adresse.*Network/s)
    const link=screen.getByRole('link',{name:'https://localhost:5173/'})
    expect(link.getAttribute('href')).toBe('https://localhost:5173/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.closest('li')).toBe(steps[2])
    expect(screen.getAllByRole('button',{name:/ kopieren$/})).toHaveLength(2)
    for (const command of ['docker compose up -d','npm --prefix frontend run dev:lan']) {
      await user.click(screen.getByLabelText(command+' kopieren'))
      expect(await navigator.clipboard.readText()).toBe(command)
    }
    expect(screen.getAllByText('Kopiert')).toHaveLength(2)
    const picker=vi.spyOn(container.querySelector<HTMLInputElement>('input[type=file]')!,'click')
    await user.click(screen.getByRole('button',{name:'Importieren'}))
    expect(picker).toHaveBeenCalledOnce()
    expect(request).not.toHaveBeenCalled()
  } finally { vi.unstubAllEnvs() }
})

it('übernimmt Kamera und Galerie in der Vorschau-Reihenfolge und lädt den Bericht nach Neustart',async()=>{
  const user = userEvent.setup()
  vi.mocked(entries).mockResolvedValue([])
  vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:()=> 'blob:test',revokeObjectURL:vi.fn()}))
  const request = vi.fn(async (_url:string,_options:RequestInit)=>new Response(JSON.stringify({musicXml:evening,report})))
  vi.stubGlobal('fetch',request)
  const view = render(<Library back={vi.fn()}/>)
  await user.click(screen.getByText('Noten scannen'))
  expect((screen.getByLabelText('Ziel-Stimme') as HTMLSelectElement).value).toBe('bass')
  expect((screen.getByLabelText('Scan-Umfang') as HTMLSelectElement).value).toBe('all')
  await user.selectOptions(screen.getByLabelText('Ziel-Stimme'),'tenor')
  const image = (n:number)=>new File(['*'.repeat(n)],'p.jpg',{type:'image/jpeg'})
  const camera = screen.getByLabelText('Kamera')
  expect(camera.getAttribute('capture')).toBe('environment')
  await user.upload(camera,image(1))
  await user.upload(screen.getByLabelText('Dateien'),[image(2),image(3)])
  await user.click(await screen.findByLabelText('Seite 2 nach oben'))
  await user.click(screen.getByLabelText('Seite 3 löschen'))
  await user.click(screen.getByLabelText('Seite 2 neu aufnehmen'))
  await user.upload(camera,image(4))
  await user.type(screen.getByLabelText('Titel der Partitur'),'Chorheft')
  request.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await user.click(screen.getByText('Partitur erkennen'))
  await screen.findByText(/Scan-Dienst auf deinem PC/)
  expect(screen.getByLabelText('Seite 1 zuschneiden')).toBeTruthy()
  request.mockResolvedValueOnce(new Response(JSON.stringify({detail:'Seite 2 prüfen'}),{status:422}))
  await user.click(screen.getByText('Partitur erkennen'))
  await screen.findByText('Seite 2 prüfen')
  expect(set).not.toHaveBeenCalled()
  await user.click(screen.getByText('Partitur erkennen'))
  await screen.findByLabelText('Abspielen')
  const form = request.mock.calls[2]![1].body as FormData
  expect(form.getAll('pages').map(f=>(f as File).size)).toEqual([2,4])
  expect(form.get('target')).toBe('tenor')
  expect(form.get('scope')).toBe('all')
  expect(form.getAll('contrast')).toEqual(['true','true'])
  await screen.findByText(/Chorprobe · Tenor/)
  const [key,piece] = vi.mocked(set).mock.calls[0]!
  expect(key).toMatch(/^sheet:/)
  expect(piece).toEqual({id:key,title:'Chorheft',xml:evening,report,builtIn:false,scanVoice:'tenor',scanScope:'all'})
  expect(set).toHaveBeenCalledTimes(1)
  view.unmount()
  vi.mocked(entries).mockResolvedValue([[key,piece]])
  render(<Library back={vi.fn()}/>)
  await user.click(await screen.findByText('Chorheft'))
  await user.click(await screen.findByLabelText('Lesetraining einstellen'))
  expect((screen.getByLabelText('Meine Stimme') as HTMLSelectElement).selectedOptions[0]!.text).toBe('Tenor')
  await user.click(screen.getByText(/Scan prüfen/))
  await waitFor(()=>expect(screen.getByText('Seite 2 · Takt 5 · Schlüssel prüfen')).toBeTruthy())
})

it('markiert nur auffällige Takte in allen sichtbaren Systemen ohne doppelte Overlays',()=>{
  const host = document.createElement('div')
  host.innerHTML = '<svg>'+['3-0','4-0','4-1'].map(id=>'<g id="osmd-m'+id+'"><g class="vf-stave"/></g>').join('')+'</svg>'
  host.querySelectorAll('.vf-stave').forEach(stave=>Object.assign(stave,{getBBox:()=>({x:2,y:4,width:80,height:42})}))
  for (let i=0;i<2;i++) markScore(host,[],'off',undefined,report)
  expect(host.querySelectorAll('.scan-mark')).toHaveLength(2)
  expect(host.querySelector('#osmd-m3-0 rect')).toBeNull()
  expect(host.querySelector('#osmd-m4-0 rect')?.getAttribute('fill')).toBe('var(--feedback-warn)')
  markScore(host,[],'off')
  expect(host.querySelector('.scan-mark')).toBeNull()
})

it('zeigt Warnungen aus anderen Stimmen nicht in der isolierten Basszeile',()=>{
  const host = document.createElement('div')
  host.innerHTML = '<svg><g id="osmd-m4-0"><g class="vf-stave"/></g></svg>'
  Object.assign(host.querySelector('.vf-stave')!,{getBBox:()=>({x:2,y:4,width:80,height:42})})
  const scan = {...report, flaggedMeasures:report.flaggedMeasures.map(item=>({...item,voiceId:'P1'}))}
  markScore(host,[],'off',undefined,scan,['P6'])
  expect(host.querySelector('.scan-mark')).toBeNull()
  markScore(host,[],'off',undefined,scan,['P1'])
  expect(host.querySelector('.scan-mark')).toBeTruthy()
})

it('lädt das Stimmprofil und übergibt die Beschränkung auf die Ziel-Stimme',async()=>{
  const user = userEvent.setup()
  vi.mocked(get).mockImplementation(async key=>key==='choir-voice-v1'?{voice:'alto'}:undefined)
  vi.mocked(entries).mockResolvedValue([])
  vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:()=> 'blob:test',revokeObjectURL:vi.fn()}))
  const request = vi.fn(async (_url:string,_options:RequestInit)=>new Response('',{status:422}))
  vi.stubGlobal('fetch',request)
  render(<Library back={vi.fn()}/>)
  await user.click(screen.getByText('Noten scannen'))
  await waitFor(()=>expect((screen.getByLabelText('Ziel-Stimme') as HTMLSelectElement).value).toBe('alto'))
  await user.selectOptions(screen.getByLabelText('Scan-Umfang'),'target')
  await user.upload(screen.getByLabelText('Dateien'),new File(['test'],'p.jpg',{type:'image/jpeg'}))
  await user.click(await screen.findByText('Partitur erkennen'))
  const form = request.mock.calls[0]![1].body as FormData
  expect(form.get('target')).toBe('alto')
  expect(form.get('scope')).toBe('target')
  vi.mocked(get).mockReset()
})
