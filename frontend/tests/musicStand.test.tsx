import { useEffect } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Reader } from '../src/ui/Reader'
import { MusicStand } from '../src/ui/MusicStand'
import { layoutPages } from '../src/ui/scorePages'
import { readerDefaults, readerStore } from '../src/storage/preferences'
import * as storage from '../src/storage/pieces'

vi.mock('../src/ui/scorePages',()=>({layoutPages:vi.fn()}))
vi.mock('../src/ui/ScoreView',()=>({ScoreView:({ready,zoom}:{ready:(v:boolean)=>void,zoom:number})=>{
  useEffect(()=>ready(true),[ready])
  return <div className="score-scroll" data-zoom={zoom}/>
}}))

let resize:(width:number,height:number)=>void
const counter=()=>document.querySelector('.stand-head-page')!.textContent
const surface=()=>document.querySelector<HTMLElement>('.stand-surface')!
const key=(key:string,repeat=false)=>fireEvent.keyDown(document,{key,repeat})
const props={xml:'<score-partwise/>',tracks:['bass'],marks:[],close:vi.fn()}

beforeEach(()=>{
  vi.stubGlobal('ResizeObserver',class {
    constructor(callback:ResizeObserverCallback) {
      resize=(width,height)=>callback([{contentRect:{width,height}} as ResizeObserverEntry],this as unknown as ResizeObserver)
    }
    observe(){resize(400,800)}
    disconnect(){}
  })
  vi.mocked(layoutPages).mockImplementation(async(_host,_xml,{width})=>
    (width===400?[1,5,9,13]:[1,7,13]).map(first=>({
      svg:document.createElementNS('http://www.w3.org/2000/svg','svg'),first,
    })))
})
afterEach(()=>{
  vi.clearAllMocks()
  delete document.documentElement.dataset.theme
})

async function open() {
  const view=render(<MusicStand {...props}/>)
  await screen.findByText('Seite 1 von 4')
  const el=surface()
  el.setPointerCapture=vi.fn()
  vi.spyOn(el,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,400,800))
  return view
}

function touch(x:number,end=x,dy=0) {
  const el=surface()
  const init={pointerId:1,isPrimary:true,button:0,pointerType:'touch'}
  fireEvent.pointerDown(el,{...init,clientX:x,clientY:100})
  fireEvent.pointerUp(el,{...init,clientX:end,clientY:100+dy})
  fireEvent.click(el)
}

it('öffnet die ausgewählte Stimme mit Notizen und erhält die Leseansicht nach Escape',async()=>{
  const xml='<score-partwise><part id="B"><measure number="1"><attributes><divisions>1</divisions>'+
    '<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>'+
    '<note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration>'+
    '<lyric number="1"><text>Licht</text></lyric></note></measure></part></score-partwise>'
  const marks:Awaited<ReturnType<typeof storage.readMarks>>=[
    {id:'a',measure:1,label:'Refrain',type:'bookmark'},
    {id:'b',measure:1,label:'V',type:'breath_mark',noteId:'B-V1:0'},
    {id:'c',measure:1,label:'Leise',type:'pencil_note'},
  ]
  vi.spyOn(readerStore,'read').mockResolvedValue({...readerDefaults,showLyrics:false,zoom:1.25})
  const save=vi.spyOn(readerStore,'save')
  vi.spyOn(storage,'readMarks').mockResolvedValue(marks)
  document.documentElement.dataset.theme='dark'
  const user=userEvent.setup()
  render(<Reader piece={{id:'sheet:test',builtIn:false,title:'Lied',xml}} back={vi.fn()}/>)
  await user.click(await screen.findByRole('button',{name:'Mehr'}))
  const reader=document.querySelector<HTMLElement>('.score-scroll')!
  reader.scrollTop=163
  await user.click(screen.getByText('Notenständer'))
  await screen.findByText('Seite 1 von 4')
  const [,music,format]=vi.mocked(layoutPages).mock.calls.at(-1)!
  expect(music).not.toContain('Licht')
  expect(format.annotations).toEqual({marks,tracks:['B-V1']})
  reader.scrollTop=0
  expect(key('Escape')).toBe(false)
  await waitFor(()=>expect(document.querySelector('.music-stand')).toBeNull())
  expect(reader.scrollTop).toBe(163)
  expect(reader.dataset.zoom).toBe('1.25')
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(save).not.toHaveBeenCalled()
  expect(key('PageDown')).toBe(true)
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(screen.getByText('Bearbeiten'))
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  expect(screen.queryByText('Notenständer')).toBeNull()
})

