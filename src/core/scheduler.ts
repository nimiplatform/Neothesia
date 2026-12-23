import {
  beatToSecondsWithTempoMap,
  noteDurationToSecondsWithTempoMap,
  noteMatchesHandMode,
  resolveLoopBoundsBeats,
  secondsToBeatWithTempoMap,
} from './theory';
import type { ScheduledNoteRequest } from './synth';
import type { LoopRange, PianoSong, PracticeHandMode } from './types';

export interface LookaheadScheduleParams {
  readonly song: PianoSong;
  readonly currentBeat: number;
  readonly audioNowSec: number;
  readonly lookaheadSec: number;
  readonly tempoPercent: number;
  readonly handMode: PracticeHandMode;
  readonly waitMode: boolean;
  readonly totalBeats: number;
  readonly loop: LoopRange;
  readonly scheduledNoteIds: Set<string>;
}

/**
 * Pure AudioContext hardware-clock lookahead planner.
 * Computes exact `startTimeSec` and acoustic `durationSec` (honoring multi-tempo
 * maps AND CC 64 damper-pedal sustain durations) for every note entering the
 * `[currentBeat, currentBeat + lookahead]` horizon, independent of display frame rate.
 */
export function planLookaheadNotes(
  params: LookaheadScheduleParams,
): readonly ScheduledNoteRequest[] {
  const {
    song,
    currentBeat,
    audioNowSec,
    lookaheadSec,
    tempoPercent,
    handMode,
    waitMode,
    totalBeats,
    loop,
    scheduledNoteIds,
  } = params;

  const currentSongSec = beatToSecondsWithTempoMap(
    currentBeat,
    song.bpm,
    song.tempoMap,
    tempoPercent,
  );
  const horizonSongSec = currentSongSec + Math.max(0.02, lookaheadSec);
  const loopBounds = resolveLoopBoundsBeats(loop, song.timeSignature, totalBeats);
  const horizonBeatCap = loopBounds ? loopBounds.endBeat : totalBeats;
  const horizonBeat = Math.min(
    horizonBeatCap,
    secondsToBeatWithTempoMap(horizonSongSec, song.bpm, song.tempoMap, tempoPercent),
  );

  const requests: ScheduledNoteRequest[] = [];
  const lookbackBeat = Math.max(0, currentBeat - 0.03);

  for (const note of song.notes) {
    if (note.startBeat > horizonBeat) break;
    if (note.startBeat < lookbackBeat) continue;
    if (scheduledNoteIds.has(note.id)) continue;

    const isPracticeHand = noteMatchesHandMode(note, handMode);
    // In Wait-for-Note mode, auto-play only the accompaniment hand while the
    // practice hand awaits real user key input.
    const shouldAutoSound = waitMode ? !isPracticeHand : isPracticeHand;
    scheduledNoteIds.add(note.id);
    if (!shouldAutoSound) continue;

    const noteSongSec = beatToSecondsWithTempoMap(
      note.startBeat,
      song.bpm,
      song.tempoMap,
      tempoPercent,
    );
    const offsetSec = Math.max(0, noteSongSec - currentSongSec);
    const acousticBeats = Math.max(note.durationBeats, note.sustainDurationBeats ?? 0);
    const durationSec = noteDurationToSecondsWithTempoMap(
      note.startBeat,
      acousticBeats,
      song.bpm,
      song.tempoMap,
      tempoPercent,
    );

    requests.push({
      midi: note.midi,
      velocity: note.velocity,
      startTimeSec: audioNowSec + offsetSec,
      durationSec,
    });
  }

  return requests;
}
