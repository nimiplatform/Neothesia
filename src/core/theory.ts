import type {
  ChordDetectionResult,
  LoopRange,
  NoteEvent,
  PianoKeyGeometry,
  PianoSong,
  PracticeHandMode,
} from './types';

export const PIANO_MIN_MIDI = 21; // A0
export const PIANO_MAX_MIDI = 108; // C8
/** 61-key interactive keyboard range: C2 (36) through C7 (96) */
export const KEYBOARD_START_MIDI = 36;
export const KEYBOARD_END_MIDI = 96;

export const MIN_TEMPO_PERCENT = 40;
export const MAX_TEMPO_PERCENT = 125;

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export function clampMidi(midi: number): number {
  if (!Number.isFinite(midi)) return 60;
  return Math.max(PIANO_MIN_MIDI, Math.min(PIANO_MAX_MIDI, Math.round(midi)));
}

export function clampTempoPercent(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(MIN_TEMPO_PERCENT, Math.min(MAX_TEMPO_PERCENT, Math.round(value)));
}

export function isBlackKey(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return BLACK_PITCH_CLASSES.has(pc);
}

export function midiToPitchClassName(midi: number): string {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return SHARP_NAMES[pc]!;
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${SHARP_NAMES[pc]!}${octave}`;
}

export function parseNoteNameToMidi(input: string): number | null {
  const match = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/u.exec(input.trim());
  if (!match) return null;
  const baseMap: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? '';
  const octave = Number.parseInt(match[3]!, 10);
  const base = baseMap[letter];
  if (base === undefined || !Number.isFinite(octave)) return null;
  let offset = 0;
  if (accidental === '#' || accidental === '♯') offset = 1;
  else if (accidental === 'b' || accidental === '♭') offset = -1;
  const midi = (octave + 1) * 12 + base + offset;
  return clampMidi(midi);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Builds normalized horizontal geometry for the 61-key piano (C2..C7) so the
 * HTML5 Canvas waterfall and interactive keyboard align pixel-for-pixel.
 */
export function buildPianoKeyboardGeometry(
  startMidi: number = KEYBOARD_START_MIDI,
  endMidi: number = KEYBOARD_END_MIDI,
): readonly PianoKeyGeometry[] {
  const whiteKeys: number[] = [];
  for (let m = startMidi; m <= endMidi; m += 1) {
    if (!isBlackKey(m)) whiteKeys.push(m);
  }
  const whiteCount = whiteKeys.length;
  const whiteWidth = 1 / whiteCount;
  const blackWidth = whiteWidth * 0.62;

  const whiteIndexByMidi = new Map<number, number>();
  whiteKeys.forEach((m, idx) => whiteIndexByMidi.set(m, idx));

  const blackOffsetFactor: Record<number, number> = {
    1: 0.68, // C#
    3: 0.72, // D#
    6: 0.66, // F#
    8: 0.70, // G#
    10: 0.74, // A#
  };

  const keys: PianoKeyGeometry[] = [];
  for (let m = startMidi; m <= endMidi; m += 1) {
    const pc = ((m % 12) + 12) % 12;
    const octave = Math.floor(m / 12) - 1;
    const black = BLACK_PITCH_CLASSES.has(pc);
    if (!black) {
      const idx = whiteIndexByMidi.get(m)!;
      keys.push({
        midi: m,
        noteName: midiToNoteName(m),
        pitchClass: pc,
        octave,
        isBlack: false,
        x: idx * whiteWidth,
        width: whiteWidth,
      });
    } else {
      const prevWhiteIdx = whiteIndexByMidi.get(m - 1);
      const anchor = prevWhiteIdx !== undefined ? prevWhiteIdx : 0;
      const center = (anchor + (blackOffsetFactor[pc] ?? 0.7)) * whiteWidth;
      keys.push({
        midi: m,
        noteName: midiToNoteName(m),
        pitchClass: pc,
        octave,
        isBlack: true,
        x: Math.max(0, center - blackWidth / 2),
        width: blackWidth,
      });
    }
  }
  return keys;
}

export const KEYBOARD_61_GEOMETRY: readonly PianoKeyGeometry[] = buildPianoKeyboardGeometry(
  KEYBOARD_START_MIDI,
  KEYBOARD_END_MIDI,
);

const GEOMETRY_MAP = new Map<number, PianoKeyGeometry>(
  KEYBOARD_61_GEOMETRY.map((k) => [k.midi, k]),
);

export function getKeyGeometry(midi: number): PianoKeyGeometry | null {
  const exact = GEOMETRY_MAP.get(Math.round(midi));
  if (exact) return exact;
  // Fold extreme notes outside C2..C7 into the closest octave edge so they stay visible
  let folded = Math.round(midi);
  while (folded < KEYBOARD_START_MIDI) folded += 12;
  while (folded > KEYBOARD_END_MIDI) folded -= 12;
  return GEOMETRY_MAP.get(folded) ?? null;
}

/**
 * Standard computer keyboard piano layout (relative semitone offsets from base C):
 * A W S E D F T G Y H U J K O L P ;
 */
export const COMPUTER_KEY_TO_SEMITONE: Readonly<Record<string, number>> = {
  a: 0, // C
  w: 1, // C#
  s: 2, // D
  e: 3, // D#
  d: 4, // E
  f: 5, // F
  t: 6, // F#
  g: 7, // G
  y: 8, // G#
  h: 9, // A
  u: 10, // A#
  j: 11, // B
  k: 12, // C+1
  o: 13, // C#+1
  l: 14, // D+1
  p: 15, // D#+1
  ';': 16, // E+1
};

export const SEMITONE_TO_KEY_LABEL: Readonly<Record<number, string>> = {
  0: 'A',
  1: 'W',
  2: 'S',
  3: 'E',
  4: 'D',
  5: 'F',
  6: 'T',
  7: 'G',
  8: 'Y',
  9: 'H',
  10: 'U',
  11: 'J',
  12: 'K',
  13: 'O',
  14: 'L',
  15: 'P',
  16: ';',
};

export function mapComputerKeyToMidi(key: string, baseOctave: number = 4): number | null {
  const semitone = COMPUTER_KEY_TO_SEMITONE[key.toLowerCase()];
  if (semitone === undefined) return null;
  const clampedOctave = Math.max(2, Math.min(6, Math.round(baseOctave)));
  const midi = (clampedOctave + 1) * 12 + semitone;
  return midi >= KEYBOARD_START_MIDI && midi <= KEYBOARD_END_MIDI ? midi : null;
}

interface ChordTemplate {
  readonly suffix: string;
  readonly quality: string;
  readonly intervals: readonly number[];
  readonly priority: number;
}

const CHORD_TEMPLATES: readonly ChordTemplate[] = [
  // Triads
  { suffix: '', quality: 'Major', intervals: [0, 4, 7], priority: 1 },
  { suffix: 'm', quality: 'Minor', intervals: [0, 3, 7], priority: 2 },
  { suffix: 'dim', quality: 'Diminished', intervals: [0, 3, 6], priority: 3 },
  { suffix: 'aug', quality: 'Augmented', intervals: [0, 4, 8], priority: 4 },
  { suffix: 'sus4', quality: 'Suspended 4th', intervals: [0, 5, 7], priority: 5 },
  { suffix: 'sus2', quality: 'Suspended 2nd', intervals: [0, 2, 7], priority: 6 },
  // 7th & 6th chords
  { suffix: 'maj7', quality: 'Major 7th', intervals: [0, 4, 7, 11], priority: 7 },
  { suffix: '7', quality: 'Dominant 7th', intervals: [0, 4, 7, 10], priority: 8 },
  { suffix: 'm7', quality: 'Minor 7th', intervals: [0, 3, 7, 10], priority: 9 },
  { suffix: 'm7b5', quality: 'Half-Diminished', intervals: [0, 3, 6, 10], priority: 10 },
  { suffix: 'dim7', quality: 'Diminished 7th', intervals: [0, 3, 6, 9], priority: 11 },
  { suffix: 'm(maj7)', quality: 'Minor Major 7th', intervals: [0, 3, 7, 11], priority: 12 },
  { suffix: '6', quality: 'Major 6th', intervals: [0, 4, 7, 9], priority: 13 },
  { suffix: 'm6', quality: 'Minor 6th', intervals: [0, 3, 7, 9], priority: 14 },
  // Extended & shell voicings
  { suffix: 'add9', quality: 'Added 9th', intervals: [0, 2, 4, 7], priority: 15 },
  { suffix: 'madd9', quality: 'Minor Added 9th', intervals: [0, 2, 3, 7], priority: 16 },
  { suffix: 'maj9', quality: 'Major 9th', intervals: [0, 2, 4, 7, 11], priority: 17 },
  { suffix: '9', quality: 'Dominant 9th', intervals: [0, 2, 4, 7, 10], priority: 18 },
  { suffix: 'm9', quality: 'Minor 9th', intervals: [0, 2, 3, 7, 10], priority: 19 },
  { suffix: '7', quality: 'Dominant 7th (no 5)', intervals: [0, 4, 10], priority: 20 },
  { suffix: 'maj7', quality: 'Major 7th (no 5)', intervals: [0, 4, 11], priority: 21 },
  { suffix: 'm7', quality: 'Minor 7th (no 5)', intervals: [0, 3, 10], priority: 22 },
  { suffix: '13', quality: 'Dominant 13th', intervals: [0, 4, 9, 10], priority: 23 },
  { suffix: '6/9', quality: 'Six-Nine', intervals: [0, 2, 4, 7, 9], priority: 24 },
];

const INTERVAL_NAMES: readonly string[] = [
  'Unison',
  'm2',
  'M2',
  'm3',
  'M3',
  'P4',
  'TT',
  'P5',
  'm6',
  'M6',
  'm7',
  'M7',
];

/**
 * Deterministic real-time chord & interval detector supporting triads, 7ths,
 * extended jazz voicings, shell chords, and slash inversions.
 */
export function detectChord(midiNotes: readonly number[]): ChordDetectionResult | null {
  if (midiNotes.length === 0) return null;
  const sorted = [...new Set(midiNotes.map((m) => Math.round(m)))].sort((a, b) => a - b);
  const noteNames = sorted.map(midiToNoteName);
  const bassMidi = sorted[0]!;
  const bassPc = ((bassMidi % 12) + 12) % 12;
  const bassName = SHARP_NAMES[bassPc]!;

  const pitchClasses = [...new Set(sorted.map((m) => ((m % 12) + 12) % 12))].sort((a, b) => a - b);

  if (pitchClasses.length === 1) {
    return {
      name: midiToNoteName(bassMidi),
      root: bassName,
      quality: 'Single Note',
      notes: noteNames,
      bassNote: null,
    };
  }

  if (pitchClasses.length === 2) {
    const interval = (pitchClasses[1]! - bassPc + 12) % 12 || (pitchClasses[0]! - bassPc + 12) % 12;
    const otherPc = pitchClasses[0] === bassPc ? pitchClasses[1]! : pitchClasses[0]!;
    if (interval === 7) {
      return {
        name: `${bassName}5`,
        root: bassName,
        quality: 'Power Chord (P5)',
        notes: noteNames,
        bassNote: null,
      };
    }
    return {
      name: `${bassName} + ${SHARP_NAMES[otherPc]!} (${INTERVAL_NAMES[interval] ?? `${interval}st`})`,
      root: bassName,
      quality: INTERVAL_NAMES[interval] ?? 'Interval',
      notes: noteNames,
      bassNote: null,
    };
  }

  let bestMatch: {
    rootPc: number;
    template: ChordTemplate;
    isRootPosition: boolean;
    score: number;
  } | null = null;

  for (const candidateRoot of pitchClasses) {
    const relative = pitchClasses
      .map((pc) => (pc - candidateRoot + 12) % 12)
      .sort((a, b) => a - b);

    for (const template of CHORD_TEMPLATES) {
      if (template.intervals.length !== relative.length) continue;
      let exact = true;
      for (let i = 0; i < relative.length; i += 1) {
        if (relative[i] !== template.intervals[i]) {
          exact = false;
          break;
        }
      }
      if (!exact) continue;
      const isRootPosition = candidateRoot === bassPc;
      // Strongly prefer root position over slash inversions, then lower template priority
      const score = (isRootPosition ? 0 : 100) + template.priority;
      if (!bestMatch || score < bestMatch.score) {
        bestMatch = {
          rootPc: candidateRoot,
          template,
          isRootPosition,
          score,
        };
      }
    }
  }

  if (bestMatch) {
    const rootName = SHARP_NAMES[bestMatch.rootPc]!;
    const slash = bestMatch.isRootPosition ? '' : `/${bassName}`;
    return {
      name: `${rootName}${bestMatch.template.suffix}${slash}`,
      root: rootName,
      quality: bestMatch.template.quality,
      notes: noteNames,
      bassNote: bestMatch.isRootPosition ? null : bassName,
    };
  }

  // Fallback: show pitch-class cluster cleanly
  const pcNames = pitchClasses.map((pc) => SHARP_NAMES[pc]!);
  return {
    name: pcNames.join(' · '),
    root: bassName,
    quality: 'Voicing',
    notes: noteNames,
    bassNote: null,
  };
}

export function beatsPerMeasure(timeSignature: readonly [number, number]): number {
  const numerator = Math.max(1, timeSignature[0] || 4);
  const denominator = Math.max(1, timeSignature[1] || 4);
  return numerator * (4 / denominator);
}

export function beatsToSeconds(beats: number, bpm: number, tempoPercent: number = 100): number {
  const effectiveBpm = Math.max(20, bpm) * (clampTempoPercent(tempoPercent) / 100);
  return (beats * 60) / effectiveBpm;
}

export function secondsToBeats(seconds: number, bpm: number, tempoPercent: number = 100): number {
  const effectiveBpm = Math.max(20, bpm) * (clampTempoPercent(tempoPercent) / 100);
  return (seconds * effectiveBpm) / 60;
}

export function getSongDurationBeats(song: Pick<PianoSong, 'notes' | 'timeSignature'>): number {
  const measureBeats = beatsPerMeasure(song.timeSignature);
  if (song.notes.length === 0) return measureBeats * 4;
  let maxEnd = 0;
  for (const n of song.notes) {
    const end = n.startBeat + n.durationBeats;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(measureBeats, Math.ceil(maxEnd / measureBeats) * measureBeats);
}

export function getSongMeasureCount(song: Pick<PianoSong, 'notes' | 'timeSignature'>): number {
  const measureBeats = beatsPerMeasure(song.timeSignature);
  const duration = getSongDurationBeats(song);
  return Math.max(1, Math.ceil(duration / measureBeats));
}

export function clampLoopRange(loop: LoopRange, totalMeasures: number): LoopRange {
  const maxMeasure = Math.max(1, Math.floor(totalMeasures));
  const startMeasure = Math.max(1, Math.min(maxMeasure, Math.floor(loop.startMeasure || 1)));
  const endMeasure = Math.max(startMeasure, Math.min(maxMeasure, Math.floor(loop.endMeasure || maxMeasure)));
  return {
    enabled: Boolean(loop.enabled),
    startMeasure,
    endMeasure,
  };
}

export function resolveLoopBoundsBeats(
  loop: LoopRange,
  timeSignature: readonly [number, number],
  totalBeats: number,
): { readonly startBeat: number; readonly endBeat: number } | null {
  if (!loop.enabled) return null;
  const bpmMeasure = beatsPerMeasure(timeSignature);
  const totalMeasures = Math.max(1, Math.ceil(totalBeats / bpmMeasure));
  const clamped = clampLoopRange(loop, totalMeasures);
  const startBeat = (clamped.startMeasure - 1) * bpmMeasure;
  const endBeat = Math.min(totalBeats, clamped.endMeasure * bpmMeasure);
  if (endBeat <= startBeat) return null;
  return { startBeat, endBeat };
}

export function advancePlaybackBeat(options: {
  readonly currentBeat: number;
  readonly deltaSec: number;
  readonly bpm: number;
  readonly tempoPercent: number;
  readonly totalBeats: number;
  readonly loop: LoopRange;
  readonly timeSignature: readonly [number, number];
}): { readonly beat: number; readonly wrapped: boolean; readonly reachedEnd: boolean } {
  const deltaBeats = secondsToBeats(Math.max(0, options.deltaSec), options.bpm, options.tempoPercent);
  let nextBeat = options.currentBeat + deltaBeats;
  const loopBounds = resolveLoopBoundsBeats(options.loop, options.timeSignature, options.totalBeats);

  if (loopBounds) {
    if (nextBeat >= loopBounds.endBeat) {
      const span = Math.max(0.25, loopBounds.endBeat - loopBounds.startBeat);
      const overflow = (nextBeat - loopBounds.endBeat) % span;
      return {
        beat: loopBounds.startBeat + overflow,
        wrapped: true,
        reachedEnd: false,
      };
    }
    if (nextBeat < loopBounds.startBeat) {
      return {
        beat: loopBounds.startBeat,
        wrapped: false,
        reachedEnd: false,
      };
    }
    return { beat: nextBeat, wrapped: false, reachedEnd: false };
  }

  if (nextBeat >= options.totalBeats) {
    return {
      beat: options.totalBeats,
      wrapped: false,
      reachedEnd: true,
    };
  }

  return { beat: nextBeat, wrapped: false, reachedEnd: false };
}

export function noteMatchesHandMode(note: Pick<NoteEvent, 'hand'>, handMode: PracticeHandMode): boolean {
  if (handMode === 'both') return true;
  return note.hand === handMode;
}

/**
 * Identifies notes at the current playhead window that must be played before
 * advancing in Wait-for-Note Practice Mode.
 */
export function findWaitModePendingNotes(
  notes: readonly NoteEvent[],
  currentBeat: number,
  handMode: PracticeHandMode,
  satisfiedNoteIds: ReadonlySet<string>,
  windowBeats: number = 0.08,
): readonly NoteEvent[] {
  const pending: NoteEvent[] = [];
  for (const note of notes) {
    if (!noteMatchesHandMode(note, handMode)) continue;
    if (satisfiedNoteIds.has(note.id)) continue;
    if (
      note.startBeat >= currentBeat - windowBeats &&
      note.startBeat <= currentBeat + windowBeats
    ) {
      pending.push(note);
    }
  }
  return pending;
}
