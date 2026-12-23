import { midiToFrequency } from './theory';

interface ActiveVoice {
  readonly stop: (releaseSec?: number) => void;
}

export interface ScheduledNoteRequest {
  readonly midi: number;
  readonly velocity: number;
  /** Target Web Audio hardware clock timestamp (`AudioContext.currentTime` seconds) */
  readonly startTimeSec: number;
  /** Acoustic hold duration in seconds (includes CC 64 sustain extension when active) */
  readonly durationSec: number;
}

type AudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Polyphonic warm piano synthesizer built on native Web Audio API.
 * Supports both hardware-clock lookahead note scheduling (`scheduleNote`) and
 * live interactive playing with CC 64 damper/sustain pedal hold (`setSustainPedal`).
 * Gracefully degrades to a silent no-op in headless/jsdom environments where
 * `AudioContext` is unavailable.
 */
export class PianoSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeVoices = new Map<number, ActiveVoice>();
  private sustainedLiveVoices = new Map<number, ActiveVoice>();
  private scheduledVoices = new Set<ActiveVoice>();
  private sustainPedalDown = false;
  private volume = 0.72;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    }

    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;

    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.setValueAtTime(this.muted ? 0 : this.volume * 0.42, ctx.currentTime);
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      return ctx;
    } catch {
      return null;
    }
  }

  public isAudioAvailable(): boolean {
    return resolveAudioContextCtor() !== null;
  }

  /**
   * Returns the live `AudioContext.currentTime` hardware clock when audio is running,
   * or `null` when unavailable/suspended before user gesture.
   */
  public getCurrentTime(): number | null {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return null;
    return ctx.currentTime;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * 0.42,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * 0.42,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public isSustainPedalDown(): boolean {
    return this.sustainPedalDown;
  }

  public setSustainPedal(down: boolean): void {
    this.sustainPedalDown = down;
    if (!down) {
      const held = [...this.sustainedLiveVoices.values()];
      this.sustainedLiveVoices.clear();
      for (const voice of held) {
        voice.stop(0.22);
      }
    }
  }

  private buildVoiceAt(
    ctx: AudioContext,
    masterGain: GainNode,
    midi: number,
    velocity: number,
    startTime: number,
    scheduledDurationSec?: number,
    onCleanup?: (voice: ActiveVoice) => void,
  ): ActiveVoice {
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.12, Math.min(1, velocity / 127));
    const peakGain = 0.34 * velNorm;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    // Natural piano exponential decay calibrated across 88 keys (A0..C8)
    const decaySec = Math.max(0.75, Math.min(3.4, 2.8 - (midi - 21) * 0.022));
    const sustainFloor = Math.max(0.0008, peakGain * 0.14);
    voiceGain.gain.exponentialRampToValueAtTime(sustainFloor, startTime + decaySec);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightness = Math.min(9200, freq * (2.6 + velNorm * 4.5));
    filter.frequency.setValueAtTime(brightness, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(380, freq * 1.8), startTime + decaySec);
    filter.Q.setValueAtTime(0.7, startTime);

    const oscFundamental = ctx.createOscillator();
    oscFundamental.type = 'triangle';
    oscFundamental.frequency.setValueAtTime(freq, startTime);

    const oscWarmth = ctx.createOscillator();
    oscWarmth.type = 'sine';
    oscWarmth.frequency.setValueAtTime(freq * 2, startTime);
    oscWarmth.detune.setValueAtTime(2.5, startTime);

    const warmthGain = ctx.createGain();
    warmthGain.gain.setValueAtTime(0.24 * velNorm, startTime);
    warmthGain.gain.exponentialRampToValueAtTime(0.001, startTime + decaySec * 0.65);

    const oscHammer = ctx.createOscillator();
    oscHammer.type = 'sine';
    oscHammer.frequency.setValueAtTime(freq * 3, startTime);
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.09 * velNorm, startTime);
    hammerGain.gain.exponentialRampToValueAtTime(0.0005, startTime + 0.12);

    oscFundamental.connect(filter);
    oscWarmth.connect(warmthGain);
    warmthGain.connect(filter);
    oscHammer.connect(hammerGain);
    hammerGain.connect(filter);

    filter.connect(voiceGain);
    voiceGain.connect(masterGain);

    oscFundamental.start(startTime);
    oscWarmth.start(startTime);
    oscHammer.start(startTime);

    let stopped = false;
    const stop = (releaseSec: number = 0.18) => {
      if (stopped) return;
      stopped = true;
      const t = Math.max(ctx.currentTime, startTime);
      try {
        voiceGain.gain.cancelScheduledValues(t);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value || peakGain * 0.5), t);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + releaseSec);
        oscFundamental.stop(t + releaseSec + 0.02);
        oscWarmth.stop(t + releaseSec + 0.02);
        oscHammer.stop(t + releaseSec + 0.02);
      } catch {
        // Ignore nodes already stopped
      }
      onCleanup?.(voice);
    };

    const voice: ActiveVoice = { stop };

    if (scheduledDurationSec !== undefined && scheduledDurationSec > 0) {
      const releaseStart = startTime + Math.max(0.03, scheduledDurationSec);
      const releaseTail = 0.2;
      const stopAt = releaseStart + releaseTail + 0.02;
      try {
        voiceGain.gain.setValueAtTime(
          Math.max(0.0008, peakGain * Math.exp(-scheduledDurationSec / Math.max(0.4, decaySec))),
          releaseStart,
        );
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + releaseTail);
        oscFundamental.stop(stopAt);
        oscWarmth.stop(stopAt);
        oscHammer.stop(stopAt);
        oscFundamental.onended = () => {
          stopped = true;
          onCleanup?.(voice);
        };
      } catch {
        // Ignore node stop errors in mocked contexts
      }
    }

    return voice;
  }

  /**
   * Schedules a playback note precisely on the Web Audio `AudioContext` clock
   * with zero `setTimeout` drift.
   */
  public scheduleNote(req: ScheduledNoteRequest): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;

    const startTime = Math.max(ctx.currentTime, req.startTimeSec);
    const voice = this.buildVoiceAt(
      ctx,
      this.masterGain,
      req.midi,
      req.velocity,
      startTime,
      req.durationSec,
      (v) => {
        this.scheduledVoices.delete(v);
      },
    );
    this.scheduledVoices.add(voice);
  }

  public stopScheduledVoices(): void {
    const voices = [...this.scheduledVoices];
    this.scheduledVoices.clear();
    for (const voice of voices) {
      voice.stop(0.05);
    }
  }

  public noteOn(midi: number, velocity: number = 88, autoDurationSec?: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;

    // Retrigger cleanly if same key is already sounding or held by damper pedal
    const prevHeld = this.sustainedLiveVoices.get(midi);
    if (prevHeld) {
      this.sustainedLiveVoices.delete(midi);
      prevHeld.stop(0.04);
    }
    this.forceReleaseActiveVoice(midi, 0.04);

    const now = ctx.currentTime;
    const voice = this.buildVoiceAt(
      ctx,
      this.masterGain,
      midi,
      velocity,
      now,
      autoDurationSec,
      (v) => {
        if (this.activeVoices.get(midi) === v) {
          this.activeVoices.delete(midi);
        }
        if (this.sustainedLiveVoices.get(midi) === v) {
          this.sustainedLiveVoices.delete(midi);
        }
      },
    );
    this.activeVoices.set(midi, voice);
  }

  private forceReleaseActiveVoice(midi: number, releaseSec: number): void {
    const voice = this.activeVoices.get(midi);
    if (voice) {
      this.activeVoices.delete(midi);
      voice.stop(releaseSec);
    }
  }

  public noteOff(midi: number, releaseSec: number = 0.2): void {
    const voice = this.activeVoices.get(midi);
    if (!voice) return;
    this.activeVoices.delete(midi);
    if (this.sustainPedalDown) {
      this.sustainedLiveVoices.set(midi, voice);
    } else {
      voice.stop(releaseSec);
    }
  }

  public allNotesOff(): void {
    this.stopScheduledVoices();
    const voices = [
      ...this.activeVoices.values(),
      ...this.sustainedLiveVoices.values(),
    ];
    this.activeVoices.clear();
    this.sustainedLiveVoices.clear();
    for (const voice of voices) {
      voice.stop(0.06);
    }
  }

  public dispose(): void {
    this.allNotesOff();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterGain = null;
    }
  }
}

