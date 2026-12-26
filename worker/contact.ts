// Contact form. Messages are emailed to CONTACT_TO through Resend, with Reply-To set to the sender.
//
//   GET  /contact      Static page; a signed, timestamped token is injected into the form.
//   POST /api/contact  Checks the bot defences, then sends the message.
//
// Bot defences, cheapest first:
//   1. Honeypot field that people never see.
//   2. Per-IP rate limit.
//   3. Form token: proves the page was loaded from this site, and not submitted within seconds.
//   4. Cloudflare Turnstile, when TURNSTILE_SECRET_KEY is set.

import {
  clientIp,
  emailLayout,
  escapeHtml,
  fail,
  isBot,
  normalizeEmail,
  passesTurnstile,
  resend,
  sha256Hex,
  signToken,
  succeed,
  verifyToken,
  withinRateLimit,
  type Env,
} from './shared';

/** Faster than this after loading the page, it's a bot. */
const MIN_FILL_MS = 3_000;
/** Older than this, ask for a reload. */
const MAX_FORM_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_NAME = 100;
const MAX_MESSAGE = 5_000; // Keep in sync with maxlength in src/components/ContactForm.astro.

const SENT_PAGE = '/contact/sent';
const ERROR_PAGE = '/contact/error';

export async function contact(request: Request, env: Env): Promise<Response> {
  const form = await request.formData().catch(() => null);
  if (!form) return fail(request, 'invalid_form', 400, ERROR_PAGE);

  // Pretend it worked, so bots don't learn anything.
  if (isBot(form)) return succeed(request, SENT_PAGE);

  const ip = clientIp(request);
  if (!(await withinRateLimit(env.CONTACT_LIMITER, ip))) {
    return fail(request, 'rate_limited', 429, ERROR_PAGE);
  }

  const token = String(form.get('form_token') ?? '');
  const issued = await verifyToken(env.SIGNING_SECRET, token, 'contact');
  if (!issued) return fail(request, 'invalid_form', 400, ERROR_PAGE);
  const age = Date.now() - issued.t;
  if (age < MIN_FILL_MS) return fail(request, 'too_fast', 400, ERROR_PAGE);
  if (age > MAX_FORM_AGE_MS) return fail(request, 'expired', 400, ERROR_PAGE);

  // One line, without characters that could break the email headers.
  const name = String(form.get('name') ?? '')
    .replace(/[<>"\s]+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
  const email = normalizeEmail(form.get('email'));
  const message = String(form.get('message') ?? '').trim();
  if (!email) return fail(request, 'invalid_email', 400, ERROR_PAGE);
  if (!message) return fail(request, 'missing_message', 400, ERROR_PAGE);
  if (message.length > MAX_MESSAGE) return fail(request, 'too_long', 400, ERROR_PAGE);

  if (!(await passesTurnstile(env, form, ip))) return fail(request, 'captcha', 400, ERROR_PAGE);

  if (!env.RESEND_API_KEY || !env.CONTACT_TO) {
    console.error('Contact form is not configured: RESEND_API_KEY and CONTACT_TO are required.');
    return fail(request, 'server', 500, ERROR_PAGE);
  }

  const sent = await resend(env, 'POST', '/emails', contactEmail(env, { name, email, message }), {
    // A double-submitted form sends one email.
    'Idempotency-Key': `contact/${await sha256Hex(`${token}\n${name}\n${email}\n${message}`)}`,
  });
  if (!sent.ok) {
    console.error('Failed to send contact message', sent.status, await sent.text());
    return fail(request, 'server', 502, ERROR_PAGE);
  }

  return succeed(request, SENT_PAGE);
}

/** Serves the static contact page with a fresh signed timestamp in its hidden form field. */
export async function contactPage(request: Request, env: Env): Promise<Response> {
  const page = await env.ASSETS.fetch(request);
  if (!page.ok || !env.SIGNING_SECRET) {
    if (!env.SIGNING_SECRET) console.error('Contact form is not configured: SIGNING_SECRET is required.');
    return page;
  }

  const token = await signToken(env.SIGNING_SECRET, { p: 'contact', t: Date.now() });
  const transformed = new HTMLRewriter()
    .on('input[name="form_token"]', {
      element(el) {
        el.setAttribute('value', token);
      },
    })
    .transform(page);

  // Each visit needs its own token, so don't let browsers or caches reuse this HTML.
  const response = new Response(transformed.body, transformed);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function contactEmail(env: Env, { name, email, message }: { name: string; email: string; message: string }) {
  const from = name ? `${name} <${email}>` : email;
  const subject = `Contact form: ${name || email}`.slice(0, 120);
  return {
    from: env.CONTACT_FROM,
    to: env.CONTACT_TO,
    reply_to: email,
    subject,
    text: [`From: ${from}`, `Sent from ${env.SITE_URL}/contact`, '', message, '', '—', 'Reply to this email to answer.'].join(
      '\n',
    ),
    html: emailLayout(`
        <tr><td style="font-size:13px;line-height:1.6;color:#4a5565;padding-bottom:16px;">
          New message from the contact form<br>
          <strong style="color:#121212;">${escapeHtml(from)}</strong>
        </td></tr>
        <tr><td style="font-size:15px;line-height:1.7;white-space:pre-wrap;padding-bottom:24px;">${escapeHtml(message)}</td></tr>
        <tr><td style="font-size:13px;line-height:1.6;color:#4a5565;border-top:1px dashed #4a5565;padding-top:16px;">
          Reply to this email to answer ${escapeHtml(name || email)}.
        </td></tr>`),
  };
}
