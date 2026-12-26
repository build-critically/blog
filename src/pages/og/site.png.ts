import type { APIRoute } from 'astro';
import { BYLINE, SITE_DESCRIPTION } from '../../consts';
import { pngResponse, renderOgImage } from '../../lib/og';

export const GET: APIRoute = async ({ site }) =>
  pngResponse(
    await renderOgImage({
      // The wordmark already says "Build Critically", so lead with what the blog is about.
      title: SITE_DESCRIPTION,
      meta: BYLINE,
      host: site!.host,
    }),
  );
