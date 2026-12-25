import {
  generateSalt,
  hashPassword,
  signJwt,
  verifyJwt,
  verifyPassword,
} from './auth';

export interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
}

const MAX_SYNC_BODY_BYTES = 6 * 1024 * 1024;
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const MAX_RECORD_BYTES = 100 * 1024;
const MAX_BATCH_SIZE = 50;

const LIMITS = {
  register: { max: 5, windowMs: 60 * 60_000 },
  login: { max: 20, windowMs: 10 * 60_000 },
  sync: { max: 120, windowMs: 60 * 60_000 },
  pronounce: { max: 120, windowMs: 10 * 60_000 },
} as const;

type LimitName = keyof typeof LIMITS;

const ALLOWED_TTS_LANGS = new Set([
  'en-US',
  'en-GB',
  'de-DE',
  'de-AT',
  'es-ES',
  'es-MX',
  'fr-FR',
  'fr-CA',
  'tr-TR',
  'ar-SA',
  'it-IT',
  'pt-BR',
  'ja-JP',
  'ko-KR',
  'ru-RU',
]);

function resolveCorsHeaders(
  request: Request,
  allowedOriginsEnv: string | undefined,
  isLocalDev: boolean
): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowedList = (allowedOriginsEnv || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const isLocalOrigin =
    isLocalDev &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  const allowOrigin =
    origin && (allowedList.includes(origin) || isLocalOrigin)
      ? origin
      : allowedList[0] || '';

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function resolveJwtSecret(env: Env, url: URL): string | null {
  if (env.JWT_SECRET && env.JWT_SECRET.trim().length > 0) {
    return env.JWT_SECRET.trim();
  }
  const isLocalDev =
    env.ENVIRONMENT === 'development' ||
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1';
  return isLocalDev ? 'zabanjo-dev-secret-local-only' : null;
}

function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function allowRateLimit(
  env: Env,
  name: LimitName,
  bucketSuffix: string
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const { max, windowMs } = LIMITS[name];
  const now = Date.now();
  const key = `${name}|${bucketSuffix}`;
  const row = await env.DB.prepare(
    'SELECT window_start, hits FROM rate_limits WHERE bucket = ?'
  )
    .bind(key)
    .first<{ window_start: number; hits: number }>();

  if (!row || now - row.window_start >= windowMs) {
    await env.DB.prepare(
      `INSERT INTO rate_limits (bucket, window_start, hits)
       VALUES (?, ?, 1)
       ON CONFLICT (bucket) DO UPDATE SET window_start = excluded.window_start, hits = 1`
    )
      .bind(key, now)
      .run();
    return { ok: true };
  }

  if (row.hits >= max) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)),
    };
  }

  await env.DB.prepare('UPDATE rate_limits SET hits = hits + 1 WHERE bucket = ?')
    .bind(key)
    .run();
  return { ok: true };
}

async function readJsonSafely(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const clHeader = request.headers.get('Content-Length');
  if (clHeader !== null && Number(clHeader) > maxBytes) {
    return { ok: false, status: 413, error: 'حجم درخواست بیش از سقف مجاز است.' };
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: false, status: 400, error: 'بدنهٔ درخواست خالی است.' };
  }

  let total = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 413, error: 'حجم درخواست بیش از سقف مجاز است.' };
    }
    chunks.push(value);
  }

  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }

  try {
    return { ok: true, data: JSON.parse(new TextDecoder().decode(buf)) };
  } catch {
    return { ok: false, status: 400, error: 'فرمت JSON نامعتبر است.' };
  }
}

function parseEpochMs(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.min(Math.floor(value), Date.now() + 24 * 60 * 60 * 1000);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(parsed, Date.now() + 24 * 60 * 60 * 1000);
    }
  }
  return fallback;
}

