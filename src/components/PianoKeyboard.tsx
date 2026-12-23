import { useRef } from 'react';
import {
  getKeyboardGeometry,
  SEMITONE_TO_KEY_LABEL,
} from '@/core/theory';
import type { Hand, KeyboardRange } from '@/core/types';

export interface PianoKeyboardProps {
  readonly keyboardRange?: KeyboardRange;
  readonly activePlaybackHands: ReadonlyMap<number, Hand>;
  readonly activeUserMidis: ReadonlySet<number>;
  readonly waitingMidis: ReadonlySet<number>;
  readonly baseOctave: number;
  readonly showKeyboardHints: boolean;
  readonly onKeyDown: (midi: number) => void;
  readonly onKeyUp: (midi: number) => void;
}

export function PianoKeyboard({
  keyboardRange = '88',
  activePlaybackHands,
  activeUserMidis,
  waitingMidis,
  baseOctave,
  showKeyboardHints,
  onKeyDown,
  onKeyUp,
}: PianoKeyboardProps) {
  const pointerMidiRef = useRef<number | null>(null);
  const baseC = (baseOctave + 1) * 12;

  const geometry = getKeyboardGeometry(keyboardRange);
  const whiteKeys = geometry.filter((k) => !k.isBlack);
  const blackKeys = geometry.filter((k) => k.isBlack);

  const startPointerNote = (midi: number) => {
    if (pointerMidiRef.current !== null && pointerMidiRef.current !== midi) {
      onKeyUp(pointerMidiRef.current);
    }
    pointerMidiRef.current = midi;
    onKeyDown(midi);
  };

  const stopPointerNote = () => {
    if (pointerMidiRef.current !== null) {
      onKeyUp(pointerMidiRef.current);
      pointerMidiRef.current = null;
    }
  };

  const getKeyHint = (midi: number): string | null => {
    if (!showKeyboardHints) return null;
    const offset = midi - baseC;
    return SEMITONE_TO_KEY_LABEL[offset] ?? null;
  };

  return (
    <div
      data-testid="neo-piano-keyboard"
      data-key-count={geometry.length}
      className="relative w-full h-[112px] sm:h-[128px] bg-[#0a0c13] select-none shrink-0 border-t border-[#232a40]"
      onPointerLeave={stopPointerNote}
      onPointerUp={stopPointerNote}
      role="group"
      aria-label={`Interactive ${geometry.length}-key piano keyboard`}
    >
      {/* White keys layer */}
      {whiteKeys.map((key) => {
        const hand = activePlaybackHands.get(key.midi);
        const isUser = activeUserMidis.has(key.midi);
        const isWaiting = waitingMidis.has(key.midi);
        const hint = getKeyHint(key.midi);

        let bgStyle = 'linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%)';
        let shadowStyle = 'inset 0 -3px 0 rgba(15, 23, 42, 0.14)';
        if (isUser) {
          bgStyle = 'linear-gradient(180deg, #6ee7b7 0%, #10b981 100%)';
          shadowStyle = '0 0 14px rgba(52, 211, 153, 0.7)';
        } else if (isWaiting) {
          bgStyle = 'linear-gradient(180deg, #fef08a 0%, #f59e0b 100%)';
        } else if (hand === 'right') {
          bgStyle = 'linear-gradient(180deg, #bae6fd 0%, #38bdf8 100%)';
          shadowStyle = '0 0 14px rgba(56, 189, 248, 0.72)';
        } else if (hand === 'left') {
          bgStyle = 'linear-gradient(180deg, #fecdd3 0%, #f43f8e 100%)';
          shadowStyle = '0 0 14px rgba(244, 63, 142, 0.72)';
        }

        return (
          <button
            key={key.midi}
            type="button"
            data-midi={key.midi}
            aria-label={`Piano key ${key.noteName}`}
            onPointerDown={(e) => {
              e.preventDefault();
              startPointerNote(key.midi);
            }}
            onPointerEnter={(e) => {
              if (e.buttons === 1) startPointerNote(key.midi);
            }}
            onPointerUp={stopPointerNote}
            style={{
              left: `${key.x * 100}%`,
              width: `${key.width * 100}%`,
              background: bgStyle,
              boxShadow: shadowStyle,
            }}
            className={`absolute top-0 bottom-0 border-r border-slate-400/70 rounded-b-[4px] flex flex-col justify-end items-center pb-1.5 cursor-pointer transition-[filter] duration-75 focus:outline-none ${
              isWaiting ? 'neo-key-wait z-10' : 'z-0'
            }`}
          >
            {hint && (
              <span className="text-[8px] font-bold px-0.5 rounded bg-slate-900/15 text-slate-800 mb-0.5 leading-tight neo-mono">
                {hint}
              </span>
            )}
            {(key.pitchClass === 0 || key.midi === 21) && (
              <span className="text-[8px] font-semibold text-slate-600 leading-none neo-mono">
                {key.noteName}
              </span>
            )}
          </button>
        );
      })}

      {/* Black keys layer */}
      {blackKeys.map((key) => {
        const hand = activePlaybackHands.get(key.midi);
        const isUser = activeUserMidis.has(key.midi);
        const isWaiting = waitingMidis.has(key.midi);
        const hint = getKeyHint(key.midi);

        let bgStyle = 'linear-gradient(180deg, #272e40 0%, #0b0e17 100%)';
        let shadowStyle = '0 3px 6px rgba(0, 0, 0, 0.65), inset 0 -2px 0 rgba(255, 255, 255, 0.08)';
        if (isUser) {
          bgStyle = 'linear-gradient(180deg, #34d399 0%, #059669 100%)';
          shadowStyle = '0 0 14px rgba(52, 211, 153, 0.85)';
        } else if (isWaiting) {
          bgStyle = 'linear-gradient(180deg, #fde047 0%, #d97706 100%)';
        } else if (hand === 'right') {
          bgStyle = 'linear-gradient(180deg, #38bdf8 0%, #0369a1 100%)';
          shadowStyle = '0 0 14px rgba(56, 189, 248, 0.85)';
        } else if (hand === 'left') {
          bgStyle = 'linear-gradient(180deg, #f43f8e 0%, #9d174d 100%)';
          shadowStyle = '0 0 14px rgba(244, 63, 142, 0.85)';
        }

        return (
          <button
            key={key.midi}
            type="button"
            data-midi={key.midi}
            aria-label={`Piano key ${key.noteName}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              startPointerNote(key.midi);
            }}
            onPointerEnter={(e) => {
              if (e.buttons === 1) startPointerNote(key.midi);
            }}
            onPointerUp={stopPointerNote}
            style={{
              left: `${key.x * 100}%`,
              width: `${key.width * 100}%`,
              background: bgStyle,
              boxShadow: shadowStyle,
            }}
            className={`absolute top-0 h-[62%] rounded-b-[3px] border border-slate-900/90 flex flex-col justify-end items-center pb-1 cursor-pointer focus:outline-none ${
              isWaiting ? 'neo-key-wait z-30' : 'z-20'
            }`}
          >
            {hint && (
              <span className="text-[7px] font-bold text-slate-200/90 leading-none neo-mono">
                {hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
