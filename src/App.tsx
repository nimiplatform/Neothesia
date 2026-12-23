import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Hand as HandIcon,
  Keyboard,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Tag,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AiCoachDrawer } from '@/components/AiCoachDrawer';
import { PianoKeyboard } from '@/components/PianoKeyboard';
import { SongLibrarySidebar } from '@/components/SongLibrarySidebar';
import { WaterfallCanvas } from '@/components/WaterfallCanvas';
import { getStrings } from '@/core/i18n';
import { parseStandardMidiFile, serializeStandardMidiFile } from '@/core/midi';
import { planLookaheadNotes } from '@/core/scheduler';
import {
  exportLibraryJson,
  importLibraryJson,
  loadPersistedState,
  savePersistedState,
} from '@/core/storage';
import { attachWebMidiInput, PianoSynth, type WebMidiStatus } from '@/core/synth';
import {
  advancePlaybackBeat,
  beatsPerMeasure,
  beatToSecondsWithTempoMap,
  clampLoopRange,
  clampTempoPercent,
  detectChord,
  findWaitModePendingNotes,
  getBpmAtBeat,
  getSongDurationBeats,
  getSongMeasureCount,
  mapComputerKeyToMidi,
  MAX_TEMPO_PERCENT,
  midiToNoteName,
  MIN_TEMPO_PERCENT,
  noteMatchesHandMode,
} from '@/core/theory';
import type {
  AppPersistedState,
  Hand,
  LoopRange,
  NoteEvent,
  PianoSong,
  PracticeHandMode,
  PracticeSessionLog,
} from '@/core/types';
import {
  attachPassiveNimiLifecycle,
  type NimiShellElement,
  type RequireRuntimeFn,
} from '@/nimi/runtime';
import { attachNeothesiaSongsIntegrationProvider } from '@/nimi/songs-provider';

export interface AppProps {
  readonly initialState?: AppPersistedState;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly shell?: NimiShellElement | null;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatSeconds(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function App({ initialState, requireRuntimeFn, shell }: AppProps = {}) {
  const [persisted, setPersisted] = useState<AppPersistedState>(
    () => initialState ?? loadPersistedState(),
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.75);
  const [showKeyboardHints, setShowKeyboardHints] = useState(true);
  const [baseOctave, setBaseOctave] = useState(4);
  const [loop, setLoop] = useState<LoopRange>({
    enabled: false,
    startMeasure: 1,
    endMeasure: 4,
  });
  const [activeUserMidis, setActiveUserMidis] = useState<Set<number>>(() => new Set());
  const [waitingNotes, setWaitingNotes] = useState<readonly NoteEvent[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [sustainPedalActive, setSustainPedalActive] = useState(false);
  const [aiSessionResetEpoch, setAiSessionResetEpoch] = useState(0);
  const [webMidiStatus, setWebMidiStatus] = useState<WebMidiStatus>({
    supported: false,
    devices: [],
  });

  const synthRef = useRef<PianoSynth | null>(null);
  if (!synthRef.current) {
    synthRef.current = new PianoSynth();
  }

  const persistedRef = useRef(persisted);
  persistedRef.current = persisted;

  const currentBeatRef = useRef(currentBeat);
  currentBeatRef.current = currentBeat;

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const triggeredNoteIdsRef = useRef<Set<string>>(new Set());
  const satisfiedWaitIdsRef = useRef<Set<string>>(new Set());
  const sessionStartTimeRef = useRef<number>(Date.now());
  const sessionHitsRef = useRef<number>(0);

  const strings = getStrings(persisted.locale);

  const activeSong = useMemo<PianoSong>(
    () =>
      persisted.songs.find((s) => s.id === persisted.activeSongId) ?? persisted.songs[0]!,
    [persisted.songs, persisted.activeSongId],
  );

  const totalBeats = useMemo(() => getSongDurationBeats(activeSong), [activeSong]);
  const totalMeasures = useMemo(() => getSongMeasureCount(activeSong), [activeSong]);
  const measureBeats = useMemo(
    () => beatsPerMeasure(activeSong.timeSignature),
    [activeSong.timeSignature],
  );

  // Persist local library, preferences, and practice logs to localStorage
  useEffect(() => {
    savePersistedState(persisted);
  }, [persisted]);

  // Clean up Web Audio synth on unmount
  useEffect(() => {
    const synth = synthRef.current;
    return () => {
      synth?.dispose();
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    synthRef.current?.setVolume(volume);
  }, [volume]);

  // Clamp loop bounds whenever song length changes
  useEffect(() => {
    setLoop((prev) => clampLoopRange(prev, totalMeasures));
  }, [totalMeasures]);

  // Passive Nimi Shell 0.28.0 lifecycle: preserves local practice session & songs
  // on transient disconnect; clears ephemeral AI coaching state on revocation/sign-out/switch.
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      shell,
      onAccountSessionCleared: () => {
        setAiSessionResetEpoch((n) => n + 1);
      },
    });
  }, [shell]);

