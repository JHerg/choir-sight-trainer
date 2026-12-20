import { describe, expect, it } from 'vitest'
import { evaluate, type Attack, type Assessment } from './scoringEngine'
import { VocalTake } from './vocalTake'
import type { TargetNote } from './types'

function note(midi: number | null, beatStart=0, durationBeats=1): TargetNote {
  return { id:'n'+beatStart, measure:1, beatStart, durationBeats, midi }
}
function tone(midi: number, start=0, end=1): Attack {
  const pitch = Array.from({length:Math.round((end-start)*100)},(_,i)=>({time:start+i/100,midi}))
  return {start,end,pitch}
}
function single(attack: Attack, mode: Assessment='sing', midi=43) {
  return evaluate([note(midi)],[attack],60,0,mode).notes[0]!
}

describe('Intonation und Tonruhe', () => {
  it.each([43,48,72,79])('prüft MIDI %i einschließlich der Grenzwerte', midi => {
    for (const sign of [-1,1]) {
      for (const [cents,status] of [[0,'green'],[35,'green'],[36,'yellow'],[65,'yellow'],[66,'red']] as const) {
        const result = single(tone(midi+sign*cents/100),'sing',midi)
        expect(result.status).toBe(status)
        expect(result.stabilityScore).toBe(100)
      }
    }
  })
  it('ignoriert 150 ms Einschwingen und 80 ms Ausklang, erkennt Absacken davor', () => {
    const sound = tone(43)
    sound.pitch.forEach(p => { if (p.time < .15 || p.time >= .92) p.midi = 40 })
    expect(single(sound)).toMatchObject({status:'green',stabilityScore:100,intonationScore:100})
    sound.pitch.forEach(p => { if (p.time >= .64) p.midi = 42 })
    const result = single(sound)
    expect(result.feedback).toContain('Am Ende abgesackt')
    expect(result.stabilityScore).toBeLessThan(80)
    expect(result.status).not.toBe('green')
  })
  it('berücksichtigt Schwankungen, zu wenig messbare Tonhöhe und fehlende Noten', () => {
    const wavering = tone(43)
    wavering.pitch.forEach((p,i) => { p.midi += i%2 ? .45 : -.45 })
    expect(single(wavering).feedback).toContain('Ton schwankt')
    const sound = tone(43)
    sound.pitch.forEach((p,i) => { p.midi += i%2 ? 1 : -1 })
    expect(single(sound).status).toBe('red')
    expect(single({...sound,pitch:[]}).status).toBe('missed')
    expect(single({...sound,pitch:[sound.pitch[25]!]}).status).toBe('missed')
    expect(evaluate([note(72)],[],60,60,'sing').notes[0]!.status).toBe('missed')
  })
  it('bildet eine gerichtete Tendenz und besteht ab genau 65 Prozent', () => {
    const targets = Array.from({length:20},(_,i)=>note(72,i))
    for (const sign of [-1,1]) {
      const events = targets.map((_,i)=>tone(72+sign*.2,i,i+1))
      const report = evaluate(targets,events.slice(0,13),60,0,'sing')
      expect(report.trend).toContain(sign<0 ? 'zu tief' : 'zu hoch')
      expect(report.rate).toBe(65)
      expect(report.passed).toBe(true)
      expect(evaluate(targets,events.slice(0,12),60,0,'sing').passed).toBe(false)
    }
    expect(evaluate([note(43),note(43,1)],[tone(43.2),tone(42.8,1,2)],60,0,'sing').trend).toBe('')
  })
})

