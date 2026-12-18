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

  it('rejects malformed or empty MIDI buffers cleanly', () => {
    expect(() => parseStandardMidiFile(new Uint8Array([1, 2, 3]))).toThrow('MIDI_FILE_TOO_SHORT');
    expect(() =>
      parseStandardMidiFile(new TextEncoder().encode('NOT_A_MIDI_FILE_DATA')),
    ).toThrow('MIDI_INVALID_HEADER');
  });
});
