import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createChoirSheet, insertBar } from '../src/core/choirEditor'
import { appendBar, createSheet, insertNote, inspectBar } from '../src/core/editor'
import { readEnsemble } from '../src/core/musicXmlParser'
import { setScoreReadOnly } from '../src/core/scoreAccess'
import { readScoreSignature, updateScoreSignature } from '../src/core/scoreSignature'
import { BarPreview } from '../src/audio/barPreview'
import { NotePreview } from '../src/audio/notePreview'
import { PieceMenu } from '../src/ui/PieceTools'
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

function makeBassWithAccidentals() {
  let xml=createSheet('Bass','bass',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},1)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'F',octave:2,alter:1},1) // Fis2
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:2},{step:'F',octave:2,alter:0},1) // F2
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:3},{step:'C',octave:3,alter:0},1)
  return xml
}

function makeSatb34() {
  let xml=createChoirSheet('Morgenchor',0,'3/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},1)
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:1},{step:'G',octave:5,alter:0},2)
  xml=insertNote(xml,{track:'P2-V1',measure:1,index:0},{step:'E',octave:4,alter:0},3)
  xml=insertNote(xml,{track:'P3-V1',measure:1,index:0},{step:'G',octave:3,alter:0},3) // Tenor klingend G3
  xml=insertNote(xml,{track:'P4-V1',measure:1,index:0},{step:'G',octave:2,alter:0},3) // Bass G2
  return xml
}

it('ändert Tonart ohne klingende Töne zu verändern und gleicht Vorzeichen sauber ab (Bass G2–C3)',()=>{
  const xml=makeBassWithAccidentals()
  expect(readScoreSignature(xml,'P1-V1')).toMatchObject({fifths:0,meter:'4/4',clef:'bass'})

  const inG=updateScoreSignature(xml,{track:'P1-V1',fifths:1})
  expect(readScoreSignature(inG,'P1-V1').fifths).toBe(1)
  const ens=readEnsemble(inG)
  expect(ens.notes.map(n=>n.midi)).toEqual([43,42,41,48]) // G2, Fis2, F2, C3 unverändert
  // In G-Dur hat Fis kein <accidental>sharp</accidental>, F bekommt <accidental>natural</accidental>
  expect(inG).not.toContain('<accidental>sharp</accidental>')
  expect(inG).toContain('<accidental>natural</accidental>')

  // Unveränderte Werte -> gibt Original-XML zurück
  expect(updateScoreSignature(inG,{track:'P1-V1',fifths:1,meter:'4/4',clef:'bass'})).toBe(inG)
})

it('ändert Taktart synchron in SATB, lässt reine Ganztaktpausen beim Verkürzen durch und kürzt Fehlermeldung ab >5 Takten',()=>{
  const satb34=makeSatb34()
  // Verlängern: 3/4 -> 4/4 in allen 4 Stimmen
  const satb44=updateScoreSignature(satb34,{track:'P3-V1',meter:'4/4'})
  for (const id of ['P1-V1','P2-V1','P3-V1','P4-V1']) {
    expect(readScoreSignature(satb44,id).meter).toBe('4/4')
    expect(inspectBar(satb44,{track:id,measure:1,index:0}).expected).toBe(4)
  }
  expect(readEnsemble(satb44).tracks.find(t=>t.id==='P3-V1')!.notes[0]!.midi).toBe(55) // Tenor G3

  // Schlüssel nur für Tenor ändern (treble_8vb -> bass), Sopran/Alt/Bass bleiben unverändert
  const clefChanged=updateScoreSignature(satb34,{track:'P3-V1',clef:'bass'})
  expect(readScoreSignature(clefChanged,'P3-V1').clef).toBe('bass')
  expect(readScoreSignature(clefChanged,'P1-V1').clef).toBe('treble')
  expect(readScoreSignature(clefChanged,'P2-V1').clef).toBe('treble')
  expect(readScoreSignature(clefChanged,'P4-V1').clef).toBe('bass')
  expect(readEnsemble(clefChanged).tracks.find(t=>t.id==='P3-V1')!.notes[0]!.midi).toBe(55) // Klingend unverändert

  // Verkürzen mit reiner Ganztaktpause (4/4 -> 3/4) gelingt sauber!
  let withRest=createSheet('Pausen','treble',0,'4/4')
  withRest=insertNote(withRest,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},2)
  withRest=appendBar(withRest)
  withRest=insertNote(withRest,{track:'P1-V1',measure:2,index:0},null,4) // reine volle Pause in Takt 2
  const shortened=updateScoreSignature(withRest,{track:'P1-V1',meter:'3/4'})
  expect(readScoreSignature(shortened,'P1-V1').meter).toBe('3/4')
  expect(inspectBar(shortened,{track:'P1-V1',measure:2,index:0}).actual).toBe(3)
  expect(readEnsemble(shortened).bars).toHaveLength(2)

  // 7 zu volle Takte -> sauber gekürzte Meldung (erste 5 + „… und 2 weitere“)
  let seven=createSheet('Lang','treble',0,'4/4')
  seven=insertNote(seven,{track:'P1-V1',measure:1,index:0},{step:'G',octave:5,alter:0},4)
  for (let m=2;m<=7;m++) {
    seven=appendBar(seven)
    seven=insertNote(seven,{track:'P1-V1',measure:m,index:0},{step:'C',octave:5,alter:0},4)
  }
  expect(()=>updateScoreSignature(seven,{track:'P1-V1',meter:'3/4'}))
    .toThrow('Takt 1, Takt 2, Takt 3, Takt 4, Takt 5 … und 2 weitere sind zu voll für 3/4. Bitte kürze diese Takte zuerst.')
})