  // Passive io.github.nimiplatform.neothesia.songs.v1 integration provider synced to live state
  useEffect(() => {
    return attachNeothesiaSongsIntegrationProvider({
      shell,
      store: {
        readLibrary: () => ({
          songs: persistedRef.current.songs,
          activeSongId: persistedRef.current.activeSongId,
        }),
        addEtude: (song, loadImmediately) => {
          const nextCount = persistedRef.current.songs.length + 1;
          setPersisted((prev) => ({
            ...prev,
            songs: [...prev.songs, song],
            activeSongId: loadImmediately ? song.id : prev.activeSongId,
          }));
          if (loadImmediately) {
            setIsPlaying(false);
            setCurrentBeat(0);
            triggeredNoteIdsRef.current.clear();
            satisfiedWaitIdsRef.current.clear();
            setWaitingNotes([]);
          }
          return nextCount;
        },
      },
    });
  }, [shell]);

  const resetPlaybackTracking = useCallback((targetBeat: number = 0) => {
    triggeredNoteIdsRef.current.clear();
    satisfiedWaitIdsRef.current.clear();
    sessionHitsRef.current = 0;
    sessionStartTimeRef.current = Date.now();
    synthRef.current?.allNotesOff();
    setWaitingNotes([]);
    setCurrentBeat(targetBeat);
  }, []);

