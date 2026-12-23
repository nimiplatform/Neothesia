import { useEffect, useRef } from 'react';
import {
  beatsPerMeasure,
  getKeyboardGeometry,
  getKeyGeometry,
  midiToNoteName,
  noteMatchesHandMode,
  resolveLoopBoundsBeats,
} from '@/core/theory';
import type {
  KeyboardRange,
  LoopRange,
  NoteEvent,
  PianoSong,
  PracticeHandMode,
} from '@/core/types';

export interface WaterfallCanvasProps {
  readonly song: PianoSong;
  readonly keyboardRange?: KeyboardRange;
  readonly currentBeat: number;
  readonly totalBeats: number;
  readonly handMode: PracticeHandMode;
  readonly loop: LoopRange;
  readonly showNoteLabels: boolean;
  readonly showGuidelines: boolean;
  readonly waitingNotes: readonly NoteEvent[];
  readonly activeUserMidis: ReadonlySet<number>;
  readonly onScrubBeat: (beat: number) => void;
}

const VISIBLE_BEATS = 7.5;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function WaterfallCanvas({
  song,
  keyboardRange = '88',
  currentBeat,
  totalBeats,
  handMode,
  loop,
  showNoteLabels,
  showGuidelines,
  waitingNotes,
  activeUserMidis,
  onScrubBeat,
}: WaterfallCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const keyboardGeometry = getKeyboardGeometry(keyboardRange);

    const renderFrame = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width || 960));
      const height = Math.max(180, Math.floor(rect.height || 360));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Deep Neothesia #0d0f17 concert stage backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#090b12');
      bgGrad.addColorStop(0.7, '#0d0f17');
      bgGrad.addColorStop(1, '#121626');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const pixelsPerBeat = height / VISIBLE_BEATS;
      const hitLineY = height - 4;

      // 2. Subtle vertical octave & black-key lane columns aligned to active keyboard geometry
      if (showGuidelines) {
        for (const key of keyboardGeometry) {
          const kx = key.x * width;
          const kw = key.width * width;
          if (key.isBlack) {
            ctx.fillStyle = 'rgba(2, 4, 10, 0.36)';
            ctx.fillRect(kx, 0, kw, height);
          } else if (key.pitchClass === 0) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.round(kx) + 0.5, 0);
            ctx.lineTo(Math.round(kx) + 0.5, height);
            ctx.stroke();
          } else if (key.pitchClass === 5) {
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.round(kx) + 0.5, 0);
            ctx.lineTo(Math.round(kx) + 0.5, height);
            ctx.stroke();
          }
        }
      }

      // 2b. Subtle damper/sustain pedal regions on left margin
      if (song.sustainEvents && song.sustainEvents.length > 0) {
        let pedStart: number | null = null;
        for (const ev of song.sustainEvents) {
          if (ev.down && pedStart === null) {
            pedStart = ev.beat;
          } else if (!ev.down && pedStart !== null) {
            const yBot = Math.min(hitLineY, hitLineY - (pedStart - currentBeat) * pixelsPerBeat);
            const yTop = Math.max(0, hitLineY - (ev.beat - currentBeat) * pixelsPerBeat);
            if (yBot > yTop) {
              ctx.fillStyle = 'rgba(251, 191, 36, 0.24)';
              ctx.fillRect(0, yTop, 4, yBot - yTop);
            }
            pedStart = null;
          }
        }
      }

      // 3. A-B Loop Highlight Band
      const loopBounds = resolveLoopBoundsBeats(loop, song.timeSignature, totalBeats);
      if (loopBounds) {
        const yBottom = hitLineY - (loopBounds.startBeat - currentBeat) * pixelsPerBeat;
        const yTop = hitLineY - (loopBounds.endBeat - currentBeat) * pixelsPerBeat;
        const bandTop = Math.max(0, yTop);
        const bandBottom = Math.min(height, yBottom);
        if (bandBottom > bandTop) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.065)';
          ctx.fillRect(0, bandTop, width, bandBottom - bandTop);
        }
        for (const boundary of [
          { y: yBottom, label: `A · M${loop.startMeasure}` },
          { y: yTop, label: `B · M${loop.endMeasure}` },
        ]) {
          if (boundary.y >= 0 && boundary.y <= height) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, boundary.y);
            ctx.lineTo(width, boundary.y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#7dd3fc';
            ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillText(boundary.label, 8, Math.max(12, boundary.y - 4));
          }
        }
      }

      // 4. Horizontal beat & measure guidelines
      const measureLen = beatsPerMeasure(song.timeSignature);
      const firstBeat = Math.max(0, Math.floor(currentBeat));
      const lastBeat = Math.min(totalBeats + 2, Math.ceil(currentBeat + VISIBLE_BEATS + 1));

      for (let b = firstBeat; b <= lastBeat; b += 1) {
        const y = hitLineY - (b - currentBeat) * pixelsPerBeat;
        if (y < -4 || y > height + 4) continue;
        const isMeasureStart = Math.abs(b % measureLen) < 0.001;
        ctx.strokeStyle = isMeasureStart
          ? 'rgba(148, 163, 184, 0.24)'
          : 'rgba(148, 163, 184, 0.07)';
        ctx.lineWidth = isMeasureStart ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(width, Math.round(y) + 0.5);
        ctx.stroke();

        if (isMeasureStart) {
          const measureNum = Math.round(b / measureLen) + 1;
          ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`M${measureNum}`, 8, y - 4);
        }
      }

      const waitingSet = new Set(waitingNotes.map((n) => n.id));
      const minVisibleBeat = currentBeat - 0.5;
      const maxVisibleBeat = currentBeat + VISIBLE_BEATS + 0.5;

      // 5. Render luminous falling note bars (white-key notes first, black-key notes slightly on top)
      const renderPass = (blackOnly: boolean) => {
        for (const note of song.notes) {
          const noteEnd = note.startBeat + Math.max(note.durationBeats, note.sustainDurationBeats ?? 0);
          if (noteEnd < minVisibleBeat || note.startBeat > maxVisibleBeat) continue;

          const geom = getKeyGeometry(note.midi, keyboardRange);
          if (!geom || geom.isBlack !== blackOnly) continue;

          const activeForHand = noteMatchesHandMode(note, handMode);
          const isHitting = note.startBeat <= currentBeat + 0.06 && note.startBeat + note.durationBeats >= currentBeat - 0.04;
          const isWaiting = waitingSet.has(note.id);

          const pad = geom.isBlack ? 0.8 : 1.2;
          const x = geom.x * width + pad;
          const w = Math.max(3, geom.width * width - pad * 2);
          const yBottom = hitLineY - (note.startBeat - currentBeat) * pixelsPerBeat;

          // Subtle translucent sustain tail if damper pedal extends acoustic ring past key release
          if (note.sustainDurationBeats && note.sustainDurationBeats > note.durationBeats + 0.05) {
            const sustainTop = Math.max(-12, yBottom - note.sustainDurationBeats * pixelsPerBeat);
            const keyTop = Math.max(-12, yBottom - note.durationBeats * pixelsPerBeat);
            if (keyTop > sustainTop) {
              ctx.save();
              ctx.globalAlpha = activeForHand ? 0.25 : 0.08;
              ctx.fillStyle = note.hand === 'right' ? '#38bdf8' : '#f43f8e';
              ctx.fillRect(x + w * 0.25, sustainTop, Math.max(2, w * 0.5), keyTop - sustainTop);
              ctx.restore();
            }
          }

          const rawH = Math.max(8, note.durationBeats * pixelsPerBeat - 2);
          const yTop = yBottom - rawH;

          const clippedTop = Math.max(-12, yTop);
          const clippedBottom = Math.min(hitLineY, yBottom);
          const h = clippedBottom - clippedTop;
          if (h <= 1) continue;

          ctx.save();
          if (!activeForHand) {
            ctx.globalAlpha = 0.22;
          }

          let cTop: string;
          let cBot: string;
          let glow: string;
          let border: string;

          if (isWaiting) {
            cTop = '#fde68a';
            cBot = '#f59e0b';
            glow = 'rgba(251, 191, 36, 0.85)';
            border = '#fef3c7';
          } else if (note.hand === 'right') {
            cTop = geom.isBlack ? '#38bdf8' : '#7dd3fc';
            cBot = geom.isBlack ? '#0369a1' : '#0ea5e9';
            glow = 'rgba(56, 189, 248, 0.72)';
            border = geom.isBlack ? '#7dd3fc' : '#bae6fd';
          } else {
            cTop = geom.isBlack ? '#ec4899' : '#fb7185';
            cBot = geom.isBlack ? '#9d174d' : '#d946ef';
            glow = 'rgba(244, 63, 142, 0.72)';
            border = geom.isBlack ? '#f9a8d4' : '#fecdd3';
          }

          if ((isHitting || isWaiting) && activeForHand) {
            ctx.shadowBlur = isWaiting ? 18 : 14;
            ctx.shadowColor = glow;
          }

          const grad = ctx.createLinearGradient(x, clippedTop, x, clippedBottom);
          grad.addColorStop(0, cTop);
          grad.addColorStop(1, cBot);
          ctx.fillStyle = grad;

          drawRoundedRect(ctx, x, clippedTop, w, h, Math.min(5, w * 0.35));
          ctx.fill();

          ctx.shadowBlur = 0;
          ctx.strokeStyle = isHitting || isWaiting ? '#ffffff' : border;
          ctx.lineWidth = isHitting || isWaiting ? 1.3 : 0.7;
          ctx.stroke();

          if (w >= 7 && h >= 10) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.fillRect(x + 1.5, clippedTop + 2, 1.8, Math.max(4, h - 4));
          }

          if (isHitting && activeForHand && clippedBottom >= hitLineY - 6) {
            const cx = x + w / 2;
            const bloom = ctx.createRadialGradient(cx, hitLineY, 1, cx, hitLineY, Math.max(16, w * 1.4));
            bloom.addColorStop(0, isWaiting ? 'rgba(253, 224, 71, 0.9)' : glow);
            bloom.addColorStop(1, 'rgba(13, 15, 23, 0)');
            ctx.fillStyle = bloom;
            ctx.beginPath();
            ctx.arc(cx, hitLineY, Math.max(16, w * 1.4), Math.PI, 0);
            ctx.fill();
          }

          if (showNoteLabels && activeForHand && h >= 18 && w >= 10) {
            const label = note.finger ? `${midiToNoteName(note.midi)}·${note.finger}` : midiToNoteName(note.midi);
            const compact = w < 26 ? midiToNoteName(note.midi).replace(/\d/u, '') : label;
            ctx.fillStyle = '#090b12';
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(compact, x + w / 2, clippedBottom - 3, w - 2);
          }

          ctx.restore();
        }
      };

      renderPass(false);
      renderPass(true);

      // 6. User-played key upward light beams
      for (const midi of activeUserMidis) {
        const geom = getKeyGeometry(midi, keyboardRange);
        if (!geom) continue;
        const cx = (geom.x + geom.width / 2) * width;
        const beamGrad = ctx.createRadialGradient(cx, hitLineY, 1, cx, hitLineY, 26);
        beamGrad.addColorStop(0, 'rgba(52, 211, 153, 0.85)');
        beamGrad.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.arc(cx, hitLineY, 26, Math.PI, 0);
        ctx.fill();
      }

      // 7. Crisp hit-line neon rail separating waterfall from piano
      const railGrad = ctx.createLinearGradient(0, hitLineY - 2, width, hitLineY - 2);
      railGrad.addColorStop(0, '#f43f8e');
      railGrad.addColorStop(0.48, '#a855f7');
      railGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = waitingNotes.length > 0 ? '#fbbf24' : railGrad;
      ctx.fillRect(0, hitLineY - 1, width, 3);

      ctx.restore();
    };

    renderFrame();
    const observer = new ResizeObserver(() => renderFrame());
    observer.observe(container);
    return () => observer.disconnect();
  }, [
    song,
    keyboardRange,
    currentBeat,
    totalBeats,
    handMode,
    loop,
    showNoteLabels,
    showGuidelines,
    waitingNotes,
    activeUserMidis,
  ]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const deltaBeats = event.deltaY > 0 ? -0.5 : 0.5;
    onScrubBeat(Math.max(0, Math.min(totalBeats, currentBeat + deltaBeats)));
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className="relative flex-1 w-full min-h-[190px] overflow-hidden select-none bg-[#0d0f17]"
    >
      <canvas
        ref={canvasRef}
        data-testid="neo-waterfall-canvas"
        data-keyboard-range={keyboardRange}
        data-current-beat={currentBeat.toFixed(2)}
        aria-label={`Neothesia falling notes waterfall for ${song.title}`}
        className="block w-full h-full"
      />
    </div>
  );
}
