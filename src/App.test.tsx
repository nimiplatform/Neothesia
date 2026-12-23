import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { App } from './App';
import { createDefaultState } from './core/storage';
import type { NimiAppSessionSnapshot, NimiShellElement, RequireRuntimeFn } from './nimi/runtime';

function makeSnapshot(options: {
  identityStatus?: 'checking' | 'signed-out' | 'unavailable' | 'signed-in';
  viewKey?: string | null;
  revoked?: boolean;
}): NimiAppSessionSnapshot {
  const identityStatus = options.identityStatus ?? 'signed-out';
  const viewKey = options.viewKey ?? null;
  const revoked = options.revoked ?? false;
  return {
    identity:
      identityStatus === 'signed-in'
        ? {
            status: 'signed-in',
            user: { displayName: 'Pianist', accountId: viewKey ?? 'acct-1' },
            viewKey: viewKey ?? 'view-1',
            signal: new AbortController().signal,
          }
        : { status: identityStatus },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    revoked,
    view: viewKey ? { viewKey, scope: null } : null,
    webView: viewKey ? { viewKey, scope: null } : null,
  };
}

function createMockShell(initial?: NimiAppSessionSnapshot): NimiShellElement & {
  dispatchSnapshot: (snapshot: NimiAppSessionSnapshot) => void;
} {
  const target = new EventTarget();
  const shell = Object.assign(target, {
    scope: null,
    snapshot: initial ?? makeSnapshot({}),
    dispatchSnapshot(snapshot: NimiAppSessionSnapshot) {
      shell.snapshot = snapshot;
      target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot } }));
    },
  });
  return shell as unknown as NimiShellElement & {
    dispatchSnapshot: (snapshot: NimiAppSessionSnapshot) => void;
  };
}

