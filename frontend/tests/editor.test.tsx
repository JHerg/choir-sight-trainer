import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi } from 'vitest'
import { entries, delMany } from 'idb-keyval'
import { BarEditor } from '../src/ui/BarEditor'
import { Library, type Piece } from '../src/ui/Library'
import { readEnsemble } from '../src/core/musicXmlParser'
import { scoreHit } from '../src/ui/scoreMarks'

vi.mock('idb-keyval',()=>({entries:vi.fn(),delMany:vi.fn(),get:vi.fn(async()=>undefined),set:vi.fn(),setMany:vi.fn()}))
const xml='<score-partwise><part-list/><part id="B"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'+
  '<note><pitch><step>G</step><octave>2</octave></pitch><duration>8</duration></note><note><rest/><duration>1</duration></note></measure></part></score-partwise>'
const piece:Piece={id:'sheet:one',xml,title:'Kanon',builtIn:false,report:{sourceFilename:'Kanon',manuallyVerified:false,
  pages:[{page:1,from:1,to:1}],flaggedMeasures:[{page:1,pageMeasure:1,measure:1,voiceId:'B',reason:'Taktsumme passt nicht zur Taktart'}]}}
it('zeigt den genauen alten Prüfgrund, schützt vor Bearbeitung und löscht die Pause nach Aktivierung',async()=>{
  const user=userEvent.setup()
  const props={piece,tracks:readEnsemble(xml).tracks,edit:vi.fn(),close:vi.fn(),marks:[],save:vi.fn(async()=>{}),
    at:{measure:1,track:'B-V1',index:1}}
  const view=render(<BarEditor {...props} editing={false}/>)
  expect(screen.getByText('Takt 1 hat 4,5 statt 4 Schläge')).toBeTruthy()
  expect(screen.queryByText('Löschen')).toBeNull()
  await user.click(screen.getByText('Korrektur aktivieren'))
  expect(props.edit).toHaveBeenCalledWith(true)
  view.rerender(<BarEditor {...props} editing/>)
  await user.click(screen.getByText('Löschen'))
  await user.click(screen.getByText('Fertig'))
  expect(props.save).toHaveBeenCalledWith(expect.objectContaining({xml:expect.not.stringContaining('<rest'),
    report:expect.objectContaining({flaggedMeasures:[],manuallyVerified:true})}),[])
  await waitFor(()=>expect(props.close).toHaveBeenCalledTimes(1))
})
it('verlangt eine Bestätigung und zeigt nur bei eigenen Stücken eine Verwaltungsaktion',async()=>{
  vi.mocked(entries).mockResolvedValue([[piece.id!,piece]])
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const user=userEvent.setup()
  render(<Library back={vi.fn()}/>)
  const manage=await screen.findByLabelText('Kanon verwalten')
  await user.click(manage)
  const remove=await screen.findByRole('button',{name:'Löschen'})
  await user.click(remove)
  expect(delMany).not.toHaveBeenCalled()
  await user.click(remove)
  await waitFor(()=>expect(screen.queryByText('Kanon')).toBeNull())
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(delMany).toHaveBeenCalledWith(['sheet:one','marks:sheet:one','choir-piece-v1:sheet:one'])
  expect(screen.queryByLabelText(/verwalten/)).toBeNull()
})
it('trifft eine Note im richtigen System ausschließlich bei aktivierter Fläche',()=>{
  const div=document.createElement('div')
  div.innerHTML='<svg><g id="osmd-m4-2"><g class="vf-stavenote"/><g class="vf-stavenote"><path/></g></g></svg>'
  const target=div.querySelector('path')!
  expect(scoreHit(target,0)).toBeUndefined()
  div.querySelector('g')!.insertAdjacentHTML('afterbegin','<rect class="edit-area"/>')
  expect(scoreHit(target,0)).toEqual({measure:5,staff:2,entry:1})
})
