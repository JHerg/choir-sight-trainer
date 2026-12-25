import { beforeEach, expect, it, vi } from 'vitest'
import { delMany, get, set, setMany } from 'idb-keyval'
import { copyTitle, createSheet, firstPosition, insertNote, renameScoreXml } from '../src/core/editor'
import { readEnsemble } from '../src/core/musicXmlParser'
import { deletePiece, duplicatePiece, renamePiece, savePiece, type Piece } from '../src/storage/pieces'
import type { ScoreAnnotation } from '../src/core/types'

vi.mock('idb-keyval',()=>({delMany:vi.fn(),get:vi.fn(),set:vi.fn(),setMany:vi.fn()}))

const bassXml=insertNote(createSheet('Kanon','bass',0,'4/4'),firstPosition,{step:'G',octave:2,alter:0},4)
const piece:Piece={
  id:'sheet:one',
  xml:bassXml,
  title:'Kanon',
  builtIn:false,
  report:{
    sourceFilename:'Kanon.pdf',
    manuallyVerified:false,
    pages:[{page:1,from:1,to:1}],
    flaggedMeasures:[{page:1,pageMeasure:1,measure:1,voiceId:'P1',reason:'Prüfen'}],
  },
}

beforeEach(()=>{
  vi.clearAllMocks()
})

it('speichert Markierungen getrennt und löscht nur das gewählte Stück samt Einstellungen',async()=>{
  await savePiece(piece,[])
  expect(setMany).toHaveBeenCalledWith([['sheet:one',piece],['marks:sheet:one',[]]])
  await deletePiece(piece)
  expect(delMany).toHaveBeenCalledWith(['sheet:one','marks:sheet:one','choir-piece-v1:sheet:one'])
})

it('schützt Übungen und Demo auch bei direktem Aufruf',async()=>{
  for (const other of [{...piece,builtIn:true},{...piece,id:'demo:abend'},{...piece,id:undefined}]) {
    await expect(deletePiece(other)).rejects.toThrow()
    await expect(renamePiece(other,'Neu')).rejects.toThrow()
    await expect(duplicatePiece(other,[])).rejects.toThrow()
  }
  expect(delMany).not.toHaveBeenCalled()
  expect(set).not.toHaveBeenCalled()
  expect(setMany).not.toHaveBeenCalled()
})

it('escapet Sonderzeichen in work-title und movement-title sauber und weist leere Titel ab',()=>{
  const withMovement=bassXml.replace('</work>','</work><movement-title>Alt</movement-title>')
  const renamed=renameScoreXml(withMovement,'  A & B <Chor>  ')
  expect(renamed).toContain('<work-title>A &amp; B &lt;Chor&gt;</work-title>')
  expect(renamed).toContain('<movement-title>A &amp; B &lt;Chor&gt;</movement-title>')
  expect(readEnsemble(renamed).title).toBe('A & B <Chor>')

  const withoutWork=bassXml.replace(/<work>.*?<\/work>/,'')
  const addedWork=renameScoreXml(withoutWork,'Frühling')
  expect(readEnsemble(addedWork).title).toBe('Frühling')
  expect(()=>renameScoreXml(bassXml,'   ')).toThrow()
})

it('zählt Kopie-Titel sauber hoch und verhindert verschachtelte Kopie-Ketten',()=>{
  expect(copyTitle('Morgenchor',['Morgenchor'])).toBe('Morgenchor (Kopie)')
  expect(copyTitle('Morgenchor',['Morgenchor','Morgenchor (Kopie)'])).toBe('Morgenchor (Kopie 2)')
  expect(copyTitle('Morgenchor (Kopie)',['Morgenchor','Morgenchor (Kopie)'])).toBe('Morgenchor (Kopie 2)')
  expect(copyTitle('Morgenchor (Kopie 2)',['Morgenchor','Morgenchor (Kopie)','Morgenchor (Kopie 2)'])).toBe('Morgenchor (Kopie 3)')
})

it('benennt ein eigenes Stück in Metadaten und XML um und behält ID sowie Scan-Report',async()=>{
  const next=await renamePiece(piece,'  Abend & Nacht <SATB>  ')
  expect(next.id).toBe('sheet:one')
  expect(next.title).toBe('Abend & Nacht <SATB>')
  expect(next.report).toEqual(piece.report)
  expect(readEnsemble(next.xml).title).toBe('Abend & Nacht <SATB>')
  expect(set).toHaveBeenCalledWith('sheet:one',next)
  await expect(renamePiece(piece,'   ')).rejects.toThrow()
})

it('dupliziert ein Stück mit neuer ID, entkoppelten Markierungen, Einstellungen und Report',async()=>{
  const originalMarks:ScoreAnnotation[]=[{id:'m-1',type:'pencil_note',measure:1,label:'Leise'}]
  const originalSettings={from:1,to:1,transpose:2,record:false,custom:[{trackId:'P1-V1',volume:1,muted:false,solo:false,pan:0,instrument:'piano'}]}
  vi.mocked(get).mockImplementation(async(key:unknown)=>{
    if (key==='marks:sheet:one') return originalMarks
    if (key==='choir-piece-v1:sheet:one') return originalSettings
    return undefined
  })

  const copy=await duplicatePiece(piece,['Kanon','Kanon (Kopie)'])
  expect(copy.id).toMatch(/^sheet:/)
  expect(copy.id).not.toBe(piece.id)
  expect(copy.title).toBe('Kanon (Kopie 2)')
  expect(readEnsemble(copy.xml).title).toBe('Kanon (Kopie 2)')
  expect(copy.xml).not.toBe(piece.xml)
  expect(copy.report).toEqual(piece.report)
  expect(copy.report).not.toBe(piece.report)
  expect(copy.report?.flaggedMeasures[0]).not.toBe(piece.report?.flaggedMeasures[0])

  const calls=vi.mocked(setMany).mock.calls[0]?.[0] as [string,unknown][]
  expect(calls.map(([k])=>k)).toEqual([copy.id,'marks:'+copy.id,'choir-piece-v1:'+copy.id])

  const copiedMarks=calls[1]![1] as ScoreAnnotation[]
  expect(copiedMarks).toHaveLength(1)
  expect(copiedMarks[0]!.label).toBe('Leise')
  expect(copiedMarks[0]!.id).not.toBe('m-1')
  copiedMarks[0]!.label='Geändert'
  expect(originalMarks[0]!.label).toBe('Leise')

  const copiedSettings=calls[2]![1] as typeof originalSettings
  expect(copiedSettings).toEqual(originalSettings)
  copiedSettings.custom[0]!.volume=0.2
  expect(originalSettings.custom[0]!.volume).toBe(1)
})
