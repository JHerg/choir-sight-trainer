import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { entries, get, set, setMany } from 'idb-keyval'
import { appendBar, createSheet, firstPosition, insertNote } from '../src/core/editor'
import { createChoirSheet } from '../src/core/choirEditor'
import { changeExpression } from '../src/core/expression'
import { barPreviewPlan } from '../src/core/performance'
import { readEnsemble } from '../src/core/musicXmlParser'
import { BarPreview } from '../src/audio/barPreview'
import { NotePreview } from '../src/audio/notePreview'
import { BarEditor } from '../src/ui/BarEditor'
import { Library, type Piece } from '../src/ui/Library'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),delMany:vi.fn(),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{}),setMany:vi.fn(async()=>{})}))

beforeEach(()=>{
  vi.clearAllMocks()
})

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
})

function makeBassScore() {
  let xml=createSheet('Bass-Studie','bass',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'C',octave:3,alter:0},2)
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},{step:'A',octave:2,alter:0},4)
  return xml
}

function makeSopranoScore() {
  let xml=createSheet('Sopran-Studie','treble',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'G',octave:5,alter:0},2)
  return xml
}

function makeSatbScore() {
  let xml=createChoirSheet('Morgenchor',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:5,alter:0},4) // Sopran G5
  xml=insertNote(xml,{track:'P2-V1',measure:1,index:0},{step:'C',octave:5,alter:0},4) // Alt C5
  xml=insertNote(xml,{track:'P3-V1',measure:1,index:0},{step:'G',octave:3,alter:0},4) // Tenor klingend G3
  xml=insertNote(xml,{track:'P4-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4) // Bass G2
  return xml
}

it('erzeugt Takt-Vorhörplan für Bass (G2–C3) und Sopran (C5–G5) ohne Wiederholungs-Verdopplung',()=>{
  const bassXml=changeExpression(makeBassScore(),{track:'P1-V1',measure:1,index:0},'backward')
  const bassPlan=barPreviewPlan(bassXml,'P1-V1',1,{choir:false})
  expect(bassPlan).toBeDefined()
  expect(bassPlan!.tracks).toHaveLength(1)
  expect(bassPlan!.beats).toBe(4)
  expect(bassPlan!.tracks[0]!.notes.map(n=>n.midi)).toEqual([43,48]) // G2, C3
  expect(bassPlan!.mix[0]).toMatchObject({instrument:'piano',volume:1})

  const sopranoPlan=barPreviewPlan(makeSopranoScore(),'P1-V1',1,{choir:false})
  expect(sopranoPlan).toBeDefined()
  expect(sopranoPlan!.tracks[0]!.notes.map(n=>n.midi)).toEqual([72,79]) // C5, G5
  expect(sopranoPlan!.beats).toBe(4)
})

it('mischt bei SATB den Fokus-Mix (100 % aktiv, 45 % übrige Stimmen) inklusive korrekter Tenor-Oktave',()=>{
  const satb=makeSatbScore()
  const plan=barPreviewPlan(satb,'P4-V1',1,{choir:true})
  expect(plan).toBeDefined()
  expect(plan!.tracks).toHaveLength(4)
  expect(plan!.focus).toBe('P4-V1')
  expect(plan!.mix.find(c=>c.trackId==='P4-V1')).toMatchObject({volume:1,instrument:'piano'})
  for (const id of ['P1-V1','P2-V1','P3-V1']) {
    expect(plan!.mix.find(c=>c.trackId===id)).toMatchObject({volume:0.45,instrument:'soft_pad'})
  }
  expect(plan!.tracks.find(t=>t.id==='P3-V1')!.notes[0]!.midi).toBe(55) // Tenor klingend G3
  expect(plan!.tracks.find(t=>t.id==='P1-V1')!.notes[0]!.midi).toBe(79) // Sopran G5
  expect(plan!.tracks.find(t=>t.id==='P4-V1')!.notes[0]!.midi).toBe(43) // Bass G2
})

it('deaktiviert Takt-Vorhören bei leeren oder reinen Pausen-Takten',()=>{
  const empty=createSheet('Leer','bass',0,'4/4')
  expect(barPreviewPlan(empty,'P1-V1',1,{choir:false})).toBeUndefined()

  const restOnly=insertNote(empty,firstPosition,null,4)
  expect(barPreviewPlan(restOnly,'P1-V1',1,{choir:false})).toBeUndefined()
})

it('startet und stoppt Takt-Vorhören im BarEditor sauber bei erneutem Tippen, Taktwechsel und Schließen',async()=>{
  const startSpy=vi.spyOn(BarPreview.prototype,'start').mockImplementation(async()=>{})
  const stopSpy=vi.spyOn(BarPreview.prototype,'stop').mockImplementation(()=>{})
  const closeSpy=vi.spyOn(BarPreview.prototype,'close').mockImplementation(()=>{})
  const noteStopSpy=vi.spyOn(NotePreview.prototype,'stop').mockImplementation(()=>{})
  const user=userEvent.setup()

  const xml=makeBassScore()
  const piece:Piece={id:'sheet:bass',xml,title:'Bass-Studie',builtIn:false}
  const close=vi.fn()
  const view=render(
    <BarEditor
      piece={piece}
      bpm={92}
      tracks={readEnsemble(xml).tracks}
      marks={[]}
      editing
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      close={close}
      at={{track:'P1-V1',measure:1,index:0}}
    />
  )

  const previewBtn=screen.getByRole('button',{name:'Takt vorhören'})
  expect(previewBtn.hasAttribute('disabled')).toBe(false)
  await user.click(previewBtn)
  expect(noteStopSpy).toHaveBeenCalled()
  expect(startSpy).toHaveBeenCalledTimes(1)
  expect(startSpy.mock.calls[0]![1]).toBe(92)
  expect(screen.getByRole('button',{name:'Takt-Vorhören stoppen'}).getAttribute('aria-pressed')).toBe('true')

  // Erneutes Tippen stoppt Wiedergabe
  stopSpy.mockClear()
  await user.click(screen.getByRole('button',{name:'Takt-Vorhören stoppen'}))
  expect(stopSpy).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button',{name:'Takt vorhören'}).getAttribute('aria-pressed')).toBe('false')

  // Starten -> Taktwechsel stoppt automatisch
  await user.click(screen.getByRole('button',{name:'Takt vorhören'}))
  stopSpy.mockClear()
  await user.click(screen.getByRole('button',{name:'Nächster Takt'}))
  expect(stopSpy).toHaveBeenCalled()
  expect(screen.getByRole('button',{name:'Takt vorhören'}).getAttribute('aria-pressed')).toBe('false')

  // Starten -> Schließen (X) stoppt und ruft close auf
  await user.click(screen.getByRole('button',{name:'Takt vorhören'}))
  stopSpy.mockClear()
  await user.click(screen.getByRole('button',{name:'Schließen'}))
  expect(stopSpy).toHaveBeenCalled()
  expect(close).toHaveBeenCalled()

  view.unmount()
  expect(closeSpy).toHaveBeenCalled()
})

it('deaktiviert den Vorhör-Button im BarEditor bei einem leeren Blatt',()=>{
  const empty=createSheet('Leer','bass',0,'4/4')
  const piece:Piece={id:'sheet:empty',xml:empty,title:'Leer',builtIn:false}
  render(
    <BarEditor
      piece={piece}
      tracks={[{id:'P1-V1',label:'Stimme'}]}
      marks={[]}
      editing
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      close={vi.fn()}
      at={firstPosition}
    />
  )
  expect(screen.getByRole('button',{name:'Takt vorhören'}).hasAttribute('disabled')).toBe(true)
})

it('benennt eigene Partituren über das Stück-Menü um und dupliziert sie als (Kopie) und (Kopie 2)',async()=>{
  const piece:Piece={id:'sheet:morgen',xml:makeSopranoScore(),title:'Sopran-Studie',builtIn:false}
  vi.mocked(entries).mockResolvedValue([[piece.id!,piece]])
  vi.mocked(get).mockResolvedValue(undefined)
  const user=userEvent.setup()

  render(<Library back={vi.fn()}/>)
  await user.click(await screen.findByLabelText('Sopran-Studie verwalten'))
  await user.click(await screen.findByRole('button',{name:'Umbenennen'}))

  const input=await screen.findByLabelText('Neuer Titel') as HTMLInputElement
  expect(input.value).toBe('Sopran-Studie')

  // Leerer Titel sperrt Speichern
  await user.clear(input)
  await user.type(input,'   ')
  expect(screen.getByRole('button',{name:'Speichern'}).hasAttribute('disabled')).toBe(true)

  // Umbenennen mit Sonderzeichen und Leerzeichen
  await user.clear(input)
  await user.type(input,'  Morgen & Abend  ')
  await user.click(screen.getByRole('button',{name:'Speichern'}))

  await waitFor(()=>expect(screen.getByText('Morgen & Abend')).toBeTruthy())
  expect(set).toHaveBeenCalledWith('sheet:morgen',expect.objectContaining({
    id:'sheet:morgen',
    title:'Morgen & Abend',
    xml:expect.stringContaining('<work-title>Morgen &amp; Abend</work-title>'),
  }))

  // 1. Duplizieren -> (Kopie)
  await user.click(screen.getByLabelText('Morgen & Abend verwalten'))
  await user.click(await screen.findByRole('button',{name:'Duplizieren'}))
  await waitFor(()=>expect(screen.getByText('Morgen & Abend (Kopie)')).toBeTruthy())
  expect(setMany).toHaveBeenCalledTimes(1)

  // 2. Duplizieren -> (Kopie 2)
  await user.click(screen.getByLabelText('Morgen & Abend verwalten'))
  await user.click(await screen.findByRole('button',{name:'Duplizieren'}))
  await waitFor(()=>expect(screen.getByText('Morgen & Abend (Kopie 2)')).toBeTruthy())
  expect(setMany).toHaveBeenCalledTimes(2)
})
