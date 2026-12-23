import { createBuiltinSongs } from './songs';
import { clampMidi, clampTempoPercent, normalizeTempoMap } from './theory';
import type {
  AppPersistedState,
  Hand,
  KeyboardRange,
  Locale,
  NoteEvent,
  PianoSong,
  PracticeHandMode,
  PracticeSessionLog,
  SongDifficulty,
  SongSource,
  SustainEvent,
  TempoChange,
} from './types';

export const STORAGE_KEY = 'neothesia.nimi.state.v1';
const MAX_PRACTICE_LOGS = 40;

export function createDefaultState(): AppPersistedState {
  const builtins = createBuiltinSongs();
  return {
    songs: builtins,
    activeSongId: builtins[0]!.id,
    practiceLogs: [],
    tempoPercent: 100,
    handMode: 'both',
    waitMode: false,
    showNoteLabels: true,
    showGuidelines: true,
    keyboardRange: '88',
    locale: 'en',
  };
}

function sanitizeHand(raw: unknown, midi: number): Hand {
  if (raw === 'left' || raw === 'right') return raw;
  return midi < 60 ? 'left' : 'right';
}

function sanitizeDifficulty(raw: unknown): SongDifficulty {
  if (raw === 'Beginner' || raw === 'Intermediate' || raw === 'Advanced') return raw;
  return 'Intermediate';
}

function sanitizeSource(raw: unknown): SongSource {
  if (raw === 'builtin' || raw === 'midi' || raw === 'ai') return raw;
  return 'midi';
}

function sanitizeNote(raw: unknown, index: number): NoteEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const midiRaw = typeof r.midi === 'number' ? r.midi : Number.NaN;
  if (!Number.isFinite(midiRaw)) return null;
  const midi = clampMidi(midiRaw);
  const startBeat =
    typeof r.startBeat === 'number' && Number.isFinite(r.startBeat) && r.startBeat >= 0
      ? Math.round(r.startBeat * 1000) / 1000
      : 0;
  const durationBeats =
    typeof r.durationBeats === 'number' && Number.isFinite(r.durationBeats) && r.durationBeats > 0
      ? Math.max(0.125, Math.min(32, Math.round(r.durationBeats * 1000) / 1000))
      : 0.5;
  const velocity =
    typeof r.velocity === 'number' && Number.isFinite(r.velocity)
      ? Math.max(20, Math.min(127, Math.round(r.velocity)))
      : 84;
  const finger =
    typeof r.finger === 'number' && Number.isFinite(r.finger) && r.finger >= 1 && r.finger <= 5
      ? Math.round(r.finger)
      : undefined;

  const sustainDurationBeats =
    typeof r.sustainDurationBeats === 'number' &&
    Number.isFinite(r.sustainDurationBeats) &&
    r.sustainDurationBeats > durationBeats
      ? Math.min(64, Math.round(r.sustainDurationBeats * 1000) / 1000)
      : undefined;

  return {
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `n-${index}-${midi}`,
    midi,
    startBeat,
    durationBeats,
    ...(sustainDurationBeats !== undefined ? { sustainDurationBeats } : {}),
    hand: sanitizeHand(r.hand, midi),
    velocity,
    ...(finger !== undefined ? { finger } : {}),
  };
}

function sanitizeTempoMap(raw: unknown, fallbackBpm: number): readonly TempoChange[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const parsed: TempoChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const beat = typeof rec.beat === 'number' && Number.isFinite(rec.beat) && rec.beat >= 0 ? rec.beat : -1;
    const bpm = typeof rec.bpm === 'number' && Number.isFinite(rec.bpm) && rec.bpm > 0 ? rec.bpm : 0;
    if (beat < 0 || bpm <= 0) continue;
    const clampedBpm = Math.max(10, Math.min(480, bpm));
    const usPerQuarter =
      typeof rec.usPerQuarter === 'number' && Number.isFinite(rec.usPerQuarter) && rec.usPerQuarter > 0
        ? Math.round(rec.usPerQuarter)
        : Math.round(60_000_000 / clampedBpm);
    parsed.push({ beat, bpm: clampedBpm, usPerQuarter });
  }
  return parsed.length > 0 ? normalizeTempoMap(fallbackBpm, parsed) : undefined;
}

