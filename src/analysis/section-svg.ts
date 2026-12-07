// src/analysis/section-svg.ts
// Draws a site section (v0.14.0) as SVG markup: the ground cut in poché, buildings cut through
// in white with a heavy line, buildings behind the cut in a light tone, and the site's stretch in
// clay. The same markup is shown in the app and saved by the SVG and PNG downloads.
import type { SectionProfile } from './section-profile';

export interface SectionSvgText {
  /** "Long section A–A′ · 420 m" */
  title: string;
  startTag: string;
  endTag: string;
  site: string;
  /** "Relief × 2" */
  relief: string;
  /** Unit after elevations, e.g. "m". */
  metres: string;
  /** Shown instead of the elevations when there is no terrain. */
  flatNote?: string;
}

export interface SectionSvgOptions {
  relief: number;
  dark: boolean;
  /** Depth that buildings behind fade over, metres. */
  depth: number;
  text: SectionSvgText;
  /** Rendered width in user units (the viewBox width). */
  width?: number;
}

export interface SectionPalette {
  bg: string;
  ink: string;
  muted: string;
  ground: string;
  cutSite: string;
  cutContext: string;
  beyondFill: string;
  beyondStroke: string;
  clay: string;
}

export function sectionPalette(dark: boolean): SectionPalette {
  return dark
    ? {
        bg: '#1e1e1e',
        ink: '#f4efe8',
        muted: '#a39c92',
        ground: '#3a3631',
        cutSite: '#2b2926',
        cutContext: '#2b2926',
        beyondFill: '#34312d',
        beyondStroke: '#6f685f',
        clay: '#e07a4f',
      }
    : {
        bg: '#ffffff',
        ink: '#1e1e1e',
        muted: '#6b645b',
        ground: '#e7e2d8',
        cutSite: '#ffffff',
        cutContext: '#ffffff',
        beyondFill: '#efece6',
        beyondStroke: '#b9b2a5',
        clay: '#c9572e',
      };
}

