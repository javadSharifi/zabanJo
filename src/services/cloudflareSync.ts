import { db } from '../data/db';
import {
  MissionAttemptRecord,
  ReviewEvent,
  SavedPhrase,
  SessionRecord,
  UserSettings,
  UserWordNote,
  UserWordProgress,
} from '../types';

export const CF_AUTH_TOKEN_KEY = 'zabanjo_cf_token_v1';
export const CF_AUTH_USER_KEY = 'zabanjo_cf_user_v1';
export const CF_LAST_SYNCED_KEY = 'zabanjo_cf_last_synced_v1';
export const CF_API_URL_KEY = 'zabanjo_cf_api_url_v1';

// Short optimistic Undo window lock prevents pushing an append-only review_event
// to the server while the Undo toast is still active. Always auto-releases within MAX_UNDO_LOCK_MS.
const MAX_UNDO_LOCK_MS = 5500;
let undoSyncLockUntilMs = 0;
let undoSyncLockTimer: ReturnType<typeof setTimeout> | null = null;

export function beginUndoSyncLock(durationMs = 5000): void {
  const clamped = Math.min(MAX_UNDO_LOCK_MS, Math.max(0, durationMs));
  const until = Date.now() + clamped;
  if (until > undoSyncLockUntilMs) {
    undoSyncLockUntilMs = until;
  }
  if (undoSyncLockTimer !== null) {
    clearTimeout(undoSyncLockTimer);
  }
  const handle = setTimeout(() => {
    undoSyncLockUntilMs = 0;
    undoSyncLockTimer = null;
  }, Math.max(0, undoSyncLockUntilMs - Date.now()));
  if (typeof handle === 'object' && handle !== null && 'unref' in handle && typeof handle.unref === 'function') {
    handle.unref();
  }
  undoSyncLockTimer = handle;
}

export function clearUndoSyncLock(): void {
  undoSyncLockUntilMs = 0;
  if (undoSyncLockTimer !== null) {
    clearTimeout(undoSyncLockTimer);
    undoSyncLockTimer = null;
  }
}

export function isUndoSyncLocked(nowMs = Date.now()): boolean {
  return nowMs < undoSyncLockUntilMs;
}

export async function waitForUndoSyncLock(): Promise<void> {
  const remaining = Math.min(MAX_UNDO_LOCK_MS, undoSyncLockUntilMs - Date.now());
  if (remaining <= 0) {
    clearUndoSyncLock();
    return;
  }
  await new Promise<void>((resolve) => {
    const h = setTimeout(() => {
      clearUndoSyncLock();
      resolve();
    }, remaining);
    if (typeof h === 'object' && h !== null && 'unref' in h && typeof h.unref === 'function') {
      h.unref();
    }
  });
}

export interface CloudUser {
  id: string;
  email: string;
  name: string;
}

export interface CloudSyncSnapshot {
  backup_version: number;
  synced_at: string;
  user_settings: UserSettings[];
  user_word_progress: UserWordProgress[];
  user_word_notes: UserWordNote[];
  review_events: ReviewEvent[];
  saved_phrases: SavedPhrase[];
  sessions: SessionRecord[];
  mission_attempts: MissionAttemptRecord[];
}

function isAllowedApiUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export function getCloudApiBaseUrl(): string {
  try {
    const custom = (localStorage.getItem(CF_API_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (custom && isAllowedApiUrl(custom)) return custom;
  } catch {
    // ignore storage errors
  }
  const envUrl = (import.meta.env.VITE_CLOUDFLARE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (envUrl && isAllowedApiUrl(envUrl)) return envUrl;
  // Default: same-origin /api/* (proxied by Pages Functions functions/api/[[path]].ts)
  return '';
}

export function getStoredCloudToken(): string | null {
  try {
    const t = localStorage.getItem(CF_AUTH_TOKEN_KEY);
    return t && t.trim() ? t.trim() : null;
  } catch {
    return null;
  }
}

export function getStoredCloudUser(): CloudUser | null {
  try {
    const raw = localStorage.getItem(CF_AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudUser;
    return parsed?.id && parsed?.email ? parsed : null;
  } catch {
    return null;
  }
}

export function getLastCloudSyncedAt(): string | null {
  try {
    return localStorage.getItem(CF_LAST_SYNCED_KEY) || null;
  } catch {
    return null;
  }
}

function saveAuth(token: string, user: CloudUser): void {
  try {
    localStorage.setItem(CF_AUTH_TOKEN_KEY, token);
    localStorage.setItem(CF_AUTH_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

function saveLastSynced(iso: string): void {
  try {
    localStorage.setItem(CF_LAST_SYNCED_KEY, iso);
  } catch {
    // ignore storage errors
  }
}

export function clearCloudSession(): void {
  try {
    localStorage.removeItem(CF_AUTH_TOKEN_KEY);
    localStorage.removeItem(CF_AUTH_USER_KEY);
    localStorage.removeItem(CF_LAST_SYNCED_KEY);
  } catch {
    // ignore storage errors
  }
}

async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const base = getCloudApiBaseUrl();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.auth) {
    const token = getStoredCloudToken();
    if (!token) {
      throw new Error('ابتدا وارد حساب کلادفلر شوید.');
    }
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('اتصال به سرور کلادفلر برقرار نشد. اینترنت خود را بررسی کنید.');
  }

  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) {
    if (res.status === 401 && options.auth) {
      clearCloudSession();
    }
    throw new Error(data?.error || `خطا در ارتباط با سرور (${res.status})`);
  }
  return data as T;
}

export async function registerCloudAccount(
  email: string,
  password: string,
  name: string
): Promise<CloudUser> {
  const data = await apiRequest<{ token: string; user: CloudUser }>('/api/auth/register', {
    method: 'POST',
    body: { email, password, name },
  });
  saveAuth(data.token, data.user);
  return data.user;
}

export async function loginCloudAccount(
  email: string,
  password: string
): Promise<CloudUser> {
  const data = await apiRequest<{ token: string; user: CloudUser }>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  saveAuth(data.token, data.user);
  return data.user;
}

function toMs(iso?: string | null): number {
  if (!iso) return 0;
  const n = Date.parse(iso);
  return Number.isFinite(n) ? n : 0;
}

async function mergeSnapshotIntoDb(snapshot: CloudSyncSnapshot): Promise<{
  progressCount: number;
  notesCount: number;
  eventsCount: number;
}> {
  const remoteProgress = Array.isArray(snapshot.user_word_progress) ? snapshot.user_word_progress : [];
  const remoteNotes = Array.isArray(snapshot.user_word_notes) ? snapshot.user_word_notes : [];
  const remoteEvents = Array.isArray(snapshot.review_events) ? snapshot.review_events : [];
  const remotePhrases = Array.isArray(snapshot.saved_phrases) ? snapshot.saved_phrases : [];
  const remoteSessions = Array.isArray(snapshot.sessions) ? snapshot.sessions : [];
  const remoteMissions = Array.isArray(snapshot.mission_attempts) ? snapshot.mission_attempts : [];
  const remoteSettings = Array.isArray(snapshot.user_settings) ? snapshot.user_settings : [];

  await db.transaction(
    'rw',
    [
      db.user_settings,
      db.user_word_progress,
      db.user_word_notes,
      db.review_events,
      db.saved_phrases,
      db.sessions,
      db.mission_attempts,
    ],
    async () => {
      if (remoteSettings.length > 0) {
        const remote = remoteSettings[0];
        const local = await db.user_settings.get('default');
        const remoteActive = new Set(remote.active_days || []);
        const localActive = new Set(local?.active_days || []);
        const mergedDays = Array.from(new Set([...localActive, ...remoteActive])).sort();
        if (!local) {
          await db.user_settings.put({
            ...remote,
            id: 'default',
            active_days: mergedDays,
            last_sync_at: snapshot.synced_at,
          });
        } else {
          const remoteTs = toMs(remote.updated_at ?? remote.last_sync_at);
          const localTs = toMs(local.updated_at ?? local.last_sync_at);
          const useRemote = remoteTs >= localTs && (remoteTs > 0 || localTs === 0);
          const mergedFreeReviewDays: Record<string, string> = {
            ...(local.leitner_free_review_days ?? {}),
          };
          for (const [courseId, day] of Object.entries(remote.leitner_free_review_days ?? {})) {
            if (!mergedFreeReviewDays[courseId] || day > mergedFreeReviewDays[courseId]) {
              mergedFreeReviewDays[courseId] = day;
            }
          }
          await db.user_settings.put({
            ...(useRemote ? { ...local, ...remote } : local),
            id: 'default',
            active_days: mergedDays,
            leitner_free_review_days: mergedFreeReviewDays,
            return_days_count: Math.max(local.return_days_count || 0, remote.return_days_count || 0),
            last_sync_at: snapshot.synced_at,
          });
        }
      }

      if (remoteProgress.length > 0) {
        const localAll = await db.user_word_progress.toArray();
        const localMap = new Map(localAll.map((p) => [p.word_id, p]));
        const toPut: UserWordProgress[] = [];
        for (const r of remoteProgress) {
          const l = localMap.get(r.word_id);
          if (!l || toMs(r.updated_at) >= toMs(l.updated_at)) {
            toPut.push(r);
          }
        }
        if (toPut.length > 0) await db.user_word_progress.bulkPut(toPut);
      }

      if (remoteNotes.length > 0) {
        const localAll = await db.user_word_notes.toArray();
        const localMap = new Map(localAll.map((n) => [n.word_id, n]));
        const toPut: UserWordNote[] = [];
        for (const r of remoteNotes) {
          const l = localMap.get(r.word_id);
          if (!l || toMs(r.updated_at) >= toMs(l.updated_at)) {
            toPut.push(r);
          }
        }
        if (toPut.length > 0) await db.user_word_notes.bulkPut(toPut);
      }

      if (remoteEvents.length > 0) {
        const normalized = remoteEvents.map((e) => ({ ...e, synced: true }));
        await db.review_events.bulkPut(normalized);
      }

      if (remotePhrases.length > 0) {
        const localAll = await db.saved_phrases.toArray();
        const localMap = new Map(localAll.map((p) => [p.id, p]));
        const toPut: SavedPhrase[] = [];
        for (const r of remotePhrases) {
          const l = localMap.get(r.id);
          const rTs = toMs(r.updated_at ?? r.last_practiced_at ?? r.created_at);
          const lTs = l ? toMs(l.updated_at ?? l.last_practiced_at ?? l.created_at) : 0;
          if (!l || rTs >= lTs) {
            toPut.push(r);
          }
        }
        if (toPut.length > 0) await db.saved_phrases.bulkPut(toPut);
      }

      if (remoteSessions.length > 0) {
        const localAll = await db.sessions.toArray();
        const localMap = new Map(localAll.map((s) => [s.id, s]));
        const toPut: SessionRecord[] = [];
        for (const r of remoteSessions) {
          const l = localMap.get(r.id);
          const rTs = toMs(r.ended_at ?? r.paused_at ?? r.started_at);
          const lTs = l ? toMs(l.ended_at ?? l.paused_at ?? l.started_at) : 0;
          if (!l || rTs >= lTs) {
            toPut.push(r);
          }
        }
        if (toPut.length > 0) await db.sessions.bulkPut(toPut);
      }

      if (remoteMissions.length > 0) {
        await db.mission_attempts.bulkPut(remoteMissions);
      }
    }
  );

  return {
    progressCount: remoteProgress.length,
    notesCount: remoteNotes.length,
    eventsCount: remoteEvents.length,
  };
}

export async function syncWithCloudflare(options?: {
  pullFirst?: boolean;
}): Promise<{
  syncedAt: string;
  progressCount: number;
  notesCount: number;
  eventsCount: number;
}> {
  await waitForUndoSyncLock();

  if (options?.pullFirst) {
    const remoteFirst = await apiRequest<CloudSyncSnapshot>('/api/sync', {
      method: 'GET',
      auth: true,
    });
    await mergeSnapshotIntoDb(remoteFirst);
  }

  const [settings, progress, notes, events, phrases, sessions, missions, queueKeys] =
    await Promise.all([
      db.user_settings.toArray(),
      db.user_word_progress.toArray(),
      db.user_word_notes.toArray(),
      db.review_events.toArray(),
      db.saved_phrases.toArray(),
      db.sessions.toArray(),
      db.mission_attempts.toArray(),
      db.sync_queue.toCollection().primaryKeys(),
    ]);

  const snapshot = await apiRequest<CloudSyncSnapshot>('/api/sync', {
    method: 'POST',
    auth: true,
    body: {
      user_settings: settings,
      user_word_progress: progress,
      user_word_notes: notes,
      review_events: events,
      saved_phrases: phrases,
      sessions,
      mission_attempts: missions,
    },
  });

  const merged = await mergeSnapshotIntoDb(snapshot);
  if (queueKeys.length > 0) {
    await db.sync_queue.bulkDelete(queueKeys);
  }
  saveLastSynced(snapshot.synced_at);

  return {
    syncedAt: snapshot.synced_at,
    ...merged,
  };
}

export async function checkCloudflareHealth(): Promise<boolean> {
  try {
    const res = await apiRequest<{ ok: boolean }>('/api/health');
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}