describe('Einsatz und Haltedauer', () => {
  it.each([-151,-150,0,150,151])('korrigiert 60 ms Gerätelatenz vor der Einsatzprüfung (%i ms)', delta => {
    const start = (60+delta)/1000
    const result = evaluate([note(43)],[tone(43,start,1.06)],60,60,'sing').notes[0]!
    expect(result.onsetDeltaMs).toBe(delta)
    expect(result.status === 'green').toBe(Math.abs(delta)<=150)
    if (delta < -150) expect(result.feedback).toContain('Einsatz zu früh')
    if (delta > 150) expect(result.feedback).toContain('Einsatz zu spät')
  })
  it('wertet punktiertes Ta ohne Tonhöhe und erkennt den Übergang in die Pause', () => {
    const targets = [note(43,0,1.5),note(null,1.5,.5)]
    const score = (end:number) => evaluate(targets,[tone(80,0,end)],120,0,'ta')
    expect(score(.75).notes).toHaveLength(1)
    expect(score(.75).notes[0]).toMatchObject({status:'green',intonationScore:null,coverage:100})
    expect(score(.4).notes[0]!.feedback).toContain('Zu früh abgesetzt')
    expect(score(.92).notes[0]!.feedback).toContain('In die Pause gesungen')
    expect(single(tone(42,0,1.25),'ta').feedback).toContain('Zu lange gehalten')
    expect(single(tone(43,.24,.68)).rhythmScore).toBeLessThan(65)
    expect(single(tone(43,-.23,1)).status).toBe('yellow')
  })
  it('ordnet Klatscher nur einmal zu und verlangt weder Tonhöhe noch Dauer', () => {
    const clap = {start:.01,end:.01,pitch:[]}
    const result = evaluate([note(43),note(44,1)],[clap],120,0,'clap')
    expect(result.notes[0]).toMatchObject({status:'green',intonationScore:null,coverage:null})
    expect(result.notes[1]!.status).toBe('missed')
    expect(result.trend).toBe('')
    expect(single({...clap,start:.2},'clap').feedback).toContain('Einsatz zu spät')
  })
  it('erkennt einen erneuten Stimmeinsatz mitten in der Pause unabhängig vom Absetzen', () => {
    const notes = [note(43),note(null,1),note(45,2)]
    const result = evaluate(notes,[tone(80),tone(80,1.3,1.6),tone(80,2,3)],60,0,'ta')
    expect(result.notes[0]!.feedback).toContain('In die Pause gesungen')
    expect(result.notes[0]!.status).toBe('red')
    expect(result.notes[1]!.status).toBe('green')
    const early = evaluate(notes,[tone(80),tone(80,1.82,3)],60,0,'ta')
    expect(early.notes[0]!.status).toBe('green')
    expect(early.notes[1]!.feedback).toContain('Einsatz zu früh')
    const finalRest = evaluate(notes.slice(0,2),[tone(43),tone(43,1.85,1.95)],60,0,'sing')
    expect(finalRest.notes[0]).toMatchObject({status:'red',feedback:['In die Pause gesungen']})
  })
  it('überspringt veraltete Einsätze, erkennt eine ausgelassene Note und trifft kurze Achtel', () => {
    const score = evaluate([note(72,0,.5),note(74,.5,.5),note(76,1,.5)],
      [tone(60,-1,-.8),tone(72,0,.2),tone(76,.4,.6)],150,0,'sing')
    expect(score.notes.map(n=>n.status)).toEqual(['green','missed','green'])
  })
})

describe.each([
  {level:'relaxed', green:50, yellow:75, onTime:200, late:320, held:55},
  {level:'choir', green:35, yellow:65, onTime:150, late:260, held:65},
  {level:'precise', green:20, yellow:40, onTime:100, late:180, held:80},
] as const)('Bewertungsstrenge $level', ({level,green,yellow,onTime,late,held}) => {
  function assess(midi: number, attack: Attack, mode: Assessment='sing') {
    return evaluate([note(midi)],[attack],60,0,mode,level).notes[0]!
  }
  it.each([43,79])('bewertet Intonation in beide Richtungen für MIDI %i', midi => {
    for (const sign of [-1,1]) {
      for (const [cents,status] of [[green,'green'],[green+1,'yellow'],[yellow,'yellow'],[yellow+1,'red'],[76,'red']] as const) {
        expect(assess(midi,tone(midi+sign*cents/100)).status).toBe(status)
      }
    }
  })
  it('unterscheidet frühe und späte Einsätze bei Gesang, Ta und Klatschen', () => {
    for (const mode of ['sing','ta','clap'] as const) {
      for (const sign of [-1,1]) {
        for (const [ms,status] of [[onTime,'green'],[onTime+1,'yellow'],[late,'yellow'],[late+1,'red']] as const) {
          expect(assess(48,tone(48,sign*ms/1000),mode).status).toBe(status)
        }
      }
    }
  })
  it('erlaubt Luft vor dem Folgeton und erkennt deutlich zu frühes Absetzen', () => {
    for (const mode of ['sing','ta'] as const) {
      const score = (end:number) => evaluate([note(72),note(74,1)],
        [tone(72,0,end),tone(74,1,2)],60,0,mode,level).notes[0]!
      expect(score(held/100)).toMatchObject({status:'green',feedback:[]})
      expect(score((held-1)/100)).toMatchObject({status:'yellow',feedback:['Zu früh abgesetzt']})
      expect(score(.32)).toMatchObject({status:'red',feedback:['Zu früh abgesetzt']})
    }
  })
  it('meldet falsche Einsätze, ausgelassene Töne und Hineinsingen in die Pause', () => {
    for (const delta of [-.5,.5]) expect(assess(43,tone(43,delta)).status).toBe('red')
    const report = evaluate([note(43),note(null,1),note(43,2)],[tone(43,0,1.35)],60,0,'sing',level)
    expect(report.notes[0]).toMatchObject({status:'red',feedback:['In die Pause gesungen']})
    expect(report.notes[1]!.status).toBe('missed')
  })
  it('bewertet einen vorgezogenen Einsatz nach der Pause nur einmal', () => {
    const targets = [note(43),note(null,1),note(45,2)]
    const sounds = [tone(43),tone(45,2-late/1000,3)]
    for (const mode of ['ta','sing'] as const) {
      const {notes} = evaluate(targets,sounds,60,0,mode,level)
      expect(notes[0]).toMatchObject({status:'green',feedback:[]})
      expect(notes[1]).toMatchObject({status:'yellow',feedback:['Einsatz zu früh']})
    }
  })
})

