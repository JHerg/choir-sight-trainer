import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { get, set, setMany } from 'idb-keyval'
import { appendBar, createSheet, firstPosition, insertNote, inspectBar, staffPitch } from '../src/core/editor'
import { changeExpression } from '../src/core/expression'
import { createChoirSheet } from '../src/core/choirEditor'
import { editLyric,lyricLine } from '../src/core/lyricEditor'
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

it('nimmt Vortragszeichen einzeln zurück und speichert Sechzehntel mit beiden Strophen und Notizen',async()=>{
  const g=staffPitch(0,'bass',0)
  let xml=insertNote(empty,firstPosition,g,1)
  xml=insertNote(xml,{...firstPosition,index:1},g,1).replace('</note>','<lyric number="1"><text>La</text></lyric><lyric number="2"><text>Lu</text></lyric></note>')
  const {save}=editor(xml)
  const click=(name:string)=>fireEvent.click(btn(name))
  click('Sechzehntel')
  click('Notizen')
  click('V · Atemzeichen')
  click('Vortrag')
  for (const mark of ['Haltebogen','Bindebogen','Fermate','Wiederholung Anfang','Wiederholung Ende','Crescendo','Decrescendo']) {
    click(mark)
    expect(btn(mark).getAttribute('aria-pressed')).toBe('true')
    click('Rückgängig')
    expect(btn(mark).getAttribute('aria-pressed')).toBe('false')
    click(mark)
  }
  const select=screen.getByLabelText('Dynamik') as HTMLSelectElement
  fireEvent.change(select,{target:{value:'mf'}})
  click('Rückgängig')
  expect(select.value).toBe('')
  fireEvent.change(select,{target:{value:'mf'}})
  click('Fertig')
  await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.anything(),[expect.objectContaining({type:'breath_mark'})]))
  const saved=save.mock.calls[0]![0].xml
  expect(saved).toContain('<type>16th')
  expect(saved.match(/<lyric /g)).toHaveLength(2)
  expect(saved).toContain('<mf')
})

function repeatedC(count=4) {
  let xml=empty
  for (let index=0;index<count;index++) xml=insertNote(xml,{...firstPosition,index},staffPitch(3,'bass',0),4/count)
  return xml
}
const drawn=(kind:string)=>document.querySelectorAll('.focus-bar svg [data-sign="'+kind+'"]')
it('teilt eine Viertel im Fokus-Takt, erhält Notizen und zeigt die Klammer nach dem Öffnen wieder an',async()=>{
  const {save}=editor(repeatedC())
  const click=(name:string)=>fireEvent.click(btn(name))
  click('Position 2 · C3')
  click('Notizen')
  click('V · Atemzeichen')
  click('Noten')
  click('Position 1 · C3')
  click('Triole')
  expect(drawn('triplet')[0]?.querySelector('text')?.textContent).toBe('3')
  expect(drawn('triplet')[0]?.querySelector('path')).toBeTruthy()
  expect(btn('Viertel').hasAttribute('disabled')).toBe(true)
  expect(screen.getByText('4 / 4 Schläge')).toBeTruthy()
  click('Rückgängig')
  expect(drawn('triplet')).toHaveLength(0)
  click('Triole')
  click('Position 2 · C3')
  click('Pause')
  click('Löschen')
  expect(drawn('triplet')).toHaveLength(0)
  click('Rückgängig')
  expect(drawn('triplet')).toHaveLength(1)
  click('Fertig')
  await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.anything(),[expect.objectContaining({noteId:'P1-V1:3'})]))
  const saved=save.mock.calls[0]![0].xml
  expect(inspectBar(saved,firstPosition).items[1]?.pitch).toBeNull()
  cleanup()
  editor(saved)
  expect(drawn('triplet')).toHaveLength(1)
})

