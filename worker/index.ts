/**
 * Server side of the static site: the newsletter signup and the contact form.
 *
 * Only the paths in `assets.run_worker_first` (wrangler.jsonc) reach this Worker.
 * Everything else is served straight from the static assets.
 *
 *   POST /api/subscribe, GET /newsletter/confirm, POST /api/confirm   → newsletter.ts
 *   GET  /contact, POST /api/contact                                   → contact.ts
 */

import { contact, contactPage } from './contact';
import { confirm, confirmPage, subscribe } from './newsletter';
import type { Env } from './shared';

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const method = request.method;

    if (method === 'POST' && pathname === '/api/subscribe') return subscribe(request, env);
    if (method === 'POST' && pathname === '/api/confirm') return confirm(request, env);
    if (method === 'POST' && pathname === '/api/contact') return contact(request, env);
    if (method === 'GET' && pathname === '/newsletter/confirm') return confirmPage(request, env);
    if (method === 'GET' && pathname === '/contact') return contactPage(request, env);

    if (pathname.startsWith('/api/')) {
      return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
