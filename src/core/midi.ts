import { clampMidi } from './theory';
import type { Hand, NoteEvent, PianoSong } from './types';

const DEFAULT_TICKS_PER_QUARTER = 480;

const MAJOR_KEYS_BY_FIFTHS: Readonly<Record<number, string>> = {
  [-7]: 'Cb Major',
  [-6]: 'Gb Major',
  [-5]: 'Db Major',
  [-4]: 'Ab Major',
  [-3]: 'Eb Major',
  [-2]: 'Bb Major',
  [-1]: 'F Major',
  0: 'C Major',
  1: 'G Major',
  2: 'D Major',
  3: 'A Major',
  4: 'E Major',
  5: 'B Major',
  6: 'F# Major',
  7: 'C# Major',
};

const MINOR_KEYS_BY_FIFTHS: Readonly<Record<number, string>> = {
  [-7]: 'Ab Minor',
  [-6]: 'Eb Minor',
  [-5]: 'Bb Minor',
  [-4]: 'F Minor',
  [-3]: 'C Minor',
  [-2]: 'G Minor',
  [-1]: 'D Minor',
  0: 'A Minor',
  1: 'E Minor',
  2: 'B Minor',
  3: 'F# Minor',
  4: 'C# Minor',
  5: 'G# Minor',
  6: 'D# Minor',
  7: 'A# Minor',
};

/** Encodes a non-negative integer as MIDI Variable-Length Quantity (VLQ) bytes. */
export function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes: number[] = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.reverse();
  return bytes;
}

/** Decodes a MIDI VLQ integer starting at `offset`, returning `{ value, nextOffset }`. */
export function decodeVlq(
  bytes: Uint8Array,
  offset: number,
): { readonly value: number; readonly nextOffset: number } {
  let value = 0;
  let pos = offset;
  let count = 0;
  while (pos < bytes.length && count < 4) {
    const byte = bytes[pos]!;
    pos += 1;
    count += 1;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      return { value, nextOffset: pos };
    }
  }
  throw new Error('MIDI_INVALID_VLQ');
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 8) | bytes[offset + 1]!) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function writeUint16BE(out: number[], value: number): void {
  out.push((value >>> 8) & 0xff, value & 0xff);
}

function writeUint32BE(out: number[], value: number): void {
  out.push(
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  );
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[offset + i]!);
  }
  return out;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0+$/u, '').trim();
  } catch {
    return '';
  }
}

interface RawTrackNote {
  readonly trackIndex: number;
  readonly trackName: string;
  readonly channel: number;
  readonly midi: number;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
}

function inferTrackHand(
  trackIndex: number,
  trackName: string,
  meanMidi: number,
  pitchedTrackCount: number,
  highestTrackIndex: number,
  lowestTrackIndex: number,
  noteMidi: number,
): Hand {
  const lower = trackName.toLowerCase();
  if (/\b(left|lh|bass|accompagn|accomp)\b/u.test(lower)) return 'left';
  if (/\b(right|rh|melody|treble|soprano)\b/u.test(lower)) return 'right';

  if (pitchedTrackCount >= 2) {
    if (trackIndex === highestTrackIndex) return 'right';
    if (trackIndex === lowestTrackIndex) return 'left';
    return meanMidi < 60 ? 'left' : 'right';
  }
  return noteMidi < 60 ? 'left' : 'right';
}

/**
 * Parses a binary Standard MIDI File (`.mid`, SMF Format 0 or Format 1) into a
 * playable Neothesia `PianoSong`.
 */
