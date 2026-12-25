import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { entries, get, set, setMany } from 'idb-keyval'
import { appendBar, createSheet, insertNote } from '../src/core/editor'
import { createChoirSheet } from '../src/core/choirEditor'
import { readEnsemble } from '../src/core/musicXmlParser'
import {
  findMatchingVersion,
  isScoreReadOnly,
  normalizePieceTitle,
  reconcileLoop,
  reconcileMarks,
  setScoreReadOnly,
} from '../src/core/scoreAccess'
import type { ScoreAnnotation } from '../src/core/types'
import {
  duplicatePiece,
  editablePiece,
  ownPiece,
  renamePiece,
  replacePieceVersion,
  savePiece,
  type Piece,
} from '../src/storage/pieces'
import { buildBackup, parseBackup, type LibraryRows } from '../src/storage/libraryBackup'
import { musicFile } from '../src/ui/libraryFiles'
import * as libraryFiles from '../src/ui/libraryFiles'
import { PieceMenu } from '../src/ui/PieceTools'
import { BarEditor } from '../src/ui/BarEditor'
import { Library } from '../src/ui/Library'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),delMany:vi.fn(),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{}),setMany:vi.fn(async()=>{})}))
vi.mock('../src/ui/ScoreView',()=>({
  ScoreView:({ready}:{ready:(v:boolean)=>void})=>{
    useEffect(()=>{ready(true)},[ready])
    return <div data-testid="mock-score"/>
  },
}))

function readFileText(file:File):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result??''))
    reader.onerror=()=>reject(reader.error)
    reader.readAsText(file)
  })
}

function makeXmlFile(xml:string,name:string) {
  const file=new File([xml],name,{type:'application/xml'})
  Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode(xml).buffer})
  return file
}

beforeEach(()=>{
  vi.clearAllMocks()
})

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
})

function makeBassScore(title='Morgenchor',bars=4) {
  let xml=createSheet(title,'bass',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4)
  for (let m=2;m<=bars;m++) {
    xml=appendBar(xml)
    xml=insertNote(xml,{track:'P1-V1',measure:m,index:0},{step:'C',octave:3,alter:0},4)
  }
  return xml
}

function makeSopranoScore(title='Abendlied',bars=2) {
  let xml=createSheet(title,'treble',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'G',octave:5,alter:0},2)
  for (let m=2;m<=bars;m++) {
    xml=appendBar(xml)
    xml=insertNote(xml,{track:'P1-V1',measure:m,index:0},{step:'E',octave:5,alter:0},4)
  }
  return xml
}

