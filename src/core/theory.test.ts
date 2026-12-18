import { describe, expect, it } from 'vitest';
import {
  advancePlaybackBeat,
  beatsToSeconds,
  clampLoopRange,
  detectChord,
  findWaitModePendingNotes,
  KEYBOARD_61_GEOMETRY,
  mapComputerKeyToMidi,
  midiToNoteName,
  parseNoteNameToMidi,
  resolveLoopBoundsBeats,
  secondsToBeats,
} from './theory';
import type { NoteEvent } from './types';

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

  it('provides exact 61-key geometry, note naming, and computer keyboard mapping', () => {
    expect(KEYBOARD_61_GEOMETRY).toHaveLength(61);
    expect(KEYBOARD_61_GEOMETRY[0]!.noteName).toBe('C2');
    expect(KEYBOARD_61_GEOMETRY[60]!.noteName).toBe('C7');
    expect(midiToNoteName(60)).toBe('C4');
    expect(parseNoteNameToMidi('Eb4')).toBe(63);
    expect(mapComputerKeyToMidi('a', 4)).toBe(60); // C4
    expect(mapComputerKeyToMidi('w', 4)).toBe(61); // C#4
    expect(mapComputerKeyToMidi('k', 4)).toBe(72); // C5
  });
});
