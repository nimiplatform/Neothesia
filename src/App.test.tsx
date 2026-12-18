import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { App } from './App';
import { createDefaultState } from './core/storage';
import type { NimiShellElement, RequireRuntimeFn } from './nimi/runtime';

function createMockShell(): NimiShellElement {
  const target = new EventTarget();
  return Object.assign(target, {
    scope: null,
  }) as unknown as NimiShellElement;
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

    // Required top-level hooks
    expect(screen.getByTestId('neo-waterfall-canvas')).toBeInTheDocument();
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

  it('retains all local songs and practice state across nimi:scope-change transient disconnect', () => {
    const initial = createDefaultState();
    const mockShell = createMockShell();

    render(<App initialState={initial} shell={mockShell} />);

    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('4');
    // Select Gymnopédie No. 1 before transient disconnect
    fireEvent.click(screen.getByText('Gymnopédie No. 1'));
    expect(
      screen.getByTestId('neo-waterfall-canvas').getAttribute('aria-label'),
    ).toContain('Gymnopédie No. 1');

    // Simulate transient Nimi Runtime disconnect
    act(() => {
      mockShell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: {
            scope: null,
            retained: true,
            reason: 'transient-disconnect',
          },
        }),
      );
    });

    // All songs and active piece remain completely intact
    expect(screen.getByTestId('neo-song-count')).toHaveTextContent('4');
    expect(
      screen.getByTestId('neo-waterfall-canvas').getAttribute('aria-label'),
    ).toContain('Gymnopédie No. 1');
  });
});
