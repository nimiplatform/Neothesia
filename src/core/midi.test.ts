import { describe, expect, it } from 'vitest';
import {
  decodeVlq,
  encodeVlq,
  parseStandardMidiFile,
  serializeStandardMidiFile,
} from './midi';
import { createBuiltinSongs } from './songs';

describe('Standard MIDI File (.mid) Binary Codec', () => {
  it('roundtrips MIDI Variable-Length Quantities across byte boundaries', () => {
    const samples = [0, 1, 64, 127, 128, 255, 480, 16383, 16384, 500000, 2097151];
    for (const val of samples) {
      const encoded = new Uint8Array(encodeVlq(val));
      const decoded = decodeVlq(encoded, 0);
      expect(decoded.value).toBe(val);
      expect(decoded.nextOffset).toBe(encoded.length);
    }
  });

  it('roundtrips polyphonic SMF Format 1 built-in songs preserving notes, timing, BPM, and hands', () => {
    const [bach, , , jazz] = createBuiltinSongs();
    for (const song of [bach!, jazz!]) {
      const bytes = serializeStandardMidiFile(song);
      // Verify MThd magic bytes + Format 1
      expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe('MThd');
      expect((bytes[8]! << 8) | bytes[9]!).toBe(1);

      const reparsed = parseStandardMidiFile(bytes);
      expect(reparsed.title).toBe(song.title);
      expect(reparsed.bpm).toBe(song.bpm);
      expect(reparsed.timeSignature).toEqual(song.timeSignature);
      expect(reparsed.notes).toHaveLength(song.notes.length);

      const originalSorted = [...song.notes].sort(
        (a, b) => a.startBeat - b.startBeat || a.midi - b.midi,
      );
      for (let i = 0; i < originalSorted.length; i += 1) {
        const orig = originalSorted[i]!;
        const parsed = reparsed.notes[i]!;
        expect(parsed.midi).toBe(orig.midi);
        expect(parsed.hand).toBe(orig.hand);
        expect(parsed.velocity).toBe(orig.velocity);
        expect(Math.abs(parsed.startBeat - orig.startBeat)).toBeLessThan(0.01);
        expect(Math.abs(parsed.durationBeats - orig.durationBeats)).toBeLessThan(0.01);
      }
    }
  });

  it('parses SMF Format 0 single-track MIDI with running status and velocity-0 Note Off', () => {
    // Hand-crafted minimal SMF Format 0: 480 PPQ, 120 BPM, C Minor key, C3 (left) + G4 (right)
    const trackBody = [
      // Tempo: 500000 us/quarter (120 BPM)
      0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,
      // Key signature: -3 flats (0xfd), minor (1) => C Minor
      0x00, 0xff, 0x59, 0x02, 0xfd, 0x01,
      // Note On ch 0: C3 (48), vel 90
      0x00, 0x90, 48, 90,
      // Running status Note On ch 0: G4 (67), vel 96
      0x00, 67, 96,
      // Delta 480 (1 beat = 0x83 0x60): velocity-0 Note Off for C3 and G4
      0x83, 0x60, 48, 0,
      0x00, 67, 0,
      // End of Track
      0x00, 0xff, 0x2f, 0x00,
    ];

    const header = [
      0x4d, 0x54, 0x68, 0x64, // MThd
      0x00, 0x00, 0x00, 0x06, // len 6
      0x00, 0x00, // Format 0
      0x00, 0x01, // 1 track
      0x01, 0xe0, // 480 PPQ
      0x4d, 0x54, 0x72, 0x6b, // MTrk
      0x00, 0x00, 0x00, trackBody.length,
      ...trackBody,
    ];

    const parsed = parseStandardMidiFile(new Uint8Array(header), 'c-minor-demo.mid');
    expect(parsed.title).toBe('c-minor-demo');
    expect(parsed.bpm).toBe(120);
    expect(parsed.keySignature).toBe('C Minor');
    expect(parsed.notes).toHaveLength(2);
    expect(parsed.notes[0]).toMatchObject({ midi: 48, hand: 'left', startBeat: 0, durationBeats: 1 });
    expect(parsed.notes[1]).toMatchObject({ midi: 67, hand: 'right', startBeat: 0, durationBeats: 1 });
  });

  it('parses and round-trips multi-track SMF with mid-song tempo changes, CC 64 sustain pedal, and full 88-key range (A0..C8)', () => {
    const ppq = 480;
    const writeU32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    const mtrk = (body: number[]) => [0x4d, 0x54, 0x72, 0x6b, ...writeU32(body.length), ...body];

    // Track 0: Conductor track with 3 tempo changes:
    // Beat 0: 120 BPM (500,000 us/q)
    // Beat 4 (tick 1920): 60 BPM (1,000,000 us/q)
    // Beat 6 (tick 2880): 280 BPM (214,286 us/q — outside old 40..240 clamp!)
    const conductor = mtrk([
      0x00, 0xff, 0x03, 0x0f, ...new TextEncoder().encode('Tempo & Sustain'),
      0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // 500000 us = 120 BPM at beat 0
      ...encodeVlq(4 * ppq), 0xff, 0x51, 0x03, 0x0f, 0x42, 0x40, // 1000000 us = 60 BPM at beat 4
      ...encodeVlq(2 * ppq), 0xff, 0x51, 0x03, 0x03, 0x45, 0x0e, // 214286 us ≈ 280 BPM at beat 6
      0x00, 0xff, 0x2f, 0x00,
    ]);

    // Track 1: Right Hand (channel 0) with high C8 (108) + CC 64 sustain pedal
    // Beat 0: CC64 down (127), Note On C8 (108)
    // Beat 1: Note Off C8 (key duration = 1 beat, but held by damper!)
    // Beat 4: CC64 up (0) -> acoustic sustain duration = 4 beats!
    const rh = mtrk([
      0x00, 0xff, 0x03, 0x0a, ...new TextEncoder().encode('Right Hand'),
      0x00, 0xb0, 64, 127,
      0x00, 0x90, 108, 100,
      ...encodeVlq(1 * ppq), 0x80, 108, 0,
      ...encodeVlq(3 * ppq), 0xb0, 64, 0,
      0x00, 0xff, 0x2f, 0x00,
    ]);

    // Track 2: Left Hand (channel 1) with lowest A0 (21)
    const lh = mtrk([
      0x00, 0xff, 0x03, 0x09, ...new TextEncoder().encode('Left Hand'),
      0x00, 0x91, 21, 92,
      ...encodeVlq(2 * ppq), 0x81, 21, 0,
      0x00, 0xff, 0x2f, 0x00,
    ]);

    const smf = new Uint8Array([
      0x4d, 0x54, 0x68, 0x64,
      0x00, 0x00, 0x00, 0x06,
      0x00, 0x01, // Format 1
      0x00, 0x03, // 3 tracks
      0x01, 0xe0, // 480 PPQ
      ...conductor,
      ...rh,
      ...lh,
    ]);

    const parsed = parseStandardMidiFile(smf);
    expect(parsed.title).toBe('Tempo & Sustain');
    expect(parsed.bpm).toBe(120);
    expect(parsed.tempoMap).toHaveLength(3);
    expect(parsed.tempoMap![0]).toMatchObject({ beat: 0, bpm: 120 });
    expect(parsed.tempoMap![1]).toMatchObject({ beat: 4, bpm: 60 });
    expect(parsed.tempoMap![2]!.beat).toBeCloseTo(6, 4);
    expect(parsed.tempoMap![2]!.bpm).toBeGreaterThan(279);

    expect(parsed.sustainEvents).toHaveLength(2);
    expect(parsed.sustainEvents![0]).toMatchObject({ beat: 0, down: true, value: 127, channel: 0 });
    expect(parsed.sustainEvents![1]).toMatchObject({ beat: 4, down: false, value: 0, channel: 0 });

    const a0 = parsed.notes.find((n) => n.midi === 21);
    const c8 = parsed.notes.find((n) => n.midi === 108);
    expect(a0).toMatchObject({ midi: 21, hand: 'left', startBeat: 0, durationBeats: 2 });
    expect(c8).toMatchObject({
      midi: 108,
      hand: 'right',
      startBeat: 0,
      durationBeats: 1,
      sustainDurationBeats: 4,
    });

    // Serialize back to .mid and verify multi-tempo + sustain + 88-key pitches round-trip intact
    const exported = serializeStandardMidiFile(parsed);
    const reparsed = parseStandardMidiFile(exported);
    expect(reparsed.tempoMap).toHaveLength(3);
    expect(reparsed.tempoMap![1]!.bpm).toBeCloseTo(60, 1);
    expect(reparsed.tempoMap![2]!.bpm).toBeGreaterThan(279);
    expect(reparsed.sustainEvents?.length).toBeGreaterThanOrEqual(2);
    expect(reparsed.notes.find((n) => n.midi === 21)).toBeDefined();
    expect(reparsed.notes.find((n) => n.midi === 108)?.sustainDurationBeats).toBeCloseTo(4, 2);
  });

  it('rejects malformed or empty MIDI buffers cleanly', () => {
    expect(() => parseStandardMidiFile(new Uint8Array([1, 2, 3]))).toThrow('MIDI_FILE_TOO_SHORT');
    expect(() =>
      parseStandardMidiFile(new TextEncoder().encode('NOT_A_MIDI_FILE_DATA')),
    ).toThrow('MIDI_INVALID_HEADER');
  });
});