it('schaltet die Taktzeichen und Bögen bei vier C3 sofort und synchron zu Rückgängig um',()=>{
  editor(repeatedC())
  const click=(name:string)=>fireEvent.click(btn(name))
  click('Vortrag')
  for (const [label,kind] of [['Wiederholung Anfang','forward'],['Wiederholung Ende','backward'],
    ['Haltebogen','tie'],['Bindebogen','slur'],['Fermate','fermata'],['Crescendo','crescendo'],['Decrescendo','diminuendo']] as const) {
    const check=(on:boolean)=>{
      expect(btn(label).getAttribute('aria-pressed')).toBe(String(on))
      expect(drawn(kind)).toHaveLength(on?1:0)
    }
    check(false)
    click(label)
    check(true)
    if (kind==='forward'||kind==='backward') expect(drawn(kind)[0]!.querySelectorAll('circle')).toHaveLength(2)
    click(label)
    check(false)
    click('Rückgängig')
    check(true)
    click('Rückgängig')
    check(false)
  }
  click('Haltebogen')
  click('Bindebogen')
  const dynamic=screen.getByLabelText('Dynamik')
  fireEvent.change(dynamic,{target:{value:'ff'}})
  expect(drawn('dynamic')[0]?.textContent).toBe('ff')
  click('Rückgängig')
  expect(drawn('dynamic')).toHaveLength(0)
  click('Position 2 · C3')
  expect(btn('Haltebogen').getAttribute('aria-pressed')).toBe('false')
  expect(drawn('tie')).toHaveLength(1)
  click('Haltebogen')
  expect(drawn('tie')).toHaveLength(2)
  click('Position 1 · C3')
  expect(btn('Bindebogen').getAttribute('aria-pressed')).toBe('true')
  click('Haltebogen')
  expect(drawn('tie')).toHaveLength(1)
  expect(drawn('slur')).toHaveLength(1)
})

it('zeigt fortgesetzte Bögen und Gabeln auf beiden Seiten des Taktstrichs und Fermaten auf Pausen',()=>{
  let xml=insertNote(appendBar(repeatedC()),{...firstPosition,measure:2},staffPitch(3,'bass',0),1)
  xml=insertNote(xml,{...firstPosition,measure:2,index:1},null,1)
  for (const kind of ['tie','slur','crescendo'] as const) xml=changeExpression(xml,{...firstPosition,index:3},kind)
  editor(xml)
  fireEvent.click(btn('Vortrag'))
  for (const kind of ['tie','slur','crescendo']) expect(drawn(kind)[0]?.getAttribute('data-open')).toBe('right')
  fireEvent.click(btn('Nächster Takt'))
  for (const kind of ['tie','slur','crescendo']) expect(drawn(kind)[0]?.getAttribute('data-open')).toBe('left')
  fireEvent.click(btn('Position 2 · Pause'))
  fireEvent.click(btn('Fermate'))
  expect(drawn('fermata')).toHaveLength(1)
})

it('bricht nur die Verbindungen und keine Wiederholungszeichen zwischen Fokuszeilen um',()=>{
  let xml=repeatedC(8)
  for (const kind of ['forward','backward','tie','slur','diminuendo'] as const)
    xml=changeExpression(xml,{...firstPosition,index:3},kind)
  editor(xml)
  for (const kind of ['tie','slur','diminuendo']) expect(drawn(kind)).toHaveLength(2)
  for (const kind of ['forward','backward']) expect(drawn(kind)).toHaveLength(1)
})

it('legt im Assistenten SATB an und wechselt von Bass zu Tenor, auch nach Rückgängig',async()=>{
  const user=userEvent.setup()
  render(<Library back={vi.fn()}/>)
  await user.click(btn('Neues Blatt'))
  await user.type(screen.getByLabelText('Titel'),'Kanon')
  await user.click(btn('SATB (4-stimmig)'))
  for(let i=0;i<3;i++) await user.click(btn('Weiter'))
  await user.click(btn('1'))
  await user.click(btn('Blatt anlegen'))
  expect((await screen.findByRole('button',{name:'Bass'})).getAttribute('aria-pressed')).toBe('true')
  await user.click(btn(slot))
  await user.click(btn('Takt hinzufügen'))
  await user.click(btn('Tenor'))
  await user.click(btn(slot))
  expect(screen.getByText('Takt 2')).toBeTruthy()
  await user.click(btn('Rückgängig'))
  expect(btn('Tenor').getAttribute('aria-pressed')).toBe('true')
  await user.click(btn('Rückgängig'))
  expect(screen.getByText('Takt 1')).toBeTruthy()
  expect(btn('Bass').getAttribute('aria-pressed')).toBe('true')
})

