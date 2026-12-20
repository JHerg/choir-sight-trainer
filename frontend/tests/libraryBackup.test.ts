import { describe, expect, it } from 'vitest'
import xml from '../src/abend.musicxml?raw'
import { buildBackup, parseBackup, planMerge, type LibraryRows } from '../src/storage/libraryBackup'
import { readEnsemble } from '../src/core/musicXmlParser'

const id='sheet:abend'
const trackId=readEnsemble(xml).tracks[0]!.id
const report={sourceFilename:'Abend',manuallyVerified:true,pages:[{page:1,from:1,to:8}],flaggedMeasures:[]}
const piece={id,title:'Abend',xml,builtIn:false,scanVoice:'bass',scanScope:'all',report}
const annotations=[{id:'one',type:'bookmark',measure:2,label:'Einstieg'}]
const settings={trackId,voice:'alto',transpose:2,from:2,to:5,record:true}
const rows:LibraryRows=[
  [id,piece],['marks:'+id,annotations],['choir-piece-v1:'+id,settings],
  ['demo:abend',{...piece,id:'demo:abend'}],['exercise:1',{...piece,builtIn:true}],
  ['choir-reader-v1',{voice:'bass'}],['unrelated','private'],
]
const backup=buildBackup(rows)
const item=backup.pieces[0]!

describe('Bibliothekssicherung',()=>{
  it('übernimmt nur eigene Partituren samt Scan, Markierungen und Stimmstand',()=>{
    expect(backup.schemaVersion).toBe(1)
    expect(Number.isFinite(Date.parse(backup.exportedAt))).toBe(true)
    expect(backup.pieces).toHaveLength(1)
    expect(JSON.stringify(backup)).not.toContain('private')
    const decoded=parseBackup(JSON.stringify(backup))
    expect(decoded).toEqual([{piece,annotations,settings}])
    expect(buildBackup(rows.slice(3)).pieces).toEqual([])
  })
  it('verwirft auch teilweise beschädigte Sicherungen vor der Übernahme',()=>{
    for (const bad of [
      null,{...item,piece:{...piece,xml:'<invalid/>'}},
      {...item,piece:{...piece,id:'choir-reader-v1'}},
      {...item,piece:{...piece,builtIn:true}},
      {...item,piece:{...piece,report:{...report,pages:[]}}},
      {...item,annotations:[{...annotations[0],measure:0}]},
      {...item,settings:{...settings,transpose:'zwei'}},
    ]) expect(()=>parseBackup(JSON.stringify({...backup,pieces:[item,bad]}))).toThrow()
    expect(()=>parseBackup('[')).toThrow()
    expect(()=>parseBackup(JSON.stringify({...backup,schemaVersion:9}))).toThrow(/Version/)
  })
  it('überspringt gleiche IDs, identische Partituren, belegte Nebenschlüssel und doppelte Einträge',()=>{
    const changed={...item,piece:{...item.piece,xml:xml.replace('Abend','Geändert')}}
    const copy={...item,piece:{...item.piece,id:'sheet:copy'}}
    const fresh={...changed,piece:{...changed.piece,id:'sheet:new'}}
    expect(planMerge([changed,copy,fresh,fresh],rows)).toEqual({add:[fresh],skipped:3})
    expect(planMerge([item],[['marks:'+id,annotations]]).add).toEqual([])
    expect(planMerge([fresh],[[fresh.piece.id,fresh.piece]]).add).toEqual([])
    expect(piece.title).toBe('Abend')
  })
})