function splitTextChunks(input: string, maxLen = 175): string[] {
  const clean = input.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if ((current + ' ' + s).trim().length <= maxLen) {
      current = (current + ' ' + s).trim();
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        const words = s.split(' ');
        let buf = '';
        for (const w of words) {
          if ((buf + ' ' + w).trim().length <= maxLen) {
            buf = (buf + ' ' + w).trim();
          } else {
            if (buf) chunks.push(buf);
            buf = w.slice(0, maxLen);
          }
        }
        current = buf;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

async function fetchTtsChunk(chunk: string, langTag: string): Promise<Uint8Array | null> {
  const url = new URL('https://translate.google.com/translate_tts');
  url.searchParams.set('ie', 'UTF-8');
  url.searchParams.set('client', 'tw-ob');
  url.searchParams.set('tl', langTag);
  url.searchParams.set('q', chunk);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('audio') && !ct.includes('mpeg') && !ct.includes('octet-stream')) {
      return null;
    }
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function handlePronounce(
  request: Request,
  env: Env,
  url: URL,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const rawText = (url.searchParams.get('text') || '').trim();
  const rawLocale = (url.searchParams.get('locale') || 'us').toLowerCase();
  const rawLang = (url.searchParams.get('lang') || '').trim();

  if (!rawText || rawText.length > 500) {
    return new Response(JSON.stringify({ error: 'Invalid text parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
    });
  }

  const langTag = ALLOWED_TTS_LANGS.has(rawLang)
    ? rawLang
    : rawLocale === 'uk'
    ? 'en-GB'
    : 'en-US';

  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheUrl = new URL('https://cache.zabanjo.internal/pronounce');
  cacheUrl.searchParams.set('lang', langTag);
  cacheUrl.searchParams.set('text', rawText);
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const outHeaders = new Headers(cached.headers);
        for (const [k, v] of Object.entries(corsHeaders)) outHeaders.set(k, v);
        return new Response(cached.body, { status: 200, headers: outHeaders });
      }
    } catch {
      // continue without edge cache
    }
  }

  const limit = await allowRateLimit(env, 'pronounce', clientIp(request)).catch(() => ({
    ok: true as const,
  }));
  if (!limit.ok) {
    return new Response(JSON.stringify({ error: 'Too many pronunciation requests' }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(limit.retryAfter),
        ...corsHeaders,
      },
    });
  }

  const chunks = splitTextChunks(rawText);
  const parts: Uint8Array[] = [];
  let totalLen = 0;
  for (const chunk of chunks) {
    const part = await fetchTtsChunk(chunk, langTag);
    if (!part) {
      return new Response(JSON.stringify({ error: 'Audio service unavailable' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      });
    }
    parts.push(part);
    totalLen += part.byteLength;
  }

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const p of parts) {
    combined.set(p, offset);
    offset += p.byteLength;
  }

  const responseToCache = new Response(combined, {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'public, max-age=604800',
      'Content-Length': String(combined.byteLength),
    },
  });

  if (cache) {
    await cache.put(cacheKey, responseToCache.clone()).catch(() => {});
  }

  const outHeaders = new Headers(responseToCache.headers);
  for (const [k, v] of Object.entries(corsHeaders)) outHeaders.set(k, v);
  return new Response(combined, { status: 200, headers: outHeaders });
}

interface SyncPayload {
  user_settings?: unknown[];
  user_word_progress?: unknown[];
  user_word_notes?: unknown[];
  review_events?: unknown[];
  saved_phrases?: unknown[];
  sessions?: unknown[];
  mission_attempts?: unknown[];
}

async function runBatched(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += MAX_BATCH_SIZE) {
    await db.batch(stmts.slice(i, i + MAX_BATCH_SIZE));
  }
}

function safeParseRows<T>(rows: { data_json: string }[] | undefined): T[] {
  if (!rows) return [];
  const out: T[] = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(r.data_json) as T);
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

async function fetchUserSnapshot(db: D1Database, userId: string) {
  const results = await db.batch([
    db.prepare('SELECT data_json FROM user_settings WHERE user_id = ?').bind(userId),
    db.prepare('SELECT data_json FROM user_word_progress WHERE user_id = ?').bind(userId),
    db.prepare('SELECT data_json FROM user_word_notes WHERE user_id = ?').bind(userId),
    db.prepare('SELECT data_json FROM review_events WHERE user_id = ? ORDER BY created_at ASC').bind(userId),
    db.prepare('SELECT data_json FROM saved_phrases WHERE user_id = ?').bind(userId),
    db.prepare('SELECT data_json FROM sessions WHERE user_id = ?').bind(userId),
    db.prepare('SELECT data_json FROM mission_attempts WHERE user_id = ? ORDER BY created_at ASC').bind(userId),
  ]);

  return {
    backup_version: 1,
    synced_at: new Date().toISOString(),
    user_settings: safeParseRows(results[0].results as { data_json: string }[]),
    user_word_progress: safeParseRows(results[1].results as { data_json: string }[]),
    user_word_notes: safeParseRows(results[2].results as { data_json: string }[]),
    review_events: safeParseRows(results[3].results as { data_json: string }[]),
    saved_phrases: safeParseRows(results[4].results as { data_json: string }[]),
    sessions: safeParseRows(results[5].results as { data_json: string }[]),
    mission_attempts: safeParseRows(results[6].results as { data_json: string }[]),
  };
}