it('bearbeitet die Bassstimme, kopiert und widerruft Text und behält die anderen drei Parts',async()=>{
  const user=userEvent.setup()
  const ok=vi.spyOn(window,'confirm').mockReturnValue(true)
  let xml=createChoirSheet('Import',0,'4/4').replace('Chorraum','Import')
  const at={...firstPosition,track:'P4-V1'}
  for (let n=1;n<=4;n++) {
    const target={...at,track:'P'+n+'-V1'}
    xml=insertNote(xml,target,staffPitch(3,n===4?'bass':'treble',0),1)
    xml=editLyric(xml,target,'1','La')
  }
  const save=vi.fn(async(_next:Piece)=>{})
  render(<BarEditor at={at} piece={{...piece,xml}} tracks={readEnsemble(xml).tracks} marks={[]}
    editing edit={vi.fn()} save={save} close={vi.fn()}/>)
  await user.click(btn('Triole'))
  await user.click(btn('Einen Schritt höher'))
  await user.click(btn('Vortrag'))
  await user.click(btn('Fermate'))
  await user.click(btn('Text'))
  fireEvent.change(screen.getByLabelText('Silbe'),{target:{value:'Du'}})
  await user.click(btn('Text auf alle Stimmen kopieren'))
  await user.click(btn('Alt'))
  expect((screen.getByLabelText('Silbe') as HTMLInputElement).value).toBe('Du')
  await user.click(btn('Rückgängig'))
  await user.click(btn('Alt'))
  expect((screen.getByLabelText('Silbe') as HTMLInputElement).value).toBe('La')
  await user.click(btn('Bass'))
  await user.click(btn('Noten'))
  await user.click(btn('Takt hinzufügen'))
  await user.selectOptions(screen.getByLabelText('Stimmen und Takt'),'remove')
  expect(screen.getByText('Takt 1')).toBeTruthy()
  await user.click(btn('Fertig'))
  const result=save.mock.calls[0]![0].xml
  expect(lyricLine(result,at.track,'1').notes[0]?.syllable?.text).toBe('Du')
  expect(readEnsemble(result,{active:at.track}).notes[0]).toMatchObject({fermata:true,durationBeats:1/3,midi:50})
  const other=(s:string)=>s.split('<part id="P4"')[0]
  expect(other(result)).toBe(other(xml))
  ok.mockRestore()
})

