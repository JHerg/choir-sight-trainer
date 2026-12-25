import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Scheduler } from 'smplr'
import {
  AUDIO_EXPORT_TAIL_SECONDS,
  audioExportFilename,
  encodePcm16Wav,
  estimateWavBytes,
  planAudioExport,
} from '../src/core/audioExportPlan'
import { createChoirSheet } from '../src/core/choirEditor'
import { appendBar, createSheet, insertNote } from '../src/core/editor'
import { mixPreset } from '../src/core/loopController'
import { readEnsemble } from '../src/core/musicXmlParser'
import { setScoreReadOnly } from '../src/core/scoreAccess'
import * as audioExporter from '../src/audio/audioExporter'
import * as libraryFiles from '../src/ui/libraryFiles'
import { AudioExportForm } from '../src/ui/AudioExportForm'
import { PieceMenu } from '../src/ui/PieceTools'
import type { Piece } from '../src/storage/pieces'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),delMany:vi.fn(),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{}),setMany:vi.fn(async()=>{})}))

beforeEach(()=>{
  vi.clearAllMocks()
})

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
})

function makeSatbTwoBars() {
  let xml=createChoirSheet('Abend: am Fluss?',0,'4/4')
  xml=insertNote(xml,{track:'P1-V1',measure:1,index:0},{step:'C',octave:5,alter:0},4) // Sopran C5
  xml=insertNote(xml,{track:'P2-V1',measure:1,index:0},{step:'E',octave:4,alter:0},4)
  xml=insertNote(xml,{track:'P3-V1',measure:1,index:0},{step:'G',octave:3,alter:0},4) // Tenor G3
  xml=insertNote(xml,{track:'P4-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4) // Bass G2
  xml=appendBar(xml)
  xml=insertNote(xml,{track:'P1-V1',measure:2,index:0},{step:'G',octave:5,alter:0},4) // Sopran G5
  xml=insertNote(xml,{track:'P2-V1',measure:2,index:0},{step:'G',octave:4,alter:0},4)
  xml=insertNote(xml,{track:'P3-V1',measure:2,index:0},{step:'C',octave:4,alter:0},4) // Tenor C4
  xml=insertNote(xml,{track:'P4-V1',measure:2,index:0},{step:'C',octave:3,alter:0},4) // Bass C3
  return xml
}

it('kodiert valide 16-Bit-PCM-WAV-Header, begrenzt Peaks auf 0,95 und verstärkt leise Signale nicht',()=>{
  // Übersteuertes Stereo-Signal (Peak 2.0) -> skaliert sauber auf 0.95
  const left=new Float32Array([0,2.0,-1.0,0.5])
  const right=new Float32Array([0,-2.0,1.0,-0.5])
  const stereo=encodePcm16Wav([left,right],44100)
  const view=new DataView(stereo.buffer)
  expect(String.fromCharCode(...stereo.slice(0,4))).toBe('RIFF')
  expect(String.fromCharCode(...stereo.slice(8,12))).toBe('WAVE')
  expect(String.fromCharCode(...stereo.slice(12,16))).toBe('fmt ')
  expect(view.getUint16(20,true)).toBe(1) // PCM
  expect(view.getUint16(22,true)).toBe(2) // Stereo
  expect(view.getUint32(24,true)).toBe(44100)
  expect(view.getUint32(28,true)).toBe(44100*4)
  expect(view.getUint16(34,true)).toBe(16)
  expect(view.getUint32(40,true)).toBe(4*2*2)
  // Frame 1: left = 2.0 * (0.95/2.0) = 0.95 -> ~31129; right = -0.95 -> ~-31130
  expect(view.getInt16(44+4,true)).toBe(Math.round(0.95*0x7fff))
  expect(view.getInt16(44+6,true)).toBe(-Math.round(0.95*0x8000))

  // Leises Mono-Signal (Peak 0.25) -> wird NICHT hochgezogen!
  const quiet=new Float32Array([0.25,-0.125])
  const mono=encodePcm16Wav([quiet],22050)
  const mv=new DataView(mono.buffer)
  expect(mv.getUint16(22,true)).toBe(1)
  expect(mv.getUint32(24,true)).toBe(22050)
  expect(mv.getInt16(44,true)).toBe(Math.round(0.25*0x7fff))
})

it('plant Audio-Export für Bass (G2–C3) & Sopran (C5–G5) mit Ausklingzeit, Loop, Transposition, Stumm- und Längen-Schutz',()=>{
  const xml=makeSatbTwoBars()
  const score=readEnsemble(xml,{active:'P4-V1',transpose:2})
  const mix=mixPreset(score.tracks,'P4-V1','focus')

  // Ganzes Stück (8 Schläge bei 60 BPM = 8s + 1.8s Ausklingzeit = 9.8s)
  const whole=planAudioExport(score,mix,60)
  expect(whole.playable).toBe(true)
  expect(whole.musicSeconds).toBeCloseTo(8,5)
  expect(whole.totalSeconds).toBeCloseTo(8+AUDIO_EXPORT_TAIL_SECONDS,5)
  // Transposition (+2 HT) im Score enthalten: Bass G2(43)->A2(45), Sopran C5(72)->D5(74)
  expect(whole.phrase.tracks.find(t=>t.id==='P4-V1')!.notes[0]!.midi).toBe(45)
  expect(whole.phrase.tracks.find(t=>t.id==='P1-V1')!.notes[0]!.midi).toBe(74)

  // Loop Takt 2-2 (4 Schläge bei 60 BPM = 4s + 1.8s)
  const loop=planAudioExport(score,mix,60,{from:2,to:2})
  expect(loop.playable).toBe(true)
  expect(loop.musicSeconds).toBeCloseTo(4,5)
  expect(estimateWavBytes(loop.totalSeconds,'compact')).toBeLessThan(estimateWavBytes(loop.totalSeconds,'high'))

  // Alle Stimmen stummgeschaltet -> sauber blockiert
  const mutedMix=mix.map(c=>({...c,muted:true}))
  const mutedPlan=planAudioExport(score,mutedMix,60)
  expect(mutedPlan.playable).toBe(false)
  expect(mutedPlan.reason).toBe('muted')

  // Reiner Pausen-Takt -> sauber blockiert
  let restScoreXml=createSheet('Pausen','bass',0,'4/4')
  restScoreXml=insertNote(restScoreXml,{track:'P1-V1',measure:1,index:0},{step:'G',octave:2,alter:0},4)
  restScoreXml=appendBar(restScoreXml)
  restScoreXml=insertNote(restScoreXml,{track:'P1-V1',measure:2,index:0},null,4)
  const restScore=readEnsemble(restScoreXml)
  const emptyLoop=planAudioExport(restScore,mixPreset(restScore.tracks,'P1-V1','focus'),80,{from:2,to:2})
  expect(emptyLoop.playable).toBe(false)
  expect(emptyLoop.reason).toBe('empty')

  // > 10 Minuten -> iOS-Speicherschutz blockiert sauber
  const tooSlow=planAudioExport(score,mix,0.5)
  expect(tooSlow.playable).toBe(false)
  expect(tooSlow.reason).toBe('too_long')

  // Dateinamen-Formatierung
  expect(audioExportFilename({
    title:'Abend: am Fluss?',voiceLabel:'Bass',bpm:80,transpose:2,range:{from:2,to:4},
  })).toBe('Abend am Fluss - Bass - 80 BPM - +2 HT - Takt 2-4.wav')
})

it('plant mit lookaheadMs: Infinity auch Noten deutlich nach 0,2 s synchron und nutzt 44,1-kHz-Fallback bei 22,05-kHz-Fehler',()=>{
  // 1) Verifiziert realen smplr-Scheduler mit lookaheadMs: Infinity für t = 0.05s, 2.05s, 5.05s
  const dispatched:number[]=[]
  const fakeCtx={currentTime:0} as unknown as BaseAudioContext
  const scheduler=Scheduler(fakeCtx,{lookaheadMs:Infinity})
  for (const time of [0.05,2.05,5.05]) {
    scheduler.schedule({note:60,time},e=>{
      if (typeof e==='object' && e.time!==undefined) dispatched.push(e.time)
    })
  }
  expect(dispatched).toEqual([0.05,2.05,5.05])
  scheduler.stop()

  // 2) Verifiziert echten 22050-Hz -> 44100-Hz-Mono-Fallback in createOfflineContext
  const constructed:{channels:number,sampleRate:number}[]=[]
  class FakeOfflineAudioContext {
    sampleRate:number
    constructor(channels:number,_length:number,sampleRate:number) {
      constructed.push({channels,sampleRate})
      if (sampleRate===22050) throw new RangeError('22050 unsupported')
      this.sampleRate=sampleRate
    }
  }
  vi.stubGlobal('OfflineAudioContext',FakeOfflineAudioContext)
  const ctx=audioExporter.createOfflineContext(5,'compact')
  vi.unstubAllGlobals()
  expect(constructed).toEqual([{channels:1,sampleRate:22050},{channels:1,sampleRate:44100}])
  expect(ctx.sampleRate).toBe(44100)
})

it('fängt iOS-Safari NotAllowedError und AbortError sauber ab, bietet Audio teilen/speichern an und gibt Object-URL frei',async()=>{
  const xml=makeSatbTwoBars()
  const score=readEnsemble(xml,{active:'P4-V1'})
  const mix=mixPreset(score.tracks,'P4-V1','focus')
  const stopPlayback=vi.fn()

  // tryShareOrDownload unit check für NotAllowedError & AbortError
  const dummy=new File([new Uint8Array(64)],'Test.wav',{type:'audio/wav'})
  const saveFn=vi.fn()
  expect(await libraryFiles.tryShareOrDownload(dummy,{
    canShare:()=>true,
    share:vi.fn().mockRejectedValue(new DOMException('No gesture','NotAllowedError')),
  },saveFn)).toBe('needs-gesture')
  expect(saveFn).not.toHaveBeenCalled()

  expect(await libraryFiles.tryShareOrDownload(dummy,{
    canShare:()=>true,
    share:vi.fn().mockRejectedValue(new DOMException('Cancelled','AbortError')),
  },saveFn)).toBe('cancelled')
  expect(saveFn).not.toHaveBeenCalled()

  // UI-Test: AudioExportForm mit NotAllowedError -> fertige Datei bleibt + Teilen-Button + Object-URL-Cleanup
  const createUrl=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:test-wav')
  const revokeUrl=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{})
  vi.spyOn(audioExporter,'renderPracticeWav').mockResolvedValue(dummy)
  vi.spyOn(libraryFiles,'tryShareOrDownload').mockResolvedValue('needs-gesture')
  const shareAgain=vi.spyOn(libraryFiles,'shareOrDownload').mockResolvedValue('shared')

  const user=userEvent.setup()
  const view=render(
    <AudioExportForm
      config={{
        title:'Abend am Fluss',score,mix,bpm:80,transpose:0,voiceLabel:'Bass',
        mixSummary:'Bass · Fokus-Mix',loop:{from:2,to:2},preferLoop:false,stopPlayback,
      }}
      onCancel={vi.fn()}
    />,
  )

  // Wechsel Kompakt <-> Hoch & Ganzes Stück <-> Abschnitt
  expect(screen.getByRole('button',{name:/Kompakt/}).getAttribute('aria-pressed')).toBe('true')
  await user.click(screen.getByRole('button',{name:/Hoch/}))
  expect(screen.getByRole('button',{name:/Hoch/}).getAttribute('aria-pressed')).toBe('true')
  await user.click(screen.getByRole('button',{name:/Abschnitt \(Takt 2–2\)/}))

  await user.click(screen.getByRole('button',{name:'Audio erstellen'}))
  expect(stopPlayback).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole('button',{name:'Audio teilen / speichern'})).toBeTruthy()
  expect(screen.getByRole('link',{name:'Direkt herunterladen'}).getAttribute('href')).toBe('blob:test-wav')
  expect(screen.queryByRole('alert')).toBeNull()

  await user.click(screen.getByRole('button',{name:'Audio teilen / speichern'}))
  expect(shareAgain).toHaveBeenCalledWith(dummy)

  view.unmount()
  expect(createUrl).toHaveBeenCalledTimes(1)
  expect(revokeUrl).toHaveBeenCalledWith('blob:test-wav')
})