it('trennt Randtipps, Mitte und Wischen ohne doppeltes Blättern',async()=>{
  await open()
  touch(20)
  expect(counter()).toBe('Seite 1 von 4')
  touch(360,356)
  expect(counter()).toBe('Seite 2 von 4')
  touch(370,30)
  expect(counter()).toBe('Seite 3 von 4')
  touch(20,320)
  expect(counter()).toBe('Seite 2 von 4')
  touch(390,350)
  touch(390,300,160)
  expect(counter()).toBe('Seite 2 von 4')
  expect(screen.queryByText('Beenden')).toBeNull()
  touch(200)
  expect(screen.getByText('Beenden')).toBeTruthy()
  touch(200)
  expect(screen.queryByText('Beenden')).toBeNull()
})

it('respektiert die Seitengrenzen, den Tastenfokus und gehaltene Pedaltasten',async()=>{
  await open()
  touch(200)
  const back=screen.getByLabelText('Zurück') as HTMLButtonElement
  const forward=screen.getByLabelText('Weiter') as HTMLButtonElement
  expect(back.disabled).toBe(true)
  let currentPage = 1
  for (const [command,page] of [['ArrowLeft',1],['ArrowRight',2],['PageDown',3],['PageUp',2],
    ['ArrowLeft',1],[' ',2],['End',4],['PageDown',4]] as const) {
    // preventDefault() nur beim tatsächlichen Umblättern (nicht an der ersten/letzten Seite)
    expect(key(command)).toBe(page === currentPage)
    currentPage = page
    expect(counter()).toBe('Seite '+page+' von 4')
  }
  expect(forward.disabled).toBe(true)
  expect(key('PageUp',true)).toBe(false)
  expect(counter()).toBe('Seite 4 von 4')
  expect(key('Home')).toBe(false)
  forward.focus()
  expect(key(' ')).toBe(true)
  expect(counter()).toBe('Seite 1 von 4')
  fireEvent.click(forward)
  expect(counter()).toBe('Seite 2 von 4')
  fireEvent.click(back)
  expect(counter()).toBe('Seite 1 von 4')
  fireEvent.click(screen.getByText('Beenden'))
  expect(props.close).toHaveBeenCalledOnce()
})

it('behält beim Drehen Takt 9 als Anker und ignoriert veraltete Layouts',async()=>{
  await open()
  key('PageDown')
  key('PageDown')
  const stale=Promise.withResolvers<Awaited<ReturnType<typeof layoutPages>>>()
  vi.mocked(layoutPages).mockReturnValueOnce(stale.promise)
  await act(async()=>{resize(600,600);resize(800,400)})
  expect(counter()).toBe('Seite 2 von 3')
  await act(async()=>stale.resolve([]))
  expect(counter()).toBe('Seite 2 von 3')
  await act(async()=>resize(400,800))
  expect(counter()).toBe('Seite 3 von 4')
})

it('hält das Display nur bei aktiver Option wach und erneuert die Sperre bei Rückkehr',async()=>{
  const release=vi.fn(async()=>{})
  const request=vi.fn(async()=>Object.assign(new EventTarget(),{release}))
  vi.stubGlobal('navigator',{wakeLock:{request}})
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(false)
  const view=await open()
  expect(request).toHaveBeenCalledWith('screen')
  touch(200)
  const toggle=screen.getByRole('switch')
  fireEvent.click(toggle)
  expect(release).toHaveBeenCalledOnce()
  fireEvent(document,new Event('visibilitychange'))
  expect(request).toHaveBeenCalledOnce()
  await act(async()=>{fireEvent.click(toggle)})
  hidden.mockReturnValue(true)
  fireEvent(document,new Event('visibilitychange'))
  expect(release).toHaveBeenCalledTimes(2)
  hidden.mockReturnValue(false)
  await act(async()=>{fireEvent(document,new Event('visibilitychange'))})
  expect(request).toHaveBeenCalledTimes(3)
  view.unmount()
  expect(release).toHaveBeenCalledTimes(3)
})

it.each([true,false])('bleibt bei fehlender oder abgelehnter Sperre bedienbar (API %s)',async(supported)=>{
  const request=vi.fn().mockRejectedValue(new DOMException('Denied'))
  vi.stubGlobal('navigator',{wakeLock:supported?{request}:undefined})
  await open()
  expect(screen.queryByText(/Wachhalten/)).toBeNull()
  touch(200)
  expect(await screen.findByText(supported?'Wachhalten gerade nicht verfügbar':'Wachhalten nicht unterstützt')).toBeTruthy()
  key('ArrowRight')
  expect(counter()).toBe('Seite 2 von 4')
})
