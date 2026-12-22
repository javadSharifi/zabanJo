const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(str.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(salt),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toBase64Url(new Uint8Array(derived));
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const candidate = await hashPassword(password, salt);
  if (candidate.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export interface JwtClaims {
  userId: string;
  email: string;
  name: string;
  iat?: number;
  jti?: string;
  ver?: number;
  exp: number;
}

export async function signJwt(
  payload: Omit<JwtClaims, 'exp' | 'iat' | 'jti'>,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 30
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const claims: JwtClaims = {
    ...payload,
    iat: nowSec,
    jti: crypto.randomUUID(),
    ver: payload.ver ?? 0,
    exp: nowSec + ttlSeconds,
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const unsigned = `${header}.${body}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(unsigned));
  return `${unsigned}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyJwt(token: string, secret: string): Promise<JwtClaims | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    if (!header || !body || !sig) return null;

    const parsedHeader = JSON.parse(decoder.decode(fromBase64Url(header))) as {
      alg?: unknown;
      typ?: unknown;
    };
    if (!parsedHeader || parsedHeader.alg !== 'HS256') return null;

    const unsigned = `${header}.${body}`;
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sig),
      encoder.encode(unsigned)
    );
    if (!valid) return null;

    const parsed = JSON.parse(decoder.decode(fromBase64Url(body))) as JwtClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.userId || typeof parsed.userId !== 'string') return null;
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp < nowSec) {
      return null;
    }
    if (parsed.iat !== undefined && (typeof parsed.iat !== 'number' || parsed.iat > nowSec + 300)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