  const recordPracticeSession = useCallback(
    (song: PianoSong, hits: number) => {
      const targetNotes = song.notes.filter((n) => noteMatchesHandMode(n, persistedRef.current.handMode));
      const notesTotal = Math.max(1, targetNotes.length);
      const effectiveHits = persistedRef.current.waitMode
        ? Math.min(notesTotal, Math.max(hits, satisfiedWaitIdsRef.current.size))
        : notesTotal;
      const accuracyPercent = Math.max(0, Math.min(100, Math.round((effectiveHits / notesTotal) * 100)));
      const durationSec = Math.max(1, Math.round((Date.now() - sessionStartTimeRef.current) / 1000));

      const entry: PracticeSessionLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        songId: song.id,
        songTitle: song.title,
        timestamp: new Date().toISOString(),
        tempoPercent: persistedRef.current.tempoPercent,
        handMode: persistedRef.current.handMode,
        waitMode: persistedRef.current.waitMode,
        notesHit: effectiveHits,
        notesTotal,
        accuracyPercent,
        durationSec,
      };

      setPersisted((prev) => ({
        ...prev,
        practiceLogs: [entry, ...prev.practiceLogs].slice(0, 40),
      }));
    },
    [],
  );

  // User key press handler (mouse, computer keyboard, or Web MIDI)
  const handleUserNoteOn = useCallback(
    (midi: number, velocity: number = 94) => {
      synthRef.current?.noteOn(midi, velocity);
      setActiveUserMidis((prev) => {
        if (prev.has(midi)) return prev;
        const next = new Set(prev);
        next.add(midi);
        return next;
      });

      // Satisfy matching notes in Wait-for-Note mode
      if (persistedRef.current.waitMode) {
        const beat = currentBeatRef.current;
        const pending = findWaitModePendingNotes(
          activeSong.notes,
          beat,
          persistedRef.current.handMode,
          satisfiedWaitIdsRef.current,
          0.14,
        );
        let matched = false;
        for (const n of pending) {
          if (n.midi === midi) {
            satisfiedWaitIdsRef.current.add(n.id);
            triggeredNoteIdsRef.current.add(n.id);
            sessionHitsRef.current += 1;
            matched = true;
          }
        }
        if (matched) {
          const remaining = findWaitModePendingNotes(
            activeSong.notes,
            beat,
            persistedRef.current.handMode,
            satisfiedWaitIdsRef.current,
            0.14,
          );
          setWaitingNotes(remaining);
        }
      }
    },
    [activeSong.notes],
  );

  const handleUserNoteOff = useCallback((midi: number) => {
    synthRef.current?.noteOff(midi, 0.22);
    setActiveUserMidis((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  }, []);

  // Optional browser Web MIDI API hardware input listener (notes + CC 64 sustain pedal)
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    void attachWebMidiInput({
      onNoteOn: handleUserNoteOn,
      onNoteOff: handleUserNoteOff,
      onSustainChange: (down) => {
        setSustainPedalActive(down);
        synthRef.current?.setSustainPedal(down);
      },
      onStatusChange: setWebMidiStatus,
    }).then((dispose) => {
      cleanup = dispose;
    });
    return () => {
      cleanup?.();
    };
  }, [handleUserNoteOn, handleUserNoteOff]);

  // Computer keyboard piano input (A W S E D F T G Y H U J K + Z/X octave + Space Play/Pause)
  useEffect(() => {
    const heldKeys = new Set<string>();

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.code === 'Space') {
        event.preventDefault();
        setIsPlaying((p) => {
          if (!p && currentBeatRef.current >= totalBeats - 0.05) {
            resetPlaybackTracking(0);
          }
          return !p;
        });
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === 'z') {
        const minOct = persistedRef.current.keyboardRange === '88' ? 1 : 2;
        setBaseOctave((o) => Math.max(minOct, o - 1));
        return;
      }
      if (lower === 'x') {
        const maxOct = persistedRef.current.keyboardRange === '88' ? 7 : 6;
        setBaseOctave((o) => Math.min(maxOct, o + 1));
        return;
      }

      if (event.repeat || heldKeys.has(lower)) return;
      const midi = mapComputerKeyToMidi(lower, baseOctave, persistedRef.current.keyboardRange);
      if (midi !== null) {
        heldKeys.add(lower);
        handleUserNoteOn(midi, 96);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const lower = event.key.toLowerCase();
      if (!heldKeys.has(lower)) return;
      heldKeys.delete(lower);
      const midi = mapComputerKeyToMidi(lower, baseOctave, persistedRef.current.keyboardRange);
      if (midi !== null) {
        handleUserNoteOff(midi);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [baseOctave, handleUserNoteOn, handleUserNoteOff, resetPlaybackTracking, totalBeats]);

  // AudioContext hardware-clock lookahead scheduler + monotonic visual sync loop
  // Honoring full SMF tempoMap, CC 64 sustain durations, A-B loop, and Wait-for-Note mode.
  useEffect(() => {
    if (!isPlaying) return;

    const LOOKAHEAD_SEC = 0.14;
    let rafId = 0;
    let lastAudioClock: number | null = synthRef.current?.getCurrentTime() ?? null;
    let lastPerfMs = performance.now();

    const scheduleUpcomingOnAudioClock = (beatNow: number) => {
      const audioTime = synthRef.current?.getCurrentTime();
      const clockSec = audioTime ?? performance.now() / 1000;
      const planned = planLookaheadNotes({
        song: activeSong,
        currentBeat: beatNow,
        audioNowSec: clockSec,
        lookaheadSec: LOOKAHEAD_SEC,
        tempoPercent: persistedRef.current.tempoPercent,
        handMode: persistedRef.current.handMode,
        waitMode: persistedRef.current.waitMode,
        totalBeats,
        loop,
        scheduledNoteIds: triggeredNoteIdsRef.current,
      });
      for (const req of planned) {
        synthRef.current?.scheduleNote(req);
      }
    };

    const advanceClockAndSync = () => {
      const audioNow = synthRef.current?.getCurrentTime() ?? null;
      const perfNow = performance.now();
      let deltaSec: number;
      if (audioNow !== null && lastAudioClock !== null && audioNow >= lastAudioClock) {
        deltaSec = Math.min(0.25, audioNow - lastAudioClock);
      } else {
        deltaSec = Math.min(0.25, Math.max(0, (perfNow - lastPerfMs) / 1000));
      }
      lastAudioClock = audioNow;
      lastPerfMs = perfNow;

      const prevBeat = currentBeatRef.current;

      // Wait-for-Note gate: pause playhead when pending notes at hit line await user input
      if (persistedRef.current.waitMode) {
        const pending = findWaitModePendingNotes(
          activeSong.notes,
          prevBeat,
          persistedRef.current.handMode,
          satisfiedWaitIdsRef.current,
          0.08,
        );
        if (pending.length > 0) {
          setWaitingNotes(pending);
          return false;
        }
        setWaitingNotes((curr) => (curr.length > 0 ? [] : curr));
      }

      const step = advancePlaybackBeat({
        currentBeat: prevBeat,
        deltaSec,
        bpm: activeSong.bpm,
        tempoMap: activeSong.tempoMap,
        tempoPercent: persistedRef.current.tempoPercent,
        totalBeats,
        loop,
        timeSignature: activeSong.timeSignature,
      });

      if (step.wrapped) {
        triggeredNoteIdsRef.current.clear();
        satisfiedWaitIdsRef.current.clear();
        synthRef.current?.stopScheduledVoices();
      }

      currentBeatRef.current = step.beat;
      setCurrentBeat(step.beat);
      scheduleUpcomingOnAudioClock(step.beat);

      if (step.reachedEnd) {
        setIsPlaying(false);
        recordPracticeSession(activeSong, sessionHitsRef.current);
        return true;
      }

      return false;
    };

    // Prime initial lookahead window immediately at playback start
    scheduleUpcomingOnAudioClock(currentBeatRef.current);

    // 25ms hardware lookahead timer prevents frame drops / background throttling jitter
    const schedulerInterval = window.setInterval(() => {
      if (!isPlayingRef.current) return;
      const ended = advanceClockAndSync();
      if (ended) {
        window.clearInterval(schedulerInterval);
      }
    }, 25);

    const tick = () => {
      if (!isPlayingRef.current) return;
      const ended = advanceClockAndSync();
      if (ended) return;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      window.clearInterval(schedulerInterval);
      cancelAnimationFrame(rafId);
    };
  }, [activeSong, isPlaying, loop, recordPracticeSession, totalBeats]);

  // Compute currently sounding playback keys for keyboard illumination + chord detector
  const activePlaybackHands = useMemo(() => {
    const map = new Map<number, Hand>();
    for (const note of activeSong.notes) {
      if (!noteMatchesHandMode(note, persisted.handMode)) continue;
      if (
        note.startBeat <= currentBeat + 0.04 &&
        note.startBeat + note.durationBeats >= currentBeat - 0.02
      ) {
        map.set(note.midi, note.hand);
      }
    }
    return map;
  }, [activeSong.notes, currentBeat, persisted.handMode]);

  const waitingMidis = useMemo(() => new Set(waitingNotes.map((n) => n.midi)), [waitingNotes]);

  const detectedChord = useMemo(() => {
    const combined: number[] = [];
    if (activeUserMidis.size > 0) {
      activeUserMidis.forEach((m) => combined.push(m));
    } else if (isPlaying || currentBeat > 0) {
      activePlaybackHands.forEach((_hand, midi) => combined.push(midi));
    }
    return detectChord(combined);
  }, [activePlaybackHands, activeUserMidis, currentBeat, isPlaying]);

  const handleSelectSong = (songId: string) => {
    setIsPlaying(false);
    setImportError(null);
    setPersisted((prev) => ({ ...prev, activeSongId: songId }));
    resetPlaybackTracking(0);
  };

  const handleApplyAiEtude = (etudeSong: PianoSong) => {
    setIsPlaying(false);
    setImportError(null);
    setPersisted((prev) => ({
      ...prev,
      songs: [...prev.songs, etudeSong],
      activeSongId: etudeSong.id,
    }));
    resetPlaybackTracking(0);
  };

  const handleImportFile = async (file: File) => {
    setImportError(null);
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const text = await file.text();
        const imported = importLibraryJson(text);
        setPersisted((prev) => {
          const existingIds = new Set(prev.songs.map((s) => s.id));
          const freshSongs = imported.songs.filter((s) => !existingIds.has(s.id));
          const merged = [...prev.songs, ...freshSongs];
          return {
            ...prev,
            songs: merged,
            activeSongId: freshSongs[0]?.id ?? prev.activeSongId,
            practiceLogs: [...imported.practiceLogs, ...prev.practiceLogs].slice(0, 40),
          };
        });
        resetPlaybackTracking(0);
        return;
      }

      const buf = await file.arrayBuffer();
      const parsedSong = parseStandardMidiFile(new Uint8Array(buf), file.name);
      setIsPlaying(false);
      setPersisted((prev) => ({
        ...prev,
        songs: [...prev.songs, parsedSong],
        activeSongId: parsedSong.id,
      }));
      resetPlaybackTracking(0);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? `Import failed: ${err.message}`
          : 'Could not parse file. Drop a valid SMF Format 0/1 .mid or Neothesia JSON file.',
      );
    }
  };

  const handleExportMidi = (song: PianoSong) => {
    const bytes = serializeStandardMidiFile(song);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'audio/midi' });
    const slug = song.title.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '');
    triggerBlobDownload(blob, `${slug || 'neothesia-song'}.mid`);
  };

  const handleExportLibraryJson = () => {
    const json = exportLibraryJson(persisted.songs, persisted.practiceLogs);
    const blob = new Blob([json], { type: 'application/json' });
    triggerBlobDownload(blob, 'neothesia-library.json');
  };

  const handleDeleteSong = (songId: string) => {
    setPersisted((prev) => {
      const remaining = prev.songs.filter((s) => s.id !== songId || s.source === 'builtin');
      const nextActive =
        prev.activeSongId === songId ? remaining[0]!.id : prev.activeSongId;
      return {
        ...prev,
        songs: remaining,
        activeSongId: nextActive,
      };
    });
    if (activeSong.id === songId) {
      setIsPlaying(false);
      resetPlaybackTracking(0);
    }
  };

  const handleTogglePlay = () => {
    if (!isPlaying && currentBeat >= totalBeats - 0.05) {
      resetPlaybackTracking(0);
    }
    if (!isPlaying) {
      sessionStartTimeRef.current = Date.now();
    } else {
      synthRef.current?.allNotesOff();
    }
    setIsPlaying((p) => !p);
  };

  const handleScrubBeat = (beat: number) => {
    const clamped = Math.max(0, Math.min(totalBeats, beat));
    triggeredNoteIdsRef.current.clear();
    satisfiedWaitIdsRef.current.clear();
    setWaitingNotes([]);
    currentBeatRef.current = clamped;
    setCurrentBeat(clamped);
  };

  const currentMeasure = Math.min(totalMeasures, Math.floor(currentBeat / measureBeats) + 1);
  const elapsedSec = beatToSecondsWithTempoMap(
    currentBeat,
    activeSong.bpm,
    activeSong.tempoMap,
    persisted.tempoPercent,
  );
  const totalSec = beatToSecondsWithTempoMap(
    totalBeats,
    activeSong.bpm,
    activeSong.tempoMap,
    persisted.tempoPercent,
  );
  const currentBpm = getBpmAtBeat(currentBeat, activeSong.bpm, activeSong.tempoMap);
  const effectiveBpm = Math.round(currentBpm * (persisted.tempoPercent / 100));

  const playbackSustainDown = useMemo(() => {
    if (!activeSong.sustainEvents || activeSong.sustainEvents.length === 0) return false;
    let down = false;
    for (const ev of activeSong.sustainEvents) {
      if (ev.beat <= currentBeat + 0.02) {
        down = ev.down;
      } else {
        break;
      }
    }
    return down;
  }, [activeSong.sustainEvents, currentBeat]);

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Top Transport & Practice Header (Zero permanent Nimi bars/badges/model-pills) */}
      <header
        className="shrink-0 border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--neo-chrome)',
          borderColor: 'var(--neo-border)',
        }}
      >
        {/* Brand + Active Song + Library Count */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="Toggle song library sidebar"
            onClick={() => setSidebarOpen((o) => !o)}
            className="p-1.5 rounded-lg border cursor-pointer transition-colors hover:border-sky-400"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <img
              src="./icon.svg"
              alt="Neothesia"
              className="w-6 h-6 rounded-md shrink-0 border border-[#232a40]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight">Neothesia</span>
                <span
                  data-testid="neo-song-count"
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-bold neo-mono bg-sky-500/15 text-sky-400 border border-sky-500/30"
                  title={`${persisted.songs.length} ${strings.songsCountLabel}`}
                >
                  {persisted.songs.length}
                </span>
              </div>
              <div className="text-[11px] text-[var(--neo-text-muted)] truncate max-w-[230px]">
                {activeSong.title} · {activeSong.keySignature}
              </div>
            </div>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={strings.restart}
            onClick={() => {
              setIsPlaying(false);
              resetPlaybackTracking(0);
            }}
            className="p-1.5 rounded-lg border cursor-pointer hover:border-sky-400"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-950 bg-sky-400 hover:bg-sky-300 cursor-pointer transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? strings.pause : strings.play}</span>
          </button>

          <div
            className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg border text-[11px] neo-mono"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border)',
            }}
          >
            <span className="font-semibold text-sky-400">
              {strings.measure} {currentMeasure}/{totalMeasures}
            </span>
            <span className="text-[var(--neo-text-subtle)]">
              {formatSeconds(elapsedSec)} / {formatSeconds(totalSec)}
            </span>
          </div>
        </div>

        {/* Practice Controls + On-Demand AI Coach Toggle */}
        <div className="flex items-center flex-wrap gap-1.5">
          {/* Tempo Scale (40% - 125%) */}
          <label
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] neo-mono"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border)',
            }}
          >
            <span className="text-[var(--neo-text-muted)]">{strings.tempo}</span>
            <input
              type="range"
              aria-label="Tempo scale percentage"
              min={MIN_TEMPO_PERCENT}
              max={MAX_TEMPO_PERCENT}
              step={5}
              value={persisted.tempoPercent}
              onChange={(e) =>
                setPersisted((prev) => ({
                  ...prev,
                  tempoPercent: clampTempoPercent(Number(e.target.value)),
                }))
              }
              className="w-16 accent-sky-400 cursor-pointer"
            />
            <span className="font-semibold text-sky-400 w-[70px] text-right">
              {persisted.tempoPercent}% ({effectiveBpm})
            </span>
          </label>

          {/* Hand Isolation */}
          <div
            className="inline-flex rounded-lg border p-0.5 text-[11px]"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border)',
            }}
            role="group"
            aria-label="Hand isolation mode"
          >
            {(['both', 'right', 'left'] as readonly PracticeHandMode[]).map((mode) => {
              const selected = persisted.handMode === mode;
              const label =
                mode === 'both'
                  ? strings.bothHands
                  : mode === 'right'
                    ? strings.rightHand
                    : strings.leftHand;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPersisted((prev) => ({ ...prev, handMode: mode }))}
                  className={`px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors ${
                    selected
                      ? mode === 'left'
                        ? 'bg-pink-500 text-white'
                        : 'bg-sky-500 text-slate-950'
                      : 'text-[var(--neo-text-muted)] hover:text-[var(--neo-text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Wait-for-Note Toggle */}
          <button
            type="button"
            onClick={() => {
              satisfiedWaitIdsRef.current.clear();
              setWaitingNotes([]);
              setPersisted((prev) => ({ ...prev, waitMode: !prev.waitMode }));
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
              persisted.waitMode
                ? 'bg-amber-400/20 border-amber-400 text-amber-400'
                : 'border-[var(--neo-border-strong)] text-[var(--neo-text-muted)]'
            }`}
            style={persisted.waitMode ? undefined : { backgroundColor: 'var(--neo-surface)' }}
          >
            <HandIcon className="w-3.5 h-3.5" />
            <span>{strings.waitMode}</span>
          </button>

          {/* A-B Measure Loop Controls */}
          <div
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px]"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: loop.enabled ? '#38bdf8' : 'var(--neo-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setLoop((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                loop.enabled ? 'text-sky-400' : 'text-[var(--neo-text-muted)]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>{strings.loopAB}</span>
            </button>
            {loop.enabled && (
              <span className="inline-flex items-center gap-1 neo-mono ml-1">
                <input
                  type="number"
                  aria-label="Loop start measure"
                  min={1}
                  max={totalMeasures}
                  value={loop.startMeasure}
                  onChange={(e) =>
                    setLoop((prev) =>
                      clampLoopRange({ ...prev, startMeasure: Number(e.target.value) }, totalMeasures),
                    )
                  }
                  className="neo-input w-10 px-1 py-0 text-center text-[11px]"
                />
                <span>–</span>
                <input
                  type="number"
                  aria-label="Loop end measure"
                  min={1}
                  max={totalMeasures}
                  value={loop.endMeasure}
                  onChange={(e) =>
                    setLoop((prev) =>
                      clampLoopRange({ ...prev, endMeasure: Number(e.target.value) }, totalMeasures),
                    )
                  }
                  className="neo-input w-10 px-1 py-0 text-center text-[11px]"
                />
              </span>
            )}
          </div>

          {/* Audio Mute & Quick MIDI Export */}
          <button
            type="button"
            aria-label={muted ? 'Unmute piano audio' : 'Mute piano audio'}
            onClick={() => setMuted((m) => !m)}
            className="p-1.5 rounded-lg border cursor-pointer hover:border-sky-400"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
          </button>

          <button
            type="button"
            title={strings.exportMidi}
            onClick={() => handleExportMidi(activeSong)}
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer hover:border-sky-400"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>.mid</span>
          </button>

          {/* Language Toggle */}
          <button
            type="button"
            onClick={() =>
              setPersisted((prev) => ({ ...prev, locale: prev.locale === 'en' ? 'zh' : 'en' }))
            }
            className="px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer hover:border-sky-400"
            style={{
              backgroundColor: 'var(--neo-surface)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            {persisted.locale === 'en' ? '中文' : 'EN'}
          </button>

          {/* On-Demand AI Piano Coach Trigger */}
          <button
            type="button"
            data-testid="neo-open-ai-btn"
            onClick={() => setAiDrawerOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
            style={{
              background: 'linear-gradient(135deg, #0ea5e9 0%, #d946ef 100%)',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{strings.aiCoachBtn}</span>
          </button>
        </div>
      </header>

      {/* Main Studio Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {sidebarOpen && (
          <SongLibrarySidebar
            songs={persisted.songs}
            activeSong={activeSong}
            practiceLogs={persisted.practiceLogs}
            strings={strings}
            importError={importError}
            onSelectSong={handleSelectSong}
            onImportMidiFile={(f) => void handleImportFile(f)}
            onExportMidi={handleExportMidi}
            onExportLibraryJson={handleExportLibraryJson}
            onDeleteSong={handleDeleteSong}
          />
        )}

        {/* Center Concert Stage: Info Strip + Timeline Scrubber + Falling-Notes Waterfall + 61-Key Piano */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#0d0f17] text-slate-100 overflow-hidden">
          {/* Concert Stage HUD Strip */}
          <div className="shrink-0 px-3 py-2 bg-[#111524] border-b border-[#232a40] flex flex-wrap items-center justify-between gap-2 text-xs">
            {/* Live Deterministic Chord Detector Readout */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0d0f17] border border-[#2a3350]">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  {strings.chordReadout}
                </span>
                <span className="font-bold text-sm text-sky-300 neo-mono min-w-[54px]">
                  {detectedChord ? detectedChord.name : '—'}
                </span>
                {detectedChord && (
                  <span className="hidden sm:inline text-[10px] text-slate-400 neo-mono">
                    {detectedChord.notes.slice(0, 5).join(' ')}
                  </span>
                )}
              </div>

              {waitingNotes.length > 0 && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[11px] font-semibold neo-mono">
                  <span>{strings.waitingForNotes}:</span>
                  <span>{waitingNotes.map((n) => midiToNoteName(n.midi)).join(' + ')}</span>
                </div>
              )}

              {(sustainPedalActive || playbackSustainDown) && (
                <div
                  data-testid="neo-sustain-indicator"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[10px] font-bold neo-mono"
                >
                  <span>Ped · CC64</span>
                </div>
              )}

              {webMidiStatus.devices.length > 0 && (
                <div className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] neo-mono">
                  <span>{strings.webMidiConnected}:</span>
                  <span className="truncate max-w-[140px]">{webMidiStatus.devices[0]}</span>
                </div>
              )}
            </div>

            {/* Hand Legend & Stage Toggles */}
            <div className="flex items-center gap-3 text-[11px]">
              <div className="hidden md:flex items-center gap-2.5 text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
                  {strings.rightHand}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-pink-500 inline-block" />
                  {strings.leftHand}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
                  Live
                </span>
              </div>

              <button
                type="button"
                data-testid="neo-keyboard-range-toggle"
                onClick={() =>
                  setPersisted((prev) => ({
                    ...prev,
                    keyboardRange: prev.keyboardRange === '88' ? '61' : '88',
                  }))
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-sky-400/60 text-sky-300 bg-sky-500/10 cursor-pointer neo-mono"
                title="Switch between full 88-key (A0–C8) and compact 61-key (C2–C7) layout"
              >
                <span>{persisted.keyboardRange}K</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setPersisted((prev) => ({ ...prev, showNoteLabels: !prev.showNoteLabels }))
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                  persisted.showNoteLabels
                    ? 'border-sky-400/60 text-sky-300 bg-sky-500/10'
                    : 'border-slate-700 text-slate-400'
                }`}
              >
                <Tag className="w-3 h-3" />
                <span>Labels</span>
              </button>

              <button
                type="button"
                onClick={() => setShowKeyboardHints((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                  showKeyboardHints
                    ? 'border-fuchsia-400/60 text-fuchsia-300 bg-fuchsia-500/10'
                    : 'border-slate-700 text-slate-400'
                }`}
                title={strings.keyboardHint}
              >
                <Keyboard className="w-3 h-3" />
                <span className="neo-mono">C{baseOctave}</span>
              </button>

              <input
                type="range"
                aria-label="Master synth volume"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => setVolume(Number(e.target.value) / 100)}
                className="hidden xl:block w-14 accent-fuchsia-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Interactive Timeline Scrubber */}
          <div className="shrink-0 px-3 py-1 bg-[#0f1320] border-b border-[#1c2338] flex items-center gap-2">
            <input
              type="range"
              aria-label="Song playback timeline"
              min={0}
              max={totalBeats}
              step={0.125}
              value={Math.min(totalBeats, currentBeat)}
              onChange={(e) => handleScrubBeat(Number(e.target.value))}
              className="flex-1 h-1.5 accent-sky-400 cursor-pointer"
            />
            <span className="text-[10px] neo-mono text-slate-400 shrink-0">
              {currentBeat.toFixed(1)} / {totalBeats.toFixed(0)} {strings.beatsUnit}
            </span>
          </div>

          {/* 60fps Falling-Notes Piano Roll Waterfall */}
          <WaterfallCanvas
            song={activeSong}
            keyboardRange={persisted.keyboardRange}
            currentBeat={currentBeat}
            totalBeats={totalBeats}
            handMode={persisted.handMode}
            loop={loop}
            showNoteLabels={persisted.showNoteLabels}
            showGuidelines={persisted.showGuidelines}
            waitingNotes={waitingNotes}
            activeUserMidis={activeUserMidis}
            onScrubBeat={handleScrubBeat}
          />

          {/* Interactive Playable 88-Key / 61-Key Piano */}
          <PianoKeyboard
            keyboardRange={persisted.keyboardRange}
            activePlaybackHands={activePlaybackHands}
            activeUserMidis={activeUserMidis}
            waitingMidis={waitingMidis}
            baseOctave={baseOctave}
            showKeyboardHints={showKeyboardHints}
            onKeyDown={(midi) => handleUserNoteOn(midi, 96)}
            onKeyUp={handleUserNoteOff}
          />
        </main>
      </div>

      {/* On-Demand AI Piano Etude & Fingering Coach Drawer */}
      <AiCoachDrawer
        open={aiDrawerOpen}
        activeSong={activeSong}
        locale={persisted.locale}
        strings={strings}
        sessionResetEpoch={aiSessionResetEpoch}
        requireRuntimeFn={requireRuntimeFn}
        onClose={() => setAiDrawerOpen(false)}
        onApplyEtude={handleApplyAiEtude}
      />
    </div>
  );
}
