import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { loadPersistedState, savePersistedState } from '@/core/storage';
import { getSongDurationBeats } from '@/core/theory';
import type { PianoSong, SongSource } from '@/core/types';
import { sanitizeEtudeNotes } from './coach';

export const NEOTHESIA_SONGS_INTEGRATION_ID = 'io.github.nimiplatform.neothesia.songs.v1';
export const NEOTHESIA_SONGS_DISPLAY_NAME = 'Neothesia · Piano Song Library & Etude Provider';
export const SONGS_LIST_OP = 'songs.list';
export const SONGS_ADD_ETUDE_OP = 'songs.add_etude';

export interface SongSummaryItem {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly bpm: number;
  readonly keySignature: string;
  readonly difficulty: string;
  readonly source: SongSource;
  readonly noteCount: number;
  readonly durationBeats: number;
}

export interface SongsListOutput {
  readonly activeSongId: string;
  readonly totalSongs: number;
  readonly songs: readonly SongSummaryItem[];
}

export interface SongsAddEtudeOutput {
  readonly added: true;
  readonly totalSongs: number;
  readonly song: SongSummaryItem;
}

const SONGS_LIST_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    source: { type: 'string', enum: ['builtin', 'midi', 'ai'] },
    query: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const SONG_SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    composer: { type: 'string' },
    bpm: { type: 'integer' },
    keySignature: { type: 'string' },
    difficulty: { type: 'string' },
    source: { type: 'string' },
    noteCount: { type: 'integer' },
    durationBeats: { type: 'number' },
  },
  required: [
    'id',
    'title',
    'composer',
    'bpm',
    'keySignature',
    'difficulty',
    'source',
    'noteCount',
    'durationBeats',
  ],
};

const SONGS_LIST_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    activeSongId: { type: 'string' },
    totalSongs: { type: 'integer' },
    songs: {
      type: 'array',
      items: SONG_SUMMARY_SCHEMA,
    },
  },
  required: ['activeSongId', 'totalSongs', 'songs'],
});

const SONGS_ADD_ETUDE_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1 },
    composer: { type: 'string' },
    bpm: { type: 'number', minimum: 40, maximum: 220 },
    keySignature: { type: 'string' },
    fingeringTips: { type: 'array', items: { type: 'string' } },
    loadImmediately: { type: 'boolean' },
    notes: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          midi: { type: 'number', minimum: 21, maximum: 108 },
          startBeat: { type: 'number', minimum: 0 },
          durationBeats: { type: 'number', exclusiveMinimum: 0 },
          hand: { type: 'string', enum: ['left', 'right'] },
          velocity: { type: 'number', minimum: 20, maximum: 127 },
          finger: { type: 'integer', minimum: 1, maximum: 5 },
        },
        required: ['midi', 'startBeat', 'durationBeats'],
      },
    },
  },
  required: ['title', 'notes'],
});

const SONGS_ADD_ETUDE_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    added: { type: 'boolean' },
    totalSongs: { type: 'integer' },
    song: SONG_SUMMARY_SCHEMA,
  },
  required: ['added', 'totalSongs', 'song'],
});

export const NEOTHESIA_SONGS_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: SONGS_LIST_OP,
      displayName: 'List piano songs and etudes in library',
      description:
        'Lists built-in pieces, imported .mid files, and AI-composed etudes in the active Neothesia library with optional source, query, and limit filters.',
      inputSchemaJson: SONGS_LIST_INPUT_SCHEMA,
      outputSchemaJson: SONGS_LIST_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: SONGS_ADD_ETUDE_OP,
      displayName: 'Add playable piano etude to Neothesia library',
      description:
        'Validates and inserts a structured two-hand piano etude (title, BPM, key signature, fingering tips, and MIDI notes) into Neothesia and optionally loads it onto the waterfall.',
      inputSchemaJson: SONGS_ADD_ETUDE_INPUT_SCHEMA,
      outputSchemaJson: SONGS_ADD_ETUDE_OUTPUT_SCHEMA,
      effect: 'write',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface NeothesiaSongsStoreAdapter {
  readonly readLibrary: () => {
    readonly songs: readonly PianoSong[];
    readonly activeSongId: string;
  };
  readonly addEtude: (song: PianoSong, loadImmediately: boolean) => number;
}

function toSongSummary(song: PianoSong): SongSummaryItem {
  return {
    id: song.id,
    title: song.title,
    composer: song.composer,
    bpm: song.bpm,
    keySignature: song.keySignature,
    difficulty: song.difficulty,
    source: song.source,
    noteCount: song.notes.length,
    durationBeats: getSongDurationBeats(song),
  };
}