describe('Neothesia Nimi App UI, AI Coach Etude Flow & Transient Disconnect Retention', () => {
  it('renders local-first waterfall studio with zero login wall, zero permanent model pill, and interactive piano chord detection', () => {
    const initial = createDefaultState();
    const mockRequire = vi.fn() as unknown as RequireRuntimeFn;
    const mockShell = createMockShell();

    const { container } = render(
      <App initialState={initial} requireRuntimeFn={mockRequire} shell={mockShell} />,
    );

    // Zero startup runtime prompts
    expect(mockRequire).not.toHaveBeenCalled();

    // Required top-level hooks & full 88-key default keyboard (A0..C8)
    expect(screen.getByTestId('neo-waterfall-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('neo-piano-keyboard')).toHaveAttribute('data-key-count', '88');
    expect(screen.getByRole('button', { name: 'Piano key A0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Piano key C8' })).toBeInTheDocument();
    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('4');
    expect(screen.getByTestId('neo-open-ai-btn')).toBeInTheDocument();

    // Zero intrusive permanent <nimi-model-pill> outside the on-demand drawer
    expect(screen.queryByTestId('neo-ai-drawer')).not.toBeInTheDocument();
    expect(container.querySelector('nimi-model-pill')).toBeNull();

    // Pressing interactive piano key C4 updates live chord readout cleanly without AudioContext errors
    const c4Key = screen.getByRole('button', { name: 'Piano key C4' });
    fireEvent.pointerDown(c4Key);
    expect(screen.getAllByText('C4').length).toBeGreaterThanOrEqual(2);
    fireEvent.pointerUp(c4Key);
  });

  it('composes an AI etude via piano_coach and loads it onto the waterfall (song count 4 -> 5)', async () => {
    const initial = createDefaultState();
    const mockShell = createMockShell();
    let capturedInput: NimiLocalAppTextTurnInput | null = null;

    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async (input: NimiLocalAppTextTurnInput) => {
                capturedInput = input;
                async function* gen() {
                  yield {
                    type: 'delta',
                    text: JSON.stringify({
                      title: 'C Minor Neo-Classical Arpeggio Etude',
                      composer: 'Neothesia AI Coach',
                      bpm: 92,
                      keySignature: 'C Minor',
                      fingeringTips: [
                        'Anchor left-hand bass octaves (C2–C3) with 5–1 and loose wrist.',
                        'Shape right-hand Eb4–G4–C5 arpeggios with 1–2–5.',
                      ],
                      notes: [
                        { midi: 36, startBeat: 0, durationBeats: 4, hand: 'left', velocity: 78, finger: 5 },
                        { midi: 48, startBeat: 0, durationBeats: 4, hand: 'left', velocity: 76, finger: 1 },
                        { midi: 60, startBeat: 0, durationBeats: 0.5, hand: 'right', velocity: 84, finger: 1 },
                        { midi: 63, startBeat: 0.5, durationBeats: 0.5, hand: 'right', velocity: 88, finger: 2 },
                        { midi: 67, startBeat: 1.0, durationBeats: 0.5, hand: 'right', velocity: 90, finger: 4 },
                        { midi: 72, startBeat: 1.5, durationBeats: 1.5, hand: 'right', velocity: 94, finger: 5 },
                      ],
                    }),
                  };
                  yield { type: 'completed' };
                }
                return Object.assign(gen(), { cancel: async () => undefined });
              },
            },
          },
        },
      },
    })) as unknown as RequireRuntimeFn;

    const { container } = render(
      <App initialState={initial} requireRuntimeFn={mockRequire} shell={mockShell} />,
    );

    // Open on-demand AI Piano Coach Drawer
    fireEvent.click(screen.getByTestId('neo-open-ai-btn'));
    expect(screen.getByTestId('neo-ai-drawer')).toBeInTheDocument();

    // `<nimi-model-pill slot-id="piano_coach">` mounted ONLY inside the drawer
    const pill = container.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('piano_coach');

    // Click sample prompt button to populate neo-ai-input
    fireEvent.click(screen.getByTestId('neo-ai-sample-btn'));
    const textarea = screen.getByTestId('neo-ai-input') as HTMLTextAreaElement;
    expect(textarea.value).toContain('C-minor');

    // Generate etude
    fireEvent.click(screen.getByTestId('neo-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('neo-ai-apply-btn')).toBeInTheDocument();
    });

    expect(mockRequire).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'AI Piano Coach',
        slotId: 'piano_coach',
      }),
    );
    expect(capturedInput!.selection).toEqual({ slotId: 'piano_coach' });
    expect(capturedInput!.maxTokens).toBe(2400);

    // 1-click Load Etude into Waterfall increments neo-song-count 4 -> 5
    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('4');
    fireEvent.click(screen.getByTestId('neo-ai-apply-btn'));
    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('5');
    expect(
      screen.getByTestId('neo-waterfall-canvas').getAttribute('aria-label'),
    ).toContain('C Minor Neo-Classical Arpeggio Etude');
  });

  it('surfaces runtime AI errors cleanly inside neo-ai-error', async () => {
    const initial = createDefaultState();
    const mockShell = createMockShell();
    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield {
                    type: 'failed',
                    reasonCode: 'MODEL_UNAVAILABLE',
                    actionHint: 'Choose an active local model in Nimi Center',
                  };
                }
                return Object.assign(gen(), { cancel: async () => undefined });
              },
            },
          },
        },
      },
    })) as unknown as RequireRuntimeFn;

    render(<App initialState={initial} requireRuntimeFn={mockRequire} shell={mockShell} />);

    fireEvent.click(screen.getByTestId('neo-open-ai-btn'));
    fireEvent.click(screen.getByTestId('neo-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('neo-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('neo-ai-error')).toHaveTextContent(/MODEL_UNAVAILABLE/u);
    });
  });

  it('preserves practice state on same-view transient disconnect and clears ephemeral AI coaching state on App Shell 0.28.0 revocation or account switch', async () => {
    const initial = createDefaultState();
    const mockShell = createMockShell(
      makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-pianist-a' }),
    );
    const mockRequire: RequireRuntimeFn = vi.fn(async () => ({
      ok: true as const,
      scope: {
        viewKey: 'view-pianist-a',
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield {
                    type: 'delta',
                    text: JSON.stringify({
                      title: 'Ephemeral Coach Draft',
                      bpm: 92,
                      notes: [{ midi: 60, startBeat: 0, durationBeats: 1, hand: 'right', velocity: 90 }],
                    }),
                  };
                  yield { type: 'completed' };
                }
                return Object.assign(gen(), { cancel: async () => undefined });
              },
            },
          },
        },
      },
    })) as unknown as RequireRuntimeFn;

    render(<App initialState={initial} requireRuntimeFn={mockRequire} shell={mockShell} />);

    // Select Gymnopédie No. 1 and generate an AI coach draft
    fireEvent.click(screen.getByText('Gymnopédie No. 1'));
    fireEvent.click(screen.getByTestId('neo-open-ai-btn'));
    fireEvent.click(screen.getByTestId('neo-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('neo-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('neo-ai-apply-btn')).toBeInTheDocument();
    });

    // 1. Same-view transient disconnect preserves active piece AND AI draft
    act(() => {
      mockShell.dispatchSnapshot(
        makeSnapshot({
          identityStatus: 'signed-in',
          viewKey: 'view-pianist-a',
          revoked: false,
        }),
      );
    });
    expect(screen.getByTestId('neo-ai-apply-btn')).toBeInTheDocument();
    expect(screen.getByTestId('neo-waterfall-canvas').getAttribute('aria-label')).toContain(
      'Gymnopédie No. 1',
    );

    // 2. snapshot.view === null with identity unavailable must NOT be treated as revocation
    act(() => {
      mockShell.dispatchSnapshot(
        makeSnapshot({
          identityStatus: 'unavailable',
          viewKey: null,
          revoked: false,
        }),
      );
    });
    expect(screen.getByTestId('neo-ai-apply-btn')).toBeInTheDocument();

    // 3. Genuine revocation (snapshot.revoked === true) clears ephemeral AI coach draft while keeping songs & practice session!
    act(() => {
      mockShell.dispatchSnapshot(
        makeSnapshot({
          identityStatus: 'signed-out',
          viewKey: null,
          revoked: true,
        }),
      );
    });
    expect(screen.queryByTestId('neo-ai-apply-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('4');
    expect(screen.getByTestId('neo-waterfall-canvas').getAttribute('aria-label')).toContain(
      'Gymnopédie No. 1',
    );
  });
});
