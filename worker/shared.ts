// Shared pieces of the Worker: environment, Resend client, bot checks, signed tokens, responses.

export interface Env {
  ASSETS: Fetcher;
  SUBSCRIBE_LIMITER?: RateLimit;
  CONTACT_LIMITER?: RateLimit;
  SITE_URL: string;
  NEWSLETTER_FROM: string;
  CONTACT_FROM: string;
  RESEND_SEGMENT_ID: string;
  // Secrets
  RESEND_API_KEY: string;
  /** Signs newsletter confirmation links and contact form tokens. */
  SIGNING_SECRET: string;
  /** Where contact form messages are delivered. A secret so the address isn't in the public repo. */
  CONTACT_TO: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Override for local testing against a mock Resend server. */
  RESEND_API_URL?: string;
}

export type ErrorCode =
  | 'invalid_email'
  | 'missing_message'
  | 'too_long'
  | 'too_fast'
  | 'invalid_form'
  | 'captcha'
  | 'rate_limited'
  | 'invalid_token'
  | 'expired'
  | 'server';

// ── Resend ────────────────────────────────────────────────────────────────

export async function resend(
  env: Env,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  const base = env.RESEND_API_URL || 'https://api.resend.com';
  const init: RequestInit = {
    method,
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  let res = await fetch(`${base}${path}`, init);
  // Resend allows a few requests per second; retry once if we hit that.
  if (res.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    res = await fetch(`${base}${path}`, init);
  }
  return res;
}

// ── Bot checks ────────────────────────────────────────────────────────────

export const clientIp = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

/** Honeypot: a field real visitors never see or fill in. */
export const isBot = (form: FormData) => String(form.get('website') ?? '').trim() !== '';

/** Per-IP rate limit. Passes when the binding isn't configured. */
export async function withinRateLimit(limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key });
  return success;
}

/** Cloudflare Turnstile. Passes when no secret is configured. */
export async function passesTurnstile(env: Env, form: FormData, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return true;
  const token = form.get('cf-turnstile-response');
  if (!token) return false;
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET_KEY);
  body.append('response', String(token));
  body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const result = await res.json<{ success: boolean }>().catch(() => ({ success: false }));
  return result.success;
}

// ── Input ─────────────────────────────────────────────────────────────────

export function normalizeEmail(value: unknown): string | null {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ── Responses ─────────────────────────────────────────────────────────────
// Forms work without JavaScript (303 redirect to a status page). Requests sent with
// `Accept: application/json` get JSON instead, for inline messages.

const wantsJson = (request: Request) => request.headers.get('Accept')?.includes('application/json') ?? false;

export function succeed(request: Request, page: string): Response {
  if (wantsJson(request)) return Response.json({ ok: true });
  return Response.redirect(new URL(page, request.url).toString(), 303);
}

export function fail(request: Request, error: ErrorCode, status: number, page: string): Response {
  if (wantsJson(request)) return Response.json({ ok: false, error }, { status });
  return Response.redirect(new URL(page, request.url).toString(), 303);
}

// ── Signed tokens (HMAC-SHA256, no database needed) ───────────────────────

export interface TokenPayload {
  /** Purpose, so a token for one form can't be used for another. */
  p: 'confirm' | 'contact';
  /** Issued at, ms since epoch. */
  t: number;
  /** Email (newsletter confirmation only). */
  e?: string;
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const encoder = new TextEncoder();

function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export async function signToken(secret: string, payload: TokenPayload): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

/** Returns the payload if the token is well-formed, correctly signed and for `purpose`. */
export async function verifyToken(
  secret: string,
  token: string,
  purpose: TokenPayload['p'],
): Promise<TokenPayload | null> {
  if (!secret || !TOKEN_PATTERN.test(token)) return null;
  const [body, signature] = token.split('.');
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(secret),
      fromBase64Url(signature),
      encoder.encode(body),
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as TokenPayload;
    return payload.p === purpose && typeof payload.t === 'number' ? payload : null;
  } catch {
    return null;
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// ── Email layout ──────────────────────────────────────────────────────────

/** Minimal email layout in the site's light-mode colours. `body` is trusted HTML. */
export function emailLayout(body: string): string {
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#fafafa;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa;">
    <tr><td align="center" style="padding:36px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Menlo,Consolas,'SF Mono','Courier New',monospace;color:#22272a;">
        <tr><td style="font-size:15px;line-height:1.15;font-weight:bold;letter-spacing:2px;color:#121212;padding-bottom:28px;">
          BUILD<br><span style="color:#cb2a42;">CRITICALLY</span>
        </td></tr>
        ${body}
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
