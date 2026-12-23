import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Music,
  PlayCircle,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { NeothesiaStrings } from '@/core/i18n';
import { getSongDurationBeats } from '@/core/theory';
import type { Locale, PianoSong } from '@/core/types';
import {
  composeEtudeWithAi,
  etudeDraftToPianoSong,
  PIANO_COACH_SLOT_ID,
  SAMPLE_ETUDE_PROMPT,
  type AiEtudeDraft,
} from '@/nimi/coach';
import type { RequireRuntimeFn } from '@/nimi/runtime';

export interface AiCoachDrawerProps {
  readonly open: boolean;
  readonly activeSong: PianoSong;
  readonly locale: Locale;
  readonly strings: NeothesiaStrings;
  readonly sessionResetEpoch?: number;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly onClose: () => void;
  readonly onApplyEtude: (song: PianoSong) => void;
}

export function AiCoachDrawer({
  open,
  activeSong,
  locale,
  strings,
  sessionResetEpoch = 0,
  requireRuntimeFn,
  onClose,
  onApplyEtude,
}: AiCoachDrawerProps) {
  const [goal, setGoal] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [draft, setDraft] = useState<AiEtudeDraft | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (sessionResetEpoch === 0) return;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsGenerating(false);
    setStreamPreview('');
    setDraft(null);
    setErrorMessage(null);
    setApplied(false);
  }, [sessionResetEpoch]);

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsGenerating(false);
    }
  }, [open]);

  if (!open) return null;

  const handleLoadSample = () => {
    setGoal(SAMPLE_ETUDE_PROMPT);
    setErrorMessage(null);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsGenerating(false);
  };

  const handleGenerate = async () => {
    const trimmed = goal.trim();
    if (!trimmed) {
      setErrorMessage('Enter a practice goal or click "Load Sample Goal" first.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setErrorMessage(null);
    setStreamPreview('');
    setDraft(null);
    setApplied(false);

    const outcome = await composeEtudeWithAi({
      context: {
        goal: trimmed,
        activeSongTitle: activeSong.title,
        activeSongKey: activeSong.keySignature,
        locale,
      },
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        setStreamPreview(accumulated);
      },
      ...(requireRuntimeFn ? { requireRuntimeFn } : {}),
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setIsGenerating(false);

    if (outcome.status === 'completed') {
      setDraft(outcome.etude);
      setErrorMessage(null);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
    } else if (outcome.status === 'connection-required') {
      // `<nimi-shell>` slides open Nimi Center cleanly on demand; stay non-intrusive.
      setErrorMessage(null);
    }
  };

  const handleApply = () => {
    if (!draft) return;
    const song = etudeDraftToPianoSong(draft);
    onApplyEtude(song);
    setApplied(true);
  };

  const rhCount = draft ? draft.notes.filter((n) => n.hand === 'right').length : 0;
  const lhCount = draft ? draft.notes.filter((n) => n.hand === 'left').length : 0;
  const draftDurationBeats = draft
    ? getSongDurationBeats({ notes: draft.notes, timeSignature: draft.timeSignature })
    : 16;

  return (
    <div
      data-testid="neo-ai-drawer"
      className="fixed inset-y-0 right-0 z-40 w-full max-w-[430px] flex flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--neo-surface)',
        borderColor: 'var(--neo-border-strong)',
      }}
    >
      {/* Drawer Header */}
      <div
        className="px-4 py-3 border-b flex items-start justify-between gap-3"
        style={{ borderColor: 'var(--neo-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
            <h2 className="text-sm font-bold m-0 truncate">{strings.aiDrawerTitle}</h2>
          </div>
          <p className="text-xs text-[var(--neo-text-muted)] mt-0.5 mb-0">
            {strings.aiDrawerSubtitle}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close AI Piano Coach"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-[var(--neo-surface-hover)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Model Slot Picker (ONLY place `<nimi-model-pill>` is mounted in Neothesia) */}
      <div
        className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--neo-surface-muted)',
          borderColor: 'var(--neo-border)',
        }}
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--neo-text-muted)] neo-mono">
          {strings.aiModelSlotLabel}
        </span>
        <nimi-model-pill slot-id={PIANO_COACH_SLOT_ID}></nimi-model-pill>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto neo-scrollbar p-4 space-y-4">
        {/* Practice Goal Input */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="neo-ai-goal-input" className="text-xs font-semibold">
              {strings.aiGoalLabel}
            </label>
            <button
              type="button"
              data-testid="neo-ai-sample-btn"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors hover:border-sky-400 text-sky-400"
              style={{
                backgroundColor: 'var(--neo-surface-muted)',
                borderColor: 'var(--neo-border-strong)',
              }}
            >
              <Wand2 className="w-3 h-3" />
              {strings.aiSampleBtn}
            </button>
          </div>

          <textarea
            id="neo-ai-goal-input"
            data-testid="neo-ai-input"
            rows={4}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder={strings.aiGoalPlaceholder}
            className="neo-input w-full p-2.5 text-xs leading-relaxed resize-none"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="neo-ai-generate-btn"
              disabled={isGenerating}
              onClick={() => void handleGenerate()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60 transition-opacity"
              style={{
                background: 'linear-gradient(135deg, #0ea5e9 0%, #d946ef 100%)',
              }}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {strings.aiGeneratingBtn}
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {strings.aiGenerateBtn}
                </>
              )}
            </button>

            {isGenerating && (
              <button
                type="button"
                onClick={handleCancel}
                className="px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                style={{ borderColor: 'var(--neo-border-strong)' }}
              >
                {strings.aiCancelBtn}
              </button>
            )}
          </div>
        </div>

        {/* Error Display */}
        {errorMessage && (
          <div
            data-testid="neo-ai-error"
            role="alert"
            className="flex items-start gap-2 p-3 rounded-lg border bg-rose-500/12 border-rose-500/40 text-rose-400 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-snug">{errorMessage}</div>
          </div>
        )}

        {/* Live Stream Progress */}
        {isGenerating && streamPreview && (
          <div
            className="rounded-lg border p-2.5 text-[11px] neo-mono max-h-36 overflow-y-auto neo-scrollbar text-[var(--neo-text-muted)]"
            style={{
              backgroundColor: 'var(--neo-surface-muted)',
              borderColor: 'var(--neo-border)',
            }}
          >
            {streamPreview.slice(-420)}
          </div>
        )}

        {/* Structured Etude Preview */}
        {draft && (
          <div
            className="rounded-xl border p-3.5 space-y-3"
            style={{
              backgroundColor: 'var(--neo-surface-muted)',
              borderColor: 'var(--neo-border-strong)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                  {strings.aiPreviewHeading}
                </div>
                <h3 className="text-sm font-bold m-0 mt-0.5">{draft.title}</h3>
                <div className="text-xs text-[var(--neo-text-muted)]">{draft.composer}</div>
              </div>
              <Music className="w-4 h-4 text-fuchsia-400 shrink-0 mt-1" />
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-[11px] neo-mono">
              <div
                className="rounded-md px-2 py-1.5 border text-center"
                style={{
                  backgroundColor: 'var(--neo-surface)',
                  borderColor: 'var(--neo-border)',
                }}
              >
                <div className="font-bold text-sky-400">{draft.bpm} BPM</div>
                <div className="text-[10px] text-[var(--neo-text-subtle)]">{draft.keySignature}</div>
              </div>
              <div
                className="rounded-md px-2 py-1.5 border text-center"
                style={{
                  backgroundColor: 'var(--neo-surface)',
                  borderColor: 'var(--neo-border)',
                }}
              >
                <div className="font-bold text-fuchsia-400">
                  {draft.notes.length} {strings.notesUnit}
                </div>
                <div className="text-[10px] text-[var(--neo-text-subtle)]">
                  RH {rhCount} · LH {lhCount}
                </div>
              </div>
              <div
                className="rounded-md px-2 py-1.5 border text-center"
                style={{
                  backgroundColor: 'var(--neo-surface)',
                  borderColor: 'var(--neo-border)',
                }}
              >
                <div className="font-bold text-emerald-400">
                  {draftDurationBeats} {strings.beatsUnit}
                </div>
                <div className="text-[10px] text-[var(--neo-text-subtle)]">{draft.difficulty}</div>
              </div>
            </div>

            {/* Miniature Piano-Roll Preview Strip */}
            <div className="rounded-lg overflow-hidden border border-[#232a40] bg-[#0d0f17] p-1.5">
              <svg viewBox="0 0 320 64" className="w-full h-16 block" aria-hidden="true">
                {draft.notes.map((n) => {
                  const x = (n.startBeat / Math.max(1, draftDurationBeats)) * 316 + 2;
                  const w = Math.max(3, (n.durationBeats / Math.max(1, draftDurationBeats)) * 316);
                  const normPitch = Math.max(0, Math.min(1, (n.midi - 36) / 60));
                  const y = 58 - normPitch * 52;
                  return (
                    <rect
                      key={n.id}
                      x={x}
                      y={y}
                      width={w}
                      height={4}
                      rx={1.5}
                      fill={n.hand === 'right' ? '#38bdf8' : '#f43f8e'}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Fingering Tips */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-400">
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{strings.fingeringTips}</span>
              </div>
              <ul className="space-y-1 text-xs text-[var(--neo-text-muted)] list-disc pl-4 m-0">
                {draft.fingeringTips.map((tip, idx) => (
                  <li key={idx} className="leading-snug">
                    {tip}
                  </li>
                ))}
              </ul>
            </div>

            {/* 1-Click Load Etude into Waterfall */}
            <button
              type="button"
              data-testid="neo-ai-apply-btn"
              onClick={handleApply}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold text-slate-950 bg-sky-400 hover:bg-sky-300 cursor-pointer transition-colors"
            >
              {applied ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  {strings.aiAppliedBadge}
                </>
              ) : (
                <>
                  <PlayCircle className="w-4 h-4" />
                  {strings.aiApplyBtn}
                </>
              )}
            </button>
          </div>
        )}

        <p className="text-[11px] text-[var(--neo-text-subtle)] leading-snug m-0">
          {strings.aiNotice}
        </p>
      </div>
    </div>
  );
}
