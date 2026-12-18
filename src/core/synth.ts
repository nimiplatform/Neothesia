import { midiToFrequency } from './theory';

interface ActiveVoice {
  readonly stop: (releaseSec?: number) => void;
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
 * Gracefully degrades to a silent no-op in headless/jsdom environments where
 * `AudioContext` is unavailable.
 */
export class PianoSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeVoices = new Map<number, ActiveVoice>();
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

  public noteOn(midi: number, velocity: number = 88, autoDurationSec?: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;

    // Retrigger cleanly if same key is already sounding
    this.noteOff(midi, 0.04);

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.12, Math.min(1, velocity / 127));
    const peakGain = 0.34 * velNorm;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.008);
    // Natural piano exponential decay
    const decaySec = Math.max(0.85, Math.min(2.8, 2.4 - (midi - 36) * 0.02));
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0008, peakGain * 0.14), now + decaySec);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightness = Math.min(9200, freq * (2.6 + velNorm * 4.5));
    filter.frequency.setValueAtTime(brightness, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.8), now + decaySec);
    filter.Q.setValueAtTime(0.7, now);

    const oscFundamental = ctx.createOscillator();
    oscFundamental.type = 'triangle';
    oscFundamental.frequency.setValueAtTime(freq, now);

    const oscWarmth = ctx.createOscillator();
    oscWarmth.type = 'sine';
    oscWarmth.frequency.setValueAtTime(freq * 2, now);
    oscWarmth.detune.setValueAtTime(2.5, now);

    const warmthGain = ctx.createGain();
    warmthGain.gain.setValueAtTime(0.24 * velNorm, now);
    warmthGain.gain.exponentialRampToValueAtTime(0.001, now + decaySec * 0.65);

    const oscHammer = ctx.createOscillator();
    oscHammer.type = 'sine';
    oscHammer.frequency.setValueAtTime(freq * 3, now);
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.09 * velNorm, now);
    hammerGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);

    oscFundamental.connect(filter);
    oscWarmth.connect(warmthGain);
    warmthGain.connect(filter);
    oscHammer.connect(hammerGain);
    hammerGain.connect(filter);

    filter.connect(voiceGain);
    voiceGain.connect(this.masterGain);

    oscFundamental.start(now);
    oscWarmth.start(now);
    oscHammer.start(now);

    let stopped = false;
    const stop = (releaseSec: number = 0.18) => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(t);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + releaseSec);
        oscFundamental.stop(t + releaseSec + 0.02);
        oscWarmth.stop(t + releaseSec + 0.02);
        oscHammer.stop(t + releaseSec + 0.02);
      } catch {
        // Ignore nodes already stopped
      }
      if (this.activeVoices.get(midi) === voice) {
        this.activeVoices.delete(midi);
      }
    };

    const voice: ActiveVoice = { stop };
    this.activeVoices.set(midi, voice);

    if (autoDurationSec !== undefined && autoDurationSec > 0) {
      const releaseDelayMs = Math.max(40, Math.round(autoDurationSec * 1000));
      setTimeout(() => {
        if (this.activeVoices.get(midi) === voice) {
          stop(0.22);
        }
      }, releaseDelayMs);
    }
  }

  public noteOff(midi: number, releaseSec: number = 0.2): void {
    const voice = this.activeVoices.get(midi);
    if (voice) {
      this.activeVoices.delete(midi);
      voice.stop(releaseSec);
    }
  }

  public allNotesOff(): void {
    const voices = [...this.activeVoices.values()];
    this.activeVoices.clear();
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
 * forwards hardware MIDI Note On/Off messages to the piano engine.
 */
export async function attachWebMidiInput(callbacks: {
  readonly onNoteOn: (midi: number, velocity: number) => void;
  readonly onNoteOff: (midi: number) => void;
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
        const midi = event.data[1]!;
        const velocity = event.data[2] ?? 0;
        if (status === 0x90 && velocity > 0) {
          callbacks.onNoteOn(midi, velocity);
        } else if (status === 0x80 || (status === 0x90 && velocity === 0)) {
          callbacks.onNoteOff(midi);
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