function sanitizeSustainEvents(raw: unknown): readonly SustainEvent[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const parsed: SustainEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const beat = typeof rec.beat === 'number' && Number.isFinite(rec.beat) && rec.beat >= 0 ? rec.beat : -1;
    if (beat < 0) continue;
    const value =
      typeof rec.value === 'number' && Number.isFinite(rec.value)
        ? Math.max(0, Math.min(127, Math.round(rec.value)))
        : rec.down
          ? 127
          : 0;
    const channel =
      typeof rec.channel === 'number' && Number.isFinite(rec.channel)
        ? Math.max(0, Math.min(15, Math.round(rec.channel)))
        : 0;
    parsed.push({ beat, down: value >= 64, value, channel });
  }
  return parsed.length > 0 ? parsed.sort((a, b) => a.beat - b.beat) : undefined;
}

export function sanitizeSong(raw: unknown): PianoSong | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const notesRaw = Array.isArray(r.notes) ? r.notes : [];
  const notes: NoteEvent[] = [];
  notesRaw.forEach((n, idx) => {
    const clean = sanitizeNote(n, idx);
    if (clean) notes.push(clean);
  });
  if (notes.length === 0) return null;
  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

  const tsRaw = Array.isArray(r.timeSignature) ? r.timeSignature : [4, 4];
  const tsNum = typeof tsRaw[0] === 'number' && tsRaw[0] >= 1 && tsRaw[0] <= 12 ? Math.round(tsRaw[0]) : 4;
  const tsDen = typeof tsRaw[1] === 'number' && [2, 4, 8, 16].includes(tsRaw[1]) ? tsRaw[1] : 4;

  const fingeringTips = Array.isArray(r.fingeringTips)
    ? r.fingeringTips.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : undefined;

  const bpm =
    typeof r.bpm === 'number' && Number.isFinite(r.bpm)
      ? Math.max(10, Math.min(480, Math.round(r.bpm)))
      : 96;
  const tempoMap = sanitizeTempoMap(r.tempoMap, bpm);
  const sustainEvents = sanitizeSustainEvents(r.sustainEvents);

  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim()
        : `song-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Untitled Piece',
    composer: typeof r.composer === 'string' && r.composer.trim() ? r.composer.trim() : 'Unknown',
    bpm,
    ...(tempoMap ? { tempoMap } : {}),
    ...(sustainEvents ? { sustainEvents } : {}),
    timeSignature: [tsNum, tsDen],
    keySignature:
      typeof r.keySignature === 'string' && r.keySignature.trim()
        ? r.keySignature.trim()
        : 'C Major',
    difficulty: sanitizeDifficulty(r.difficulty),
    source: sanitizeSource(r.source),
    ...(fingeringTips && fingeringTips.length > 0 ? { fingeringTips } : {}),
    notes,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
  };
}

function sanitizePracticeLog(raw: unknown): PracticeSessionLog | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.songTitle !== 'string' || !r.songTitle.trim()) return null;
  const handMode: PracticeHandMode =
    r.handMode === 'left' || r.handMode === 'right' || r.handMode === 'both' ? r.handMode : 'both';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `log-${Date.now()}`,
    songId: typeof r.songId === 'string' ? r.songId : '',
    songTitle: r.songTitle.trim(),
    timestamp: typeof r.timestamp === 'string' ? r.timestamp : new Date().toISOString(),
    tempoPercent: clampTempoPercent(typeof r.tempoPercent === 'number' ? r.tempoPercent : 100),
    handMode,
    waitMode: Boolean(r.waitMode),
    notesHit: typeof r.notesHit === 'number' && r.notesHit >= 0 ? Math.round(r.notesHit) : 0,
    notesTotal: typeof r.notesTotal === 'number' && r.notesTotal >= 0 ? Math.round(r.notesTotal) : 0,
    accuracyPercent:
      typeof r.accuracyPercent === 'number'
        ? Math.max(0, Math.min(100, Math.round(r.accuracyPercent)))
        : 0,
    durationSec:
      typeof r.durationSec === 'number' && r.durationSec >= 0
        ? Math.round(r.durationSec)
        : 0,
  };
}

export function loadPersistedState(): AppPersistedState {
  const defaults = createDefaultState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaults;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    const builtins = createBuiltinSongs();
    const builtinIds = new Set(builtins.map((s) => s.id));
    const userSongs: PianoSong[] = [];
    if (Array.isArray(parsed.songs)) {
      for (const candidate of parsed.songs) {
        const clean = sanitizeSong(candidate);
        if (clean && !builtinIds.has(clean.id)) {
          userSongs.push(clean);
        }
      }
    }

    const songs = [...builtins, ...userSongs];
    const activeSongId =
      typeof parsed.activeSongId === 'string' && songs.some((s) => s.id === parsed.activeSongId)
        ? parsed.activeSongId
        : songs[0]!.id;

    const practiceLogs: PracticeSessionLog[] = [];
    if (Array.isArray(parsed.practiceLogs)) {
      for (const entry of parsed.practiceLogs.slice(0, MAX_PRACTICE_LOGS)) {
        const clean = sanitizePracticeLog(entry);
        if (clean) practiceLogs.push(clean);
      }
    }

    const handMode: PracticeHandMode =
      parsed.handMode === 'left' || parsed.handMode === 'right' || parsed.handMode === 'both'
        ? parsed.handMode
        : 'both';
    const locale: Locale = parsed.locale === 'zh' ? 'zh' : 'en';
    const keyboardRange: KeyboardRange = parsed.keyboardRange === '61' ? '61' : '88';

    return {
      songs,
      activeSongId,
      practiceLogs,
      tempoPercent: clampTempoPercent(
        typeof parsed.tempoPercent === 'number' ? parsed.tempoPercent : 100,
      ),
      handMode,
      waitMode: Boolean(parsed.waitMode),
      showNoteLabels: parsed.showNoteLabels !== false,
      showGuidelines: parsed.showGuidelines !== false,
      keyboardRange,
      locale,
    };
  } catch {
    return defaults;
  }
}

export function savePersistedState(state: AppPersistedState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed: AppPersistedState = {
      ...state,
      practiceLogs: state.practiceLogs.slice(0, MAX_PRACTICE_LOGS),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function exportLibraryJson(
  songs: readonly PianoSong[],
  practiceLogs: readonly PracticeSessionLog[],
): string {
  return JSON.stringify(
    {
      format: 'neothesia-nimi-library',
      version: 1,
      exportedAt: new Date().toISOString(),
      songs,
      practiceLogs,
    },
    null,
    2,
  );
}

export function importLibraryJson(jsonText: string): {
  readonly songs: readonly PianoSong[];
  readonly practiceLogs: readonly PracticeSessionLog[];
} {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const songsRaw = Array.isArray(parsed.songs)
    ? parsed.songs
    : Array.isArray(parsed)
      ? parsed
      : [parsed];
  const songs: PianoSong[] = [];
  for (const item of songsRaw) {
    const clean = sanitizeSong(item);
    if (clean) songs.push(clean);
  }
  const logsRaw = Array.isArray(parsed.practiceLogs) ? parsed.practiceLogs : [];
  const practiceLogs: PracticeSessionLog[] = [];
  for (const item of logsRaw) {
    const clean = sanitizePracticeLog(item);
    if (clean) practiceLogs.push(clean);
  }
  if (songs.length === 0) {
    throw new Error('NO_VALID_SONGS_IN_JSON');
  }
  return { songs, practiceLogs };
}
