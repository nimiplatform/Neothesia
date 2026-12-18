import type { Hand, NoteEvent, PianoSong } from './types';

function makeNote(
  prefix: string,
  index: number,
  midi: number,
  startBeat: number,
  durationBeats: number,
  hand: Hand,
  velocity: number = 84,
  finger?: number,
): NoteEvent {
  return {
    id: `${prefix}-${index}`,
    midi,
    startBeat,
    durationBeats,
    hand,
    velocity,
    ...(finger !== undefined ? { finger } : {}),
  };
}

/**
 * 1. J. S. Bach — Prelude in C Major, BWV 846 (8-measure classic broken-chord progression)
 * Measures: C -> Dm7/C -> G7/B -> C -> Am/C -> D7/C -> G/B -> C (cadential close)
 */
function buildBachPrelude(): PianoSong {
  const measures: readonly [number, number, number, number, number][] = [
    [48, 52, 55, 60, 64], // M1: C major (C3 E3 G3 C4 E4)
    [48, 50, 57, 62, 65], // M2: Dm7/C (C3 D3 A3 D4 F4)
    [47, 50, 55, 62, 65], // M3: G7/B  (B2 D3 G3 D4 F4)
    [48, 52, 55, 60, 64], // M4: C     (C3 E3 G3 C4 E4)
    [48, 52, 57, 64, 69], // M5: Am/C  (C3 E3 A3 E4 A4)
    [48, 50, 54, 57, 62], // M6: D7/C  (C3 D3 F#3 A3 D4)
    [47, 50, 55, 62, 67], // M7: G/B   (B2 D3 G3 D4 G4)
    [47, 48, 52, 55, 60], // M8: Cmaj7/B (B2 C3 E3 G3 C4)
    [45, 48, 52, 55, 60], // M9: Am7   (A2 C3 E3 G3 C4)
    [42, 48, 50, 54, 60], // M10: D7/F# (F#2 C3 D3 F#3 C4)
    [43, 47, 50, 55, 59], // M11: G    (G2 B2 D3 G3 B3)
    [48, 52, 55, 60, 64], // M12: C Resolution
  ];

  const notes: NoteEvent[] = [];
  let idx = 0;

  measures.forEach((chord, mIdx) => {
    const baseBeat = mIdx * 4;
    const [b1, b2, r1, r2, r3] = chord;

    if (mIdx === measures.length - 1) {
      // Resonant final arpeggiated C major chord
      notes.push(makeNote('bach', idx++, b1, baseBeat, 4, 'left', 78, 5));
      notes.push(makeNote('bach', idx++, b2, baseBeat + 0.25, 3.75, 'left', 74, 2));
      notes.push(makeNote('bach', idx++, r1, baseBeat + 0.5, 3.5, 'right', 78, 1));
      notes.push(makeNote('bach', idx++, r2, baseBeat + 0.75, 3.25, 'right', 82, 3));
      notes.push(makeNote('bach', idx++, r3, baseBeat + 1.0, 3.0, 'right', 86, 5));
      return;
    }

    // Two identical 2-beat broken arpeggio halves per measure (authentic BWV 846 figuration)
    for (let half = 0; half < 2; half += 1) {
      const hBeat = baseBeat + half * 2;
      // Left-hand held bass & tenor
      notes.push(makeNote('bach', idx++, b1, hBeat, 1.95, 'left', 76, 5));
      notes.push(makeNote('bach', idx++, b2, hBeat + 0.25, 1.7, 'left', 70, 2));
      // Right-hand shimmering 16th-note arpeggio pattern (step = 0.25 beat)
      notes.push(makeNote('bach', idx++, r1, hBeat + 0.5, 0.35, 'right', 78, 1));
      notes.push(makeNote('bach', idx++, r2, hBeat + 0.75, 0.35, 'right', 84, 3));
      notes.push(makeNote('bach', idx++, r3, hBeat + 1.0, 0.4, 'right', 90, 5));
      notes.push(makeNote('bach', idx++, r1, hBeat + 1.25, 0.35, 'right', 76, 1));
      notes.push(makeNote('bach', idx++, r2, hBeat + 1.5, 0.35, 'right', 82, 3));
      notes.push(makeNote('bach', idx++, r3, hBeat + 1.75, 0.35, 'right', 86, 5));
    }
  });

  return {
    id: 'builtin-bach-prelude-c',
    title: 'Prelude in C Major, BWV 846',
    composer: 'Johann Sebastian Bach',
    bpm: 84,
    timeSignature: [4, 4],
    keySignature: 'C Major',
    difficulty: 'Beginner',
    source: 'builtin',
    fingeringTips: [
      'Hold the two left-hand bass notes (5–2) smoothly as a harmonic pedal while the right hand glides evenly (1–3–5).',
      'Keep wrist weight relaxed and shape each 2-beat arpeggio with a gentle crescendo toward the top right-hand note.',
      'Practice measures 5–10 in A–B Loop at 75% tempo to master the descending chromatic bass line (C → B → A → F# → G).',
    ],
    notes,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

/**
 * 2. Frédéric Chopin — Nocturne in Eb Major, Op. 9 No. 2 (Lyrical Opening Excerpt)
 */
function buildChopinNocturne(): PianoSong {
  const notes: NoteEvent[] = [];
  let idx = 0;

  // Left-hand nocturnal accompaniment: bass -> mid chord -> mid chord (3-beat groups in 6/4 / 4/4 adapted to 4-beat cantabile bars)
  const lhBars: readonly { beat: number; bass: number; chord: readonly number[] }[] = [
    // Bar 1: Eb -> G7/D
    { beat: 0, bass: 39, chord: [55, 58, 63] },
    { beat: 2, bass: 43, chord: [53, 59, 62] },
    // Bar 2: Cm -> Fm7/C
    { beat: 4, bass: 48, chord: [55, 60, 63] },
    { beat: 6, bass: 41, chord: [53, 56, 60] },
    // Bar 3: Bb7 -> Eb
    { beat: 8, bass: 46, chord: [53, 56, 62] },
    { beat: 10, bass: 39, chord: [55, 58, 63] },
    // Bar 4: Ab -> Bb7
    { beat: 12, bass: 44, chord: [56, 60, 63] },
    { beat: 14, bass: 46, chord: [53, 56, 62] },
    // Bar 5: Eb -> G7
    { beat: 16, bass: 39, chord: [55, 58, 63] },
    { beat: 18, bass: 43, chord: [53, 59, 62] },
    // Bar 6: Cm -> Ab
    { beat: 20, bass: 48, chord: [55, 60, 63] },
    { beat: 22, bass: 44, chord: [56, 60, 63] },
    // Bar 7: Bb7 -> Bb7sus
    { beat: 24, bass: 46, chord: [53, 56, 62] },
    { beat: 26, bass: 46, chord: [53, 58, 62] },
    // Bar 8: Eb cadence
    { beat: 28, bass: 39, chord: [51, 55, 58] },
  ];

  for (const g of lhBars) {
    notes.push(makeNote('chopin', idx++, g.bass, g.beat, 0.9, 'left', 74, 5));
    for (const c of g.chord) {
      notes.push(makeNote('chopin', idx++, c, g.beat + 0.65, 0.55, 'left', 62));
      notes.push(makeNote('chopin', idx++, c, g.beat + 1.3, 0.55, 'left', 58));
    }
  }
  // Final sustained Eb bass
  notes.push(makeNote('chopin', idx++, 39, 30, 2, 'left', 70, 5));
  notes.push(makeNote('chopin', idx++, 51, 30, 2, 'left', 66, 1));

  // Singing right-hand cantabile melody in Eb Major
  const melody: readonly [number, number, number, number, number?][] = [
    // [midi, startBeat, dur, vel, finger]
    [70, 0, 1.5, 88, 2], // Bb4
    [79, 1.5, 1.25, 96, 5], // G5 (iconic leap!)
    [77, 2.75, 0.5, 86, 4], // F5
    [79, 3.25, 0.5, 88, 5], // G5
    [77, 3.75, 0.25, 82, 4], // F5
    [75, 4.0, 1.75, 90, 3], // Eb5
    [70, 5.75, 0.75, 80, 1], // Bb4
    [79, 6.5, 1.25, 94, 5], // G5
    [80, 7.75, 0.5, 92, 5], // Ab5
    [79, 8.25, 0.75, 88, 4], // G5
    [77, 9.0, 0.75, 86, 3], // F5
    [75, 9.75, 0.75, 84, 2], // Eb5
    [74, 10.5, 0.5, 82, 2], // D5
    [75, 11.0, 1.0, 88, 3], // Eb5
    [72, 12.0, 1.5, 86, 2], // C5
    [75, 13.5, 0.75, 88, 4], // Eb5
    [74, 14.25, 1.25, 86, 3], // D5
    [70, 15.5, 0.5, 80, 1], // Bb4
    // Second phrase with expressive ornament
    [79, 16.0, 1.5, 96, 5], // G5
    [77, 17.5, 0.5, 86, 4], // F5
    [79, 18.0, 0.5, 90, 5], // G5
    [80, 18.5, 0.5, 92, 5], // Ab5
    [79, 19.0, 1.0, 88, 4], // G5
    [75, 20.0, 1.5, 90, 3], // Eb5
    [72, 21.5, 1.0, 84, 2], // C5
    [75, 22.5, 1.5, 88, 4], // Eb5
    [74, 24.0, 1.0, 86, 3], // D5
    [75, 25.0, 0.5, 88, 4], // Eb5
    [77, 25.5, 1.0, 92, 5], // F5
    [74, 26.5, 1.5, 86, 3], // D5
    [75, 28.0, 3.75, 90, 3], // Eb5 singing resolution
  ];

  for (const [midi, start, dur, vel, finger] of melody) {
    notes.push(makeNote('chopin', idx++, midi, start, dur, 'right', vel, finger));
  }

  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

  return {
    id: 'builtin-chopin-nocturne-eb',
    title: 'Nocturne in Eb Major, Op. 9 No. 2 (Excerpt)',
    composer: 'Frédéric Chopin',
    bpm: 68,
    timeSignature: [4, 4],
    keySignature: 'Eb Major',
    difficulty: 'Intermediate',
    source: 'builtin',
    fingeringTips: [
      'Voice the right-hand cantabile melody louder than the left-hand accompaniment (aim for 70/30 balance).',
      'Land softly on the upward leap Bb4 → G5 (2 → 5) using arm rotation rather than finger tension.',
      'Isolate Left Hand first at 80% tempo so bass-to-chord jumps become effortless muscle memory.',
    ],
    notes,
    createdAt: '2026-01-02T00:00:00.000Z',
  };
}

/**
 * 3. Erik Satie — Gymnopédie No. 1 (Authentic hypnotic 3/4 Gmaj7 <-> Dmaj7 opening)
 */
function buildGymnopedie(): PianoSong {
  const notes: NoteEvent[] = [];
  let idx = 0;

  // 16 measures of 3/4 time (3 beats per measure, 48 beats total)
  const bassCycle: readonly { bass: number; chord: readonly number[] }[] = [
    { bass: 43, chord: [59, 62, 66] }, // M1: Gmaj7 (G2 -> B3 D4 F#4)
    { bass: 38, chord: [57, 61, 66] }, // M2: Dmaj7 (D2 -> A3 C#4 F#4)
    { bass: 43, chord: [59, 62, 66] }, // M3: Gmaj7
    { bass: 38, chord: [57, 61, 66] }, // M4: Dmaj7
    { bass: 43, chord: [59, 62, 66] }, // M5: Gmaj7
    { bass: 38, chord: [57, 61, 66] }, // M6: Dmaj7
    { bass: 43, chord: [59, 62, 66] }, // M7: Gmaj7
    { bass: 38, chord: [57, 61, 66] }, // M8: Dmaj7
    { bass: 43, chord: [59, 62, 66] }, // M9: Gmaj7
    { bass: 38, chord: [57, 61, 66] }, // M10: Dmaj7
    { bass: 43, chord: [59, 62, 66] }, // M11: Gmaj7
    { bass: 42, chord: [57, 61, 66] }, // M12: F#m
    { bass: 47, chord: [59, 62, 66] }, // M13: Bm
    { bass: 40, chord: [59, 64, 67] }, // M14: Em7
    { bass: 45, chord: [57, 61, 64] }, // M15: A7
    { bass: 38, chord: [57, 62, 66] }, // M16: Dmaj
  ];

  bassCycle.forEach((m, mIdx) => {
    const start = mIdx * 3;
    notes.push(makeNote('satie', idx++, m.bass, start, 2.8, 'left', 68, 5));
    for (const pitch of m.chord) {
      notes.push(makeNote('satie', idx++, pitch, start + 1, 1.85, 'left', 58));
    }
  });

  // Iconic floating right-hand melody starting at measure 5 (beat 12)
  const melody: readonly [number, number, number, number, number?][] = [
    // M5..M8
    [78, 13, 1.0, 80, 3], // F#5
    [81, 14, 1.0, 84, 5], // A5
    [79, 15, 1.0, 82, 4], // G5
    [78, 16, 1.0, 80, 3], // F#5
    [73, 17, 1.0, 78, 2], // C#5
    [71, 18, 1.0, 76, 1], // B4
    [73, 19, 1.0, 78, 2], // C#5
    [74, 20, 1.0, 80, 3], // D5
    [69, 21, 2.8, 76, 1], // A4
    // M9..M12
    [78, 25, 1.0, 80, 3], // F#5
    [81, 26, 1.0, 84, 5], // A5
    [79, 27, 1.0, 82, 4], // G5
    [78, 28, 1.0, 80, 3], // F#5
    [73, 29, 1.0, 78, 2], // C#5
    [71, 30, 1.0, 76, 1], // B4
    [73, 31, 1.0, 78, 2], // C#5
    [74, 32, 1.0, 80, 3], // D5
    [69, 33, 2.8, 76, 1], // A4
    // M13..M16 cadence
    [78, 36, 2.8, 82, 4], // F#5
    [76, 39, 1.5, 80, 3], // E5
    [74, 40.5, 1.5, 78, 2], // D5
    [73, 42, 2.8, 78, 2], // C#5
    [74, 45, 2.9, 82, 3], // D5
  ];

  for (const [midi, start, dur, vel, finger] of melody) {
    notes.push(makeNote('satie', idx++, midi, start, dur, 'right', vel, finger));
  }

  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

  return {
    id: 'builtin-satie-gymnopedie-1',
    title: 'Gymnopédie No. 1',
    composer: 'Erik Satie',
    bpm: 72,
    timeSignature: [3, 4],
    keySignature: 'D Major',
    difficulty: 'Beginner',
    source: 'builtin',
    fingeringTips: [
      'Keep beat 1 bass notes warm and unhurried; avoid accenting the beat-2 left-hand chord.',
      'Let the right-hand melody float effortlessly with legato finger connections (3–5–4–3–2–1).',
      'Watch the live chord detector alternate cleanly between Gmaj7 and Dmaj7 across the intro.',
    ],
    notes,
    createdAt: '2026-01-03T00:00:00.000Z',
  };
}

/**
 * 4. Jazz II–V–I Voicing Etude (Dm9 -> G13 -> Cmaj9 -> A7 -> Dm9 -> G7 -> C6/9)
 */
function buildJazzVoicingEtude(): PianoSong {
  const notes: NoteEvent[] = [];
  let idx = 0;

  // Left-hand lush jazz shell/rootless voicings (8 bars, 4/4, 32 beats)
  const lhChords: readonly { beat: number; dur: number; pitches: readonly number[] }[] = [
    // Bar 1: Dm9 (D3 F3 C4 E4)
    { beat: 0, dur: 1.75, pitches: [50, 53, 60, 64] },
    { beat: 2.5, dur: 1.25, pitches: [50, 53, 60, 64] },
    // Bar 2: G13 (G2 F3 B3 E4)
    { beat: 4, dur: 1.75, pitches: [43, 53, 59, 64] },
    { beat: 6.5, dur: 1.25, pitches: [43, 53, 59, 64] },
    // Bar 3: Cmaj9 (C3 E3 B3 D4)
    { beat: 8, dur: 2.25, pitches: [48, 52, 59, 62] },
    { beat: 10.5, dur: 1.25, pitches: [48, 52, 59, 62] },
    // Bar 4: A7 (A2 G3 C#4 E4)
    { beat: 12, dur: 1.75, pitches: [45, 55, 61, 64] },
    { beat: 14.5, dur: 1.25, pitches: [45, 55, 61, 64] },
    // Bar 5: Dm9
    { beat: 16, dur: 1.75, pitches: [50, 53, 60, 64] },
    { beat: 18.5, dur: 1.25, pitches: [50, 53, 60, 64] },
    // Bar 6: G7 (G2 F3 A3 B3)
    { beat: 20, dur: 1.75, pitches: [43, 53, 57, 59] },
    { beat: 22.5, dur: 1.25, pitches: [43, 53, 57, 59] },
    // Bar 7-8: C6/9 turnaround & resolution
    { beat: 24, dur: 3.5, pitches: [48, 52, 57, 62] },
    { beat: 28, dur: 3.8, pitches: [48, 52, 55, 59, 62] },
  ];

  for (const ch of lhChords) {
    for (const p of ch.pitches) {
      notes.push(makeNote('jazz', idx++, p, ch.beat, ch.dur, 'left', 74));
    }
  }

  // Right-hand syncopated jazz melody highlighting guide tones (3rds, 7ths, 9ths)
  const melody: readonly [number, number, number, number, number?][] = [
    // Over Dm9
    [69, 0.5, 0.5, 86, 2], // A4
    [72, 1.0, 0.5, 88, 4], // C5
    [74, 1.5, 0.5, 90, 5], // D5
    [76, 2.0, 1.0, 92, 5], // E5 (9th)
    [74, 3.0, 0.5, 84, 4], // D5
    [72, 3.5, 0.5, 84, 3], // C5
    // Over G13
    [71, 4.0, 1.0, 90, 2], // B4 (3rd of G)
    [76, 5.0, 0.5, 92, 5], // E5 (13th!)
    [74, 5.5, 0.5, 88, 4], // D5
    [72, 6.0, 0.5, 86, 3], // C5
    [69, 6.5, 0.5, 84, 1], // A4
    [71, 7.0, 1.0, 88, 2], // B4
    // Over Cmaj9
    [76, 8.0, 1.5, 94, 4], // E5
    [74, 9.5, 0.5, 86, 3], // D5
    [72, 10.0, 1.0, 88, 2], // C5
    [71, 11.0, 1.0, 86, 1], // B4 (maj7)
    // Over A7
    [73, 12.0, 1.0, 90, 3], // C#5 (3rd of A7)
    [76, 13.0, 0.5, 92, 5], // E5
    [74, 13.5, 0.5, 88, 4], // D5
    [73, 14.0, 0.5, 86, 3], // C#5
    [71, 14.5, 0.5, 84, 2], // B4
    [69, 15.0, 1.0, 86, 1], // A4
    // Second turnaround (Dm9 -> G7 -> Cmaj9)
    [77, 16.0, 0.75, 92, 5], // F5
    [76, 16.75, 0.75, 88, 4], // E5
    [74, 17.5, 0.5, 86, 3], // D5
    [72, 18.0, 1.0, 88, 2], // C5
    [76, 19.0, 1.0, 90, 4], // E5
    [74, 20.0, 1.0, 90, 3], // D5
    [71, 21.0, 0.5, 86, 2], // B4
    [69, 21.5, 0.5, 84, 1], // A4
    [71, 22.0, 1.0, 88, 2], // B4
    [74, 23.0, 1.0, 90, 4], // D5
    // Final C6/9 -> Cmaj9 resolution
    [76, 24.0, 1.5, 92, 4], // E5
    [79, 25.5, 1.0, 94, 5], // G5
    [76, 26.5, 1.5, 88, 3], // E5
    [74, 28.0, 3.6, 90, 2], // D5 (9th)
    [79, 28.0, 3.6, 86, 5], // G5
  ];

  for (const [midi, start, dur, vel, finger] of melody) {
    notes.push(makeNote('jazz', idx++, midi, start, dur, 'right', vel, finger));
  }

  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

  return {
    id: 'builtin-jazz-251-etude',
    title: 'Jazz II–V–I Voicing Etude',
    composer: 'Neothesia Studio',
    bpm: 108,
    timeSignature: [4, 4],
    keySignature: 'C Major',
    difficulty: 'Intermediate',
    source: 'builtin',
    fingeringTips: [
      'Notice smooth left-hand voice leading: F3 stays common between Dm9 and G13 while C4 steps gently down to B3.',
      'Use Wait-for-Note mode on Left Hand alone first to lock in the Dm9 → G13 → Cmaj9 → A7 shell shapes.',
      'Accent the off-beat 8th-note syncopations gently to give the right-hand guide-tone melody swing momentum.',
    ],
    notes,
    createdAt: '2026-01-04T00:00:00.000Z',
  };
}

export function createBuiltinSongs(): PianoSong[] {
  return [
    buildBachPrelude(),
    buildChopinNocturne(),
    buildGymnopedie(),
    buildJazzVoicingEtude(),
  ];
}
