import { get, set } from 'idb-keyval'
import type { PracticeOptions } from '../core/drillGenerator'
import { majorKeys } from '../core/theoryHelpers'
import type { ClefTrainingMode, MixerChannelState, SingingOctaveMode } from '../core/types'
import type { SingingVoice } from '../core/pitchSmoothing'
import type { HintMode } from '../core/reading'
import type { CountMode } from '../core/counting'
import type { Assessment } from '../core/scoringEngine'
import type { ChoirMode } from '../core/loopController'
import type { Ensemble } from '../core/musicXmlParser'
import {
  PITCH_PIPE_MAX_MIDI,
  PITCH_PIPE_MIN_MIDI,
  type PitchPipeSettings,
} from '../core/pitchPipe'
import { listScoreVerses, normalizeVerses } from '../core/verseFilter'

export interface ReaderSettings {
  layout?:ClefTrainingMode
  voice?:SingingVoice
  mode:'wait'|'listen'|Assessment|ChoirMode
  octave:SingingOctaveMode
  hint:HintMode
  countMode:CountMode
  zoom:number
  bpm:number
  target:number
  ramp:boolean
  all:boolean
  showLyrics:boolean
  fade:boolean
  beatVisible:boolean
  click:boolean
  subdivision:boolean
  accompany:boolean
  ribbon:boolean
  live:boolean
}

export interface PieceSettings {
  trackId?:string
  voice?:SingingVoice
  custom?:MixerChannelState[]
  from:number
  to?:number
  loop?:boolean
  verses?:number[] | null
  transpose:number
  record:boolean
}

export type StandCountGranularity = 'coarse'|'all'
export interface StandSettings {
  scale:number
  hintSeen:boolean
  unrollVerses:boolean
  fillEmptyRepeatLyrics:boolean
  largeLyrics:boolean
  allMeasureNumbers:boolean
  showCounts:boolean
  countGranularity:StandCountGranularity
}

export type PrintSize = 'compact'|'normal'|'large'|'xlarge'
export type PrintOrientation = 'portrait'|'landscape'
export interface PrintSettings {
  size:PrintSize
  orientation:PrintOrientation
  unrollVerses:boolean
}

type PracticeSettings = Omit<PracticeOptions,'voice'> & {subdivision:boolean}
export const readerDefaults:ReaderSettings={
  showLyrics:true,
  mode:'wait', octave:'adapt_to_voice',hint:'off',countMode:'off',zoom:1,bpm:80,target:100,
  ramp:false,all:false,fade:false,beatVisible:true,click:true,subdivision:false,accompany:false,ribbon:true,live:false,
}
export const pieceDefaults:PieceSettings={from:1,transpose:0,record:false}
export const practiceDefaults:PracticeSettings={
  mode:'warmup', bpm:80, key:'C', prelude:true, click:true, subdivision:false,
}
export const pitchPipeDefaults:PitchPipeSettings={
  mode:'single', sound:'piano',
}
export const standDefaults:StandSettings={
  scale:100,hintSeen:false,unrollVerses:false,fillEmptyRepeatLyrics:false,largeLyrics:false,
  allMeasureNumbers:false,showCounts:false,countGranularity:'coarse',
}
export const printDefaults:PrintSettings={size:'normal',orientation:'portrait',unrollVerses:false}

function fields(data:unknown):Record<string,unknown> {
  return data && typeof data==='object' && !Array.isArray(data) ? data as Record<string,unknown> : {}
}
function option<const T extends string>(value:unknown, allowed:readonly T[]) {
  return allowed.find(v=>v===value)
}
function number(value:unknown,low:number,high:number,step=1) {
  return typeof value==='number' && value>=low && value<=high && Number.isInteger(value/step) ? value : undefined
}
function flag(value:unknown, fallback=false) {
  return typeof value==='boolean'?value:fallback
}
const voice=(value:unknown)=>option(value,['bass','tenor','alto','soprano'])

