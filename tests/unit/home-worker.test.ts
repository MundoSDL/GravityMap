import { describe, expect, it } from 'vitest';
import worker from '../../worker/index';
import { HOME_LINKS, prefersMarkdown } from '../../worker/negotiate';

const assets = {
  fetch: async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/index.md') return new Response('# GravityMap', { headers: { 'Content-Type': 'text/markdown' } });
    return new Response('<!doctype html><title>GravityMap</title>', { headers: { 'Content-Type': 'text/html' } });
  },
};
const get = (accept?: string, method = 'GET') =>
  worker.fetch(new Request('https://gravity-map.com/', { method, headers: accept ? { Accept: accept } : {} }), { ASSETS: assets });

describe('home page Worker', () => {
  it('prefers Markdown only when the client asks for it above HTML', () => {
    expect(prefersMarkdown(null)).toBe(false);
    expect(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')).toBe(false);
    expect(prefersMarkdown('*/*')).toBe(false);
    expect(prefersMarkdown('text/markdown')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/html;q=0.8')).toBe(true);
    expect(prefersMarkdown('text/html, text/markdown')).toBe(false);
    expect(prefersMarkdown('text/markdown;q=0, text/html')).toBe(false);
  });

  it('serves Markdown with Vary and Link headers', async () => {
    const res = await get('text/markdown');
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('Vary')).toBe('Accept');
    expect(res.headers.get('Link')).toBe(HOME_LINKS);
    expect(await res.text()).toBe('# GravityMap');
  });

  it('serves HTML to browsers, with Vary and Link headers', async () => {
    const res = await get('text/html,*/*;q=0.8');
    expect(res.headers.get('Content-Type')).toBe('text/html');
    expect(res.headers.get('Vary')).toBe('Accept');
    expect(res.headers.get('Link')).toContain('rel="service-doc"');
    expect(await res.text()).toContain('<title>');
  });

  it('answers HEAD like GET and leaves other methods to the assets', async () => {
    expect((await get('text/markdown', 'HEAD')).headers.get('Content-Type')).toContain('text/markdown');
    expect((await get('text/markdown', 'POST')).headers.get('Content-Type')).toBe('text/html');
  });
});
