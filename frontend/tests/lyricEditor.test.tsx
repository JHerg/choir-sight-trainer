import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { BarEditor } from '../src/ui/BarEditor'
import { firstPosition } from '../src/core/editor'
import { lyricLine } from '../src/core/lyricEditor'
import { readEnsemble } from '../src/core/musicXmlParser'
import { buildBackup, parseBackup } from '../src/storage/libraryBackup'
import type { Piece } from '../src/storage/pieces'

const rest='<note><rest/><duration>1</duration></note>'
const tone='<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration></note>'
const sheet='<score-partwise><part id="P1"><measure number="1">'+tone+rest+tone+'</measure>'+
  '<measure number="2">'+rest+'</measure><measure number="3">'+rest+tone+tone+'</measure></part></score-partwise>'
const mark={id:'a',type:'pencil_note' as const,measure:1,label:'Piano'}
const button=(name:string)=>screen.getByRole('button',{name})
const input=()=>screen.getByLabelText('Silbe') as HTMLInputElement
const lyrics=(xml:string,verse='1')=>lyricLine(xml,'P1-V1',verse).notes.map(n=>n.syllable)
async function setup(xml=sheet,index=0) {
  const save=vi.fn(async(_next:Piece)=>{})
  const user=userEvent.setup()
  const piece={id:'sheet:one',xml,title:'Lied',builtIn:false}
  render(<BarEditor at={{...firstPosition,index}} piece={piece} showLyrics={false} tracks={[{id:'P1-V1',label:'Stimme'}]}
    marks={[mark]} editing edit={vi.fn()} save={save} close={vi.fn()}/>)
  const click=(name:string)=>user.click(button(name))
  await click('Text')
  async function finish() {
    await click('Fertig')
    await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.objectContaining({id:piece.id}),[mark]))
    return save.mock.calls[0]![0]
  }
  return {user,click,finish}
}

it('schreibt per Tastatur über Pausen, erhält den Fokus und speichert auch die letzte offene Silbe',async()=>{
  const {user,finish}=await setup()
  expect(screen.getByText(/ausgeblendet/)).toBeTruthy()
  const field=input()
  for (const [k,v] of Object.entries({lang:'de',autocorrect:'off',autocapitalize:'off',spellcheck:'false'}))
    expect(field.getAttribute(k)).toBe(v)
  await user.type(field,'Tag ')
  expect(button('Position 3 · C5').getAttribute('aria-pressed')).toBe('true')
  await user.keyboard('Wun-')
  expect(screen.getByText('Takt 3')).toBeTruthy()
  expect(document.activeElement).toBe(field)
  await user.keyboard('der-bar')
  expect(screen.getByText('der-')).toBeTruthy()
  const saved=await finish()
  expect(lyrics(saved.xml).map(n=>n?.syllabic)).toEqual(['single','begin','middle','end'])
  const backup=buildBackup([[saved.id!,saved],['marks:'+saved.id,[mark]]])
  const restored=parseBackup(JSON.stringify(backup))[0]!
  expect(restored.annotations).toEqual([mark])
  expect(readEnsemble(restored.piece.xml).notes.filter(n=>n.midi!==null).map(n=>n.lyric)).toEqual(['Tag','Wun','der','bar'])
})
it('unterstützt Halten, Unterstrich, Navigation und das Löschen mit Rückgängig',async()=>{
  const {user,click,finish}=await setup()
  await user.type(input(),'Ah_')
  expect(screen.getByText('Ah_')).toBeTruthy()
  await user.keyboard('Oh')
  await click('Halten')
  expect(screen.getByText('Takt 3')).toBeTruthy()
  await click('Zurück')
  expect(input().value).toBe('Oh')
  await click('Silbe löschen')
  expect(input().value).toBe('')
  await click('Rückgängig')
  expect(input().value).toBe('Oh')
  await click('Weiter')
  expect(screen.getByText('Takt 3')).toBeTruthy()
  expect(lyrics((await finish()).xml).slice(0,2).map(n=>n?.extend)).toEqual([true,true])
})

