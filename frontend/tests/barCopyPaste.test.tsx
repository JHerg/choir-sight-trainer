import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  clearBarBreathMarks,
  copyBar,
  createChoirSheet,
  insertBar,
  pasteBar,
} from '../src/core/choirEditor'
import { appendBar, createSheet, insertNote, inspectBar, splitTriplet } from '../src/core/editor'
import { changeExpression, expressionAt } from '../src/core/expression'
import { editLyric, lyricLine } from '../src/core/lyricEditor'
import { readEnsemble } from '../src/core/musicXmlParser'
import { setScoreReadOnly } from '../src/core/scoreAccess'
import type { ScoreAnnotation } from '../src/core/types'
import { BarPreview } from '../src/audio/barPreview'
import { NotePreview } from '../src/audio/notePreview'
import { BarEditor } from '../src/ui/BarEditor'
import type { Piece } from '../src/storage/pieces'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),delMany:vi.fn(),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{}),setMany:vi.fn(async()=>{})}))

beforeEach(()=>{
  vi.clearAllMocks()
})

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
})

function makeRichBassScore() {
  let xml=createSheet('Bass-Studie','bass',0,'4/4')
  // Takt 1: Halbe G2 (mit f) + doppelt punktierte Viertel A2 + 1/16 C3 (mit Fermate) + 2 Strophen
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'A',octave:2,alter:0},1.75)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:2},{step:'C',octave:3,alter:0},0.25)
  xml=changeExpression(xml,{track:'P1-V1',measure:1,index:0},'f')
  xml=changeExpression(xml,{track:'P1-V1',measure:1,index:0},'slur',1)
  xml=changeExpression(xml,{track:'P1-V1',measure:1,index:2},'fermata')
  xml=editLyric(xml,{track:'P1-V1',measure:1,index:0},'1','Hal')
  xml=editLyric(xml,{track:'P1-V1',measure:1,index:1},'1','le')
  xml=editLyric(xml,{track:'P1-V1',measure:1,index:0},'2','Lob')
  // Takt 2: Pause + Note
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},null,2)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:1},{step:'B',octave:2,alter:0},2)
  return xml
}