function serializeBounded(record: unknown): string | null {
  try {
    const s = JSON.stringify(record);
    return s.length <= MAX_RECORD_BYTES ? s : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const isLocalDev =
      env.ENVIRONMENT === 'development' ||
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1';
    const corsHeaders = resolveCorsHeaders(request, env.ALLOWED_ORIGINS, isLocalDev);

    const makeJson = (data: unknown, status = 200, isPrivate = false): Response => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json; charset=utf-8',
        ...corsHeaders,
      };
      if (isPrivate) headers['Cache-Control'] = 'no-store';
      return new Response(JSON.stringify(data), { status, headers });
    };

    const makeErr = (message: string, status = 400, extra?: Record<string, unknown>): Response =>
      makeJson({ error: message, ...extra }, status, true);

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (method === 'GET' && url.pathname === '/api/health') {
      return makeJson({ ok: true, provider: 'cloudflare-worker', service: 'zabanjo-api' }, 200, true);
    }

    if (method === 'GET' && url.pathname === '/api/pronounce') {
      return handlePronounce(request, env, url, corsHeaders);
    }

    const secret = resolveJwtSecret(env, url);
    if (!secret) {
      return makeErr('پیکربندی امنیتی سرور ناقص است (JWT_SECRET تنظیم نشده است).', 500);
    }

    const getAuthUser = async () => {
      const auth = request.headers.get('Authorization');
      if (!auth || !auth.startsWith('Bearer ')) return null;
      const token = auth.slice(7).trim();
      if (!token) return null;
      const claims = await verifyJwt(token, secret);
      if (!claims) return null;

      const userRow = await env.DB.prepare(
        'SELECT id, email, name, token_version FROM users WHERE id = ?'
      )
        .bind(claims.userId)
        .first<{ id: string; email: string; name: string; token_version: number | null }>();
      if (!userRow) return null;

      const expectedVer = userRow.token_version ?? 0;
      const tokenVer = claims.ver ?? 0;
      if (tokenVer !== expectedVer) return null;

      return {
        userId: userRow.id,
        email: userRow.email,
        name: userRow.name,
        tokenVersion: expectedVer,
      };
    };

    try {
      if (method === 'POST' && url.pathname === '/api/auth/register') {
        const limit = await allowRateLimit(env, 'register', clientIp(request));
        if (!limit.ok) {
          return makeErr('تعداد تلاش‌های ثبت‌نام بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.', 429, {
            retryAfter: limit.retryAfter,
          });
        }

        const parsed = await readJsonSafely(request, MAX_AUTH_BODY_BYTES);
        if (!parsed.ok) return makeErr(parsed.error, parsed.status);

        const body = parsed.data as {
          email?: unknown;
          password?: unknown;
          name?: unknown;
          website?: unknown;
        };

        if (typeof body?.website === 'string' && body.website.trim().length > 0) {
          return makeErr('درخواست نامعتبر است.', 400);
        }

        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        const name =
          typeof body?.name === 'string' && body.name.trim().length > 0
            ? body.name.trim().slice(0, 60)
            : email.split('@')[0] || 'کاربر';

        if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return makeErr('ایمیل واردشده معتبر نیست.', 400);
        }
        if (password.length < 6 || password.length > 200) {
          return makeErr('رمز عبور باید حداقل ۶ کاراکتر باشد.', 400);
        }

        const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
          .bind(email)
          .first<{ id: string }>();
        if (existing) {
          return makeErr('این ایمیل قبلاً ثبت شده است. وارد حساب خود شوید.', 409);
        }

        const userId = crypto.randomUUID();
        const salt = generateSalt();
        const passwordHash = await hashPassword(password, salt);
        const now = Date.now();

        await env.DB.prepare(
          `INSERT INTO users (id, email, password_hash, salt, name, token_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
        )
          .bind(userId, email, passwordHash, salt, name, now, now)
          .run();

        const token = await signJwt({ userId, email, name, ver: 0 }, secret);
        return makeJson({ token, user: { id: userId, email, name } }, 201, true);
      }

      if (method === 'POST' && url.pathname === '/api/auth/login') {
        const limit = await allowRateLimit(env, 'login', clientIp(request));
        if (!limit.ok) {
          return makeErr('تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.', 429, {
            retryAfter: limit.retryAfter,
          });
        }

        const parsed = await readJsonSafely(request, MAX_AUTH_BODY_BYTES);
        if (!parsed.ok) return makeErr(parsed.error, parsed.status);

        const body = parsed.data as { email?: unknown; password?: unknown };
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body?.password === 'string' ? body.password : '';

        if (!email || !password) {
          return makeErr('ایمیل و رمز عبور را وارد کنید.', 400);
        }

        const userRow = await env.DB.prepare(
          'SELECT id, email, password_hash, salt, name, token_version FROM users WHERE email = ?'
        )
          .bind(email)
          .first<{
            id: string;
            email: string;
            password_hash: string;
            salt: string;
            name: string;
            token_version: number | null;
          }>();

        if (!userRow) {
          return makeErr('ایمیل یا رمز عبور نادرست است.', 401);
        }

        const ok = await verifyPassword(password, userRow.salt, userRow.password_hash);
        if (!ok) {
          return makeErr('ایمیل یا رمز عبور نادرست است.', 401);
        }

        const ver = userRow.token_version ?? 0;
        const token = await signJwt(
          { userId: userRow.id, email: userRow.email, name: userRow.name, ver },
          secret
        );
        return makeJson(
          {
            token,
            user: { id: userRow.id, email: userRow.email, name: userRow.name },
          },
          200,
          true
        );
      }

      if (method === 'POST' && url.pathname === '/api/auth/logout-all') {
        const user = await getAuthUser();
        if (!user) return makeErr('نشست کاربری نامعتبر است.', 401);

        await env.DB.prepare(
          'UPDATE users SET token_version = COALESCE(token_version, 0) + 1, updated_at = ? WHERE id = ?'
        )
          .bind(Date.now(), user.userId)
          .run();

        return makeJson({ ok: true }, 200, true);
      }

      if (method === 'GET' && url.pathname === '/api/auth/me') {
        const user = await getAuthUser();
        if (!user) return makeErr('نشست کاربری نامعتبر است.', 401);
        return makeJson(
          { user: { id: user.userId, email: user.email, name: user.name } },
          200,
          true
        );
      }

      if (method === 'GET' && url.pathname === '/api/sync') {
        const user = await getAuthUser();
        if (!user) return makeErr('برای دریافت اطلاعات وارد حساب کلادفلر شوید.', 401);

        const snapshot = await fetchUserSnapshot(env.DB, user.userId);
        return makeJson(snapshot, 200, true);
      }

      if (method === 'POST' && url.pathname === '/api/sync') {
        const user = await getAuthUser();
        if (!user) return makeErr('برای همگام‌سازی وارد حساب کلادفلر شوید.', 401);

        const limit = await allowRateLimit(env, 'sync', user.userId);
        if (!limit.ok) {
          return makeErr('تعداد درخواست‌های همگام‌سازی بیش از حد مجاز است.', 429, {
            retryAfter: limit.retryAfter,
          });
        }

        const parsed = await readJsonSafely(request, MAX_SYNC_BODY_BYTES);
        if (!parsed.ok) return makeErr(parsed.error, parsed.status);

        const body = parsed.data as SyncPayload;
        if (!body || typeof body !== 'object') {
          return makeErr('دادهٔ همگام‌سازی نامعتبر است.', 400);
        }

        const now = Date.now();
        const stmts: D1PreparedStatement[] = [];

        if (Array.isArray(body.user_settings) && body.user_settings.length > 0) {
          const settings = body.user_settings[0] as Record<string, unknown>;
          const jsonStr = serializeBounded(settings);
          if (jsonStr) {
            const ts = parseEpochMs(
              settings.updated_at ?? settings.last_sync_at,
              0
            );
            stmts.push(
              env.DB.prepare(
                `INSERT INTO user_settings (user_id, data_json, updated_at)
                 VALUES (?, ?, ?)
                 ON CONFLICT (user_id) DO UPDATE SET
                   data_json = excluded.data_json,
                   updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= user_settings.updated_at`
              ).bind(user.userId, jsonStr, ts)
            );
          }
        }

        if (Array.isArray(body.user_word_progress)) {
          const upsert = env.DB.prepare(
            `INSERT INTO user_word_progress (user_id, word_id, data_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (user_id, word_id) DO UPDATE SET
               data_json = excluded.data_json,
               updated_at = excluded.updated_at
             WHERE excluded.updated_at >= user_word_progress.updated_at`
          );
          for (const item of body.user_word_progress) {
            const rec = item as Record<string, unknown>;
            const wordId = Number(rec?.word_id);
            if (!Number.isSafeInteger(wordId) || wordId <= 0) continue;
            const jsonStr = serializeBounded(rec);
            if (!jsonStr) continue;
            stmts.push(upsert.bind(user.userId, wordId, jsonStr, parseEpochMs(rec.updated_at, now)));
          }
        }

        if (Array.isArray(body.user_word_notes)) {
          const upsert = env.DB.prepare(
            `INSERT INTO user_word_notes (user_id, word_id, data_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (user_id, word_id) DO UPDATE SET
               data_json = excluded.data_json,
               updated_at = excluded.updated_at
             WHERE excluded.updated_at >= user_word_notes.updated_at`
          );
          for (const item of body.user_word_notes) {
            const rec = item as Record<string, unknown>;
            const wordId = Number(rec?.word_id);
            if (!Number.isSafeInteger(wordId) || wordId <= 0) continue;
            const jsonStr = serializeBounded(rec);
            if (!jsonStr) continue;
            stmts.push(upsert.bind(user.userId, wordId, jsonStr, parseEpochMs(rec.updated_at, now)));
          }
        }

        if (Array.isArray(body.review_events)) {
          const insert = env.DB.prepare(
            `INSERT OR IGNORE INTO review_events (user_id, id, data_json, created_at)
             VALUES (?, ?, ?, ?)`
          );
          for (const item of body.review_events) {
            const rec = item as Record<string, unknown>;
            const id = typeof rec?.id === 'string' ? rec.id.trim() : '';
            if (!id || id.length > 160) continue;
            const jsonStr = serializeBounded({ ...rec, synced: true });
            if (!jsonStr) continue;
            stmts.push(insert.bind(user.userId, id, jsonStr, parseEpochMs(rec.created_at, now)));
          }
        }

        if (Array.isArray(body.saved_phrases)) {
          const upsert = env.DB.prepare(
            `INSERT INTO saved_phrases (user_id, id, data_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (user_id, id) DO UPDATE SET
               data_json = excluded.data_json,
               updated_at = excluded.updated_at
             WHERE excluded.updated_at >= saved_phrases.updated_at`
          );
          for (const item of body.saved_phrases) {
            const rec = item as Record<string, unknown>;
            const id = typeof rec?.id === 'string' ? rec.id.trim() : '';
            if (!id || id.length > 160) continue;
            const jsonStr = serializeBounded(rec);
            if (!jsonStr) continue;
            stmts.push(
              upsert.bind(
                user.userId,
                id,
                jsonStr,
                parseEpochMs(rec.last_practiced_at ?? rec.created_at, now)
              )
            );
          }
        }

        if (Array.isArray(body.sessions)) {
          const upsert = env.DB.prepare(
            `INSERT INTO sessions (user_id, id, data_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (user_id, id) DO UPDATE SET
               data_json = excluded.data_json,
               updated_at = excluded.updated_at
             WHERE excluded.updated_at >= sessions.updated_at`
          );
          for (const item of body.sessions) {
            const rec = item as Record<string, unknown>;
            const id = typeof rec?.id === 'string' ? rec.id.trim() : '';
            if (!id || id.length > 160) continue;
            const jsonStr = serializeBounded(rec);
            if (!jsonStr) continue;
            stmts.push(
              upsert.bind(
                user.userId,
                id,
                jsonStr,
                parseEpochMs(rec.ended_at ?? rec.paused_at ?? rec.started_at, now)
              )
            );
          }
        }

        if (Array.isArray(body.mission_attempts)) {
          const insert = env.DB.prepare(
            `INSERT OR IGNORE INTO mission_attempts (user_id, id, data_json, created_at)
             VALUES (?, ?, ?, ?)`
          );
          for (const item of body.mission_attempts) {
            const rec = item as Record<string, unknown>;
            const id = typeof rec?.id === 'string' ? rec.id.trim() : '';
            if (!id || id.length > 160) continue;
            const jsonStr = serializeBounded(rec);
            if (!jsonStr) continue;
            stmts.push(insert.bind(user.userId, id, jsonStr, parseEpochMs(rec.created_at, now)));
          }
        }

        if (stmts.length > 0) {
          await runBatched(env.DB, stmts);
        }

        const snapshot = await fetchUserSnapshot(env.DB, user.userId);
        return makeJson(snapshot, 200, true);
      }

      return makeErr('مسیر مورد نظر یافت نشد.', 404);
    } catch (err) {
      console.error('Worker error:', err);
      return makeErr('خطای داخلی سرور رخ داد.', 500);
    }
  },
};