export function dispatchNeothesiaSongsOperation(
  store: NeothesiaSongsStoreAdapter,
  operation: string,
  inputJson: string,
): SongsListOutput | SongsAddEtudeOutput {
  let parsedInput: Record<string, unknown> = {};
  if (inputJson && inputJson.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('NEOTHESIA_INVALID_INPUT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('NEOTHESIA_INVALID_INPUT');
    }
    parsedInput = parsed as Record<string, unknown>;
  }

  if (operation === SONGS_LIST_OP) {
    const library = store.readLibrary();
    const sourceFilter = parsedInput.source;
    if (
      sourceFilter !== undefined &&
      sourceFilter !== 'builtin' &&
      sourceFilter !== 'midi' &&
      sourceFilter !== 'ai'
    ) {
      throw new Error('NEOTHESIA_INVALID_INPUT');
    }
    const query = typeof parsedInput.query === 'string' ? parsedInput.query.trim().toLowerCase() : '';
    const limit =
      typeof parsedInput.limit === 'number' && Number.isFinite(parsedInput.limit) && parsedInput.limit > 0
        ? Math.min(200, Math.floor(parsedInput.limit))
        : 50;

    const filtered = library.songs.filter((song) => {
      if (sourceFilter && song.source !== sourceFilter) return false;
      if (query) {
        const hay = `${song.title} ${song.composer} ${song.keySignature}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      activeSongId: library.activeSongId,
      totalSongs: library.songs.length,
      songs: filtered.slice(0, limit).map(toSongSummary),
    };
  }

  if (operation === SONGS_ADD_ETUDE_OP) {
    const title = typeof parsedInput.title === 'string' ? parsedInput.title.trim() : '';
    if (!title) {
      throw new Error('NEOTHESIA_INVALID_INPUT');
    }
    const notes = sanitizeEtudeNotes(parsedInput.notes, 'ext-etude');
    if (notes.length === 0) {
      throw new Error('NEOTHESIA_INVALID_NOTES');
    }
    const composer =
      typeof parsedInput.composer === 'string' && parsedInput.composer.trim()
        ? parsedInput.composer.trim()
        : 'Nimi Integration Etude';
    const bpm =
      typeof parsedInput.bpm === 'number' && Number.isFinite(parsedInput.bpm)
        ? Math.max(40, Math.min(220, Math.round(parsedInput.bpm)))
        : 96;
    const keySignature =
      typeof parsedInput.keySignature === 'string' && parsedInput.keySignature.trim()
        ? parsedInput.keySignature.trim()
        : 'C Major';
    const fingeringTips = Array.isArray(parsedInput.fingeringTips)
      ? parsedInput.fingeringTips.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined;
    const loadImmediately = parsedInput.loadImmediately !== false;

    const newSong: PianoSong = {
      id: `etude-int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.slice(0, 96),
      composer: composer.slice(0, 64),
      bpm,
      timeSignature: [4, 4],
      keySignature: keySignature.slice(0, 32),
      difficulty: notes.length > 48 ? 'Intermediate' : 'Beginner',
      source: 'ai',
      ...(fingeringTips && fingeringTips.length > 0 ? { fingeringTips } : {}),
      notes,
      createdAt: new Date().toISOString(),
    };

    const totalSongs = store.addEtude(newSong, loadImmediately);
    return {
      added: true,
      totalSongs,
      song: toSongSummary(newSong),
    };
  }

  throw new Error('NEOTHESIA_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveNeothesiaIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime check helper for integration setup, intentionally omitting `action`
 * because `NimiRequireRuntimeAction` does not include an integration action.
 */
export async function requireNeothesiaIntegrationRuntime(
  options: {
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  return requireNimiRuntime({
    feature: 'Neothesia Song Library Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export async function serveNeothesiaSongsIntegrationScope(
  provider: NimiAppIntegrationProvider,
  store: NeothesiaSongsStoreAdapter,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: NEOTHESIA_SONGS_INTEGRATION_ID,
    displayName: NEOTHESIA_SONGS_DISPLAY_NAME,
    skill:
      'List piano songs in Neothesia and add custom playable two-hand MIDI piano etudes directly onto the falling-notes waterfall.',
    operations: [...NEOTHESIA_SONGS_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('NEOTHESIA_TARGET_MISMATCH');
          }
          const payload = dispatchNeothesiaSongsOperation(
            store,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^NEOTHESIA_[A-Z_]+$/u.test(cause.message)
              ? cause.message
              : 'NEOTHESIA_OPERATION_FAILED';
        }

        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.neothesia.songs.v1`
 * whenever a connected Runtime scope provides `scope.client.integration`.
 */
export function attachNeothesiaSongsIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly store?: NeothesiaSongsStoreAdapter;
  } = {},
): () => void {
  const store: NeothesiaSongsStoreAdapter = options.store ?? {
    readLibrary: () => {
      const state = loadPersistedState();
      return { songs: state.songs, activeSongId: state.activeSongId };
    },
    addEtude: (song, loadImmediately) => {
      const state = loadPersistedState();
      const nextSongs = [...state.songs, song];
      savePersistedState({
        ...state,
        songs: nextSongs,
        activeSongId: loadImmediately ? song.id : state.activeSongId,
      });
      return nextSongs.length;
    },
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveNeothesiaIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveNeothesiaSongsIntegrationScope(provider, store, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const applySnapshot = (snapshot: NimiAppSessionSnapshot | null | undefined): void => {
    if (!snapshot || snapshot.revoked) {
      stopCurrent();
      return;
    }
    startForScope(snapshot.view?.scope ?? null);
  };

  const onStateChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail;
    applySnapshot(detail?.snapshot);
  };

  const onReady = (event: Event): void => {
    const detail = (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail;
    applySnapshot(detail?.snapshot ?? boundShell?.snapshot);
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:state-change', onStateChange);
    shell.addEventListener('nimi:ready', onReady);
    if (shell.snapshot) {
      applySnapshot(shell.snapshot);
    } else {
      startForScope(shell.scope);
    }
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:state-change', onStateChange);
      boundShell.removeEventListener('nimi:ready', onReady);
      boundShell = null;
    }
  };
}
