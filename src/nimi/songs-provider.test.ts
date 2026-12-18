import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createBuiltinSongs } from '@/core/songs';
import type { PianoSong } from '@/core/types';
import {
  dispatchNeothesiaSongsOperation,
  NEOTHESIA_SONGS_INTEGRATION_ID,
  NEOTHESIA_SONGS_OPERATIONS,
  serveNeothesiaSongsIntegrationScope,
  SONGS_ADD_ETUDE_OP,
  SONGS_LIST_OP,
  type NeothesiaSongsStoreAdapter,
} from './songs-provider';

function createInMemoryStore(): {
  readonly store: NeothesiaSongsStoreAdapter;
  readonly songs: PianoSong[];
  getActiveId: () => string;
} {
  const songs = createBuiltinSongs();
  let activeSongId = songs[0]!.id;
  return {
    songs,
    getActiveId: () => activeSongId,
    store: {
      readLibrary: () => ({ songs, activeSongId }),
      addEtude: (song, loadImmediately) => {
        songs.push(song);
        if (loadImmediately) activeSongId = song.id;
        return songs.length;
      },
    },
  };
}

describe('io.github.nimiplatform.neothesia.songs.v1 Integration Provider', () => {
  it('declares songs.list (read) and songs.add_etude (write) with retryPolicy none and supportsCancel false', () => {
    expect(NEOTHESIA_SONGS_INTEGRATION_ID).toBe('io.github.nimiplatform.neothesia.songs.v1');
    expect(NEOTHESIA_SONGS_OPERATIONS).toHaveLength(2);
    expect(NEOTHESIA_SONGS_OPERATIONS[0]).toMatchObject({
      name: SONGS_LIST_OP,
      effect: 'read',
      retryPolicy: 'none',
      supportsCancel: false,
    });
    expect(NEOTHESIA_SONGS_OPERATIONS[1]).toMatchObject({
      name: SONGS_ADD_ETUDE_OP,
      effect: 'write',
      retryPolicy: 'none',
      supportsCancel: false,
    });
  });

  it('lists songs with filters and inserts validated etudes via songs.add_etude', () => {
    const ctx = createInMemoryStore();

    const listed = dispatchNeothesiaSongsOperation(
      ctx.store,
      SONGS_LIST_OP,
      JSON.stringify({ query: 'Bach' }),
    );
    expect('songs' in listed).toBe(true);
    if ('songs' in listed) {
      expect(listed.totalSongs).toBe(4);
      expect(listed.songs).toHaveLength(1);
      expect(listed.songs[0]!.title).toContain('Prelude in C Major');
    }

    const added = dispatchNeothesiaSongsOperation(
      ctx.store,
      SONGS_ADD_ETUDE_OP,
      JSON.stringify({
        title: 'External Arpeggio Study',
        bpm: 98,
        keySignature: 'A Minor',
        notes: [
          { midi: 45, startBeat: 0, durationBeats: 2, hand: 'left', velocity: 80 },
          { midi: 64, startBeat: 0.5, durationBeats: 1, hand: 'right', velocity: 90 },
        ],
      }),
    );
    expect('added' in added).toBe(true);
    if ('added' in added) {
      expect(added.added).toBe(true);
      expect(added.totalSongs).toBe(5);
      expect(added.song.title).toBe('External Arpeggio Study');
      expect(ctx.getActiveId()).toBe(added.song.id);
    }
  });

  it('rejects unsupported operations, bad JSON, and empty etude notes cleanly', () => {
    const ctx = createInMemoryStore();

    expect(() => dispatchNeothesiaSongsOperation(ctx.store, 'songs.delete_all', '{}')).toThrow(
      'NEOTHESIA_UNSUPPORTED_OPERATION',
    );
    expect(() => dispatchNeothesiaSongsOperation(ctx.store, SONGS_LIST_OP, '{bad')).toThrow(
      'NEOTHESIA_INVALID_INPUT',
    );
    expect(() =>
      dispatchNeothesiaSongsOperation(
        ctx.store,
        SONGS_ADD_ETUDE_OP,
        JSON.stringify({ title: 'No Notes', notes: [] }),
      ),
    ).toThrow('NEOTHESIA_INVALID_NOTES');
  });

  it('registers, polls, completes songs.list and songs.add_etude, and unregisters cleanly', async () => {
    const controller = new AbortController();
    const ctx = createInMemoryStore();
    let pollCount = 0;

    const registerProvider = vi.fn().mockResolvedValue({ targetRef: 'target-neo-1' });
    const completeProvider = vi.fn().mockImplementation(async (payload: { callId: string }) => {
      if (payload.callId === 'call-2') {
        controller.abort();
      }
    });
    const unregisterProvider = vi.fn().mockResolvedValue(undefined);
    const pollProvider = vi.fn().mockImplementation(async () => {
      pollCount += 1;
      if (pollCount === 1) {
        return {
          calls: [
            {
              callId: 'call-1',
              targetRef: 'target-neo-1',
              operation: SONGS_LIST_OP,
              inputJson: JSON.stringify({ limit: 10 }),
            },
            {
              callId: 'call-2',
              targetRef: 'target-neo-1',
              operation: SONGS_ADD_ETUDE_OP,
              inputJson: JSON.stringify({
                title: 'Partner Warmup Etude',
                bpm: 88,
                notes: [{ midi: 60, startBeat: 0, durationBeats: 1 }],
              }),
            },
          ],
        };
      }
      return { calls: [] };
    });

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider,
      unregisterProvider,
      pollProvider,
      completeProvider,
    } as unknown as NimiAppIntegrationProvider;

    await serveNeothesiaSongsIntegrationScope(mockProvider, ctx.store, controller.signal);

    expect(registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: NEOTHESIA_SONGS_INTEGRATION_ID }),
    );
    expect(completeProvider).toHaveBeenCalledTimes(2);
    const first = JSON.parse(
      (completeProvider.mock.calls[0]![0] as { resultJson: string }).resultJson,
    ) as { totalSongs: number };
    expect(first.totalSongs).toBe(4);
    const second = JSON.parse(
      (completeProvider.mock.calls[1]![0] as { resultJson: string }).resultJson,
    ) as { totalSongs: number; added: boolean };
    expect(second.added).toBe(true);
    expect(second.totalSongs).toBe(5);
    expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target-neo-1' });
  });
});
