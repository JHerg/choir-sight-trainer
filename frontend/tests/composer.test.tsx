import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { get, set, setMany } from 'idb-keyval'
import { createSheet, firstPosition, insertNote, inspectBar, staffPitch } from '../src/core/editor'
import { readEnsemble } from '../src/core/musicXmlParser'
import { buildBackup, parseBackup } from '../src/storage/libraryBackup'
import { Library, type Piece } from '../src/ui/Library'
import { BarEditor } from '../src/ui/BarEditor'
import { NotePreview } from '../src/audio/notePreview'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{}),setMany:vi.fn(async()=>{})}))
const btn=(name:string)=>screen.getByRole('button',{name})
const tap=(name:string,line:number)=>fireEvent.click(btn(name),{detail:1,clientY:Math.round(150+(4-line)*300/22)})
const slot='Note am Taktende einsetzen'
const empty=createSheet('Lied','bass',-1,'4/4')
const piece={id:'sheet:one',xml:empty,title:'Lied',builtIn:false}
function editor(xml=empty) {
  const save=vi.fn(async(_next:Piece)=>{})
  const play=vi.spyOn(NotePreview.prototype,'play').mockResolvedValue()
  render(<BarEditor at={firstPosition} piece={{...piece,xml}} tracks={[{id:'P1-V1',label:'Stimme'}]} marks={[]}
    editing edit={vi.fn()} save={save} close={vi.fn()}/>)
  return {save,play}
}

it('öffnet nach vier Schritten ein gespeichertes Blatt und merkt sich den Schlüssel',async()=>{
  const values=new Map<IDBValidKey,unknown>()
  vi.mocked(set).mockImplementation(async(k,v)=>{values.set(k,v)})
  vi.mocked(get).mockImplementation(async k=>values.get(k) as never)
  const user=userEvent.setup()
  const start=async()=>{
    await user.click(btn('Neues Blatt'))
    expect(btn('Weiter').hasAttribute('disabled')).toBe(true)
    await user.type(screen.getByLabelText('Titel'),'Morgenlied')
    await user.click(btn('Weiter'))
  }
  render(<Library back={vi.fn()}/>)
  await start()
  await user.click(btn('Bassschlüssel tief'))
  await user.click(btn('Weiter'))
  await user.selectOptions(screen.getByLabelText('Tonart des Blatts'),'-2')
  await user.click(btn('Weiter'))
  await user.click(btn('6/8'))
  await user.click(btn('Blatt anlegen'))
  await screen.findByText('0 / 6 Schläge')
  const sheet=[...values.values()].find(v=>typeof v==='object') as Piece
  expect(sheet.title).toBe('Morgenlied')
  expect(inspectBar(sheet.xml,firstPosition)).toMatchObject({clef:'bass',fifths:-2,actual:0})
  const restored=parseBackup(JSON.stringify(buildBackup([...values])))
  expect(restored[0]?.piece.xml).toBe(sheet.xml)
  await user.click(btn('Fertig'))
  await screen.findByText('Morgenlied')
  expect(setMany).toHaveBeenCalled()
  await start()
  expect(btn('Bassschlüssel tief').getAttribute('aria-pressed')).toBe('true')
})
it('setzt und verschiebt auf Linie und Zwischenraum, hört vor und schaltet H/B samt Vorzeichen um',async()=>{
  const {play}=editor()
  const user=userEvent.setup()
  tap(slot,2)
  expect(play).toHaveBeenLastCalledWith(46)
  expect(btn('Ton vorhören').textContent).toBe('B2')
  expect(btn('♭').getAttribute('aria-pressed')).toBe('false')
  tap('Position 1 · B2',3)
  expect(play).toHaveBeenLastCalledWith(48)
  await user.click(btn('Einen Schritt höher'))
  expect(btn('Ton vorhören').textContent).toBe('D3')
  await user.click(btn('Einen Schritt tiefer'))
  await user.click(btn('Einen Schritt tiefer'))
  await user.click(btn('♮'))
  expect(btn('Ton vorhören').textContent).toBe('H2')
  await user.click(btn('♯'))
  expect(btn('Ton vorhören').textContent).toBe('H♯2')
  await user.click(btn('♭'))
  expect(btn('♭').getAttribute('aria-pressed')).toBe('true')
  await user.click(btn('♭'))
  expect(btn('♭').getAttribute('aria-pressed')).toBe('false')
  await user.click(btn('Ton vorhören'))
  expect(play).toHaveBeenLastCalledWith(46)
})
it('prüft vor und nach der Eingabe, setzt die Pause, löscht und macht über Taktgrenzen rückgängig',async()=>{
  const {save}=editor()
  const user=userEvent.setup()
  await user.click(btn('Viertel'))
  tap(slot,0)
  await user.click(btn('Punktiert'))
  tap(slot,2)
  await user.click(btn('Punktiert'))
  tap(slot,3)
  expect(btn('Halbe').hasAttribute('disabled')).toBe(true)
  tap(slot,4)
  await user.click(btn('Pause'))
  expect(screen.getByText('4 / 4 Schläge')).toBeTruthy()
  expect(screen.queryByLabelText(slot)).toBeNull()
  await user.click(btn('Löschen'))
  expect(screen.getByText('3,5 / 4 Schläge')).toBeTruthy()
  await user.click(btn('Rückgängig'))
  await user.click(btn('Takt hinzufügen'))
  expect(screen.getByText('Takt 2')).toBeTruthy()
  await user.click(btn('Rückgängig'))
  await user.click(btn('Fertig'))
  await waitFor(()=>expect(save).toHaveBeenCalled())
  const score=readEnsemble(save.mock.calls[0]![0].xml)
  expect(score.bars[0]?.beats).toBe(4)
  expect(score.notes.at(-1)).toMatchObject({midi:null,durationBeats:.5})
})
it('schiebt eine Note nach der Auswahl ein und erhält Silbe, Nummer und Notiz beim Speichern',async()=>{
  const lyric='<lyric number="2"><syllabic>end</syllabic><text>gen</text></lyric>'
  const one=insertNote(empty,firstPosition,staffPitch(0,'bass',0),1)
  const xml=insertNote(one,{...firstPosition,index:1},staffPitch(4,'bass',0),1).replace('</note></measure>',lyric+'</note></measure>')
  const {save}=editor(xml)
  const user=userEvent.setup()
  await user.click(btn('Einfügen'))
  await user.click(btn('Einen Schritt höher'))
  await user.click(btn('Notizen'))
  await user.type(screen.getByLabelText('Text der Markierung'),'Leise')
  await user.click(btn('Taktnotiz setzen'))
  await user.click(btn('Fertig'))
  expect(save).toHaveBeenCalledWith(expect.objectContaining({xml:expect.stringContaining(lyric)}),[expect.objectContaining({label:'Leise'})])
  expect(readEnsemble(save.mock.calls[0]![0].xml).notes.map(n=>n.midi)).toEqual([43,45,50])
})