it('bietet Audio exportieren im PieceMenu auch für schreibgeschützte Stücke (readOnly) und Übungen an',async()=>{
  const xml=makeSatbTwoBars()
  const score=readEnsemble(xml,{active:'P4-V1'})
  const mix=mixPreset(score.tracks,'P4-V1','focus')
  const lockedPiece:Piece={id:'sheet:ro',title:'Choral',xml:setScoreReadOnly(xml,true),builtIn:false,readOnly:true}
  const user=userEvent.setup()

  render(
    <PieceMenu
      piece={lockedPiece}
      marks={[]}
      editing={false}
      edit={vi.fn()}
      save={vi.fn(async()=>{})}
      jump={vi.fn()}
      disabled={false}
      xml={score.xml}
      tracks={['P4-V1']}
      audioExport={{title:'Choral',score,mix,bpm:80,transpose:0,voiceLabel:'Bass',mixSummary:'Bass · Fokus-Mix'}}
      selection={{active:'P4-V1',all:false,transpose:0,showLyrics:true}}
    />,
  )
  await user.click(screen.getByRole('button',{name:'Mehr'}))
  await user.click(await screen.findByRole('button',{name:'Audio exportieren'}))
  expect(await screen.findByRole('button',{name:'Audio erstellen'})).toBeTruthy()
  await waitFor(()=>expect(screen.getByText('Bass · Fokus-Mix')).toBeTruthy())
})
