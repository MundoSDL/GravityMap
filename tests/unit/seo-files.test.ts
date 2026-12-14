import { describe, expect, it } from 'vitest';
import robots from '../../public/robots.txt?raw';
import sitemap from '../../public/sitemap.xml?raw';
import llms from '../../public/llms.txt?raw';
import securityTxt from '../../public/.well-known/security.txt?raw';
import indexHtml from '../../index.html?raw';
import viteConfig from '../../vite.config.ts?raw';
import headers from '../../public/_headers?raw';

const ORIGIN = 'https://gravity-map.com';

/** Pages shipped in public/ that people (and crawlers) can open: every guide and legal page. */
const pages = Object.keys(import.meta.glob('../../public/{guide,legal}/*.html', { query: '?url', import: 'default' }));
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

describe('robots.txt', () => {
  it('allows everyone, names the AI crawlers and points at the sitemap', () => {
    expect(robots).toMatch(/^User-agent: \*\s*\n(Content-Signal:[^\n]*\n)?Allow: \//m);
    for (const bot of ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']) {
      expect(robots).toMatch(new RegExp(`User-agent: ${bot}\\nAllow: /\\n`));
    }
    // Training crawlers are refused (AJ's choice); search and AI answers are welcome.
    for (const bot of ['GPTBot', 'ClaudeBot', 'Claude-Web', 'Google-Extended', 'CCBot']) {
      expect(robots).toMatch(new RegExp(`User-agent: ${bot}\\nDisallow: /\\n`));
    }
    expect(robots).toContain('Content-Signal: search=yes, ai-input=yes, ai-train=no');
    expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});

describe('sitemap.xml', () => {
  it('lists the app and every guide and legal page once, as canonical addresses', () => {
    expect(sitemapUrls).toContain(`${ORIGIN}/`);
    expect(new Set(sitemapUrls).size).toBe(sitemapUrls.length);
    // Cloudflare serves /guide/ar.html at /guide/ar, and /guide/index.html at /guide/.
    const expected = pages.map((p) => {
      const rel = p.replace('../../public/', '').replace(/\.html$/, '');
      return `${ORIGIN}/${rel.replace(/(^|\/)index$/, '$1')}`;
    });
    for (const url of expected) expect(sitemapUrls).toContain(url);
    expect(sitemapUrls.length).toBe(expected.length + 1);
  });
});

describe('home page tags', () => {
  it('has a title, description, canonical address and link preview tags', () => {
    expect(indexHtml).toMatch(/<title>[^<]{20,70}<\/title>/);
    expect(/name="description"\s+content="([^"]{80,170})"/.test(indexHtml)).toBe(true);
    expect(indexHtml).toContain(`<link rel="canonical" href="${ORIGIN}/" />`);
    for (const tag of ['og:title', 'og:description', 'og:image', 'og:url']) expect(indexHtml).toContain(`property="${tag}"`);
    expect(indexHtml).toContain('name="twitter:card" content="summary_large_image"');
  });

  it('has valid JSON-LD that the page policy does not need a hash for', () => {
    const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? '';
    const data = JSON.parse(ld) as { '@type': string; url: string; offers: { price: string } };
    expect(data['@type']).toBe('WebApplication');
    expect(data.url).toBe(`${ORIGIN}/`);
    expect(data.offers.price).toBe('0');
    // The CSP plugin in vite.config.ts hashes inline scripts; it must skip JSON data blocks, JSON-LD included.
    expect(viteConfig).toContain('application\\/(ld\\+)?json');
  });
});

describe('llms.txt', () => {
  it('starts with the name and a summary, and only links to the site or the source', () => {
    expect(llms.startsWith('# GravityMap\n\n> ')).toBe(true);
    for (const m of llms.matchAll(/\]\((https?:[^)]+)\)/g)) {
      expect(m[1]).toMatch(/^https:\/\/(gravity-map\.com|github\.com\/MundoSDL\/GravityMap)/);
    }
  });
});
describe('security.txt (RFC 9116)', () => {
  const field = (name: string) =>
    [...securityTxt.matchAll(new RegExp(`^${name}: (.+)$`, 'gm'))].map((m) => (m[1] ?? '').trim());

  it('has the required Contact and Expires fields, and the canonical address', () => {
    expect(field('Contact')).toContain(
      'https://github.com/MundoSDL/GravityMap/security/advisories/new',
    );
    // No personal email address in a public file.
    expect(securityTxt).not.toMatch(/mailto:|@/);
    expect(field('Canonical')).toEqual([`${ORIGIN}/.well-known/security.txt`]);
    expect(field('Preferred-Languages')).toEqual(['en, ar, de']);
    const expires = field('Expires')[0] ?? '';
    expect(field('Expires')).toHaveLength(1);
    expect(expires).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    expect(Number.isNaN(Date.parse(expires))).toBe(false);
  });

  it('is served as plain text', () => {
    expect(headers).toMatch(
      /\/\.well-known\/security\.txt\n\s+Content-Type: text\/plain; charset=utf-8/,
    );
  });
});