it('merkt sich die letzte klingende Note und stellt auch eine frisch eingegebene Silbe wieder her',async()=>{
  const {user,click,finish}=await setup(sheet,2)
  await click('Noten')
  await click('Position 2 · Pause')
  await click('Text')
  expect(button('Position 3 · C5').getAttribute('aria-pressed')).toBe('true')
  await user.type(input(),'Ton')
  await click('Silbe löschen')
  await click('Rückgängig')
  expect(input().value).toBe('Ton')
  expect(lyrics((await finish()).xml)[1]?.text).toBe('Ton')
})
it('lädt vorhandene Silben, wechselt und ergänzt Strophen ohne Überschreiben',async()=>{
  const xml=sheet.replaceAll('</note>','<lyric number="1"><text>La</text></lyric><lyric number="4"><text>Lu</text></lyric></note>')
  const {user,click,finish}=await setup(xml,2)
  expect(input().value).toBe('La')
  expect(button('Position 3 · C5').getAttribute('aria-pressed')).toBe('true')
  await click('Position 1 · C5')
  await user.selectOptions(screen.getByLabelText('Strophe'),'4')
  expect(input().value).toBe('Lu')
  await click('Strophe hinzufügen')
  expect(input().value).toBe('')
  fireEvent.change(input(),{target:{value:'Li-'}})
  await user.type(input(),'la')
  await click('Notizen')
  await click('Text')
  expect(input().value).toBe('la')
  const result=await finish()
  for (const verse of ['1','4']) expect(lyrics(result.xml,verse)).toEqual(lyrics(xml,verse))
  expect(lyrics(result.xml,'5').map(n=>n?.text)).toEqual(['Li','la',undefined,undefined])
})
it('zeigt den Hinweis bei leeren Takten, überspringt Pausen und springt zurück zur ersten Note',async()=>{
  const {click}=await setup(sheet,1)
  expect(button('Position 1 · C5').getAttribute('aria-pressed')).toBe('true')
  await click('Nächster Takt')
  expect(screen.getByText(/nur Pausen/)).toBeTruthy()
  expect(screen.queryByLabelText('Silbe')).toBeNull()
  await click('Nächster Takt')
  expect(button('Position 2 · C5').getAttribute('aria-pressed')).toBe('true')
  await click('Zurück')
  expect(screen.getByText('Takt 1')).toBeTruthy()
})

it('löscht eine Strophe erst nach Bestätigung und kann sie wiederherstellen',async()=>{
  const xml=sheet.replaceAll(tone,tone.replace('</note>','<lyric number="1"><text>La</text></lyric><lyric number="2"><text>Lu</text></lyric></note>'))
  const {user,click,finish}=await setup(xml)
  const select=screen.getByLabelText('Strophe')
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  await user.selectOptions(select,'2')
  await user.selectOptions(select,'')
  expect(input().value).toBe('Lu')
  await user.selectOptions(select,'')
  expect(input().value).toBe('La')
  await click('Rückgängig')
  expect(input().value).toBe('Lu')
  await user.selectOptions(select,'')
  expect(confirm).toHaveBeenCalledTimes(3)
  const edited=await finish()
  expect(lyrics(edited.xml)).toEqual(lyrics(xml))
  expect(edited.xml).not.toContain('Lu')
})
it('springt per Tab und Shift+Tab über Pausen und Taktgrenzen, markiert Text und verlässt per Escape oder Rand-Tab',async()=>{
  const {user,finish}=await setup()
  const field=input()
  await user.click(field)
  // 1. Note in Takt 1 tippen -> Tab überspringt Pause -> landet auf Position 3 in Takt 1
  await user.type(field,'Eins')
  await user.keyboard('{Tab}')
  expect(document.activeElement).toBe(field)
  expect(button('Position 3 · C5').getAttribute('aria-pressed')).toBe('true')
  // 2. Note tippen -> Tab überspringt reinen Pausentakt 2 -> landet in Takt 3 auf erster singbarer Note
  await user.type(field,'Zwei')
  await user.keyboard('{Tab}')
  expect(document.activeElement).toBe(field)
  expect(screen.getByText('Takt 3')).toBeTruthy()
  expect(button('Position 2 · C5').getAttribute('aria-pressed')).toBe('true')
  await user.type(field,'Drei')
  // Shift+Tab springt über Pausentakt 2 zurück in Takt 1 und markiert bestehenden Text „Zwei“
  await user.keyboard('{Shift>}{Tab}{/Shift}')
  expect(document.activeElement).toBe(field)
  expect(screen.getByText('Takt 1')).toBeTruthy()
  expect(field.value).toBe('Zwei')
  expect(field.selectionStart).toBe(0)
  expect(field.selectionEnd).toBe(4)
  // Direktes Überschreiben des markierten Texts
  await user.keyboard('Neu')
  // Vorwärts bis zur allerletzten Note (Takt 3, Position 3)
  await user.keyboard('{Tab}{Tab}')
  expect(screen.getByText('Takt 3')).toBeTruthy()
  expect(button('Position 3 · C5').getAttribute('aria-pressed')).toBe('true')
  await user.type(field,'Vier')
  // Tab am Stückende speichert „Vier“ und lässt den Fokus ohne Fokus-Falle weiterwandern
  await user.keyboard('{Tab}')
  expect(document.activeElement).not.toBe(field)
  // Escape verlässt das Feld jederzeit und speichert vorher
  await user.click(field)
  await user.keyboard('Fünf{Escape}')
  expect(document.activeElement).not.toBe(field)
  const saved=await finish()
  expect(lyrics(saved.xml).map(n=>n?.text)).toEqual(['Eins','Neu','Drei','Fünf'])
})