function makeSatbScore(title='Chorstück') {
  let xml=createChoirSheet(title,0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:5,alter:0},4)
  xml=insertNote(xml,{track:'P2-V1',measure:1,index:0},{step:'C',octave:5,alter:0},4)
  xml=insertNote(xml,{track:'P3-V1',measure:1,index:0},{step:'G',octave:3,alter:0},4)
  xml=insertNote(xml,{track:'P4-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4)
  return xml
}

it('setzt, liest und entfernt chorraum-access sauber im MusicXML (Bass & Sopran) und erhält Fremdfelder',()=>{
  const bass=makeBassScore()
  const soprano=makeSopranoScore()
  expect(isScoreReadOnly(bass)).toBe(false)
  expect(isScoreReadOnly(soprano)).toBe(false)

  const lockedBass=setScoreReadOnly(bass,true)
  expect(lockedBass).toContain('<miscellaneous-field name="chorraum-access">readonly</miscellaneous-field>')
  expect(isScoreReadOnly(lockedBass)).toBe(true)
  expect(readEnsemble(lockedBass).notes[0]!.midi).toBe(43) // G2

  const withForeign=lockedBass.replace(
    '</miscellaneous>',
    '<miscellaneous-field name="musescore-id">42</miscellaneous-field></miscellaneous>',
  )
  const unlocked=setScoreReadOnly(withForeign,false)
  expect(isScoreReadOnly(unlocked)).toBe(false)
  expect(unlocked).not.toContain('chorraum-access')
  expect(unlocked).toContain('musescore-id')
  expect(unlocked).toContain('<software>Chorraum</software>')

  const lockedSoprano=setScoreReadOnly(soprano,true)
  expect(isScoreReadOnly(lockedSoprano)).toBe(true)
  expect(readEnsemble(lockedSoprano).notes.map(n=>n.midi)).toEqual([72,79,76]) // C5, G5, E5
  const cleanSoprano=setScoreReadOnly(lockedSoprano,false)
  expect(cleanSoprano).not.toContain('<miscellaneous>')
})

it('erkennt neue Fassungen per normalisiertem Titel ohne (Kopie) zu überschreiben und bereinigt Markierungen/Loops',()=>{
  const v1=makeBassScore('Morgenchor',4)
  const v2=makeBassScore('Morgenchor',2)
  const copy={id:'sheet:copy',title:'Morgenchor (Kopie)',xml:v1}
  const orig={id:'sheet:orig',title:'  Morgenchor  ',xml:v1}

  expect(normalizePieceTitle('  Morgen   Chor ')).toBe('morgen chor')
  expect(findMatchingVersion([copy,orig],'morgenchor',v2)).toBe(orig)
  expect(findMatchingVersion([copy],'Morgenchor',v2)).toBeUndefined()
  expect(findMatchingVersion([orig],'Morgenchor',v1)).toBeUndefined()

  const marks:ScoreAnnotation[]=[
    {id:'1',type:'bookmark',measure:1,label:'Start'},
    {id:'2',type:'pencil_note',measure:2,label:'Leise'},
    {id:'3',type:'pencil_note',measure:3,label:'Weg 1'},
    {id:'4',type:'breath_mark',measure:4,label:'V'},
  ]
  const rec=reconcileMarks(marks,2)
  expect(rec.kept.map(m=>m.measure)).toEqual([1,2])
  expect(rec.removedCount).toBe(2)

  // Loop vollständig hinter Taktzahl -> sauber zurücksetzen
  expect(reconcileLoop(5,8,4)).toEqual({from:1,to:undefined})
  // Nur to ragt hinaus -> begrenzen
  expect(reconcileLoop(2,6,4)).toEqual({from:2,to:4})
  // Gültiger Loop bleibt unverändert
  expect(reconcileLoop(2,3,4)).toEqual({from:2,to:3})
})

it('schützt readOnly-Stücke bei rename/save, hebt Sperre beim Duplizieren auf und erhält readOnly in JSON-Backups',async()=>{
  const lockedXml=setScoreReadOnly(makeBassScore('Choral',4),true)
  const locked:Piece={id:'sheet:lock',title:'Choral',xml:lockedXml,builtIn:false,readOnly:true}
  expect(ownPiece(locked)).toBe(true)
  expect(editablePiece(locked)).toBe(false)

  await expect(renamePiece(locked,'Neu')).rejects.toThrow()
  await expect(savePiece(locked,[])).rejects.toThrow()

  // Weiter-Export eines bereits schreibgeschützten Stücks behält XML-Feld
  const exportedText=await readFileText(musicFile(locked))
  expect(isScoreReadOnly(exportedText)).toBe(true)

  // Duplizieren entsperrt Kopie inkl. XML
  const copy=await duplicatePiece(locked,['Choral'])
  expect(copy.readOnly).toBeUndefined()
  expect(editablePiece(copy)).toBe(true)
  expect(isScoreReadOnly(copy.xml)).toBe(false)

  // JSON-Backup bewahrt readOnly
  const rows:LibraryRows=[['sheet:lock',locked],['marks:sheet:lock',[]]]
  const json=JSON.stringify(buildBackup(rows))
  const parsed=parseBackup(json)
  expect(parsed[0]!.piece.readOnly).toBe(true)
})

it('ersetzt bestehende Fassung, übernimmt gültige Markierungen/Settings und aktualisiert readOnly sowie Scan-Report',async()=>{
  const v1=makeBassScore('Morgenchor',4)
  const v2=setScoreReadOnly(makeBassScore('Morgenchor',2),true)
  const existing:Piece={
    id:'sheet:orig',title:'Morgenchor',xml:v1,builtIn:false,
    scanVoice:'bass',scanScope:'all',
    report:{sourceFilename:'scan.pdf',manuallyVerified:false,pages:[{page:1,from:1,to:4}],flaggedMeasures:[]},
  }
  const marks:ScoreAnnotation[]=[
    {id:'m1',type:'pencil_note',measure:2,label:'Atem'},
    {id:'m2',type:'bookmark',measure:4,label:'Schluss'},
  ]
  vi.mocked(get).mockImplementation(async(key:unknown)=>{
    if (key==='marks:sheet:orig') return marks
    if (key==='choir-piece-v1:sheet:orig') return {from:3,to:4,transpose:2,record:true}
    return undefined
  })

  const res=await replacePieceVersion(existing,{title:'Morgenchor',xml:v2,readOnly:true},readEnsemble(v2))
  expect(res.piece.id).toBe('sheet:orig')
  expect(res.piece.readOnly).toBe(true)
  expect(res.piece.report).toBeUndefined()
  expect(res.piece.scanVoice).toBeUndefined()
  expect(res.keptMarks).toBe(1)
  expect(res.removedMarks).toBe(1)

  const writes=vi.mocked(setMany).mock.calls[0]![0] as [string,unknown][]
  expect(writes[1]).toEqual(['marks:sheet:orig',[{id:'m1',type:'pencil_note',measure:2,label:'Atem'}]])
  // Loop 3..4 auf 2 Takten -> komplett hinter Taktzahl -> zurückgesetzt auf from: 1, to: undefined; transpose & record bleiben!
  expect(writes[2]).toEqual(['choir-piece-v1:sheet:orig',expect.objectContaining({from:1,to:undefined,transpose:2,record:true})])
})

it('zeigt Export-Auswahl bei bearbeitbaren Stücken und exportiert schreibgeschützte Stücke direkt',async()=>{
  const dlSpy=vi.spyOn(libraryFiles,'download').mockImplementation(()=>{})
  const user=userEvent.setup()

  const editable:Piece={id:'sheet:ed',title:'Sopran',xml:makeSopranoScore(),builtIn:false}
  const score=readEnsemble(editable.xml)
  render(
    <PieceMenu
      piece={editable}
      marks={[]}
      editing={false}
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      jump={vi.fn()}
      disabled={false}
      xml={score.xml}
      tracks={[score.active]}
      selection={{active:score.active,all:false,transpose:0,showLyrics:true}}
    />,
  )

  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(await screen.findByRole('button',{name:'MusicXML exportieren'}))
  await user.click(await screen.findByRole('button',{name:/Schreibgeschützt/}))
  expect(dlSpy).toHaveBeenCalledTimes(1)
  const exported=await readFileText(dlSpy.mock.calls[0]![0])
  expect(isScoreReadOnly(exported)).toBe(true)

  cleanup()
  dlSpy.mockClear()

  const ro:Piece={...editable,xml:setScoreReadOnly(editable.xml,true),readOnly:true}
  render(
    <PieceMenu
      piece={ro}
      marks={[]}
      editing={false}
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      jump={vi.fn()}
      disabled={false}
      xml={score.xml}
      tracks={[score.active]}
      selection={{active:score.active,all:false,transpose:0,showLyrics:true}}
    />,
  )
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  expect(await screen.findByText(/Schreibgeschützt/)).toBeTruthy()
  expect(screen.getByRole('button',{name:'Bleistift & Lesezeichen'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Bearbeiten'})).toBeNull()
  await user.click(screen.getByRole('button',{name:'MusicXML exportieren'}))
  expect(dlSpy).toHaveBeenCalledTimes(1)
  expect(isScoreReadOnly(await readFileText(dlSpy.mock.calls[0]![0]))).toBe(true)
})

it('sperrt im BarEditor bei readOnly-SATB Noten, Text, Vortrag und Takt-Menü, lässt Notizen und Takt-Vorhören offen',()=>{
  const satb=setScoreReadOnly(makeSatbScore(),true)
  const ro:Piece={id:'sheet:satb',title:'Chorstück',xml:satb,builtIn:false,readOnly:true}
  render(
    <BarEditor
      piece={ro}
      tracks={readEnsemble(satb).tracks}
      marks={[]}
      editing
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      close={vi.fn()}
      at={{track:'P4-V1',measure:1,index:0}}
    />,
  )
  expect(screen.getByRole('button',{name:'Noten'}).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button',{name:'Text'}).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button',{name:'Vortrag'}).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button',{name:'Notizen'}).hasAttribute('disabled')).toBe(false)
  expect(screen.queryByLabelText('Stimmen und Takt')).toBeNull()
  expect(screen.queryByLabelText('Takt')).toBeNull()
  expect(screen.getByText(/Schreibgeschützt · Chorstück/)).toBeTruthy()
  expect(screen.getByRole('button',{name:'Takt vorhören'}).hasAttribute('disabled')).toBe(false)
})

it('bietet beim Import einer neuen Fassung Ersetzen mit Markierungsübernahme, Neu anlegen und Abbrechen an',async()=>{
  const v1=makeBassScore('Morgenchor',4)
  const v2=makeBassScore('Morgenchor',2)
  const existing:Piece={id:'sheet:morgen',title:'Morgenchor',xml:v1,builtIn:false}
  const lockedExisting:Piece={id:'sheet:locked',title:'Gesperrt',xml:setScoreReadOnly(makeSopranoScore('Gesperrt'),true),builtIn:false,readOnly:true}
  vi.mocked(entries).mockResolvedValue([[existing.id!,existing],[lockedExisting.id!,lockedExisting]])
  vi.mocked(get).mockImplementation(async(key:unknown)=>{
    if (key==='marks:sheet:morgen') return [
      {id:'m1',type:'pencil_note',measure:1,label:'Piano'},
      {id:'m2',type:'bookmark',measure:4,label:'Alt'},
    ]
    return undefined
  })

  const user=userEvent.setup()
  const {container}=render(<Library back={vi.fn()}/>)
  await screen.findByText('Morgenchor')

  // Schreibgeschütztes Stück im ···-Menü: kein Umbenennen, aber Duplizieren erlaubt
  await user.click(screen.getByLabelText('Gesperrt verwalten'))
  expect(screen.queryByRole('button',{name:'Umbenennen'})).toBeNull()
  expect(await screen.findByRole('button',{name:'Duplizieren'})).toBeTruthy()
  await user.click(screen.getByRole('button',{name:'Schließen'}))

  // Neue Fassung von Morgenchor (kürzer: 2 Takte statt 4) importieren
  const input=container.querySelector('input[type="file"]') as HTMLInputElement
  const newFile=makeXmlFile(v2,'Morgenchor.musicxml')
  fireEvent.change(input,{target:{files:[newFile]}})

  expect(await screen.findByText('Neue Fassung erkannt')).toBeTruthy()
  const replaceBtn=screen.getByRole('button',{name:'Bestehendes Stück ersetzen & Markierungen behalten'})
  expect(screen.getByRole('button',{name:'Als neues Stück anlegen'})).toBeTruthy()
  await user.click(replaceBtn)

  await waitFor(()=>expect(screen.getByText(/1 Markierung übernommen, 1 außerhalb der neuen Taktzahl entfernt/)).toBeTruthy())
})

it('zeigt Ersetzen-Dialog auch bei 0 Markierungen, legt auf Wunsch neu an und importiert fremde Titel direkt',async()=>{
  const v1=makeSopranoScore('Abendlied',2)
  const v2=makeSopranoScore('Abendlied',3)
  const unrelated=makeBassScore('Neues Lied',2)
  const existing:Piece={id:'sheet:abend',title:'Abendlied',xml:v1,builtIn:false}
  vi.mocked(entries).mockResolvedValue([[existing.id!,existing]])
  vi.mocked(get).mockResolvedValue(undefined)

  const user=userEvent.setup()
  const {container}=render(<Library back={vi.fn()}/>)
  await screen.findByText('Abendlied')

  const input=container.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input,{target:{files:[makeXmlFile(v2,'Abendlied.musicxml')]}})

  expect(await screen.findByText('Neue Fassung erkannt')).toBeTruthy()
  expect(screen.getByRole('button',{name:'Bestehendes Stück ersetzen'})).toBeTruthy()
  await user.click(screen.getByRole('button',{name:'Als neues Stück anlegen'}))

  await waitFor(()=>expect(set).toHaveBeenCalledTimes(1))
  expect(await screen.findByText('Abendlied')).toBeTruthy()
  await user.click(screen.getByLabelText('Zur Bibliothek'))

  // Fremder Titel importiert direkt ohne Dialog
  const input2=container.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input2,{target:{files:[makeXmlFile(unrelated,'Neues Lied.musicxml')]}})
  await waitFor(()=>expect(set).toHaveBeenCalledTimes(2))
  expect(screen.queryByText('Neue Fassung erkannt')).toBeNull()
})
