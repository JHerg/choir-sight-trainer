import { useEffect } from 'react'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect,it,vi } from 'vitest'
import * as pieces from '../src/storage/pieces'
import { Reader } from '../src/ui/Reader'
import evening from '../src/abend.musicxml?raw'
import type { ScoreSession } from '../src/audio/scoreSession'
import {evaluate} from '../src/core/scoringEngine'

const sessions=vi.hoisted(()=>vi.fn())
const change=vi.hoisted(()=>vi.fn())
vi.mock('../src/audio/scoreSession',()=>({
  ScoreSession:class {
    constructor(opts:unknown){sessions(opts)}
    start=vi.fn()
    stop=vi.fn()
    updateMix=change
  }
}))
vi.mock('../src/ui/ScoreView',()=>({ScoreView:({ready}:{ready:(v:boolean)=>void})=>{
  useEffect(()=>ready(true),[ready])
  return null
}}))
vi.mock('../src/ui/PitchRibbon',()=>({PitchRibbon:()=>null}))
function latest():ConstructorParameters<typeof ScoreSession>[0] {return sessions.mock.calls.at(-1)![0]}

it('startet die Bassprüfung und springt von der Taktübersicht direkt in die Phrase',async()=>{
  const user=userEvent.setup()
  render(<Reader piece={{builtIn:false,title:'Abend',xml:evening}} back={vi.fn()}/>)
  await user.click(await screen.findByLabelText('Stimmen-Mixer'))
  await user.selectOptions(screen.getByLabelText('Training'),'Prüfungs-Durchlauf')
  await user.selectOptions(screen.getByLabelText('Meine Stimme'),'Bass')
  await user.click(screen.getByRole('switch',{name:'Eigenaufnahme'}))
  await user.click(screen.getByLabelText('Schließen'))
  await user.click(screen.getByLabelText('Singen'))
  const exam=latest()
  expect(exam).toMatchObject({focus:'P4-V1',mode:'exam_run',voice:'bass',record:true})
  expect(exam.bars).toHaveLength(8)
  act(()=>exam.finish(undefined,evaluate(exam.notes,[],80,60,'sing')))
  await user.click(screen.getByText(/Auswertung ·/))
  await user.click(screen.getByText('Takt 5'))
  expect(latest().mode).toBe('phrase_loop')
  expect(latest().bars).toHaveLength(1)
  expect(latest().notes[0]).toMatchObject({measure:5,beatStart:0})
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('ändert im laufenden Chor die Mischung und schützt die Partitureinstellungen',async()=>{
  const user=userEvent.setup()
  render(<Reader piece={{builtIn:false,title:'Abend',xml:evening}} back={vi.fn()}/>)
  await user.click(await screen.findByText('Im Takt'))
  await user.click(screen.getByLabelText('Abspielen'))
  await user.click(await screen.findByLabelText('Stimmen-Mixer'))
  await user.click(screen.getByText('Stimmen mischen'))
  await user.click(screen.getByText('Stütze leise'))
  expect(change.mock.calls.at(-1)![0].map((c:{volume:number})=>c.volume)).toEqual([.75,.75,.75,.35])
  await user.click(screen.getByLabelText('Solo Bass'))
  expect(change.mock.calls.at(-1)![0][3].solo).toBe(true)
  expect(screen.getByLabelText('Lautstärke Sopran').closest('.mix-line')?.getAttribute('data-silenced')).toBe('true')
  expect(screen.getByLabelText('Lautstärke Bass').closest('.mix-line')?.getAttribute('data-silenced')).toBeNull()
  await user.click(screen.getByLabelText('Stumm Sopran'))
  expect(change.mock.calls.at(-1)![0][0].muted).toBe(true)
  expect(screen.getByLabelText('Transposition').matches(':disabled')).toBe(true)
})

it('startet vom gespeicherten Lesezeichen mit synchronisierten Bass- und Begleitstimmen',async()=>{
  vi.spyOn(pieces,'readMarks').mockResolvedValue([{id:'b',type:'bookmark',measure:5,label:'Refrain'}])
  const user=userEvent.setup()
  render(<Reader piece={{builtIn:false,title:'Abend',xml:evening}} back={vi.fn()}/>)
  await user.click(await screen.findByText('Im Takt'))
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(await screen.findByText(/Takt 5 · Refrain/))
  await user.click(screen.getByLabelText('Abspielen'))
  expect(latest().bars).toHaveLength(4)
  expect(latest().tracks.every(t=>t.notes[0]?.measure===5 && t.notes[0].beatStart===0)).toBe(true)
})
