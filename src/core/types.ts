export type Hand = 'left' | 'right';
export type PracticeHandMode = 'both' | 'right' | 'left';
export type SongDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';
export type SongSource = 'builtin' | 'midi' | 'ai';
export type Locale = 'en' | 'zh';
export type KeyboardRange = '88' | '61';

export interface TempoChange {
  readonly beat: number;
  readonly bpm: number;
  readonly usPerQuarter: number;
}

export interface SustainEvent {
  readonly beat: number;
  readonly down: boolean;
  readonly value: number;
  readonly channel: number;
}

export interface NoteEvent {
  readonly id: string;
  readonly midi: number;
  readonly startBeat: number;
  readonly durationBeats: number;
  /** Acoustic hold duration when extended by damper pedal (CC 64). */
  readonly sustainDurationBeats?: number;
  readonly hand: Hand;
  readonly velocity: number;
  readonly finger?: number;
}

export interface PianoSong {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly bpm: number;
  readonly tempoMap?: readonly TempoChange[];
  readonly sustainEvents?: readonly SustainEvent[];
  readonly timeSignature: readonly [number, number];
  readonly keySignature: string;
  readonly difficulty: SongDifficulty;
  readonly source: SongSource;
  readonly fingeringTips?: readonly string[];
  readonly notes: readonly NoteEvent[];
  readonly createdAt: string;
}

export interface PracticeSessionLog {
  readonly id: string;
  readonly songId: string;
  readonly songTitle: string;
  readonly timestamp: string;
  readonly tempoPercent: number;
  readonly handMode: PracticeHandMode;
  readonly waitMode: boolean;
  readonly notesHit: number;
  readonly notesTotal: number;
  readonly accuracyPercent: number;
  readonly durationSec: number;
}

export interface ChordDetectionResult {
  readonly name: string;
  readonly root: string;
  readonly quality: string;
  readonly notes: readonly string[];
  readonly bassNote: string | null;
}

export interface LoopRange {
  readonly enabled: boolean;
  readonly startMeasure: number;
  readonly endMeasure: number;
}

export interface PianoKeyGeometry {
  readonly midi: number;
  readonly noteName: string;
  readonly pitchClass: number;
  readonly octave: number;
  readonly isBlack: boolean;
  /** Normalized left offset [0..1] across the active piano width */
  readonly x: number;
  /** Normalized width [0..1] across the active piano width */
  readonly width: number;
}

export interface AppPersistedState {
  readonly songs: readonly PianoSong[];
  readonly activeSongId: string;
  readonly practiceLogs: readonly PracticeSessionLog[];
  readonly tempoPercent: number;
  readonly handMode: PracticeHandMode;
  readonly waitMode: boolean;
  readonly showNoteLabels: boolean;
  readonly showGuidelines: boolean;
  readonly keyboardRange: KeyboardRange;
  readonly locale: Locale;
}