function makeSatbScore() {
  let xml=createChoirSheet('Morgenchor',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'G',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P2-V1',measure:1,index:0},{step:'E',octave:4,alter:0},4)
  xml=insertNote(xml,{track:'P3-V1',measure:1,index:0},{step:'G',octave:3,alter:0},4) // Tenor klingend G3
  xml=insertNote(xml,{track:'P4-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4) // Bass G2
  xml=insertBar(xml,2)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},{step:'D',octave:5,alter:0},4)
  xml=insertNote(xml,{track:'P2-V1',measure:2,index:0},{step:'F',octave:4,alter:0},4)
  xml=insertNote(xml,{track:'P3-V1',measure:2,index:0},{step:'C',octave:4,alter:0},4) // Tenor klingend C4
  xml=insertNote(xml,{track:'P4-V1',measure:2,index:0},{step:'C',octave:3,alter:0},4) // Bass C3
  return xml
}

it('kopiert Noten, doppelte Punktierung, Text/Strophen und Vortragszeichen im Bass (G2–C3) und erhält Takt-1-Attribute',()=>{
  const xml=makeRichBassScore()
  const clip1=copyBar(xml,{track:'P1-V1',measure:1})
  const pasted2=pasteBar(xml,{track:'P1-V1',measure:2},clip1)

  const bar2=inspectBar(pasted2,{track:'P1-V1',measure:2,index:0})
  expect(bar2.actual).toBe(4)
  expect(bar2.items.map(i=>i.beats)).toEqual([2,1.75,0.25])
  expect(bar2.items.map(i=>i.pitch?.step)).toEqual(['G','A','C'])
  const expr2=expressionAt(pasted2,{track:'P1-V1',measure:2,index:0})
  expect(expr2.dynamic).toBe('f')
  expect(expr2.slur).toBe(true)
  expect(expressionAt(pasted2,{track:'P1-V1',measure:2,index:2}).fermata).toBe(true)
  expect(lyricLine(pasted2,'P1-V1','1').notes.filter(n=>n.at.measure===2).map(n=>n.syllable?.text)).toEqual(['Hal','le',undefined])
  expect(lyricLine(pasted2,'P1-V1','2').notes.filter(n=>n.at.measure===2).map(n=>n.syllable?.text)).toEqual(['Lob',undefined,undefined])

  // Takt 2 in Takt 1 einfügen: <attributes> (Schlüssel, Tonart, Taktart) von Takt 1 bleiben erhalten!
  const clip2=copyBar(xml,{track:'P1-V1',measure:2})
  const pasted1=pasteBar(xml,{track:'P1-V1',measure:1},clip2)
  const bar1=inspectBar(pasted1,{track:'P1-V1',measure:1,index:0})
  expect(bar1.clef).toBe('bass')
  expect(bar1.expected).toBe(4)
  expect(bar1.items.map(i=>i.pitch)).toEqual([null,{step:'B',octave:2,alter:0}])
  expect(readEnsemble(pasted1).bars).toHaveLength(2)
})

it('bereinigt Haltebögen über Taktgrenzen sowohl beim Kopieren als auch in Nachbartakten beim Überschreiben',()=>{
  let xml=createSheet('Ties','treble',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},4)
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},{step:'C',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:1},{step:'G',octave:5,alter:0},2)
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:3,index:0},{step:'G',octave:5,alter:0},4)
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:4,index:0},{step:'E',octave:5,alter:0},4)
  // Haltebogen Takt 1 -> Takt 2 und Takt 2 -> Takt 3
  xml=changeExpression(xml,{track:'P1-V1',measure:1,index:0},'tie')
  xml=changeExpression(xml,{track:'P1-V1',measure:2,index:1},'tie')
  expect(expressionAt(xml,{track:'P1-V1',measure:1,index:0}).tie).toBe(true)
  expect(expressionAt(xml,{track:'P1-V1',measure:2,index:1}).tie).toBe(true)

  // Takt 2 kopieren & in Takt 4 einfügen -> keine offenen Haltebögen in Takt 4!
  const clip2=copyBar(xml,{track:'P1-V1',measure:2})
  const pasted4=pasteBar(xml,{track:'P1-V1',measure:4},clip2)
  expect(expressionAt(pasted4,{track:'P1-V1',measure:4,index:1}).tie).toBe(false)
  expect(pasted4.split('<measure number="4">')[1]).not.toContain('<tie')

  // Takt 4 in Takt 2 einfügen -> offene Haltebögen in Takt 1 und Takt 3 sauber entfernt!
  const clip4=copyBar(xml,{track:'P1-V1',measure:4})
  const pasted2=pasteBar(xml,{track:'P1-V1',measure:2},clip4)
  expect(expressionAt(pasted2,{track:'P1-V1',measure:1,index:0}).tie).toBe(false)
  expect(pasted2.split('<measure number="3">')[1]).not.toContain('<tie')
})

it('skaliert unterschiedliche divisions (Triole), weist abweichende Taktarten ab, erhält andere SATB-Stimmen und bleibt bei leeren Takten valide',()=>{
  // Triole in Takt 1 (divisions wird hochskaliert) -> in Takt 2 einfügen
  let xml=createSheet('Triole','treble',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},1)
  xml=splitTriplet(xml,{track:'P1-V1',measure:1,index:0})
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:3},{step:'G',octave:5,alter:0},3)
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},{step:'E',octave:5,alter:0},4)
  const triClip=copyBar(xml,{track:'P1-V1',measure:1})
  const pastedTri=pasteBar(xml,{track:'P1-V1',measure:2},triClip)
  expect(inspectBar(pastedTri,{track:'P1-V1',measure:2,index:0}).actual).toBe(4)

  // Abweichende Taktart (4/4 -> 3/4) sauber abweisen
  let threeFour=createSheet('Walzer','bass',0,'3/4')
  threeFour=insertNote(threeFour,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},3)
  expect(()=>pasteBar(threeFour,{track:'P1-V1',measure:1},triClip)).toThrow(/Taktart passt nicht: 4\/4 kann nicht in 3\/4/)

  // SATB: Sopran kopieren lässt Alt, Tenor (G3/C4) und Bass (G2/C3) unberührt
  const satb=makeSatbScore()
  const sopClip=copyBar(satb,{track:'P1-V1',measure:1})
  const satbPasted=pasteBar(satb,{track:'P1-V1',measure:2},sopClip)
  const ens=readEnsemble(satbPasted)
  expect(ens.tracks.find(t=>t.id==='P1-V1')!.notes.filter(n=>n.measure===2).map(n=>n.midi)).toEqual([72,79]) // C5, G5
  expect(ens.tracks.find(t=>t.id==='P3-V1')!.notes.filter(n=>n.measure===2).map(n=>n.midi)).toEqual([60]) // Tenor C4
  expect(ens.tracks.find(t=>t.id==='P4-V1')!.notes.filter(n=>n.measure===2).map(n=>n.midi)).toEqual([48]) // Bass C3

  // Leeren Takt (nur chorraum-fill-) kopieren und in gefüllten Takt einfügen bleibt valide
  const withEmpty=insertBar(satb,3)
  const emptyClip=copyBar(withEmpty,{track:'P1-V1',measure:3})
  expect(emptyClip.items).toHaveLength(0)
  const clearedSop2=pasteBar(withEmpty,{track:'P1-V1',measure:2},emptyClip)
  expect(inspectBar(clearedSop2,{track:'P1-V1',measure:2,index:0}).items).toHaveLength(0)
  expect(readEnsemble(clearedSop2).bars).toHaveLength(3)

  // Atemzeichen-Bereinigung erhält Taktnotizen und Lesezeichen
  const marks:ScoreAnnotation[]=[
    {id:'1',type:'pencil_note',measure:2,label:'Leise'},
    {id:'2',type:'bookmark',measure:2,label:'Refrain'},
    {id:'3',type:'breath_mark',measure:2,noteId:'P1-V1:0',label:'V'},
    {id:'4',type:'breath_mark',measure:2,noteId:'P4-V1:0',label:'V'},
  ]
  expect(clearBarBreathMarks(marks,'P1-V1',2).map(m=>m.id)).toEqual(['1','2','4'])
})

