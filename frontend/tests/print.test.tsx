import { useEffect } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { media } from './setup'
import { Reader } from '../src/ui/Reader'
import { Library } from '../src/ui/Library'
import { readerDefaults, readerStore } from '../src/storage/preferences'
import * as storage from '../src/storage/pieces'
import { renderPrintPages } from '../src/ui/printScore'

vi.mock('../src/ui/printScore',async importOriginal=>({
  ...await importOriginal<typeof import('../src/ui/printScore')>(),
  renderPrintPages:vi.fn(async()=>{}),
}))
vi.mock('../src/ui/ScoreView',()=>({ScoreView:({ready}:{ready:(v:boolean)=>void})=>{
  useEffect(()=>ready(true),[ready])
  return <div className="score-scroll"/>
}}))

const xml='<score-partwise><part id="B"><measure number="1"><attributes><divisions>1</divisions>'+
  '<key><fifths>-2</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time>'+
  '<clef><sign>F</sign><line>4</line></clef></attributes><note><pitch><step>G</step><octave>2</octave></pitch>'+
  '<duration>3</duration><lyric number="1"><text>Licht</text></lyric></note></measure></part></score-partwise>'
const piece={id:'sheet:test',builtIn:false,title:'Lied',xml}
const paper=()=>document.querySelector('.print-score')
const printButton=()=>screen.getByRole('button',{name:'Druckdialog öffnen'})
const switchFor=(name:string)=>screen.getByRole('switch',{name})
async function reader(showLyrics=true) {
  vi.spyOn(readerStore,'read').mockResolvedValue({...readerDefaults,showLyrics})
  vi.spyOn(storage,'readMarks').mockResolvedValue([
    {id:'a',measure:5,label:'Refrain',type:'bookmark'},
    {id:'b',measure:1,label:'V',type:'breath_mark',noteId:'B-V1:0'},
    {id:'c',measure:3,label:'Leise',type:'pencil_note'},
  ])
  const user=userEvent.setup()
  render(<Reader piece={piece} back={vi.fn()}/>)
  await user.click(await screen.findByRole('button',{name:'Mehr'}))
  return user
}
afterEach(()=>{
  delete document.documentElement.dataset.theme
  vi.clearAllMocks()
})
it('bietet den Druck nur für ein geladenes Stück außerhalb des Editors an',async()=>{
  const library=render(<Library back={vi.fn()}/>)
  expect(screen.queryByText('Drucken / PDF')).toBeNull()
  library.unmount()
  const user=await reader()
  expect(screen.getByText('Drucken / PDF')).toBeTruthy()
  await user.click(screen.getByText('Bearbeiten'))
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  expect(screen.queryByText('Drucken / PDF')).toBeNull()
  expect(paper()).toBeNull()
})
it('druckt wahlweise ein sauberes Blatt oder nach Takt sortierte Proben-Notizen',async()=>{
  const user=await reader()
  await user.click(screen.getByText('Drucken / PDF'))
  expect(switchFor('Liedtexte drucken').getAttribute('aria-checked')).toBe('true')
  expect(paper()?.textContent).toMatch(/Lied.*Bass.*B-Dur.*3\/4/)
  expect(paper()?.textContent).not.toContain('Refrain')
  expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[1]).toContain('Licht')
  await user.click(switchFor('Proben-Notizen drucken'))
  // Atemzeichen (V) wird direkt auf das Notenblatt gedruckt, nicht im Textanhang doppelt aufgeführt.
  expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[4]?.annotations?.marks).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'breath_mark', label: 'V' })]),
  )
  expect(paper()?.textContent).toMatch(/Takt 3.*Leise.*Takt 5.*Refrain/)
  expect(paper()?.textContent).not.toContain('Atemzeichen')
  await user.click(switchFor('Proben-Notizen drucken'))
  expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[4]?.annotations).toBeUndefined()
  await user.click(switchFor('Liedtexte drucken'))
  expect(paper()?.textContent).not.toContain('Leise')
  expect(vi.mocked(renderPrintPages).mock.calls.at(-1)?.[1]).not.toContain('<lyric')
  await user.click(screen.getByLabelText('Schließen'))
  expect(paper()).toBeNull()
})
it.each(['afterprint','focus','media'])('setzt die Druckoptionen bei %s zurück und erhält Ansicht und Scrollposition',async(event)=>{
  document.documentElement.dataset.theme='dark'
  const save=vi.spyOn(readerStore,'save')
  const print=vi.spyOn(window,'print').mockImplementation(()=>{})
  const user=await reader(false)
  const scroll=document.querySelector('.score-scroll')!
  scroll.scrollTop=122
  scroll.scrollLeft=9
  await user.click(screen.getByText('Drucken / PDF'))
  expect(switchFor('Liedtexte drucken').getAttribute('aria-checked')).toBe('false')
  await user.click(switchFor('Liedtexte drucken'))
  await waitFor(()=>expect(printButton().matches(':disabled')).toBe(false))
  await user.click(printButton())
  expect(print).toHaveBeenCalledTimes(1)
  expect(paper()).toBeTruthy()
  scroll.scrollTop=scroll.scrollLeft=0
  if (event==='media') {
    media.matches=true
    act(()=>{window.dispatchEvent(new Event('afterprint'))})
    expect(paper()).toBeTruthy()
    media.matches=false
    act(()=>{media.dispatchEvent(new Event('change'))})
  } else act(()=>{window.dispatchEvent(new Event(event))})
  await waitFor(()=>expect(paper()).toBeNull())
  expect(scroll.scrollTop).toBe(122)
  expect(scroll.scrollLeft).toBe(9)
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(save).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(screen.getByText('Drucken / PDF'))
  expect(switchFor('Liedtexte drucken').getAttribute('aria-checked')).toBe('false')
})
