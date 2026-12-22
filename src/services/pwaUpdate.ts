import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const APP_BUILD_ID = typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';
export const APP_BUILT_AT = typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

export type PwaCheckStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'upToDate'
  | 'offline'
  | 'unsupported'
  | 'error';

export interface PwaUpdateState {
  supported: boolean;
  needRefresh: boolean;
  dismissed: boolean;
  checking: boolean;
  updating: boolean;
  status: PwaCheckStatus;
  lastCheckedAt: number | null;
  availableBuildId: string | null;
  availableVersion: string | null;
}

const AUTO_CHECK_THROTTLE_MS = 60_000;
const PERIODIC_CHECK_MS = 20 * 60_000;
const INSTALLING_WAIT_MS = 15_000;

const isBrowser = () => typeof window !== 'undefined';
const canUseSw = () => isBrowser() && 'serviceWorker' in navigator;

let state: PwaUpdateState = {
  supported: canUseSw(),
  needRefresh: false,
  dismissed: false,
  checking: false,
  updating: false,
  status: canUseSw() ? 'idle' : 'unsupported',
  lastCheckedAt: null,
  availableBuildId: null,
  availableVersion: null,
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const setState = (patch: Partial<PwaUpdateState>) => {
  state = { ...state, ...patch };
  emit();
};

export const getPwaUpdateState = () => state;
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const usePwaUpdate = () => useSyncExternalStore(subscribe, getPwaUpdateState);

let initialized = false;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | undefined;
let swScriptUrl = '/sw.js';
let inflightCheck: Promise<boolean> | null = null;

function markAvailable(meta?: { buildId?: string; version?: string }) {
  setState({
    needRefresh: true,
    dismissed: false,
    checking: false,
    status: 'available',
    availableBuildId: meta?.buildId ?? state.availableBuildId,
    availableVersion: meta?.version ?? state.availableVersion,
  });
}

function watchInstalling(worker: ServiceWorker | null | undefined): Promise<void> {
  if (!worker) return Promise.resolve();
  if (
    worker.state === 'installed' ||
    worker.state === 'redundant' ||
    worker.state === 'activated'
  ) {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      markAvailable();
    }
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      worker.removeEventListener('statechange', onState);
      resolve();
    }, INSTALLING_WAIT_MS);
    const onState = () => {
      if (
        worker.state === 'installed' ||
        worker.state === 'redundant' ||
        worker.state === 'activated'
      ) {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onState);
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          markAvailable();
        }
        resolve();
      }
    };
    worker.addEventListener('statechange', onState);
  });
}

function attachRegistrationWatchers(reg: ServiceWorkerRegistration) {
  swRegistration = reg;
  if (reg.waiting) markAvailable();
  if (reg.installing) void watchInstalling(reg.installing);
  reg.addEventListener('updatefound', () => {
    void watchInstalling(reg.installing);
  });
}

async function resolveRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (swRegistration) return swRegistration;
  if (!canUseSw()) return undefined;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) {
    attachRegistrationWatchers(existing);
    return existing;
  }
  const ready = await Promise.race([
    navigator.serviceWorker.ready.then((r) => r),
    new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 3_000)),
  ]);
  if (ready) attachRegistrationWatchers(ready);
  return ready;
}

async function checkRemoteVersionManifest(): Promise<{
  newer: boolean;
  buildId?: string;
  version?: string;
}> {
  if (import.meta.env.DEV || !isBrowser()) {
    return { newer: false };
  }
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'cache-control': 'no-cache' },
    });
    if (!res.ok) return { newer: false };
    const data = (await res.json()) as { buildId?: string; version?: string };
    if (
      data?.buildId &&
      typeof data.buildId === 'string' &&
      APP_BUILD_ID !== 'dev' &&
      data.buildId !== APP_BUILD_ID
    ) {
      return { newer: true, buildId: data.buildId, version: data.version };
    }
    return { newer: false, buildId: data?.buildId, version: data?.version };
  } catch {
    return { newer: false };
  }
}

async function clearAppShellCaches(): Promise<void> {
  if (!isBrowser() || !('caches' in window)) return;
  try {
    const keys = await caches.keys();
    // Only remove workbox app-shell precaches; preserve user's offline word packs & audio caches.
    const toDelete = keys.filter(
      (k) =>
        k.startsWith('workbox-precache') ||
        k.startsWith('workbox-runtime') ||
        k.includes('precache')
    );
    await Promise.all(toDelete.map((k) => caches.delete(k)));
  } catch {
    // ignore cache errors
  }
}

/**
 * Checks for a newer app build using BOTH:
 * 1) Cache-busted /version.json comparison (works even when a browser caches sw.js)
 * 2) Service worker update() + waiting/installing inspection
 */
