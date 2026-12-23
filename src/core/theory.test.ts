import { describe, expect, it } from 'vitest';
import {
  advancePlaybackBeat,
  beatsToSeconds,
  beatToSecondsWithTempoMap,
  clampLoopRange,
  detectChord,
  findWaitModePendingNotes,
  getKeyGeometry,
  KEYBOARD_61_GEOMETRY,
  KEYBOARD_88_GEOMETRY,
  mapComputerKeyToMidi,
  midiToNoteName,
  noteDurationToSecondsWithTempoMap,
  parseNoteNameToMidi,
  resolveLoopBoundsBeats,
  secondsToBeats,
  secondsToBeatWithTempoMap,
} from './theory';
import { planLookaheadNotes } from './scheduler';
import type { NoteEvent, PianoSong, TempoChange } from './types';

describe('Music Theory, Chord Detector, Tempo & Loop Math', () => {
  it('identifies triads, 7ths, jazz extensions, slash inversions, and single notes accurately', () => {
    expect(detectChord([])).toBeNull();
    expect(detectChord([60])?.name).toBe('C4');
    expect(detectChord([60, 67])?.name).toBe('C5');
    expect(detectChord([60, 64, 67])?.name).toBe('C');
    expect(detectChord([57, 60, 64])?.name).toBe('Am');
    expect(detectChord([60, 64, 67, 71])?.name).toBe('Cmaj7');
    expect(detectChord([50, 53, 57, 60])?.name).toBe('Dm7');
    expect(detectChord([50, 53, 57, 60, 64])?.name).toBe('Dm9');
    expect(detectChord([55, 59, 62, 65])?.name).toBe('G7');
    expect(detectChord([43, 53, 59, 64])?.name).toBe('G13');
    // First inversion C/E
    expect(detectChord([52, 60, 67])?.name).toBe('C/E');
  });

  it('converts beats/seconds accurately under 40% - 125% tempo scaling', () => {
    // At 120 BPM, 100% -> 2 beats per second
    expect(beatsToSeconds(4, 120, 100)).toBeCloseTo(2.0, 5);
    // At 50% tempo -> 1 beat per second -> 4 beats takes 4 seconds
    expect(beatsToSeconds(4, 120, 50)).toBeCloseTo(4.0, 5);
    // Clamps below 40% and above 125%
    expect(beatsToSeconds(4, 100, 10)).toBeCloseTo(beatsToSeconds(4, 100, 40), 5);
    expect(beatsToSeconds(4, 100, 200)).toBeCloseTo(beatsToSeconds(4, 100, 125), 5);
    expect(secondsToBeats(2, 120, 100)).toBeCloseTo(4.0, 5);
  });

  it('resolves and wraps A-B measure loops cleanly and stops at song end when loop is off', () => {
    const clamped = clampLoopRange({ enabled: true, startMeasure: 5, endMeasure: 2 }, 8);
    expect(clamped).toEqual({ enabled: true, startMeasure: 5, endMeasure: 5 });

    const bounds = resolveLoopBoundsBeats(
      { enabled: true, startMeasure: 2, endMeasure: 3 },
      [4, 4],
      32,
    );
    expect(bounds).toEqual({ startBeat: 4, endBeat: 12 });

    // Advance past measure 3 end (beat 12) wraps back to measure 2 start (beat 4)
    const wrapped = advancePlaybackBeat({
      currentBeat: 11.75,
      deltaSec: 0.5, // at 120 BPM 100% = +1 beat -> 12.75 -> wraps to 4.75
      bpm: 120,
      tempoPercent: 100,
      totalBeats: 32,
      loop: { enabled: true, startMeasure: 2, endMeasure: 3 },
      timeSignature: [4, 4],
    });
    expect(wrapped.wrapped).toBe(true);
    expect(wrapped.reachedEnd).toBe(false);
    expect(wrapped.beat).toBeCloseTo(4.75, 5);

    // Without loop, advancing past totalBeats stops at totalBeats with reachedEnd = true
    const ended = advancePlaybackBeat({
      currentBeat: 31.5,
      deltaSec: 1.0,
      bpm: 120,
      tempoPercent: 100,
      totalBeats: 32,
      loop: { enabled: false, startMeasure: 1, endMeasure: 4 },
      timeSignature: [4, 4],
    });
    expect(ended.reachedEnd).toBe(true);
    expect(ended.beat).toBe(32);
  });

  it('filters Wait-for-Note pending notes by hand isolation and satisfied set', () => {
    const notes: NoteEvent[] = [
      { id: 'lh-1', midi: 48, startBeat: 4.0, durationBeats: 1, hand: 'left', velocity: 80 },
      { id: 'rh-1', midi: 64, startBeat: 4.02, durationBeats: 1, hand: 'right', velocity: 88 },
      { id: 'rh-2', midi: 67, startBeat: 6.0, durationBeats: 1, hand: 'right', velocity: 88 },
    ];

    expect(findWaitModePendingNotes(notes, 4.0, 'both', new Set()).map((n) => n.id)).toEqual([
      'lh-1',
      'rh-1',
    ]);
    expect(findWaitModePendingNotes(notes, 4.0, 'right', new Set()).map((n) => n.id)).toEqual([
      'rh-1',
    ]);
    expect(
      findWaitModePendingNotes(notes, 4.0, 'both', new Set(['lh-1'])).map((n) => n.id),
    ).toEqual(['rh-1']);
  });

  it('provides exact 88-key (A0..C8) and 61-key geometry without clipping or folding in 88-key mode', () => {
    expect(KEYBOARD_88_GEOMETRY).toHaveLength(88);
    expect(KEYBOARD_88_GEOMETRY.filter((k) => !k.isBlack)).toHaveLength(52);
    expect(KEYBOARD_88_GEOMETRY.filter((k) => k.isBlack)).toHaveLength(36);
    expect(KEYBOARD_88_GEOMETRY[0]!.midi).toBe(21);
    expect(KEYBOARD_88_GEOMETRY[0]!.noteName).toBe('A0');
    expect(KEYBOARD_88_GEOMETRY[87]!.midi).toBe(108);
    expect(KEYBOARD_88_GEOMETRY[87]!.noteName).toBe('C8');

    // Every single 88-key MIDI pitch 21..108 maps 1:1 with zero folding
    for (let m = 21; m <= 108; m += 1) {
      const geom = getKeyGeometry(m, '88');
      expect(geom).not.toBeNull();
      expect(geom!.midi).toBe(m);
      expect(geom!.x).toBeGreaterThanOrEqual(0);
      expect(geom!.x + geom!.width).toBeLessThanOrEqual(1.0001);
    }

    expect(KEYBOARD_61_GEOMETRY).toHaveLength(61);
    expect(KEYBOARD_61_GEOMETRY[0]!.noteName).toBe('C2');
    expect(KEYBOARD_61_GEOMETRY[60]!.noteName).toBe('C7');
    expect(midiToNoteName(60)).toBe('C4');
    expect(parseNoteNameToMidi('Eb4')).toBe(63);
    expect(mapComputerKeyToMidi('a', 4)).toBe(60); // C4
    expect(mapComputerKeyToMidi('w', 4)).toBe(61); // C#4
    expect(mapComputerKeyToMidi('k', 4)).toBe(72); // C5
  });

  it('integrates multi-tempo maps accurately and plans AudioContext lookahead timestamps with CC64 sustain', () => {
    const tempoMap: TempoChange[] = [
      { beat: 0, bpm: 120, usPerQuarter: 500_000 }, // 0.5s/beat -> beats 0..4 = 2.0s
      { beat: 4, bpm: 60, usPerQuarter: 1_000_000 }, // 1.0s/beat -> beats 4..8 = 4.0s
    ];

    expect(beatToSecondsWithTempoMap(4, 120, tempoMap, 100)).toBeCloseTo(2.0, 5);
    expect(beatToSecondsWithTempoMap(6, 120, tempoMap, 100)).toBeCloseTo(4.0, 5);
    expect(secondsToBeatWithTempoMap(4.0, 120, tempoMap, 100)).toBeCloseTo(6.0, 5);

    // A note starting at beat 3 with duration 2 beats crosses the tempo boundary:
    // beat 3..4 at 120 BPM (0.5s) + beat 4..5 at 60 BPM (1.0s) = 1.5s exact!
    expect(noteDurationToSecondsWithTempoMap(3, 2, 120, tempoMap, 100)).toBeCloseTo(1.5, 5);

    // Lookahead scheduler uses hardware AudioContext clock + sustainDurationBeats without double-scheduling
    const song: PianoSong = {
      id: 'multi-tempo-test',
      title: 'Multi-Tempo Test',
      composer: 'Test',
      bpm: 120,
      tempoMap,
      timeSignature: [4, 4],
      keySignature: 'C Major',
      difficulty: 'Intermediate',
      source: 'midi',
      createdAt: '2026-01-01T00:00:00Z',
      notes: [
        {
          id: 'n1',
          midi: 21,
          startBeat: 3.9,
          durationBeats: 0.2,
          sustainDurationBeats: 1.1, // ends at beat 5.0 (0.05s at 120BPM + 1.0s at 60BPM = 1.05s)
          hand: 'left',
          velocity: 90,
        },
        {
          id: 'n2',
          midi: 108,
          startBeat: 4.0,
          durationBeats: 1.0,
          hand: 'right',
          velocity: 100,
        },
      ],
    };

    const scheduled = new Set<string>();
    const batch1 = planLookaheadNotes({
      song,
      currentBeat: 3.85,
      audioNowSec: 10.0,
      lookaheadSec: 0.15, // reaches beat 4.075 (0.075s to beat 4 + 0.075s at 60 BPM)
      tempoPercent: 100,
      handMode: 'both',
      waitMode: false,
      totalBeats: 8,
      loop: { enabled: false, startMeasure: 1, endMeasure: 2 },
      scheduledNoteIds: scheduled,
    });

    expect(batch1).toHaveLength(2);
    // n1 starts 0.05 beats after 3.85 at 120 BPM => +0.025s => 10.025s
    expect(batch1[0]!.midi).toBe(21);
    expect(batch1[0]!.startTimeSec).toBeCloseTo(10.025, 4);
    expect(batch1[0]!.durationSec).toBeCloseTo(1.05, 4);
    // n2 starts 0.15 beats after 3.85 at 120 BPM => +0.075s => 10.075s, duration 1.0s at 60 BPM
    expect(batch1[1]!.midi).toBe(108);
    expect(batch1[1]!.startTimeSec).toBeCloseTo(10.075, 4);
    expect(batch1[1]!.durationSec).toBeCloseTo(1.0, 4);

    // Repeating same window must not double-trigger
    const batch2 = planLookaheadNotes({
      song,
      currentBeat: 3.9,
      audioNowSec: 10.025,
      lookaheadSec: 0.15,
      tempoPercent: 100,
      handMode: 'both',
      waitMode: false,
      totalBeats: 8,
      loop: { enabled: false, startMeasure: 1, endMeasure: 2 },
      scheduledNoteIds: scheduled,
    });
    expect(batch2).toHaveLength(0);
  });
});