function readerSettings(raw:unknown):ReaderSettings {
  const d=fields(raw)
  const base=readerDefaults
  return {
    showLyrics:flag(d.showLyrics,base.showLyrics),
    layout:option(d.layout,['treble','bass','combined_alternate','combined_grand_staff']),
    voice:voice(d.voice),
    mode:option(d.mode,['wait','listen','sing','ta','clap','phrase_loop','guided_fadeout','exam_run','friction_hold'])??base.mode,
    octave:option(d.octave,['strict','adapt_to_voice'])??base.octave,
    hint:option(d.hint,['off','numbers_1_7','solfege_do_re_mi','auto_fade_hints'])??base.hint,
    countMode:option(d.countMode,['off','quarter','eighth'])??base.countMode,
    zoom:number(d.zoom,.75,1.5,.125)??base.zoom,
    bpm:number(d.bpm,40,160)??base.bpm,
    target:number(d.target,40,160)??base.target,
    ramp:flag(d.ramp),all:flag(d.all),fade:flag(d.fade),beatVisible:flag(d.beatVisible,true),
    click:flag(d.click,true),subdivision:flag(d.subdivision),accompany:flag(d.accompany),
    ribbon:flag(d.ribbon,true),live:flag(d.live),
  }
}

function practiceSettings(raw:unknown):PracticeSettings {
  const d=fields(raw)
  return {
    mode:option(d.mode,['warmup','ensemble','metronome'])??practiceDefaults.mode,
    key:option(d.key,majorKeys)??practiceDefaults.key,
    bpm:number(d.bpm,60,120,4)??practiceDefaults.bpm,
    click:flag(d.click,true),prelude:flag(d.prelude,true),subdivision:flag(d.subdivision),
  }
}

function pitchPipeSettings(raw:unknown):PitchPipeSettings {
  const d=fields(raw)
  return {
    clef:option(d.clef,['treble','treble_8vb','bass']),
    midi:number(d.midi,PITCH_PIPE_MIN_MIDI,PITCH_PIPE_MAX_MIDI),
    mode:option(d.mode,['single','major','minor'])??pitchPipeDefaults.mode,
    sound:option(d.sound,['piano','pipe'])??pitchPipeDefaults.sound,
  }
}

function standSettings(raw:unknown):StandSettings {
  const d=fields(raw)
  return {
    scale:number(d.scale,70,160,10)??standDefaults.scale,
    hintSeen:flag(d.hintSeen,false),
    unrollVerses:flag(d.unrollVerses,false),
    fillEmptyRepeatLyrics:flag(d.fillEmptyRepeatLyrics,false),
    largeLyrics:flag(d.largeLyrics,false),
    allMeasureNumbers:flag(d.allMeasureNumbers,false),
    showCounts:flag(d.showCounts,false),
    countGranularity:option(d.countGranularity,['coarse','all'])??standDefaults.countGranularity,
  }
}

function printSettings(raw:unknown):PrintSettings {
  const d=fields(raw)
  return {
    size:option(d.size,['compact','normal','large','xlarge'])??printDefaults.size,
    orientation:option(d.orientation,['portrait','landscape'])??printDefaults.orientation,
    unrollVerses:flag(d.unrollVerses,false),
  }
}

function mixer(raw:unknown,score:Ensemble) {
  if (!Array.isArray(raw) || raw.length!==score.tracks.length) return
  const channels:MixerChannelState[]=[]
  for (const [i,track] of score.tracks.entries()) {
    const d=fields(raw[i])
    const instrument=option(d.instrument,['piano','cello','soft_pad'])
    if (track.id!==d.trackId || !instrument || typeof d.volume!=='number' || !(d.volume>=0 && d.volume<=1)
      || typeof d.pan!=='number' || !(Math.abs(d.pan)<=1)) return
    channels.push({trackId:track.id,instrument,volume:d.volume,pan:d.pan,solo:flag(d.solo),muted:flag(d.muted)})
  }
  return channels
}