it('kopiert und fügt im BarEditor mit Statusmeldung, Audio-Stopp, Undo und X-Schutz ein und sperrt bei readOnly',async()=>{
  const stopBar=vi.spyOn(BarPreview.prototype,'stop').mockImplementation(()=>{})
  const stopNote=vi.spyOn(NotePreview.prototype,'stop').mockImplementation(()=>{})
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false)
  const user=userEvent.setup()

  const xml=makeSatbScore()
  const piece:Piece={id:'sheet:satb',title:'Morgenchor',xml,builtIn:false}
  const initialMarks:ScoreAnnotation[]=[
    {id:'n1',type:'pencil_note',measure:2,label:'Achtung'},
    {id:'b1',type:'breath_mark',measure:2,noteId:'P1-V1:0',label:'V'},
  ]
  const close=vi.fn()
  const save=vi.fn(async()=>{})
  render(
    <BarEditor
      piece={piece}
      tracks={readEnsemble(xml).tracks}
      marks={initialMarks}
      editing
      edit={vi.fn()}
      save={save}
      close={close}
      at={{track:'P1-V1',measure:1,index:0}}
    />,
  )

  const menu=screen.getByLabelText('Stimmen und Takt') as HTMLSelectElement
  // Einfügen zunächst deaktiviert
  expect((menu.querySelector('option[value="paste"]') as HTMLOptionElement).disabled).toBe(true)

  // Takt 1 kopieren
  await user.selectOptions(menu,'copy')
  expect(screen.getByText('Takt 1 kopiert.')).toBeTruthy()
  expect((menu.querySelector('option[value="paste"]') as HTMLOptionElement).disabled).toBe(false)
  expect(menu.querySelector('option[value="paste"]')!.textContent).toBe('In diesen Takt einfügen (S, Takt 1)')

  // Zu Takt 2 wechseln und einfügen
  await user.click(screen.getByRole('button',{name:'Nächster Takt'}))
  stopBar.mockClear()
  stopNote.mockClear()
  await user.selectOptions(screen.getByLabelText('Stimmen und Takt'),'paste')
  expect(stopBar).toHaveBeenCalled()
  expect(stopNote).toHaveBeenCalled()
  expect(screen.getByText('Takt 1 eingefügt.')).toBeTruthy()

  // X fragt nach (ungespeicherte Änderungen)
  await user.click(screen.getByRole('button',{name:'Schließen'}))
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()

  // Rückgängig stellt alten Takt 2 samt Atemzeichen wieder her
  await user.click(screen.getByRole('button',{name:'Rückgängig'}))
  await user.click(screen.getByRole('button',{name:'Fertig'}))
  expect(save).toHaveBeenCalledWith(expect.anything(),initialMarks)

  // Schutz bei readOnly: true (auch SATB!)
  cleanup()
  const locked:Piece={...piece,xml:setScoreReadOnly(xml,true),readOnly:true}
  render(
    <BarEditor
      piece={locked}
      tracks={readEnsemble(xml).tracks}
      marks={[]}
      editing
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      close={vi.fn()}
      at={{track:'P1-V1',measure:1,index:0}}
    />,
  )
  expect(screen.queryByLabelText('Stimmen und Takt')).toBeNull()
  expect(screen.queryByLabelText('Takt')).toBeNull()
})
