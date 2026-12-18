import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import { clampMidi, parseNoteNameToMidi } from '@/core/theory';
import type { Hand, Locale, NoteEvent, PianoSong, SongDifficulty } from '@/core/types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const PIANO_COACH_SLOT_ID = 'piano_coach';
export const COACH_MAX_TOKENS = 2400;

export const SAMPLE_ETUDE_PROMPT =
  'Compose a 16-beat C-minor neo-classical arpeggio etude at 92 BPM with clear left-hand bass octaves and right-hand melody, plus fingering tips';

export interface AiEtudeDraft {
  readonly title: string;
  readonly composer: string;
  readonly bpm: number;
  readonly keySignature: string;
  readonly timeSignature: readonly [number, number];
  readonly difficulty: SongDifficulty;
  readonly fingeringTips: readonly string[];
  readonly notes: readonly NoteEvent[];
  readonly rawText: string;
}

export type PianoCoachOutcome =
  | { readonly status: 'completed'; readonly etude: AiEtudeDraft }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

export interface PianoCoachRequestContext {
  readonly goal: string;
  readonly activeSongTitle?: string;
  readonly activeSongKey?: string;
  readonly locale?: Locale;
}

export function buildPianoCoachMessages(
  context: PianoCoachRequestContext,
): readonly NimiLocalAppTextMessage[] {
  const langInstruction =
    context.locale === 'zh'
      ? 'Write the title and fingeringTips concisely in Simplified Chinese (keep musical key names like C Minor / Eb Major standard).'
      : 'Write the title and fingeringTips in crisp, practical English.';

  const systemText = [
    'You are Neothesia AI Piano Etude & Fingering Coach — a concert pianist and pedagogy specialist.',
    'Compose playable, musical, ergonomically fingered two-hand piano etudes formatted strictly as JSON.',
    langInstruction,
    'Use standard MIDI note numbers (piano range 36..96, Middle C = 60). Keep left-hand notes mostly 36..60 and right-hand notes mostly 60..88.',
    'Return ONLY a single valid JSON object matching this exact schema (no commentary outside JSON):',
    '{',
    '  "title": "Short musical etude title",',
    '  "composer": "Neothesia AI Coach",',
    '  "bpm": 92,',
    '  "keySignature": "C Minor",',
    '  "timeSignature": [4, 4],',
    '  "difficulty": "Beginner | Intermediate | Advanced",',
    '  "fingeringTips": [',
    '    "Concrete ergonomic fingering and wrist guidance for Left Hand",',
    '    "Concrete phrasing and fingering guidance for Right Hand"',
    '  ],',
    '  "notes": [',
    '    {',
    '      "midi": 48,',
    '      "startBeat": 0,',
    '      "durationBeats": 2,',
    '      "hand": "left",',
    '      "velocity": 78,',
    '      "finger": 5',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    `Practice Goal: ${context.goal.trim()}`,
    ...(context.activeSongTitle
      ? [`Current Song in Studio: ${context.activeSongTitle} (${context.activeSongKey ?? 'C Major'})`]
      : []),
    'Include 20 to 64 well-structured notes spanning 8 to 32 beats so it sounds genuinely musical on the Neothesia falling-notes waterfall.',
  ];

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userLines.join('\n') },
  ];
}

function extractBalancedJsonObject(raw: string): string | null {
  const fenceMatch = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/iu.exec(raw);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1];
  }

  const start = raw.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
    }
  }

  return null;
}

function normalizeMidiPitch(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return clampMidi(raw);
  }
  if (typeof raw === 'string') {
    const numeric = Number(raw.trim());
    if (Number.isFinite(numeric)) {
      return clampMidi(numeric);
    }
    return parseNoteNameToMidi(raw);
  }
  return null;
}

function normalizeHand(raw: unknown, midi: number): Hand {
  if (raw === 'left' || raw === 'lh' || raw === 'L') return 'left';
  if (raw === 'right' || raw === 'rh' || raw === 'R') return 'right';
  return midi < 60 ? 'left' : 'right';
}

function normalizeDifficulty(raw: unknown, noteCount: number): SongDifficulty {
  if (raw === 'Beginner' || raw === 'Intermediate' || raw === 'Advanced') return raw;
  return noteCount > 48 ? 'Intermediate' : 'Beginner';
}

export function sanitizeEtudeNotes(rawNotes: unknown, idPrefix: string = 'ai'): NoteEvent[] {
  if (!Array.isArray(rawNotes)) return [];
  const out: NoteEvent[] = [];

  rawNotes.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const midi = normalizeMidiPitch(rec.midi ?? rec.pitch ?? rec.note);
    if (midi === null) return;

    const rawStart =
      typeof rec.startBeat === 'number'
        ? rec.startBeat
        : typeof rec.start === 'number'
          ? rec.start
          : Number.NaN;
    if (!Number.isFinite(rawStart)) return;
    const startBeat = Math.max(0, Math.round(rawStart * 16) / 16);

    const rawDur =
      typeof rec.durationBeats === 'number'
        ? rec.durationBeats
        : typeof rec.duration === 'number'
          ? rec.duration
          : 0.5;
    const durationBeats = Number.isFinite(rawDur)
      ? Math.max(0.125, Math.min(16, Math.round(rawDur * 16) / 16))
      : 0.5;

    const rawVel = typeof rec.velocity === 'number' && Number.isFinite(rec.velocity) ? rec.velocity : 84;
    const velocity = Math.max(20, Math.min(127, Math.round(rawVel)));

    const finger =
      typeof rec.finger === 'number' && Number.isFinite(rec.finger) && rec.finger >= 1 && rec.finger <= 5
        ? Math.round(rec.finger)
        : undefined;

    out.push({
      id: `${idPrefix}-${index}-${midi}-${Math.round(startBeat * 100)}`,
      midi,
      startBeat,
      durationBeats,
      hand: normalizeHand(rec.hand, midi),
      velocity,
      ...(finger !== undefined ? { finger } : {}),
    });
  });

  out.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
  return out;
}

