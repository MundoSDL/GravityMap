// worker/index.ts
//
// Tiny Cloudflare Worker for the home page only (`assets.run_worker_first` in wrangler.jsonc is ["/"]).
// Everything else is served straight from the static assets, with no Worker involved.
//
// What it does on `/`:
// - Adds `Link` headers that point agents at the plain-text description (llms.txt), the user guide and
//   the Markdown copy of the page (RFC 8288).
// - Content negotiation: a request that asks for `text/markdown` (and prefers it over HTML) gets
//   /index.md; everyone else, including every browser, gets the normal HTML page. Both answers carry
//   `Vary: Accept` so caches keep them apart.

import { HOME_LINKS, prefersMarkdown } from './negotiate';

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface HomeEnv {
  ASSETS: AssetsBinding;
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: HomeEnv): Promise<Response> {
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    if (isRead && prefersMarkdown(request.headers.get('Accept'))) {
      const md = await env.ASSETS.fetch(new Request(new URL('/index.md', request.url), { method: request.method }));
      if (md.ok) {
        return withHeaders(md, {
          'Content-Type': 'text/markdown; charset=utf-8',
          Vary: 'Accept',
          Link: HOME_LINKS,
        });
      }
    }
    const html = await env.ASSETS.fetch(request);
    return withHeaders(html, { Vary: 'Accept', Link: HOME_LINKS });
  },
};