it('öffnet nach vier Schritten ein gespeichertes Blatt und merkt sich den Schlüssel',async()=>{
  const values=new Map<IDBValidKey,unknown>()
  vi.mocked(set).mockImplementation(async(k,v)=>{values.set(k,v)})
  vi.mocked(get).mockImplementation(async k=>values.get(k) as never)
  const user=userEvent.setup()
  const start=async(fromMenu=false)=>{
    if (fromMenu) {
      await user.click(btn('Lied hinzufügen'))
      await user.click(screen.getByRole('menuitem',{name:'Neues Blatt'}))
    } else {
      await user.click(btn('Neues Blatt'))
    }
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
  await start(true)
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
  await user.click(btn('Punktierung aus'))
  tap(slot,2)
  // 3-Wege-Toggle bei Viertel: 1 -> 2 -> 0
  await user.click(btn('Einfach punktiert'))
  await user.click(btn('Doppelt punktiert'))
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
it('fügt Takte vor und nach dem Fokus-Takt ein (einstimmig & SATB), verschiebt Loop/Notizen und macht atomar rückgängig',async()=>{
  // 1) Einstimmig: vor Takt 1 einfügen, Navigation prüfen, Verwerfen-Abfrage & direktes Speichern ohne Noteneingabe
  const soloXml=insertNote(empty,firstPosition,staffPitch(0,'bass',-1),4)
  const saveSolo=vi.fn(async(_next:Piece)=>{})
  const closeSolo=vi.fn()
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false)
  render(<BarEditor at={firstPosition} loop={{from:1,to:1}} piece={{...piece,xml:soloXml}}
    tracks={[{id:'P1-V1',label:'Stimme'}]} marks={[{id:'m1',measure:1,type:'bookmark',label:'Einsatz'}]}
    editing edit={vi.fn()} save={saveSolo} close={closeSolo}/>)
  const user=userEvent.setup()
  const soloMenu=screen.getByLabelText('Takt') as HTMLSelectElement
  await user.selectOptions(soloMenu,'insert:before')
  expect(screen.getByText('Takt 1')).toBeTruthy()
  expect(btn('Vorheriger Takt').hasAttribute('disabled')).toBe(true)
  expect(btn('Nächster Takt').hasAttribute('disabled')).toBe(false)
  // X fragt nach, obwohl nur ein leerer Takt eingefügt wurde
  await user.click(btn('Schließen'))
  expect(confirm).toHaveBeenCalled()
  expect(closeSolo).not.toHaveBeenCalled()
  // Direktes Speichern ohne Noten im neuen leeren Takt funktioniert ohne Validierungsfehler
  await user.click(btn('Fertig'))
  await waitFor(()=>expect(saveSolo).toHaveBeenCalledWith(
    expect.objectContaining({xml:expect.stringContaining('chorraum-fill-0-0')}),
    [expect.objectContaining({id:'m1',measure:2})],
    {from:2,to:2},
  ))
  expect(readEnsemble(saveSolo.mock.calls[0]![0].xml).bars.map(b=>b.beats)).toEqual([4,4])
  cleanup()

  // 2) SATB: Takt danach zwischen T1 und T2 einfügen, Haltebogen trennen, per Undo atomar wiederherstellen
  let choirXml=appendBar(createChoirSheet('Abend',0,'4/4'))
  choirXml=insertNote(choirXml,{track:'P4-V1',measure:1,index:0},staffPitch(0,'bass',0),4)
  choirXml=insertNote(choirXml,{track:'P4-V1',measure:2,index:0},staffPitch(0,'bass',0),4)
  choirXml=insertNote(choirXml,{track:'P1-V1',measure:1,index:0},staffPitch(5,'treble',0),4)
  choirXml=insertNote(choirXml,{track:'P1-V1',measure:2,index:0},staffPitch(9,'treble',0),4)
  choirXml=changeExpression(choirXml,{track:'P4-V1',measure:1,index:0},'tie')
  const choirTracks=[
    {id:'P1-V1',label:'Sopran',role:'soprano'},{id:'P2-V1',label:'Alt',role:'alto'},
    {id:'P3-V1',label:'Tenor',role:'tenor'},{id:'P4-V1',label:'Bass',role:'bass'},
  ]
  const saveChoir=vi.fn(async(_next:Piece)=>{})
  render(<BarEditor at={{track:'P4-V1',measure:1,index:0}} loop={{from:1,to:2}}
    piece={{...piece,id:'sheet:satb',xml:choirXml}} tracks={choirTracks}
    marks={[{id:'k1',measure:2,type:'pencil_note',label:'Atmen'}]}
    editing edit={vi.fn()} save={saveChoir} close={vi.fn()}/>)
  const choirMenu=screen.getByLabelText('Stimmen und Takt') as HTMLSelectElement
  await user.selectOptions(choirMenu,'insert:after')
  expect(screen.getByText('Takt 2')).toBeTruthy()
  // Einmal Rückgängig stellt Takt 1, Haltebogen, Markierung & Loop atomar wieder her
  await user.click(btn('Rückgängig'))
  expect(screen.getByText('Takt 1')).toBeTruthy()
  await user.selectOptions(choirMenu,'insert:after')
  await user.click(btn('Fertig'))
  await waitFor(()=>expect(saveChoir).toHaveBeenCalledWith(
    expect.anything(),
    [expect.objectContaining({id:'k1',measure:3})],
    {from:1,to:3},
  ))
  const savedChoir=saveChoir.mock.calls[0]![0].xml as string
  expect(savedChoir).not.toContain('<tie')
  expect(readEnsemble(savedChoir,{active:'P4-V1',all:true}).bars.map(b=>b.beats)).toEqual([4,4,4])
  confirm.mockRestore()
})
it('gibt Halbe + doppelt punktierte Viertel + 1/16 ein, stuft bei Wertwechsel herunter und sperrt bei Triole',async()=>{
  const {save}=editor()
  const user=userEvent.setup()
  // Halbe (2) + doppelt punktierte Viertel (1,75) + 1/16 (0,25) = 4/4
  await user.click(btn('Halbe'))
  tap(slot,0)
  await user.click(btn('Nächster Wert'))
  await user.click(btn('Viertel'))
  await user.click(btn('Punktierung aus'))
  expect(btn('Einfach punktiert').getAttribute('aria-pressed')).toBe('true')
  await user.click(btn('Einfach punktiert'))
  const doubleBtn=btn('Doppelt punktiert')
  expect(doubleBtn.getAttribute('aria-pressed')).toBe('true')
  expect(doubleBtn.textContent).toContain('Doppelt')
  tap(slot,3)
  expect(screen.getByText('3,75 / 4 Schläge')).toBeTruthy()
  // Grundwert-Wechsel von doppelt punktierter Viertel auf Achtel stuft dots auf 1 (0,75) herunter, Rückgängig stellt 1,75 wieder her
  await user.click(btn('Achtel'))
  expect(screen.getByText('2,75 / 4 Schläge')).toBeTruthy()
  expect(btn('Einfach punktiert').getAttribute('aria-pressed')).toBe('true')
  // Bei Achtel überspringt der Toggle doppelte Punktierung und schaltet direkt auf aus
  await user.click(btn('Einfach punktiert'))
  expect(btn('Punktierung aus').getAttribute('aria-pressed')).toBe('false')
  await user.click(btn('Rückgängig'))
  await user.click(btn('Rückgängig'))
  expect(screen.getByText('3,75 / 4 Schläge')).toBeTruthy()
  expect(btn('Doppelt punktiert').getAttribute('aria-pressed')).toBe('true')
  // Abschließende 1/16 füllt den Takt exakt auf 4/4
  tap(slot,2)
  expect(screen.getByText('4 / 4 Schläge')).toBeTruthy()
  // Triole sperrt den Punktierungs-Button
  tap('Position 1 · G2',0)
  await user.click(btn('Triole'))
  expect(btn('Punktierung aus').hasAttribute('disabled')).toBe(true)
  await user.click(btn('Rückgängig'))
  await user.click(btn('Fertig'))
  await waitFor(()=>expect(save).toHaveBeenCalled())
  const savedXml=save.mock.calls[0]![0].xml as string
  expect(savedXml.match(/<dot><\/dot>|<dot\s*\/>/g)).toHaveLength(2)
  expect(readEnsemble(savedXml).notes.map(n=>n.durationBeats)).toEqual([2,1.75,.25])
})
it('löscht Taktnotizen im Reiter Notizen atomar mit Rückgängig, erhält andere Markierungen und fragt bei X nach',async()=>{
  const xml=insertNote(empty,firstPosition,staffPitch(0,'bass',-1),4)
  const existing=[
    {id:'n1',measure:1,type:'pencil_note' as const,label:'Weich ansetzen'},
    {id:'n2',measure:1,type:'pencil_note' as const,label:'Nicht schleppen'},
    {id:'b1',measure:1,type:'bookmark' as const,label:'Refrain'},
    {id:'v1',measure:1,noteId:'P1-V1:0',type:'breath_mark' as const,label:'V'},
    {id:'n3',measure:2,type:'pencil_note' as const,label:'Takt 2 bleibt'},
  ]
  const save=vi.fn(async(_next:Piece)=>{})
  const close=vi.fn()
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false)
  render(<BarEditor at={firstPosition} piece={{...piece,xml:appendBar(xml)}} tracks={[{id:'P1-V1',label:'Stimme'}]}
    marks={existing} editing edit={vi.fn()} save={save} close={close}/>)
  const user=userEvent.setup()
  await user.click(btn('Notizen'))
  const del=btn('Taktnotiz löschen')
  expect(del.hasAttribute('disabled')).toBe(false)
  // Löschen ohne Sicherheitsabfrage entfernt nur pencil_note im aktuellen Takt
  await user.click(del)
  expect(confirm).not.toHaveBeenCalled()
  expect(del.hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('status').textContent).toBe('Refrain · V')
  // X fragt nach ungespeicherten Änderungen
  await user.click(btn('Schließen'))
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
  // Einmal Rückgängig stellt beide Taktnotizen wieder her
  await user.click(btn('Rückgängig'))
  expect(del.hasAttribute('disabled')).toBe(false)
  expect(screen.getByRole('status').textContent).toContain('Weich ansetzen')
  // Erneut löschen und mit Fertig speichern -> Lesezeichen, Atemzeichen & Takt 2 bleiben erhalten
  await user.click(del)
  await user.click(btn('Fertig'))
  await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.anything(),[existing[2],existing[3],existing[4]]))
  confirm.mockRestore()
})
