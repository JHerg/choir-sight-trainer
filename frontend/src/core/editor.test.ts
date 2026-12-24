import { describe,it,expect } from 'vitest'
import { inspectBar, correct, insertNote, createSheet, firstPosition, shiftPitch, pitchMidi, mergeScan, checkReport, annotationAfterDelete, noteValue, maxDotsFor, nextDots, fitBaseDots, staffPitch } from './editor'
import { readEnsemble } from './musicXmlParser'
import { planPerformance } from './performance'
import type { OmrQualityReport } from './types'

const tone=(name:string,octave:number,duration:number)=>'<note><pitch><step>'+name+'</step><octave>'+octave+'</octave></pitch><duration>'+duration+'</duration><voice>1</voice></note>'
const rest='<note><rest/><duration>1</duration><voice>1</voice></note>'
const part=(id:string,notes:string)=>'<part id="'+id+'"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'+notes+'</measure></part>'
const xml=(a:string,b=tone('C',5,8))=>'<score-partwise><part-list/>'+part('B',a)+part('S',b)+'</score-partwise>'
const song=xml(tone('G',2,8)+rest)
const target={track:'B-V1',measure:1,index:0}
const report:OmrQualityReport={sourceFilename:'Buch',pages:[{page:1,from:1,to:1}],manuallyVerified:false,
  flaggedMeasures:[{page:1,measure:1,pageMeasure:1,voiceId:'B',reason:'Taktsumme passt nicht zur Taktart'}]}

