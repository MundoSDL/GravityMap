// worker/negotiate.ts
//
// Pure helpers for the home page Worker (kept apart because a Worker's main module may export only handlers).

export const HOME_LINKS = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</guide/>; rel="service-doc"; type="text/html"',
  '</index.md>; rel="alternate"; type="text/markdown"',
].join(', ');

/** Quality value of one media range in an Accept header, or 0 when it is not listed. */
function quality(accept: string, type: string): number {
  let best = -1;
  for (const part of accept.split(',')) {
    const [range, ...params] = part.trim().toLowerCase().split(';');
    if (range?.trim() !== type) continue;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p);
      if (m?.[1]) q = Number.parseFloat(m[1]);
    }
    best = Math.max(best, Number.isFinite(q) ? q : 0);
  }
  return best < 0 ? 0 : best;
}

/** True when the client asks for Markdown and likes it better than HTML (ties go to HTML). */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const md = quality(accept, 'text/markdown');
  return md > 0 && md > quality(accept, 'text/html');
}