export interface WebMidiStatus {
  readonly supported: boolean;
  readonly devices: readonly string[];
}

interface MidiInputLike {
  readonly name?: string;
  onmidimessage: ((event: { readonly data: Uint8Array }) => void) | null;
}

interface MidiAccessLike {
  readonly inputs: Iterable<MidiInputLike> & { values?: () => Iterable<MidiInputLike> };
  onstatechange: (() => void) | null;
}

/**
 * Optional browser Web MIDI API listener. Connects gracefully if supported and
 * forwards hardware MIDI Note On/Off and CC 64 Sustain Pedal messages to the piano engine.
 */
export async function attachWebMidiInput(callbacks: {
  readonly onNoteOn: (midi: number, velocity: number) => void;
  readonly onNoteOff: (midi: number) => void;
  readonly onSustainChange?: (down: boolean) => void;
  readonly onStatusChange?: (status: WebMidiStatus) => void;
}): Promise<() => void> {
  if (typeof navigator === 'undefined') {
    callbacks.onStatusChange?.({ supported: false, devices: [] });
    return () => undefined;
  }

  const nav = navigator as unknown as {
    requestMIDIAccess?: () => Promise<MidiAccessLike>;
  };
  if (typeof nav.requestMIDIAccess !== 'function') {
    callbacks.onStatusChange?.({ supported: false, devices: [] });
    return () => undefined;
  }

  let disposed = false;
  let access: MidiAccessLike | null = null;
  const boundInputs: MidiInputLike[] = [];

  const bindInputs = () => {
    if (!access || disposed) return;
    for (const prev of boundInputs) {
      prev.onmidimessage = null;
    }
    boundInputs.length = 0;

    const names: string[] = [];
    const iterable =
      typeof access.inputs.values === 'function' ? access.inputs.values() : access.inputs;
    for (const input of iterable) {
      boundInputs.push(input);
      if (input.name) names.push(input.name);
      input.onmidimessage = (event) => {
        if (!event.data || event.data.length < 2) return;
        const status = event.data[0]! & 0xf0;
        const data1 = event.data[1]!;
        const data2 = event.data[2] ?? 0;
        if (status === 0x90 && data2 > 0) {
          callbacks.onNoteOn(data1, data2);
        } else if (status === 0x80 || (status === 0x90 && data2 === 0)) {
          callbacks.onNoteOff(data1);
        } else if (status === 0xb0 && data1 === 64) {
          callbacks.onSustainChange?.(data2 >= 64);
        }
      };
    }

    callbacks.onStatusChange?.({ supported: true, devices: names });
  };

  try {
    access = await nav.requestMIDIAccess();
    if (disposed) return () => undefined;
    bindInputs();
    access.onstatechange = bindInputs;
  } catch {
    callbacks.onStatusChange?.({ supported: false, devices: [] });
    return () => undefined;
  }

  return () => {
    disposed = true;
    for (const input of boundInputs) {
      input.onmidimessage = null;
    }
    boundInputs.length = 0;
    if (access) {
      access.onstatechange = null;
      access = null;
    }
  };
}