/**
 * Parses and sanitizes the AI Piano Coach JSON response into a playable `AiEtudeDraft`.
 * Clamps MIDI pitches to piano bounds [21, 108], BPM to [40, 220], velocities to [20, 127],
 * and rejects responses with no playable notes.
 */
export function parseAiEtudeResponse(rawText: string): AiEtudeDraft {
  const trimmed = rawText.trim();
  const jsonBlock = extractBalancedJsonObject(trimmed);
  if (!jsonBlock) {
    throw new Error('AI_ETUDE_INVALID_JSON');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonBlock);
  } catch {
    throw new Error('AI_ETUDE_INVALID_JSON');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI_ETUDE_INVALID_JSON');
  }

  const rec = parsed as Record<string, unknown>;
  const notes = sanitizeEtudeNotes(rec.notes, 'ai-note');
  if (notes.length === 0) {
    throw new Error('AI_ETUDE_NO_NOTES');
  }

  const title =
    typeof rec.title === 'string' && rec.title.trim()
      ? rec.title.trim().slice(0, 96)
      : 'AI Custom Practice Etude';
  const composer =
    typeof rec.composer === 'string' && rec.composer.trim()
      ? rec.composer.trim().slice(0, 64)
      : 'Neothesia AI Coach';
  const bpm =
    typeof rec.bpm === 'number' && Number.isFinite(rec.bpm)
      ? Math.max(40, Math.min(220, Math.round(rec.bpm)))
      : 92;
  const keySignature =
    typeof rec.keySignature === 'string' && rec.keySignature.trim()
      ? rec.keySignature.trim().slice(0, 32)
      : 'C Minor';

  const tsRaw = Array.isArray(rec.timeSignature) ? rec.timeSignature : [4, 4];
  const tsNum = typeof tsRaw[0] === 'number' && tsRaw[0] >= 1 && tsRaw[0] <= 12 ? Math.round(tsRaw[0]) : 4;
  const tsDen = typeof tsRaw[1] === 'number' && [2, 4, 8, 16].includes(tsRaw[1]) ? tsRaw[1] : 4;

  const tipsRaw = Array.isArray(rec.fingeringTips) ? rec.fingeringTips : [];
  const fingeringTips = tipsRaw
    .filter((tip): tip is string => typeof tip === 'string' && tip.trim().length > 0)
    .map((tip) => tip.trim())
    .slice(0, 8);

  return {
    title,
    composer,
    bpm,
    keySignature,
    timeSignature: [tsNum, tsDen],
    difficulty: normalizeDifficulty(rec.difficulty, notes.length),
    fingeringTips:
      fingeringTips.length > 0
        ? fingeringTips
        : ['Practice hands separately at 75% tempo before combining both hands on the waterfall.'],
    notes,
    rawText: trimmed,
  };
}

export function etudeDraftToPianoSong(draft: AiEtudeDraft): PianoSong {
  return {
    id: `ai-etude-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: draft.title,
    composer: draft.composer,
    bpm: draft.bpm,
    timeSignature: draft.timeSignature,
    keySignature: draft.keySignature,
    difficulty: draft.difficulty,
    source: 'ai',
    fingeringTips: [...draft.fingeringTips],
    notes: [...draft.notes],
    createdAt: new Date().toISOString(),
  };
}

/**
 * Invokes the on-demand `piano_coach` text slot through Nimi Runtime using
 * `requireNimiRuntime({ feature: 'AI Piano Coach', slotId: 'piano_coach' })`.
 */
export async function composeEtudeWithAi(options: {
  readonly context: PianoCoachRequestContext;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<PianoCoachOutcome> {
  if (!options.context.goal.trim()) {
    return {
      status: 'failed',
      message: 'Enter a piano practice goal before composing an etude.',
      partialText: '',
    };
  }

  const messages = buildPianoCoachMessages(options.context);
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'AI Piano Coach',
    slotId: PIANO_COACH_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: PIANO_COACH_SLOT_ID },
      messages: [...messages],
      maxTokens: COACH_MAX_TOKENS,
      temperature: 0.45,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Piano Coach failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const clean = accumulated.trim();
        if (!clean) {
          return {
            status: 'failed',
            message: 'Model returned an empty etude response. Please try again.',
            partialText: '',
          };
        }
        try {
          return {
            status: 'completed',
            etude: parseAiEtudeResponse(clean),
          };
        } catch (parseErr) {
          return {
            status: 'failed',
            message:
              parseErr instanceof Error
                ? `Could not parse playable etude JSON (${parseErr.message}).`
                : 'Could not parse playable etude JSON.',
            partialText: clean,
          };
        }
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const finalClean = accumulated.trim();
    if (!finalClean) {
      return {
        status: 'failed',
        message: 'Model finished without returning an etude.',
        partialText: '',
      };
    }

    try {
      return {
        status: 'completed',
        etude: parseAiEtudeResponse(finalClean),
      };
    } catch (parseErr) {
      return {
        status: 'failed',
        message:
          parseErr instanceof Error
            ? `Could not parse playable etude JSON (${parseErr.message}).`
            : 'Could not parse playable etude JSON.',
        partialText: finalClean,
      };
    }
  } catch (error) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