/** A round length for the scale bar, about a fifth of the line. */
export function scaleBarLength(lengthM: number): number {
  const target = Math.max(1, lengthM / 5);
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  let best = steps[0]!;
  for (const s of steps) if (s <= target) best = s;
  return best;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const f1 = (n: number): string => (Math.round(n * 10) / 10).toString();

export function renderSectionSvg(profile: SectionProfile, opts: SectionSvgOptions): {
  svg: string;
  width: number;
  height: number;
} {
  const pal = sectionPalette(opts.dark);
  const relief = opts.relief > 0 ? opts.relief : 1;
  const W = opts.width ?? 1000;
  const ml = 64;
  const mr = 28;
  const mt = 34;
  const mb = 46;
  const L = Math.max(1, profile.length);
  const k = (W - ml - mr) / L;

  const rel = (z: number) => (z - profile.minZ) * relief;
  let top = 0;
  for (const [, z] of profile.ground) top = Math.max(top, rel(z));
  for (const c of [...profile.cuts, ...profile.beyond]) top = Math.max(top, rel(c.groundZ) + c.topH);
  const bodyH = Math.max(48, top * k);
  const poche = 16;
  const H = Math.round(mt + bodyH + poche + mb);
  const baseY = mt + bodyH;
  const x = (s: number) => ml + s * k;
  const y = (h: number) => baseY - h * k;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Montserrat, 'Noto Sans', sans-serif" role="img" aria-label="${esc(opts.text.title)}">`,
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.bg}"/>`);

  // Site stretch, behind everything.
  for (const [s0, s1] of profile.site) {
    parts.push(
      `<rect x="${f1(x(s0))}" y="${f1(mt - 6)}" width="${f1((s1 - s0) * k)}" height="${f1(bodyH + 6 + poche)}" fill="${pal.clay}" fill-opacity="0.08"/>`,
      `<line x1="${f1(x(s0))}" y1="${f1(mt - 6)}" x2="${f1(x(s1))}" y2="${f1(mt - 6)}" stroke="${pal.clay}" stroke-width="2"/>`,
    );
    if ((s1 - s0) * k > 30) {
      parts.push(
        `<text x="${f1(x((s0 + s1) / 2))}" y="${f1(mt - 11)}" font-size="10" text-anchor="middle" fill="${pal.clay}">${esc(opts.text.site)}</text>`,
      );
    }
  }

  // Buildings behind the cut, farthest first, fading with distance.
  for (const b of profile.beyond) {
    const g = rel(b.groundZ);
    const fade = 1 - 0.55 * Math.min(1, b.d / Math.max(1, opts.depth));
    parts.push(
      `<rect x="${f1(x(b.s0))}" y="${f1(y(g + b.topH))}" width="${f1((b.s1 - b.s0) * k)}" height="${f1((b.topH - b.minH) * k)}" fill="${pal.beyondFill}" stroke="${pal.beyondStroke}" stroke-width="0.8" opacity="${f1(fade)}"/>`,
    );
  }

  // Ground cut: filled down to the base, outlined along the top.
  if (profile.ground.length >= 2) {
    const pts = profile.ground.map(([s, z]) => `${f1(x(s))},${f1(y(rel(z)))}`);
    const bottom = baseY + poche;
    parts.push(
      `<path d="M${f1(x(0))},${f1(bottom)} L${pts.join(' L')} L${f1(x(L))},${f1(bottom)} Z" fill="${pal.ground}" stroke="none"/>`,
      `<polyline points="${pts.join(' ')}" fill="none" stroke="${pal.ink}" stroke-width="1.6" stroke-linejoin="round"/>`,
    );
  }

  // Buildings cut through.
  for (const c of profile.cuts) {
    const g = rel(c.groundZ);
    parts.push(
      `<rect x="${f1(x(c.s0))}" y="${f1(y(g + c.topH))}" width="${f1((c.s1 - c.s0) * k)}" height="${f1((c.topH - c.minH) * k)}" fill="${c.isSite ? pal.cutSite : pal.cutContext}" stroke="${pal.ink}" stroke-width="1.4"/>`,
    );
  }

  // Letters at both ends.
  parts.push(
    `<text x="${f1(x(0))}" y="${f1(mt - 14)}" font-size="13" font-weight="500" fill="${pal.ink}">${esc(opts.text.startTag)}</text>`,
    `<text x="${f1(x(L))}" y="${f1(mt - 14)}" font-size="13" font-weight="500" text-anchor="end" fill="${pal.ink}">${esc(opts.text.endTag)}</text>`,
  );

  // Elevations on the left.
  if (profile.hasTerrain) {
    const marks = [profile.minZ];
    // A second mark only when it sits clear of the first.
    if ((profile.maxGroundZ - profile.minZ) * relief * k >= 14) marks.push(profile.maxGroundZ);
    for (const z of marks) {
      const yy = y(rel(z));
      parts.push(
        `<line x1="${ml - 6}" y1="${f1(yy)}" x2="${ml - 1}" y2="${f1(yy)}" stroke="${pal.muted}" stroke-width="1"/>`,
        `<text x="${ml - 9}" y="${f1(yy + 3.5)}" font-size="10" text-anchor="end" fill="${pal.muted}">${Math.round(z)} ${esc(opts.text.metres)}</text>`,
      );
    }
  } else if (opts.text.flatNote) {
    parts.push(
      `<text x="${ml - 9}" y="${f1(baseY + 3.5)}" font-size="10" text-anchor="end" fill="${pal.muted}">${esc(opts.text.flatNote)}</text>`,
    );
  }

  // Footer: title, scale bar, relief.
  const fy = H - 14;
  parts.push(
    `<text x="${ml}" y="${fy}" font-size="11" font-weight="500" fill="${pal.ink}">${esc(opts.text.title)}</text>`,
  );
  const bar = scaleBarLength(L);
  const barW = bar * k;
  const bx = W / 2 - barW / 2;
  parts.push(
    `<rect x="${f1(bx)}" y="${fy - 8}" width="${f1(barW / 2)}" height="4" fill="${pal.ink}"/>`,
    `<rect x="${f1(bx + barW / 2)}" y="${fy - 8}" width="${f1(barW / 2)}" height="4" fill="none" stroke="${pal.ink}" stroke-width="0.8"/>`,
    `<text x="${f1(bx)}" y="${fy + 6}" font-size="9" text-anchor="middle" fill="${pal.muted}">0</text>`,
    `<text x="${f1(bx + barW)}" y="${fy + 6}" font-size="9" text-anchor="middle" fill="${pal.muted}">${bar} ${esc(opts.text.metres)}</text>`,
    `<text x="${W - mr}" y="${fy}" font-size="11" text-anchor="end" fill="${pal.muted}">${esc(opts.text.relief)}</text>`,
  );

  parts.push('</svg>');
  return { svg: parts.join(''), width: W, height: H };
}
