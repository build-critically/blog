// Newsletter signup with double opt-in. Contacts are stored in Resend.
//
//   POST /api/subscribe       Validates the email, then emails a signed confirmation link.
//   GET  /newsletter/confirm  Static page with a "Confirm" button; the token from the link is
//                             injected here, so email scanners that open links can't subscribe anyone.
//   POST /api/confirm         Verifies the token and adds the contact to the Resend segment.

import {
  clientIp,
  emailLayout,
  fail,
  isBot,
  normalizeEmail,
  passesTurnstile,
  resend,
  sha256Hex,
  signToken,
  succeed,
  TOKEN_PATTERN,
  verifyToken,
  withinRateLimit,
  type Env,
} from './shared';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Signing up again within this window doesn't send a second email. */
const RESEND_WINDOW_MS = 10 * 60 * 1000;
const ERROR_PAGE = '/newsletter/error';

export async function subscribe(request: Request, env: Env): Promise<Response> {
  const form = await request.formData().catch(() => null);
  if (!form) return fail(request, 'invalid_email', 400, ERROR_PAGE);

  // Pretend it worked, so bots don't learn anything.
  if (isBot(form)) return succeed(request, '/newsletter/check-email');

  const ip = clientIp(request);
  if (!(await withinRateLimit(env.SUBSCRIBE_LIMITER, ip))) {
    return fail(request, 'rate_limited', 429, ERROR_PAGE);
  }

  const email = normalizeEmail(form.get('email'));
  if (!email) return fail(request, 'invalid_email', 400, ERROR_PAGE);

  if (!(await passesTurnstile(env, form, ip))) return fail(request, 'captcha', 400, ERROR_PAGE);

  if (!env.RESEND_API_KEY || !env.SIGNING_SECRET) {
    console.error('Newsletter is not configured: RESEND_API_KEY and SIGNING_SECRET are required.');
    return fail(request, 'server', 500, ERROR_PAGE);
  }

  // Rounded down, so repeated signups in the same window produce the same token and the same email.
  // Resend rejects an idempotency key that is reused with different content.
  const issued = Math.floor(Date.now() / RESEND_WINDOW_MS) * RESEND_WINDOW_MS;
  const token = await signToken(env.SIGNING_SECRET, { p: 'confirm', e: email, t: issued });
  const confirmUrl = `${env.SITE_URL}/newsletter/confirm?token=${token}`;

  const sent = await resend(env, 'POST', '/emails', confirmationEmail(env, email, confirmUrl), {
    // Hashed because keys are limited to 256 characters.
    'Idempotency-Key': `confirm/${await sha256Hex(token)}`,
  });
  if (!sent.ok) {
    console.error('Failed to send confirmation email', sent.status, await sent.text());
    return fail(request, 'server', 502, ERROR_PAGE);
  }

  return succeed(request, '/newsletter/check-email');
}

export async function confirm(request: Request, env: Env): Promise<Response> {
  const form = await request.formData().catch(() => null);
  const token = String(form?.get('token') ?? '');

  const payload = await verifyToken(env.SIGNING_SECRET, token, 'confirm');
  if (!payload?.e) return fail(request, 'invalid_token', 400, ERROR_PAGE);
  if (Date.now() - payload.t > TOKEN_TTL_MS) return fail(request, 'expired', 400, '/newsletter/expired');

  if (!env.RESEND_SEGMENT_ID) {
    console.error('Newsletter is not configured: RESEND_SEGMENT_ID is empty.');
    return fail(request, 'server', 500, ERROR_PAGE);
  }

  const added = await addContact(env, payload.e);
  if (!added) return fail(request, 'server', 502, ERROR_PAGE);

  return succeed(request, '/newsletter/confirmed');
}

/** Serves the static confirm page with the token placed in its hidden form field. */
export async function confirmPage(request: Request, env: Env): Promise<Response> {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const page = await env.ASSETS.fetch(request);
  if (!TOKEN_PATTERN.test(token)) return page;

  return new HTMLRewriter()
    .on('input[name="token"]', {
      element(el) {
        el.setAttribute('value', token);
      },
    })
    .transform(page);
}

/** Creates the contact, or re-subscribes an existing one, in the newsletter segment. */
async function addContact(env: Env, email: string): Promise<boolean> {
  const segment = env.RESEND_SEGMENT_ID;
  const created = await resend(env, 'POST', '/contacts', {
    email,
    unsubscribed: false,
    segments: [{ id: segment }],
  });
  if (created.ok) return true;

  // Resend updates an existing contact in the call above. If that failed, try it step by step.
  const createError = await created.text();
  // Same as Resend's SDK: the address goes in the path as-is, only URL-unsafe characters escaped.
  const path = `/contacts/${encodeURIComponent(email).replace('%40', '@')}`;
  const updated = await resend(env, 'PATCH', path, { unsubscribed: false });
  if (!updated.ok) {
    console.error('Failed to add contact', created.status, createError, updated.status, await updated.text());
    return false;
  }

  const joined = await resend(env, 'POST', `${path}/segments/${segment}`);
  // Joining a segment they're already in succeeds, so any error means they wouldn't get the newsletter.
  if (!joined.ok) console.error('Failed to add contact to segment', joined.status, await joined.text());
  return joined.ok;
}

function confirmationEmail(env: Env, to: string, confirmUrl: string) {
  const site = new URL(env.SITE_URL).host;
  return {
    from: env.NEWSLETTER_FROM,
    to,
    subject: 'Confirm your subscription to Build Critically',
    text: [
      'Confirm your subscription to Build Critically',
      '',
      'Open this link to start getting new posts by email:',
      confirmUrl,
      '',
      `If you didn't ask to subscribe at ${site}, ignore this email and you won't hear from us again.`,
    ].join('\n'),
    html: emailLayout(`
        <tr><td style="font-size:22px;line-height:1.3;font-weight:bold;color:#121212;padding-bottom:12px;">
          Confirm your subscription
        </td></tr>
        <tr><td style="font-size:15px;line-height:1.7;padding-bottom:24px;">
          Click the button below to start getting new posts by email. The link works for 7 days.
        </td></tr>
        <tr><td style="padding-bottom:28px;">
          <a href="${confirmUrl}" style="display:inline-block;background:#121212;color:#fafafa;font-size:14px;font-weight:bold;text-decoration:none;padding:12px 18px;">Confirm subscription &rarr;</a>
        </td></tr>
        <tr><td style="font-size:13px;line-height:1.6;color:#4a5565;border-top:1px dashed #4a5565;padding-top:18px;">
          If you didn't ask to subscribe at ${site}, ignore this email and you won't hear from us again.
        </td></tr>`),
  };
}