function versesValue(raw:unknown, available:readonly number[]):number[] | null {
  if (!Array.isArray(raw)) return null
  const numbers = raw.filter((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1)
  return normalizeVerses(numbers, available)
}

export function pieceSettings(raw:unknown,score:Ensemble,availableVerses?:readonly number[]):PieceSettings {
  const d=fields(raw)
  const from=number(d.from,1,score.bars.length)??1
  const trackId=score.tracks.find(track=>track.id===d.trackId)?.id
  const loop=flag(d.loop,false)
  const verses=versesValue(d.verses, availableVerses ?? listScoreVerses(score.xml))
  return {
    trackId, voice:voice(d.voice), custom:mixer(d.custom,score),
    from,to:number(d.to,from,score.bars.length),
    ...(loop?{loop}:{}),
    ...(verses?{verses}:{}),
    transpose:number(d.transpose,-6,6)??0,record:flag(d.record),
  }
}

// Keep independent records so changing a filter never rewrites the library or calibration.
function store<T>(key:string,decode:(value:unknown)=>T) {
  return {
    async read() { return decode(await get<unknown>(key)) },
    async save(value:T) { await set(key,value) },
  }
}
export const libraryStore=store('choir-library-v1',value=>option(value,['C','G','F'])??'C')
export const sheetClefStore=store('choir-sheet-clef-v1',value=>option(value,['bass','treble','treble_8vb'])??'treble')
export const practiceStore=store('choir-practice-v1',practiceSettings)
export const pitchPipeStore=store('choir-pitch-pipe-v1',pitchPipeSettings)
export const standStore=store('choir-stand-v1',standSettings)
export const printStore=store('choir-print-v1',printSettings)
export const readerStore=store('choir-reader-v1',readerSettings)
export const pieceStore=(id:string,score:Ensemble,availableVerses?:readonly number[])=>
  store('choir-piece-v1:'+id,data=>pieceSettings(data,score,availableVerses))

export function cachedTheme() {
  try { return localStorage.getItem('theme')==='dark'?'dark' as const:'light' as const }
  catch { return 'light' as const }
}
export const themeStore=store('choir-theme-v1',value=>option(value,['light','dark'])??cachedTheme())
export const awakeStore=store('choir-keep-awake-v1',value=>flag(value))

const conductorListeners = new Set<(enabled: boolean) => void>()
const rawConductorStore = store('choir-conductor-tools-v1', value => flag(value, false))
export const conductorToolsStore = {
  read: rawConductorStore.read,
  async save(enabled: boolean) {
    for (const listener of conductorListeners) listener(enabled)
    await rawConductorStore.save(enabled)
  },
}
export function subscribeConductorTools(listener: (enabled: boolean) => void) {
  conductorListeners.add(listener)
  return () => { conductorListeners.delete(listener) }
}

const directorMarksListeners = new Set<(visible: boolean) => void>()
const rawDirectorMarksStore = store('choir-director-marks-v1', value => flag(value, true))
export const directorMarksVisibleStore = {
  read: rawDirectorMarksStore.read,
  async save(visible: boolean) {
    for (const listener of directorMarksListeners) listener(visible)
    await rawDirectorMarksStore.save(visible)
  },
}
export function subscribeDirectorMarksVisible(listener: (visible: boolean) => void) {
  directorMarksListeners.add(listener)
  return () => { directorMarksListeners.delete(listener) }
}

const lastPieceKey='choir-last-piece-v1'
export function readLastPieceId() {
  try { return localStorage.getItem(lastPieceKey)||undefined }
  catch { return undefined }
}
export function saveLastPieceId(id?:string) {
  try {
    if (id) localStorage.setItem(lastPieceKey,id)
    else localStorage.removeItem(lastPieceKey)
  } catch { /* Ignore when storage is blocked. */ }
}

const lastSetlistKey='choir-last-setlist-v1'
export function readLastSetlistId() {
  try { return localStorage.getItem(lastSetlistKey)||undefined }
  catch { return undefined }
}
export function saveLastSetlistId(id?:string) {
  try {
    if (id) localStorage.setItem(lastSetlistKey,id)
    else localStorage.removeItem(lastSetlistKey)
  } catch { /* Ignore when storage is blocked. */ }
}
