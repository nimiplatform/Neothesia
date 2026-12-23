import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeBlockedResult,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';

export {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
};
export type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeBlockedResult,
  NimiRequireRuntimeOptions,
  NimiRequireRuntimeResult,
  NimiShellElement,
};

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

const activeCancelHandlers = new Set<() => void>();

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort during disconnect or teardown.
    }
  }
  return handlers.length;
}

export interface PassiveNimiLifecycleCallbacks {
  readonly onAbortInFlightWork?: () => void;
  readonly onTransientDisconnect?: () => void;
  readonly onAccountSessionCleared?: () => void;
  readonly shell?: NimiShellElement | null;
}

/**
 * Passively attaches App Shell 0.28.0 lifecycle listeners to `<nimi-shell>`.
 * Uses `snapshot.revoked` and `snapshot.view?.viewKey` as the sole contract:
 * - NEVER invokes `requireNimiRuntime` on startup.
 * - NEVER treats `snapshot.view === null` alone as revocation.
 * - Same-view transient disconnect (`snapshot.view.viewKey` unchanged, `scope === null`,
 *   `revoked === false`) preserves active practice state & songs.
 * - True revocation (`snapshot.revoked === true`), true sign-out
 *   (`identity.status === 'signed-out'` after an admitted view), or account switch
 *   (`viewKey` changes A -> B) immediately aborts in-flight AI work and invokes
 *   `onAccountSessionCleared()` so ephemeral AI coaching state is cleared while
 *   user songs & practice logs remain intact.
 */
export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;
  let activeViewKey: string | null = null;
  let wasConnected = false;

  const applySnapshot = (snapshot: NimiAppSessionSnapshot) => {
    const nextViewKey = snapshot.view?.viewKey ?? null;
    const isConnected = snapshot.view?.scope !== null && snapshot.view?.scope !== undefined;

    if (snapshot.revoked) {
      activeViewKey = null;
      wasConnected = false;
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
      callbacks.onAccountSessionCleared?.();
      return;
    }

    if (activeViewKey !== null && nextViewKey !== activeViewKey) {
      if (nextViewKey !== null) {
        // Account/view switch (A -> B): abort old in-flight requests and clear AI coaching state
        activeViewKey = nextViewKey;
        wasConnected = isConnected;
        abortAllActiveNimiOperations();
        callbacks.onAbortInFlightWork?.();
        callbacks.onAccountSessionCleared?.();
        return;
      }
      // `snapshot.view === null` alone is NOT revocation.
      // Only clear session state on explicit sign-out.
      if (snapshot.identity.status === 'signed-out') {
        activeViewKey = null;
        wasConnected = false;
        abortAllActiveNimiOperations();
        callbacks.onAbortInFlightWork?.();
        callbacks.onAccountSessionCleared?.();
      } else if (wasConnected) {
        wasConnected = false;
        abortAllActiveNimiOperations();
        callbacks.onAbortInFlightWork?.();
        callbacks.onTransientDisconnect?.();
      }
      return;
    }

    if (activeViewKey === null && nextViewKey !== null) {
      activeViewKey = nextViewKey;
    }

    // Same-view transient disconnect (viewKey stable, scope dropped to null)
    if (nextViewKey !== null && !isConnected && wasConnected) {
      wasConnected = false;
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
      callbacks.onTransientDisconnect?.();
      return;
    }

    wasConnected = isConnected;
  };

  const onStateChange = (event: Event) => {
    const snapshot = (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail?.snapshot;
    if (snapshot) {
      applySnapshot(snapshot);
    }
  };

  const onReady = (event: Event) => {
    const snapshot =
      (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail?.snapshot ??
      boundShell?.snapshot;
    if (snapshot) {
      applySnapshot(snapshot);
    }
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:state-change', onStateChange);
    shell.addEventListener('nimi:ready', onReady);
    if (shell.snapshot) {
      applySnapshot(shell.snapshot);
    }
  };

  const immediate = callbacks.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 8_000 })
      .then((shell) => bind(shell))
      .catch(() => {
        // Standalone offline or test environment without custom element upgrade.
      });
  }

  return () => {
    disposed = true;
    if (boundShell) {
      boundShell.removeEventListener('nimi:state-change', onStateChange);
      boundShell.removeEventListener('nimi:ready', onReady);
      boundShell = null;
    }
  };
}