describe('Chorgesang', () => {
  it('behält bei kurzen Noten die mittleren Frames und begrenzt die Einschwingzeit auf ein Viertel', () => {
    const sound = tone(48,0,.2)
    sound.pitch = [0,.04,.05,.06,.16,.19].map(time=>({time,midi:time>=.05 && time<.16 ? 48 : 46}))
    const report = evaluate([note(48,0,.2)],[sound],60,0,'sing')
    expect(report.notes[0]).toMatchObject({status:'green',intonationScore:100})
  })
  it('empfiehlt beim kurzen, bis zum Ende gesungenen Achtel einen früheren Einsatz', () => {
    const result = evaluate([note(48,0,.25)],[tone(48,.10,.25)],60,0,'sing').notes[0]!
    expect(result).toMatchObject({status:'yellow',coverage:60,feedback:['Etwas früher einsetzen']})
  })
  it('wertet die Mitte des Tons trotz vereinzelter Ausreißer und natürlichem Vibrato', () => {
    const sound = tone(43)
    sound.pitch.forEach((p,i) => { p.midi += .3*Math.sin(2*Math.PI*5*p.time) + (i===45 ? 12 : 0) })
    expect(single(sound)).toMatchObject({status:'green',feedback:[]})
    const biased = tone(72.34)
    biased.pitch.forEach((p,i) => { if (i%2) p.midi += .12 })
    expect(single(biased,'sing',72).status).toBe('yellow')
    biased.pitch.forEach((p,i) => { p.midi = i%5<2 ? 72.46 : 72.34 })
    expect(single(biased,'sing',72).status).toBe('green')
  })
  it('erkennt einen stark verspäteten gebundenen Tonwechsel', () => {
    const legato = tone(43,0,2)
    legato.pitch.forEach(p => { if (p.time>=1.32) p.midi=45 })
    const result = evaluate([note(43),note(45,1)],[legato],60,0,'sing').notes[1]!
    expect(result.status).toBe('red')
    expect(result.feedback).toContain('Einsatz zu spät')
  })
})

describe('Stimmaktivität', () => {
  it('trennt zwei Ta-Silben ohne gültige Tonhöhe und verwirft Störimpulse', () => {
    const take = new VocalTake(false)
    for (let i=0;i<200;i++) {
      const loud = i===3 || (i>=20 && i<90) || (i>=100 && i<180)
      take.push(i/100,loud ? .09 : .001,null)
    }
    expect(take.attacks).toHaveLength(2)
    expect(take.attacks[0]!.start).toBeCloseTo(.2)
    expect(take.attacks[0]!.end).toBeCloseTo(.9)
    expect(take.attacks[1]!.start).toBeCloseTo(1)
  })
  it('erkennt im Legato einen neuen Zielton, aber keinen kurzen Ausreißer', () => {
    const take = new VocalTake(true)
    for (let i=0;i<200;i++) take.push(i/100,.1,i===25?50:i<100?43:45)
    expect(take.attacks).toHaveLength(2)
    expect(take.attacks[1]!.start).toBeCloseTo(1)
  })
  it('wertet ein Absacken vor einer Pause als Teil des gehaltenen Tons', () => {
    const take = new VocalTake(true)
    for (let i=0;i<100;i++) take.push(i/100,.1,i<62?43:42,false)
    expect(take.attacks).toHaveLength(1)
    expect(single(take.attacks[0]!).feedback).toContain('Am Ende abgesackt')
  })
})