describe('Korrektur am Original',()=>{
  it('erklärt 4,5 Schläge und entfernt die überzählige Achtelpause',()=>{
    const bar=inspectBar(song,target)
    expect(bar.message).toBe('Takt 1 hat 4,5 statt 4 Schläge')
    expect(bar.items.map(i=>i.pitch?.step)).toEqual(['G',undefined])
    const next=correct(song,{...target,index:1},{remove:true})
    expect(inspectBar(next,target).actual).toBe(4)
    expect(checkReport(report,next,target,true)).toMatchObject({flaggedMeasures:[],manuallyVerified:true})
    expect(checkReport(report,song,target,true).manuallyVerified).toBe(false)
  })
  it('löscht genau einen Ton und wandelt zwischen Note und Pause um',()=>{
    const source=xml(tone('G',2,1)+tone('C',3,8))
    const next=correct(source,target,{remove:true})
    expect(inspectBar(next,target).items).toHaveLength(1)
    const pause=correct(source,target,{pitch:null})
    expect(inspectBar(pause,target).items[0]!.pitch).toBeNull()
    const result=correct(pause,target,{pitch:{step:'C',octave:3,alter:1}})
    expect(readEnsemble(result).notes[0]!.midi).toBe(49)
  })
  it('ändert Halbton, Vorzeichen und punktierte Werte auch bei kleiner Auflösung',()=>{
    const pitch={step:'G',octave:2,alter:0}
    expect(pitchMidi(shiftPitch(pitch,1))).toBe(44)
    expect(pitchMidi(shiftPitch(pitch,-1))).toBe(42)
    const next=correct(song,target,{beats:.75,pitch:{...pitch,alter:-1}})
    expect(next).toContain('<dot')
    expect(next).toContain('flat')
    expect(inspectBar(next,target).actual).toBeCloseTo(1.25)
    expect(inspectBar(next,{...target,track:'S-V1'}).actual).toBe(4)
  })
  it('tauscht Töne zwischen Stimmen, ohne die Taktdauern zu verschieben',()=>{
    const swapped=correct(song,target,{swap:'S-V1'})
    expect(readEnsemble(swapped).tracks.map(t=>t.notes[0]!.midi)).toEqual([72,43])
    expect(inspectBar(swapped,target).actual).toBe(4.5)
  })
  it('erhält bei geteiltem System die zweite Stimme nach dem Löschen',()=>{
    const shared=xml(tone('G',2,8)+rest+'<backup><duration>9</duration></backup>'+tone('C',5,8).replace('>1</voice>','>2</voice>'))
    const next=correct(shared,{...target,index:1},{remove:true})
    expect(next).toContain('<backup><duration>8</duration>')
    expect(inspectBar(next,{...target,track:'B-V2'}).actual).toBe(4)
  })
  it('erkennt den echten Einsatz hinter einer aufgefüllten Pause und behält seine Position',()=>{
    const source=xml('<forward><duration>2</duration></forward>'+tone('G',2,6))
    expect(inspectBar(source,target).items[0]?.slot).toBe(1)
    expect(inspectBar(source,target).actual).toBe(4)
  })
  it('behält beim Ergänzen mehrerer Seiten die bisherige Seitennummerierung und Korrekturen',()=>{
    const previous={...report,pages:[...report.pages,{page:2,from:2,to:5}],flaggedMeasures:[],manuallyVerified:true}
    const result=mergeScan(previous,{...report,pages:[{page:1,from:1,to:5},{page:2,from:6,to:8},{page:3,from:9,to:9}],
      flaggedMeasures:[...report.flaggedMeasures,{measure:9,page:3,pageMeasure:1,reason:'Schlüssel prüfen'}]},5)
    expect(result.pages).toHaveLength(4)
    expect(result.flaggedMeasures).toEqual([{measure:9,page:4,pageMeasure:1,reason:'Schlüssel prüfen'}])
    expect(result.manuallyVerified).toBe(false)
    expect(previous.pages).toHaveLength(2)
  })
  it('prüft bei einem Dreiachteltakt in Achteln und aktualisiert den Bericht nach Notenwertänderung',()=>{
    const source=song.replaceAll('<beats>4</beats><beat-type>4','<beats>3</beats><beat-type>8')
    const corrected=correct(source,target,{beats:1})
    expect(inspectBar(corrected,target)).toMatchObject({actual:3,expected:3,mismatch:false})
    expect(checkReport(report,corrected,target,true).flaggedMeasures).toHaveLength(0)
  })
  it('lässt andere Prüfhinweise und frühere Seiten unberührt',()=>{
    const old={...report,flaggedMeasures:[...report.flaggedMeasures,{...report.flaggedMeasures[0]!,voiceId:'S',reason:'Vorzeichen prüfen'}]}
    const clean=checkReport(old,correct(song,{...target,index:1},{remove:true}),target,true)
    expect(clean.flaggedMeasures.map(i=>i.voiceId)).toEqual(['S'])
    const merged=mergeScan(clean,{...report,pages:[...report.pages,{page:2,from:2,to:3}],flaggedMeasures:[
      ...report.flaggedMeasures,{page:2,measure:3,pageMeasure:2,reason:'Schlüssel prüfen'}]},1)
    expect(merged.flaggedMeasures.map(i=>i.reason)).toEqual(['Vorzeichen prüfen','Schlüssel prüfen'])
    expect(merged.pages.at(-1)).toEqual({page:2,from:2,to:3})
    expect(merged.manuallyVerified).toBe(false)
    expect(()=>mergeScan(clean,report,1)).toThrow()
  })
  it('verschiebt lokale Atemzeichen beim Löschen und belässt Lesezeichen',()=>{
    const marks=[{id:'a',measure:1,type:'breath_mark' as const,noteId:'B-V1:1',label:'V'},
      {id:'b',measure:1,type:'bookmark' as const,label:'Refrain'}]
    expect(annotationAfterDelete(marks,target)[0]?.noteId).toBe('B-V1:0')
    expect(annotationAfterDelete(marks,{...target,index:1})).toEqual([marks[1]])
  })
  it('berechnet und sperrt doppelte Punktierung exakt und stuft beim Wertwechsel herunter',()=>{
    expect(noteValue(3.5)).toEqual({base:2,dots:2})
    expect(noteValue(1.75)).toEqual({base:1,dots:2})
    expect(noteValue(.875)).toEqual({base:.5,dots:2})
    expect(maxDotsFor(2)).toBe(2)
    expect(maxDotsFor(1)).toBe(2)
    expect(maxDotsFor(4)).toBe(1)
    expect(maxDotsFor(.5)).toBe(1)
    expect(maxDotsFor(.25)).toBe(1)
    // 3-Wege-Zyklus bei Viertel (mit genug Platz) vs. Überspringen bei Achtel / engem Restplatz
    expect(nextDots(1,0,b=>b<=4)).toBe(1)
    expect(nextDots(1,1,b=>b<=4)).toBe(2)
    expect(nextDots(1,2,b=>b<=4)).toBe(0)
    expect(nextDots(1,1,b=>b<=1.5)).toBe(0)
    expect(nextDots(.5,1,b=>b<=4)).toBe(0)
    expect(nextDots(.25,1,b=>b<=4)).toBe(0)
    // Grundwert-Wechsel stuft dots automatisch auf höchsten gültigen & passenden Wert herunter
    expect(fitBaseDots(.5,2,b=>b<=4)).toBe(.75)
    expect(fitBaseDots(.5,2,b=>b<=.5)).toBe(.5)
    expect(fitBaseDots(2,2,b=>b<=4)).toBe(3.5)
    expect(fitBaseDots(2,2,b=>b<=2.5)).toBe(2)
  })
  it('schreibt, skaliert und liest doppelt punktierte Noten & Pausen im Bass (G2–C3) und Sopran (C5–G5)',()=>{
    // Praxis-Takt 4/4: Halbe (2) + doppelt punktierte Viertel (1,75) + 1/16 (0,25) = 4/4
    for (const [clef,p1,p2,p3,midis] of [
      ['bass',staffPitch(0,'bass',0),staffPitch(3,'bass',0),staffPitch(2,'bass',0),[43,48,47]],
      ['treble',staffPitch(5,'treble',0),staffPitch(9,'treble',0),staffPitch(7,'treble',0),[72,79,76]],
    ] as const) {
      let sheet=createSheet('Punkt',clef,0,'4/4')
      sheet=insertNote(sheet,firstPosition,p1,2)
      sheet=insertNote(sheet,{...firstPosition,index:1},p2,1.75)
      expect(inspectBar(sheet,firstPosition)).toMatchObject({actual:3.75,remaining:.25,mismatch:true,message:'Takt 1 hat 3,75 statt 4 Schläge'})
      sheet=insertNote(sheet,{...firstPosition,index:2},p3,.25)
      expect(inspectBar(sheet,firstPosition)).toMatchObject({actual:4,remaining:0,mismatch:false})
      expect(sheet.match(/<dot\s*\/>|<dot><\/dot>/g)).toHaveLength(2)
      const parsed=readEnsemble(sheet)
      expect(parsed.notes.map(n=>[n.midi,n.durationBeats])).toEqual([[midis[0],2],[midis[1],1.75],[midis[2],.25]])
      expect(planPerformance(parsed,true).bars[0]?.beats).toBe(4)
    }
    // Doppelt punktierte Halbe-Pause (3,5) + Achtel (0,5) und automatische divisions-Skalierung ab divisions=1
    const raw=xml('<note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice></note>').replaceAll('<divisions>2</divisions>','<divisions>1</divisions>')
    const scaled=correct(raw,target,{beats:1.75})
    expect(Number(scaled.match(/<divisions>(\d+)/)?.[1])).toBe(4)
    expect(scaled).toContain('<type>quarter</type><dot></dot><dot></dot>')
    expect(inspectBar(scaled,target).items[0]?.beats).toBe(1.75)
    let restBar=createSheet('Pause','bass',0,'4/4')
    restBar=insertNote(restBar,firstPosition,null,3.5)
    restBar=insertNote(restBar,{...firstPosition,index:1},staffPitch(0,'bass',0),.5)
    expect(inspectBar(restBar,firstPosition)).toMatchObject({actual:4,mismatch:false})
    expect(readEnsemble(restBar).notes.map(n=>[n.midi,n.durationBeats])).toEqual([[null,3.5],[43,.5]])
    // Externer Import mit doppelt punktierter Achtel (0,875) crasht nicht
    const ext='<score-partwise><part-list/><part id="P1"><measure number="1"><attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>7</duration><voice>1</voice><type>eighth</type><dot/><dot/></note></measure></part></score-partwise>'
    expect(readEnsemble(ext).notes[0]).toMatchObject({midi:72,durationBeats:.875})
    expect(inspectBar(ext,firstPosition).items[0]?.beats).toBe(.875)
  })
})