export async function checkForUpdate(opts?: { silent?: boolean }): Promise<boolean> {
  if (!isBrowser()) return false;
  if (!navigator.onLine) {
    if (!opts?.silent) setState({ checking: false, status: 'offline' });
    return false;
  }
  if (inflightCheck) return inflightCheck;

  inflightCheck = (async () => {
    setState({ checking: true, ...(opts?.silent ? {} : { status: 'checking' as const }) });
    try {
      const versionResult = await checkRemoteVersionManifest();
      let swUpdateFound = false;

      if (canUseSw()) {
        const reg = await resolveRegistration();
        if (reg) {
          if (reg.waiting) {
            swUpdateFound = true;
          } else {
            try {
              const swRes = await fetch(`${swScriptUrl}?t=${Date.now()}`, {
                cache: 'no-store',
                headers: { 'cache-control': 'no-cache' },
              });
              if (swRes.ok) await reg.update();
            } catch {
              // ignore sw script probe failures
            }
            if (reg.installing) await watchInstalling(reg.installing);
            if (reg.waiting) swUpdateFound = true;
          }
        }
      }

      const now = Date.now();
      if (versionResult.newer || swUpdateFound || state.needRefresh) {
        setState({
          needRefresh: true,
          dismissed: false,
          checking: false,
          status: 'available',
          lastCheckedAt: now,
          availableBuildId: versionResult.buildId ?? state.availableBuildId,
          availableVersion: versionResult.version ?? state.availableVersion,
        });
        return true;
      }

      setState({
        checking: false,
        status: canUseSw() ? 'upToDate' : 'unsupported',
        lastCheckedAt: now,
      });
      return false;
    } catch {
      setState({
        checking: false,
        ...(opts?.silent ? {} : { status: navigator.onLine ? 'error' : 'offline' }),
      });
      return false;
    } finally {
      inflightCheck = null;
    }
  })();

  return inflightCheck;
}

/**
 * Activates any waiting service worker, clears stale app-shell precaches
 * (keeping IndexedDB progress, offline word packs, and audio intact), and reloads.
 */
export async function applyUpdate(): Promise<void> {
  if (!isBrowser() || state.updating) return;
  setState({ updating: true });

  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };

  if (canUseSw()) {
    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
    try {
      const reg = swRegistration ?? (await navigator.serviceWorker.getRegistration());
      if (reg?.waiting) {
        await updateSW?.(true);
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(reloadOnce, 1_500);
        return;
      }
      // If version.json detected a newer build but no SW was waiting yet, cleanly reset SW + precache.
      await clearAppShellCaches();
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          window.setTimeout(reloadOnce, 1_500);
          return;
        }
        await reg.unregister().catch(() => {});
      }
    } catch {
      // fall through to reload below
    }
  } else {
    await clearAppShellCaches();
  }

  window.setTimeout(reloadOnce, 300);
}

/**
 * Force-pulls the newest deployed version even if an old SW is stuck.
 * Never touches IndexedDB user progress, word packs, or audio caches.
 */
export async function forceRefreshApp(): Promise<void> {
  if (!isBrowser() || state.updating) return;
  setState({ updating: true });

  try {
    await clearAppShellCaches();
    if (canUseSw()) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // ignore cleanup errors and reload anyway
  }

  const url = new URL(window.location.href);
  url.searchParams.set('app_update', String(Date.now()));
  window.location.replace(url.toString());
}

export function dismissUpdateModal(): void {
  setState({ dismissed: true });
}

export function reopenUpdateModal(): void {
  if (state.needRefresh) {
    setState({ dismissed: false });
  }
}

/** Initializes service worker registration and automatic update checks once. */
export function initPwaUpdate(): void {
  if (initialized || !isBrowser()) return;
  initialized = true;

  // Clean up ?app_update=... param after a forced reload so URLs stay neat.
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('app_update')) {
      url.searchParams.delete('app_update');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore
  }

  if (canUseSw()) {
    updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        markAvailable();
      },
      onRegisteredSW(swUrl, reg) {
        if (swUrl) swScriptUrl = swUrl;
        if (reg) attachRegistrationWatchers(reg);
        void checkForUpdate({ silent: true });
      },
      onRegisterError() {
        setState({ status: 'error', checking: false });
      },
    });
  }

  // Always check version.json shortly after load even if SW isn't registered yet.
  window.setTimeout(() => {
    void checkForUpdate({ silent: true });
  }, 1_500);

  const maybeCheck = () => {
    const last = state.lastCheckedAt ?? 0;
    if (Date.now() - last >= AUTO_CHECK_THROTTLE_MS) {
      void checkForUpdate({ silent: true });
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') maybeCheck();
  });
  window.addEventListener('focus', maybeCheck);
  window.addEventListener('online', () => void checkForUpdate({ silent: true }));
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void checkForUpdate({ silent: true });
  }, PERIODIC_CHECK_MS);

  // If a hashed asset/chunk vanishes after a new deploy, immediately check and prompt to update.
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    if (state.needRefresh) {
      setState({ dismissed: false });
    } else {
      void checkForUpdate({ silent: true });
    }
  });
}
