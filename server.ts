import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Simple bounded in-memory MP3 cache for fast repeated pronunciation playback
const audioCache = new Map<string, Buffer>();
const MAX_CACHE_ENTRIES = 400;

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

async function fetchTtsChunk(chunk: string, langTag: string): Promise<Buffer | null> {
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
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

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

  app.get('/api/pronounce', async (req, res) => {
    const rawText = typeof req.query.text === 'string' ? req.query.text.trim() : '';
    const rawLocale = typeof req.query.locale === 'string' ? req.query.locale.toLowerCase() : 'us';
    const rawLang = typeof req.query.lang === 'string' ? req.query.lang.trim() : '';

    if (!rawText || rawText.length > 500) {
      res.status(400).json({ error: 'Invalid text parameter' });
      return;
    }

    const langTag = ALLOWED_TTS_LANGS.has(rawLang)
      ? rawLang
      : rawLocale === 'uk'
      ? 'en-GB'
      : 'en-US';
    const cacheKey = `${langTag}:${rawText}`;

    const cached = audioCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.setHeader('Content-Length', String(cached.length));
      res.send(cached);
      return;
    }

    const chunks = splitTextChunks(rawText);
    const buffers: Buffer[] = [];
    for (const chunk of chunks) {
      const part = await fetchTtsChunk(chunk, langTag);
      if (!part) {
        res.status(502).json({ error: 'Audio service unavailable' });
        return;
      }
      buffers.push(part);
    }

    const combined = Buffer.concat(buffers);
    if (audioCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey) audioCache.delete(oldestKey);
    }
    audioCache.set(cacheKey, combined);

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.setHeader('Content-Length', String(combined.length));
    res.send(combined);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-ws-client',
          transform(code, id) {
            if (!id.includes('vite/dist/client/client.mjs')) return null;
            return {
              code: code
                .replace('await wsTransport.connect(handlers);', 'return;')
                .replace('wsTransport.send(data);', 'return;')
                .replace('await wsTransport.disconnect();', 'return;'),
              map: null,
            };
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`joy server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