it('bewahrt importierte Sondertaktarten (3/8) und spätere Wechsel im Stück',()=>{
  const exotic='<score-partwise><part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list><part id="P1">'+
    '<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'+
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><type>quarter</type><dot/></note></measure>'+
    '<measure number="2"><attributes><key><fifths>-2</fifths></key></attributes>'+
    '<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>3</duration><type>quarter</type><dot/></note></measure></part></score-partwise>'
  const info=readScoreSignature(exotic,'P1-V1')
  expect(info).toMatchObject({fifths:0,meter:'3/8',clef:'treble',hasLaterKeyChange:true})

  const updated=updateScoreSignature(exotic,{track:'P1-V1',fifths:2})
  expect(readScoreSignature(updated,'P1-V1').meter).toBe('3/8')
  expect(readScoreSignature(updated,'P1-V1').fifths).toBe(2)
  // Takt 2 behält seinen eigenen Tonartwechsel (-2)
  expect(inspectBar(updated,{track:'P1-V1',measure:2,index:0}).fifths).toBe(-2)
})

it('bietet Tonart, Taktart & Schlüssel in PieceMenu (mit Schutz bei readOnly/legacyScan) und im BarEditor (mit Undo & Audio-Stopp)',async()=>{
  const stopBar=vi.spyOn(BarPreview.prototype,'stop').mockImplementation(()=>{})
  const stopNote=vi.spyOn(NotePreview.prototype,'stop').mockImplementation(()=>{})
  const user=userEvent.setup()

  const satb=makeSatb34()
  const piece:Piece={id:'sheet:morgen',title:'Morgenchor',xml:satb,builtIn:false}
  const score=readEnsemble(satb,{active:'P3-V1'})
  const saveMenu=vi.fn(async(_next:Piece)=>{})
  render(
    <PieceMenu
      piece={piece}
      marks={[]}
      editing={false}
      edit={vi.fn()}
      save={saveMenu}
      jump={vi.fn()}
      disabled={false}
      xml={score.xml}
      tracks={['P3-V1']}
      activeTrackLabel="Tenor"
      selection={{active:'P3-V1',all:false,transpose:0,showLyrics:true}}
    />,
  )

  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(await screen.findByRole('button',{name:'Tonart, Taktart & Schlüssel'}))
  expect(await screen.findByText('Schlüssel · Tenor')).toBeTruthy()
  expect(screen.getByText(/Klingende Töne bleiben gleich/)).toBeTruthy()
  // Unverändert -> Übernehmen deaktiviert
  expect(screen.getByRole('button',{name:'Übernehmen'}).hasAttribute('disabled')).toBe(true)

  // Tonart auf F-Dur (-1) & Taktart auf 4/4 stellen
  await user.selectOptions(screen.getByLabelText('Tonart'),'-1')
  await user.click(screen.getByRole('button',{name:'4/4'}))
  expect(screen.getByRole('button',{name:'Übernehmen'}).hasAttribute('disabled')).toBe(false)
  await user.click(screen.getByRole('button',{name:'Übernehmen'}))
  await waitFor(()=>expect(saveMenu).toHaveBeenCalledTimes(1))
  const savedPiece=saveMenu.mock.calls[0]![0] as Piece
  expect(readScoreSignature(savedPiece.xml,'P3-V1')).toMatchObject({fifths:-1,meter:'4/4',clef:'treble_8vb'})

  // Schutz bei readOnly: true
  cleanup()
  const locked:Piece={...piece,xml:setScoreReadOnly(satb,true),readOnly:true}
  render(
    <PieceMenu
      piece={locked}
      marks={[]}
      editing={false}
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      jump={vi.fn()}
      disabled={false}
      xml={score.xml}
      tracks={['P3-V1']}
      activeTrackLabel="Tenor"
      selection={{active:'P3-V1',all:false,transpose:0,showLyrics:true}}
    />,
  )
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  expect(screen.queryByRole('button',{name:'Tonart, Taktart & Schlüssel'})).toBeNull()

  // Im BarEditor: öffnen, ändern, Audio-Stopp & Rückgängig prüfen
  cleanup()
  const withTwo=insertBar(satb,2)
  const edPiece:Piece={id:'sheet:ed',title:'Morgenchor',xml:withTwo,builtIn:false}
  const edSave=vi.fn(async()=>{})
  render(
    <BarEditor
      piece={edPiece}
      tracks={readEnsemble(withTwo).tracks}
      marks={[]}
      editing
      edit={vi.fn()}
      save={edSave}
      close={vi.fn()}
      at={{track:'P3-V1',measure:1,index:0}}
    />,
  )
  stopBar.mockClear()
  stopNote.mockClear()
  await user.selectOptions(screen.getByLabelText('Stimmen und Takt'),'signature')
  expect(stopBar).toHaveBeenCalled()
  expect(stopNote).toHaveBeenCalled()
  await user.click(await screen.findByRole('button',{name:'4/4'}))
  await user.click(screen.getByRole('button',{name:'Übernehmen'}))
  expect(await screen.findByText('Notenbild angepasst.')).toBeTruthy()
  expect(screen.getByText('3 / 4 Schläge')).toBeTruthy()

  // Rückgängig stellt 3/4 wieder her
  await user.click(screen.getByRole('button',{name:'Rückgängig'}))
  expect(screen.getByText('3 / 3 Schläge')).toBeTruthy()
})
