import { describe, expect, it, vi } from 'vitest';
import type { NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import {
  COACH_MAX_TOKENS,
  composeEtudeWithAi,
  parseAiEtudeResponse,
  PIANO_COACH_SLOT_ID,
} from './coach';
import {
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  type RequireRuntimeFn,
} from './runtime';

describe('AI Piano Etude & Fingering Coach (piano_coach)', () => {
  it('parses fenced JSON, clamps out-of-range MIDI/BPM/velocity, and converts note names', () => {
    const raw = [
      'Here is your neo-classical etude:',
      '```json',
      JSON.stringify({
        title: 'C Minor Arpeggio Study',
        composer: 'Neothesia AI Coach',
        bpm: 400,
        keySignature: 'C Minor',
        fingeringTips: ['Keep LH octave wrist loose (5-1).', 'Voice RH top notes clearly.'],
        notes: [
          { midi: 5, startBeat: 0, durationBeats: 2, hand: 'left', velocity: 5 },
          { midi: 'Eb4', startBeat: 0.5, durationBeats: 0.5, velocity: 200 },
          { midi: 140, startBeat: 1.0, durationBeats: 0.5, hand: 'right', velocity: 90, finger: 5 },
        ],
      }),
      '```',
    ].join('\n');

    const parsed = parseAiEtudeResponse(raw);
    expect(parsed.title).toBe('C Minor Arpeggio Study');
    expect(parsed.bpm).toBe(220); // Clamped to max 220
    expect(parsed.keySignature).toBe('C Minor');
    expect(parsed.fingeringTips).toHaveLength(2);
    expect(parsed.notes).toHaveLength(3);
    expect(parsed.notes[0]).toMatchObject({ midi: 21, hand: 'left', velocity: 20 });
    expect(parsed.notes[1]).toMatchObject({ midi: 63, hand: 'right', velocity: 127 });
    expect(parsed.notes[2]).toMatchObject({ midi: 108, hand: 'right', velocity: 90, finger: 5 });
  });

  it('rejects responses without valid JSON or without playable notes', () => {
    expect(() => parseAiEtudeResponse('Just prose with no JSON')).toThrow('AI_ETUDE_INVALID_JSON');
    expect(() =>
      parseAiEtudeResponse(JSON.stringify({ title: 'Empty', bpm: 90, notes: [] })),
    ).toThrow('AI_ETUDE_NO_NOTES');
  });

  it('calls requireNimiRuntime with piano_coach and streams with maxTokens 2400', async () => {
    let capturedInput: NimiLocalAppTextTurnInput | null = null;
    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async (input: NimiLocalAppTextTurnInput) => {
                capturedInput = input;
                async function* gen() {
                  yield {
                    type: 'delta',
                    text: JSON.stringify({
                      title: 'Nocturnal C Minor Etude',
                      composer: 'Neothesia AI Coach',
                      bpm: 92,
                      keySignature: 'C Minor',
                      fingeringTips: ['Use 5-1 on LH bass octaves.'],
                      notes: [
                        { midi: 36, startBeat: 0, durationBeats: 2, hand: 'left', velocity: 78 },
                        { midi: 48, startBeat: 0, durationBeats: 2, hand: 'left', velocity: 76 },
                        { midi: 63, startBeat: 0.5, durationBeats: 1, hand: 'right', velocity: 88 },
                      ],
                    }),
                  };
                  yield { type: 'completed' };
                }
                return Object.assign(gen(), { cancel: async () => undefined });
              },
            },
          },
        },
      },
    })) as unknown as RequireRuntimeFn;

    const outcome = await composeEtudeWithAi({
      context: { goal: 'Compose a 16-beat C-minor arpeggio etude at 92 BPM' },
      requireRuntimeFn: mockRequire,
    });

    expect(mockRequire).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'AI Piano Coach',
        slotId: PIANO_COACH_SLOT_ID,
      }),
    );
    expect(capturedInput!.selection).toEqual({ slotId: PIANO_COACH_SLOT_ID });
    expect(capturedInput!.maxTokens).toBe(COACH_MAX_TOKENS);
    expect(COACH_MAX_TOKENS).toBe(2400);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.etude.notes).toHaveLength(3);
      expect(outcome.etude.bpm).toBe(92);
    }
  });

  it('returns connection-required cleanly when Nimi Runtime is disconnected', async () => {
    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: false as const,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    })) as unknown as RequireRuntimeFn;

    const outcome = await composeEtudeWithAi({
      context: { goal: 'Jazz chord voicing study' },
      requireRuntimeFn: mockRequire,
    });

    expect(outcome.status).toBe('connection-required');
  });

  it('fails explicitly when the model stream truncates without emitting a completed event', async () => {
    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield {
                    type: 'delta',
                    text: JSON.stringify({
                      title: 'Truncated Etude',
                      bpm: 90,
                      notes: [{ midi: 60, startBeat: 0, durationBeats: 1 }],
                    }),
                  };
                }
                return Object.assign(gen(), { cancel: async () => undefined });
              },
            },
          },
        },
      },
    })) as unknown as RequireRuntimeFn;

    const outcome = await composeEtudeWithAi({
      context: { goal: 'Short warmup' },
      requireRuntimeFn: mockRequire,
    });

    expect(outcome.status).toBe('failed');
  });
});
