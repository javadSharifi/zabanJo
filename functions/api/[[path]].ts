// Proxy /api/* to the Worker so the app only needs one origin (works where *.workers.dev is blocked).
const DEFAULT_UPSTREAM = 'https://zabanjo-api.mohammadjavadsharifi98.workers.dev';
const MAX_PROXY_BODY_BYTES = 6 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 25_000;

export const onRequest = async ({
  request,
  env,
}: {
  request: Request;
  env?: { WORKER_URL?: string };
}): Promise<Response> => {
  const url = new URL(request.url);
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null && Number(contentLength) > MAX_PROXY_BODY_BYTES) {
    return new Response(JSON.stringify({ error: 'حجم درخواست بیش از سقف مجاز است.' }), {
      status: 413,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const upstream = (env?.WORKER_URL || DEFAULT_UPSTREAM).trim().replace(/\/+$/, '');
  const target = upstream + url.pathname + url.search;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

  const forwardHeaders = new Headers();
  for (const name of [
    'authorization',
    'content-type',
    'content-encoding',
    'accept',
    'accept-encoding',
    'origin',
  ]) {
    const val = request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }

  try {
    const res = await fetch(target, {
      method: request.method,
      headers: forwardHeaders,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      signal: controller.signal,
    });

    const outHeaders = new Headers(res.headers);
    outHeaders.delete('content-encoding');
    outHeaders.delete('content-length');
    const isCacheable = url.pathname === '/api/pronounce';
    if (!isCacheable) {
      outHeaders.set('Cache-Control', 'no-store');
    } else if (!outHeaders.has('Cache-Control')) {
      outHeaders.set('Cache-Control', 'public, max-age=604800');
    }
    return new Response(res.body, {
      status: res.status,
      headers: outHeaders,
    });
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'AbortError';
    return new Response(
      JSON.stringify({
        error: isTimeout ? 'پاسخ سرور بیش از حد طول کشید.' : 'خطا در اتصال به سرور ابری.',
      }),
      {
        status: isTimeout ? 504 : 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  } finally {
    clearTimeout(timer);
  }
};