export function parseStandardMidiFile(
  bytes: Uint8Array,
  fallbackTitle: string = 'Imported MIDI Piece',
): PianoSong {
  if (bytes.length < 14) {
    throw new Error('MIDI_FILE_TOO_SHORT');
  }
  if (readAscii(bytes, 0, 4) !== 'MThd') {
    throw new Error('MIDI_INVALID_HEADER');
  }
  const headerLength = readUint32BE(bytes, 4);
  if (headerLength < 6 || 8 + headerLength > bytes.length) {
    throw new Error('MIDI_INVALID_HEADER_LENGTH');
  }

  const format = readUint16BE(bytes, 8);
  if (format !== 0 && format !== 1) {
    throw new Error('MIDI_UNSUPPORTED_FORMAT');
  }
  const numTracks = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);
  if ((division & 0x8000) !== 0 || division === 0) {
    throw new Error('MIDI_UNSUPPORTED_TIMING_DIVISION');
  }
  const ticksPerQuarter = division;

  let offset = 8 + headerLength;
  let bpm = 110;
  let tempoFound = false;
  let timeSignature: [number, number] = [4, 4];
  let keySignature = 'C Major';
  let songTitle = '';

  const rawNotes: RawTrackNote[] = [];
  const trackNames = new Map<number, string>();

  for (let trackIdx = 0; trackIdx < numTracks && offset + 8 <= bytes.length; trackIdx += 1) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkLength = readUint32BE(bytes, offset + 4);
    offset += 8;
    const trackEnd = Math.min(bytes.length, offset + chunkLength);

    if (chunkId !== 'MTrk') {
      offset = trackEnd;
      continue;
    }

    let pos = offset;
    let absTick = 0;
    let runningStatus = 0;
    const openNotes = new Map<string, { startTick: number; velocity: number }[]>();

    while (pos < trackEnd) {
      const vlq = decodeVlq(bytes, pos);
      absTick += vlq.value;
      pos = vlq.nextOffset;
      if (pos >= trackEnd) break;

      let status = bytes[pos]!;
      if (status < 0x80) {
        if (runningStatus === 0) {
          throw new Error('MIDI_INVALID_RUNNING_STATUS');
        }
        status = runningStatus;
      } else {
        pos += 1;
        if (status < 0xf0) {
          runningStatus = status;
        }
      }

      if (status === 0xff) {
        if (pos >= trackEnd) break;
        const metaType = bytes[pos]!;
        pos += 1;
        const lenVlq = decodeVlq(bytes, pos);
        pos = lenVlq.nextOffset;
        const metaEnd = Math.min(trackEnd, pos + lenVlq.value);
        const metaData = bytes.subarray(pos, metaEnd);

        if (metaType === 0x03) {
          const text = decodeUtf8(metaData);
          if (text) {
            trackNames.set(trackIdx, text);
            if (!songTitle && trackIdx === 0) {
              songTitle = text;
            }
          }
        } else if (metaType === 0x51 && metaData.length >= 3 && !tempoFound) {
          const usPerQuarter =
            ((metaData[0]! << 16) | (metaData[1]! << 8) | metaData[2]!) >>> 0;
          if (usPerQuarter > 0) {
            bpm = Math.max(40, Math.min(240, Math.round(60_000_000 / usPerQuarter)));
            tempoFound = true;
          }
        } else if (metaType === 0x58 && metaData.length >= 2) {
          const num = metaData[0]!;
          const den = 1 << metaData[1]!;
          if (num > 0 && den > 0) {
            timeSignature = [num, den];
          }
        } else if (metaType === 0x59 && metaData.length >= 2) {
          const sf = metaData[0]! > 127 ? metaData[0]! - 256 : metaData[0]!;
          const isMinor = metaData[1]! === 1;
          const mapped = isMinor ? MINOR_KEYS_BY_FIFTHS[sf] : MAJOR_KEYS_BY_FIFTHS[sf];
          if (mapped) keySignature = mapped;
        } else if (metaType === 0x2f) {
          pos = trackEnd;
          break;
        }

        pos = metaEnd;
      } else if (status === 0xf0 || status === 0xf7) {
        const lenVlq = decodeVlq(bytes, pos);
        pos = Math.min(trackEnd, lenVlq.nextOffset + lenVlq.value);
      } else {
        const eventType = status & 0xf0;
        const channel = status & 0x0f;

        if (eventType === 0xc0 || eventType === 0xd0) {
          pos += 1;
        } else if (
          eventType === 0x80 ||
          eventType === 0x90 ||
          eventType === 0xa0 ||
          eventType === 0xb0 ||
          eventType === 0xe0
        ) {
          if (pos + 1 >= trackEnd) break;
          const data1 = bytes[pos]!;
          const data2 = bytes[pos + 1]!;
          pos += 2;

          // Ignore General MIDI drum channel (channel index 9 / GM Ch 10)
          if (channel === 9) continue;

          if (eventType === 0x90 && data2 > 0) {
            const key = `${channel}:${data1}`;
            const stack = openNotes.get(key) ?? [];
            stack.push({ startTick: absTick, velocity: data2 });
            openNotes.set(key, stack);
          } else if (eventType === 0x80 || (eventType === 0x90 && data2 === 0)) {
            const key = `${channel}:${data1}`;
            const stack = openNotes.get(key);
            const active = stack?.shift();
            if (active) {
              const durationTicks = Math.max(
                Math.round(ticksPerQuarter / 16),
                absTick - active.startTick,
              );
              rawNotes.push({
                trackIndex: trackIdx,
                trackName: trackNames.get(trackIdx) ?? '',
                channel,
                midi: clampMidi(data1),
                startTick: active.startTick,
                durationTicks,
                velocity: Math.max(20, Math.min(127, active.velocity)),
              });
            }
          }
        } else {
          break;
        }
      }
    }

    // Flush any unterminated Note On events cleanly
    for (const [key, stack] of openNotes.entries()) {
      const [chStr, pitchStr] = key.split(':');
      const ch = Number.parseInt(chStr ?? '0', 10);
      const pitch = Number.parseInt(pitchStr ?? '60', 10);
      for (const active of stack) {
        rawNotes.push({
          trackIndex: trackIdx,
          trackName: trackNames.get(trackIdx) ?? '',
          channel: ch,
          midi: clampMidi(pitch),
          startTick: active.startTick,
          durationTicks: Math.max(Math.round(ticksPerQuarter / 2), absTick - active.startTick),
          velocity: Math.max(20, Math.min(127, active.velocity)),
        });
      }
    }

    offset = trackEnd;
  }

  if (rawNotes.length === 0) {
    throw new Error('MIDI_NO_NOTES_FOUND');
  }

  // Compute mean pitch per pitched track to infer Left vs Right hand for Format 1 files
  const trackSums = new Map<number, { sum: number; count: number }>();
  for (const n of rawNotes) {
    const entry = trackSums.get(n.trackIndex) ?? { sum: 0, count: 0 };
    entry.sum += n.midi;
    entry.count += 1;
    trackSums.set(n.trackIndex, entry);
  }
  const trackMeans = new Map<number, number>();
  let highestTrackIndex = -1;
  let highestMean = -Infinity;
  let lowestTrackIndex = -1;
  let lowestMean = Infinity;

  for (const [tIdx, stats] of trackSums.entries()) {
    const mean = stats.sum / stats.count;
    trackMeans.set(tIdx, mean);
    if (mean > highestMean) {
      highestMean = mean;
      highestTrackIndex = tIdx;
    }
    if (mean < lowestMean) {
      lowestMean = mean;
      lowestTrackIndex = tIdx;
    }
  }

  const pitchedTrackCount = trackSums.size;
  const notes: NoteEvent[] = rawNotes
    .map((n, index) => {
      const startBeat = Math.round((n.startTick / ticksPerQuarter) * 1000) / 1000;
      const durationBeats = Math.max(
        0.125,
        Math.round((n.durationTicks / ticksPerQuarter) * 1000) / 1000,
      );
      const hand = inferTrackHand(
        n.trackIndex,
        trackNames.get(n.trackIndex) ?? n.trackName,
        trackMeans.get(n.trackIndex) ?? n.midi,
        pitchedTrackCount,
        highestTrackIndex,
        lowestTrackIndex,
        n.midi,
      );
      return {
        id: `mid-${index}-${n.midi}-${Math.round(startBeat * 100)}`,
        midi: n.midi,
        startBeat,
        durationBeats,
        hand,
        velocity: n.velocity,
      };
    })
    .sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

  const cleanTitle = (songTitle || fallbackTitle).replace(/\.mid(i)?$/iu, '').trim() || 'Imported MIDI';
  const difficulty =
    notes.length > 180 ? 'Advanced' : notes.length > 72 ? 'Intermediate' : 'Beginner';

  return {
    id: `midi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    composer: 'Standard MIDI Import',
    bpm,
    timeSignature,
    keySignature,
    difficulty,
    source: 'midi',
    notes,
    createdAt: new Date().toISOString(),
  };
}

interface MidiTrackEvent {
  readonly tick: number;
  readonly order: number;
  readonly bytes: readonly number[];
}

function buildTrackChunk(events: readonly MidiTrackEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let prevTick = 0;

  for (const ev of sorted) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    body.push(...encodeVlq(delta), ...ev.bytes);
  }
  // End of Track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);

  const chunk: number[] = [0x4d, 0x54, 0x72, 0x6b]; // "MTrk"
  writeUint32BE(chunk, body.length);
  chunk.push(...body);
  return chunk;
}

/**
 * Serializes a Neothesia `PianoSong` into a valid binary Standard MIDI File
 * (`.mid`, SMF Format 1 with separate Tempo/Conductor, Right Hand, and Left Hand tracks).
 */
export function serializeStandardMidiFile(song: PianoSong): Uint8Array {
  const ppq = DEFAULT_TICKS_PER_QUARTER;

  // Track 0: Conductor track (Title, Tempo, Time Signature)
  const titleBytes = encodeUtf8(song.title);
  const usPerQuarter = Math.max(100_000, Math.min(2_000_000, Math.round(60_000_000 / Math.max(40, song.bpm))));
  const num = Math.max(1, Math.min(16, Math.round(song.timeSignature[0] || 4)));
  const den = Math.max(1, Math.round(song.timeSignature[1] || 4));
  const denPower = Math.max(0, Math.min(4, Math.round(Math.log2(den))));

  const conductorEvents: MidiTrackEvent[] = [
    {
      tick: 0,
      order: 0,
      bytes: [0xff, 0x03, ...encodeVlq(titleBytes.length), ...titleBytes],
    },
    {
      tick: 0,
      order: 1,
      bytes: [
        0xff,
        0x51,
        0x03,
        (usPerQuarter >>> 16) & 0xff,
        (usPerQuarter >>> 8) & 0xff,
        usPerQuarter & 0xff,
      ],
    },
    {
      tick: 0,
      order: 2,
      bytes: [0xff, 0x58, 0x04, num, denPower, 24, 8],
    },
  ];

  const buildHandTrack = (label: string, channel: number, handNotes: readonly NoteEvent[]): number[] => {
    const nameBytes = encodeUtf8(label);
    const events: MidiTrackEvent[] = [
      {
        tick: 0,
        order: 0,
        bytes: [0xff, 0x03, ...encodeVlq(nameBytes.length), ...nameBytes],
      },
      // Acoustic Grand Piano program change (0)
      {
        tick: 0,
        order: 1,
        bytes: [0xc0 | (channel & 0x0f), 0x00],
      },
    ];

    for (const note of handNotes) {
      const startTick = Math.max(0, Math.round(note.startBeat * ppq));
      const endTick = Math.max(startTick + 1, Math.round((note.startBeat + note.durationBeats) * ppq));
      const midi = clampMidi(note.midi);
      const velocity = Math.max(1, Math.min(127, Math.round(note.velocity)));

      events.push({
        tick: startTick,
        order: 3,
        bytes: [0x90 | (channel & 0x0f), midi, velocity],
      });
      events.push({
        tick: endTick,
        order: 2,
        bytes: [0x80 | (channel & 0x0f), midi, 0x00],
      });
    }

    return buildTrackChunk(events);
  };

  const rightNotes = song.notes.filter((n) => n.hand === 'right');
  const leftNotes = song.notes.filter((n) => n.hand === 'left');

  const tracks: number[][] = [buildTrackChunk(conductorEvents)];
  if (rightNotes.length > 0) {
    tracks.push(buildHandTrack('Right Hand', 0, rightNotes));
  }
  if (leftNotes.length > 0) {
    tracks.push(buildHandTrack('Left Hand', 1, leftNotes));
  }

  // MThd header (Format 1)
  const out: number[] = [0x4d, 0x54, 0x68, 0x64]; // "MThd"
  writeUint32BE(out, 6);
  writeUint16BE(out, 1); // Format 1
  writeUint16BE(out, tracks.length);
  writeUint16BE(out, ppq);

  for (const track of tracks) {
    out.push(...track);
  }

  return new Uint8Array(out);
}
