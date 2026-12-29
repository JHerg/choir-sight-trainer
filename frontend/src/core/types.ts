export type VoiceRole = 'soprano' | 'alto' | 'tenor' | 'bass' | 'piano' | 'custom';
export type ClefType = 'treble' | 'treble_8vb' | 'bass';
export type ClefTrainingMode = 'treble' | 'bass' | 'combined_alternate' | 'combined_grand_staff';
export type SingingOctaveMode = 'strict' | 'adapt_to_voice';
export type TrainingMode =
  | 'wait_mode'         // Cursor wartet je Note bis Ton >= 300 ms sauber getroffen
  | 'phrase_loop'       // Vorspielen -> Vorzähler -> Nachsingen -> Bewerten (optional Tempo-Rampe)
  | 'guided_fadeout'    // 1. laut, 2. leise Stütze, 3. stumm (nur Begleitung/Klick)
  | 'exam_run'          // Komplettdurchlauf + Takt-Heatmap (Klick auf Takt -> Phrasen-Loop)
  | 'rhythm_only'       // Isolierter Klatsch-/„Ta“-Modus ohne Pitch-Wertung
  | 'friction_hold'     // Halte-Drill gegen fremde Akkorde / enge Gegenstimmen
  | 'warmup_2min';      // 2-Minuten-Einsing-Routine in eigener Stimmlage

export interface SingerProfile {
  voiceRole: VoiceRole;
  minFreqHz: number;             // Bass: 70, Tenor: 115, Alt: 160, Sopran: 240
  maxFreqHz: number;             // Bass: 380, Tenor: 480, Alt: 740, Sopran: 1150
  workletBufferSize: 2048 | 4096;// 4096 Standard für Bass-Profil (sichere Erkennung bis E2 / 82 Hz)
  calibratedLatencyMs: number;   // Ergebnis der 3-Sekunden-Klatsch-Kalibrierung (Standard: 60 ms)
}

export interface TargetNote {
  id: string;
  measure: number;               // 1-basiert
  beatStart: number;             // Start in Viertelschlägen ab Stückbeginn
  durationBeats: number;
  midi: number | null;           // null = Pause
  scaleDegree?: string;          // "1".."7" oder "Do".."Ti"
  lyric?: string;
}

export interface VoiceTrack {
  envelope?: {beat:number,gain:number,ramp:boolean}[]
  id: string;                    // z. B. "P2-V2" (MusicXML Part 2, Voice 2)
  label: string;                 // z. B. "Bass"
  role: VoiceRole;
  clef: ClefType;
  notes: TargetNote[];
}

export interface MixerChannelState {
  trackId: string;
  volume: number;                // 0.0 bis 1.0
  muted: boolean;
  solo: boolean;
  pan: number;                   // -1.0 bis +1.0
  instrument: 'piano' | 'cello' | 'soft_pad';
}

export type NoteStampId = 'up' | 'down' | 'no_breath' | 'caesura' | 'alert' | 'accent' | 'look';
export type AnnotationLayer = 'personal' | 'director';

export interface ScoreAnnotation {
  id: string;
  measure: number;
  noteId?: string;
  type: 'bookmark' | 'breath_mark' | 'pencil_note' | 'note_stamp';
  stamp?: NoteStampId;
  layer?: AnnotationLayer;       // Default: 'personal'
  label: string;                 // z. B. "Refrain", "V", "↑", "leise"
}

export interface OmrQualityReport {
  sourceFilename: string;
  pages: Array<{ page: number; from: number; to: number }>;
  flaggedMeasures: Array<{
    page: number;
    pageMeasure: number;
    measure: number;
    voiceId?: string;
    reason: string;
  }>;
  manuallyVerified: boolean;
}

export interface TrainingSessionConfig {
  scoreId: string;
  mode: TrainingMode;
  activeVoiceTrackId: string;
  displayMode: 'all_highlight_active' | 'only_active_voice';
  mixer: Record<string, MixerChannelState>;
  singerProfile: SingerProfile;
  singingOctaveMode: SingingOctaveMode;
  clefTrainingMode: ClefTrainingMode;
  transposeSemitones: number;    // -6 bis +6
  playCadenceBeforeStart: boolean;
  degreeHintMode: 'off' | 'numbers_1_7' | 'solfege_do_re_mi' | 'auto_fade_hints';
  showPitchRibbon: boolean;
  recordUserTake: boolean;
  tempoBpm: number;
  loopMeasures?: { from: number; to: number };
  tempoRamp?: {
    enabled: boolean;
    stepBpm: number;
    targetBpm: number;
    requiredScorePercent: number;
  };
}

export interface PitchFrame {
  audioTime: number;             // AudioContext.currentTime in Sekunden
  frequencyHz: number;
  midiFloat: number;
  clarity: number;               // 0.0 bis 1.0
  rmsVolume: number;
}

export interface NoteEvaluation {
  noteId: string;
  measure: number;
  status: 'green' | 'yellow' | 'red' | 'missed';
  intonationScore: number | null;// null im rhythm_only-Modus
  avgCentDeviation: number;      // z. B. -15 Cent (= Tendenz zu tief)
  onsetDeltaMs: number | null;
  rhythmScore: number;
  stabilityScore: number;
}
