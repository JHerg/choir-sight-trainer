import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { decodeScore, maxScoreBytes, readEnsemble, readMusicXml } from './musicXmlParser'
import { strToU8, zipSync } from 'fflate'
import { mixPreset, audibleGain, excerpt, advance, heatmap, holdDrill } from './loopController'

const part = (id:string,notes:string,clef='G',shift=0) =>
  `<part id="${id}"><measure number="1"><attributes><divisions>2</divisions><clef><sign>${clef}</sign><line>${clef==='G'?2:4}</line><clef-octave-change>${shift}</clef-octave-change></clef></attributes>${notes}</measure></part>`
const n = (step:string,oct:number,v=1,extra='') =>
  `<note>${extra}<pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>4</duration><voice>${v}</voice><type>half</type></note>`
const back = '<backup><duration>4</duration></backup>'
const xml = (parts:string) => '<score-partwise><part-list></part-list>'+parts+'</score-partwise>'
const sample = xml(part('P1',n('C',5)+back+n('E',4,2))+part('P2',n('C',4)+back+n('G',2,2),'F'))
const demo = () => readFileSync('src/abend.musicxml','utf8')

describe('Chorsatz',()=>{
  it('zeigt bei wechselnden Scan-IDs 1 bis 8 nur SATB mit neun parallelen Takten',()=>{
    const bars = Array.from({length:18},(_,i)=>{
      const high = Math.floor(i/3)%2===0
      const notes = n(high?'E':'G',high?4:2,i%8+1)+back+n('C',high?5:4,(i+4)%8+1)
      return '<measure number="'+(i+1)+'"><attributes><divisions>2</divisions>'+
        (i%3===0?'<clef><sign>'+(high?'G':'F')+'</sign><line>'+(high?2:4)+'</line></clef>':'')+
        '</attributes>'+notes+'</measure>'
    })
    const score=readEnsemble(xml('<part id="P">'+bars.join('')+'</part>'),{scan:true})
    expect(score.bars).toHaveLength(9)
    expect(score.tracks.map(t=>[t.label,t.clef,t.notes.length,t.notes.at(-1)?.midi])).toEqual([
      ['Sopran','treble',9,72],['Alt','treble',9,64],['Tenor','bass',9,60],['Bass','bass',9,43]])
  })
  it('bleibt bei einem älteren 14-Takt-Scan mit ungleichem Zeilenpaar bei vier Stimmen',()=>{
    const row=(clef:string,count:number,offset:number)=>Array.from({length:count},(_,i)=>{
      const notes=clef==='G'?n('C',5,1)+back+n('E',4,2):
        n('G',2,3+(i+offset)%6)+back+n('C',4,3+(i+offset+2)%6)
      return '<measure><attributes><divisions>2</divisions>'+
        (i?'':'<clef><sign>'+clef+'</sign><line>'+(clef==='G'?2:4)+'</line></clef>')+
        '</attributes>'+notes+'</measure>'
    }).join('')
    const high=row('G',3,0)
    const low=row('F',3,0)+row('G',3,0)+row('F',3,3)+row('G',2,0)+row('F',3,6)
    const score=readEnsemble(xml('<part id="S">'+high+'</part><part id="B">'+low+'</part>'),{scan:true})
    expect(score.bars).toHaveLength(9)
    expect(score.tracks.map(t=>t.label)).toEqual(['Sopran','Alt','Tenor','Bass'])
    expect(score.tracks[3]?.notes.every(n=>n.midi===43)).toBe(true)
  })
  it('nummeriert die Stimmen geteilter Scan-Systeme auch bei zusätzlichen Akkordtönen nicht durch',()=>{
    const music=xml(part('S',n('E',4,7)+back+n('C',5,8))+
      part('B',n('G',2,1)+back+n('C',4,6)+back+n('F',3,4),'F'))
    const score=readEnsemble(music,{scan:true})
    expect(score.tracks.map(t=>[t.label,t.notes[0]?.midi])).toEqual([
      ['Sopran',72],['Alt',64],['Tenor',60],['Bass',43]])
  })
  it('hält bei Scans das gemeinsame Metrum trotz eines überlangen Fremdtakts und benennt die Basszeile',()=>{
    const row=(id:string,step:string,oct:number,sign='G',extra='')=>part(id,n(step,oct)+n(step,oct)+extra,sign)
      .replace('<clef>','<time><beats>4</beats><beat-type>4</beat-type></time><clef>')
      .replace('</part>','<measure number="2"><print new-system="yes"/>'+n(step,oct)+n(step,oct)+'</measure></part>')
    const source=xml(row('P1','C',5)+row('P2','G',4)+row('P3','E',4)+row('P4','D',4,'G',n('C',4))+
      row('P5','A',4)+row('P6','G',2,'F')).replace('<part-list>', '<part-list><score-part id="P6"><part-name>Voice</part-name></score-part>')
    const bass=readEnsemble(source,{scan:true,active:'P6-V1'})
    expect(bass.tracks).toHaveLength(6)
    expect(bass.tracks[5]).toMatchObject({role:'bass',label:'Bass',clef:'bass',sourcePartId:'P6'})
    expect(bass.notes.map(n=>[n.midi,n.beatStart])).toEqual([[43,0],[43,2],[43,4],[43,6]])
    expect(bass.xml).not.toContain('<rest')
    expect(bass.tracks.every(t=>t.notes.find(n=>n.measure===2)?.beatStart===4)).toBe(true)
    expect(readEnsemble(source).bars[0]!.beats).toBe(6)
    expect(readEnsemble(source,{scan:true,editing:true}).bars[0]!.beats).toBe(6)
  })
  it('behält beim Scan einen gemeinsamen Auftakt bei',()=>{
    const source=xml(part('S',n('C',5))+part('A',n('G',4))+part('B',n('G',2),'F'))
      .replaceAll('<clef>','<time><beats>4</beats><beat-type>4</beat-type></time><clef>')
    expect(readEnsemble(source,{scan:true}).bars[0]!.beats).toBe(2)
  })
  it('weist zu große Dateien und MXL ohne Dokumentpfad ab',()=>{
    expect(()=>decodeScore(new Uint8Array(maxScoreBytes+1))).toThrow(/5 MB/)
    const data=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles/></container>')})
    expect(()=>decodeScore(data)).toThrow()
  })
  it('weist ungültige Partituren vor dem Üben ab',()=>{
    const good=xml(part('B',n('G',2)))
    for (const invalid of [good.replace('G</step>','H</step>'),xml(part('B',n('G',11))),
      good.replace('>2</divisions>','>0</divisions>'),good.replace('>4</duration>','>0</duration>'),
      good.replace('>0</clef-octave-change>','>8</clef-octave-change>'),
      good.replace('<clef>','<key><fifths>9</fifths></key><clef>')]) {
      expect(()=>readMusicXml(invalid)).toThrow()
      expect(()=>readEnsemble(invalid)).toThrow()
    }
    expect(()=>readEnsemble(xml(''))).toThrow()
    expect(()=>readEnsemble(good.replace('<clef>','<key><fifths>9</fifths></key><clef>'),{transpose:-1})).toThrow()
  })
  it('ergänzt bei fehlenden Takten Ruhezeiten und erkennt unnummerierte Stimmen nach Rücksprüngen',()=>{
    const shared=part('X',n('C',5)+back+n('G',4)).replace(' id="X"','')
      .replace('<divisions>2</divisions>','').replace('<clef><sign>G</sign><line>2</line><clef-octave-change>0</clef-octave-change></clef>','')
    const lower=part('B',n('G',2),'F').replace('</part>','<measure><direction/><note><grace/></note>'+n('C',3)+'</measure></part>')
    const score=readEnsemble(xml(shared+lower))
    expect(score.tracks).toHaveLength(3)
    expect(score.tracks[0]!.notes.at(-1)).toMatchObject({measure:2,midi:null,durationBeats:2})
    expect(score.tracks[1]!.notes[0]!.midi).toBe(67)
  })
  it('erhält Mollstufen, Vorzeichen und Vorschub in der Einzelstimme',()=>{
    const music=xml(part('A','<direction/><forward><duration>2</duration></forward>'+
      n('A',4).replace('</step>','</step><alter>-1</alter>')+n('C',5,2)))
      .replace('<clef>','<key><fifths>0</fifths><mode>minor</mode></key><clef>')
    const line=readMusicXml(music,{octave:'adapt_to_voice',voice:'soprano'})
    expect(line.notes.map(note=>note.midi)).toEqual([null,68])
    expect(line.notes[1]!.scaleDegree).toBe('♭1')
    expect(readMusicXml(xml(part('B',n('C',3),'F')),{octave:'adapt_to_voice',voice:'soprano'}).notes[0]!.midi).toBe(60)
    expect(readEnsemble(demo(),{transpose:2}).xml).toContain('<fifths>2</fifths>')
  })
  it('ordnet Akkordtöne im gemeinsamen System nach Stimmlage und übernimmt die Schlüssel je Zeile',()=>{
    const shared=part('Choir',n('E',4)+n('C',5,1,'<chord/>')+back+
      n('G',2,1,'<staff>2</staff>')+n('C',4,1,'<chord/><staff>2</staff>'))
      .replace('<clef>','<clef number="1">').replace('</attributes>','<clef number="2"><sign>F</sign><line>4</line></clef></attributes>')
    const score=readEnsemble(xml(shared))
    expect(score.tracks.map(t=>[t.role,t.clef,t.notes[0]!.midi])).toEqual([
      ['soprano','treble',72],['alto','treble',64],['tenor','bass',60],['bass','bass',43]])
  })
  it('unterscheidet vier unbeschriftete Einzelstimmen und folgt dem Zeitraster der Gesamtansicht',()=>{
    const music=xml(part('S',n('C',5).replace('<duration>4','<duration>2')+n('D',5).replace('<duration>4','<duration>2'))+
      part('A',n('E',4))+part('T',n('C',4),'F')+part('B',n('G',2),'F'))
    const result=readEnsemble(music,{active:'B-V1',all:true})
    expect(result.tracks.map(t=>t.label)).toEqual(['Sopran','Alt','Tenor','Bass'])
  })
  it('trennt zwei gemeinsame Systeme und richtet alle Stimmen an derselben Zeitachse aus',()=>{
    const result = readEnsemble(sample,{active:'P2-V2',all:true})
    expect(result.tracks.map(t=>[t.id,t.role,t.notes[0]!.midi])).toEqual([
      ['P1-V1','soprano',72],['P1-V2','alto',64],['P2-V1','tenor',60],['P2-V2','bass',43]])
    expect(result.notes[0]!.midi).toBe(43)
    expect(result.bars[0]!.staff).toBe(3)
    expect(result.xml.match(/<part id=/g)).toHaveLength(4)
    expect(readEnsemble(sample).xml.match(/<part id=/g)).toHaveLength(1)
  })
  it('übernimmt Tenorschlüssel ohne doppelte Oktavierung und transponiert Notenbild und Zielton',()=>{
    const music = xml(part('T',n('C',4),'G',-1)+part('B',n('C',3),'F'))
    const result = readEnsemble(music,{transpose:2})
    expect(result.tracks.map(t=>t.notes[0]!.midi)).toEqual([62,50])
    expect(result.tracks[0]!.clef).toBe('treble_8vb')
    expect(result.xml).toContain('<step>D</step>')
    expect(result.xml).toContain('<octave>4</octave>')
    expect(readMusicXml(result.xml).notes[0]!.midi).toBe(62)
    expect(()=>readEnsemble(sample,{transpose:7})).toThrow()
    expect(readEnsemble(music,{transpose:-6}).notes[0]!.midi).toBe(54)
    expect(readMusicXml(xml(part('T',n('G',3),'G',-1)),{octave:'adapt_to_voice',voice:'tenor'}).notes[0]!.midi).toBe(55)
    expect(readMusicXml(xml(part('T',n('G',3),'G',-1)),{octave:'adapt_to_voice',voice:'soprano'}).notes[0]!.midi).toBe(67)
  })
  it('trennt gleichzeitige Akkordnoten und ergänzt Pausen bei versetztem Beginn',()=>{
    const result = readEnsemble(xml(part('P',n('E',4)+n('C',5,1,'<chord/>')+back+
      '<forward><duration>2</duration></forward>'+n('G',2,3))))
    expect(result.tracks).toHaveLength(3)
    expect(result.tracks.map(t=>t.notes.find(n=>n.midi!==null)!.midi).sort()).toEqual([43,64,72])
    const bass = result.tracks.find(t=>t.notes.some(n=>n.midi===43))!
    expect(bass.notes[0]!.midi).toBeNull()
    expect(bass.notes[1]!.beatStart).toBe(1)
  })
  it('liest die vierstimmige Probe und schneidet Takte 5–8 ohne Änderung der Quelle aus',()=>{
    const score = readEnsemble(demo(),{active:'P4-V1'})
    expect(score.tracks.map(t=>t.role)).toEqual(['soprano','alto','tenor','bass'])
    const phrase = excerpt(score,5,8)
    expect(phrase.bars.map(b=>b.start)).toEqual([0,4,8,12])
    expect(phrase.notes[0]).toMatchObject({measure:5,beatStart:0})
    expect(phrase.tracks.every(t=>t.notes[0]?.beatStart===0)).toBe(true)
    expect(score.bars[4]!.start).toBe(16)
    expect(phrase.notes[0]!.id).toBe(score.notes.find(n=>n.measure===5)!.id)
    const shifted = readEnsemble(demo(),{transpose:-2})
    expect(shifted.xml).toContain('<fifths>-2</fifths>')
    expect(shifted.notes[0]!.midi).toBe(score.tracks[0]!.notes[0]!.midi!-2)
  })
  it('schneidet Haltebögen an beiden Phrasengrenzen ab',()=>{
    const score = readEnsemble(demo())
    const notes = [{...score.notes[0]!,durationBeats:16}]
    const cut = excerpt({...score,notes},2,3)
    expect(cut.notes[0]).toMatchObject({measure:2,beatStart:0,durationBeats:8})
  })
})
describe('Probensteuerung',()=>{
  it.each([['solo',1,0],['focus',1,.25],['support',.35,.75],['karaoke',0,.8]] as const)('mischt %s', (preset,own,other)=>{
    const tracks = readEnsemble(sample).tracks
    const mix = mixPreset(tracks,'P2-V2',preset)
    expect(mix.map(c=>audibleGain(c,mix))).toEqual([other,other,other,own])
    mix[1]!.solo=true
    expect(audibleGain(mix[0]!,mix)).toBe(0)
    mix[1]!.muted=true
    expect(audibleGain(mix[1]!,mix)).toBe(0)
  })
  it('steigert erst ab 85 %, bleibt unter dem Ziel und endet nach Erfolg im Zieltempo',()=>{
    expect(advance('phrase_loop',1,80,84,88)).toEqual({bpm:80,again:true})
    expect(advance('phrase_loop',2,80,85,88)).toEqual({bpm:85,again:true})
    expect(advance('phrase_loop',3,85,95,88)).toEqual({bpm:88,again:true})
    expect(advance('phrase_loop',4,88,85,88).again).toBe(false)
    expect(advance('phrase_loop',4,88,95).again).toBe(true)
    expect(advance('guided_fadeout',2,80,90).again).toBe(true)
    expect(advance('guided_fadeout',3,80,90).again).toBe(false)
    expect(advance('exam_run',1,80,90).again).toBe(false)
  })
  it('zeigt Taktpunkte einschließlich gelber und fehlender Noten',()=>{
    expect(heatmap([{measure:5,status:'green'},{measure:5,status:'yellow'},{measure:6,status:'missed'},{measure:7,status:'red'}]))
      .toEqual([{measure:5,rate:75},{measure:6,rate:0},{measure:7,rate:0}])
  })
  it.each([43,49,72])('hält MIDI %i gegen eine bewegte enge Gegenstimme',midi=>{
    const drill = holdDrill(midi)
    expect(drill.notes).toHaveLength(1)
    expect(drill.notes[0]).toMatchObject({midi,durationBeats:8})
    expect(drill.tracks[1]!.notes.some(n=>Math.abs(n.midi!-midi)===1)).toBe(true)
  })
})
