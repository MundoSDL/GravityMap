import { describe, expect, it } from 'vitest';
import enHtml from '../../public/guide/index.html?raw';
import arHtml from '../../public/guide/ar.html?raw';

/**
 * The user guide (public/guide/index.html, with the Arabic copy in ar.html) is a static page served
 * next to the app and opened from Help → User guide. Every picture a page shows must ship with it,
 * every link inside a page must land on a heading, and the two languages must stay in step.
 */

const FILES: Record<string, string> = import.meta.glob<string>('../../public/guide/img/**/*', {
  query: '?url',
  import: 'default',
  eager: true,
});
const shipped = new Set(Object.keys(FILES).map((p) => p.replace('../../public/guide/', '')));

const PAGES = [
  {
    name: 'English (index.html)',
    lang: 'en',
    dir: 'ltr',
    doc: new DOMParser().parseFromString(enHtml, 'text/html'),
  },
  {
    name: 'Arabic (ar.html)',
    lang: 'ar',
    dir: 'rtl',
    doc: new DOMParser().parseFromString(arHtml, 'text/html'),
  },
];

const srcs = (doc: Document) =>
  Array.from(doc.querySelectorAll('img'), (img) => img.getAttribute('src')!);
const baseName = (src: string) => src.replace(/^img\/(ar\/)?/, '');

describe.each(PAGES)('user guide page: $name', ({ lang, dir, doc }) => {
  it('declares its language and direction', () => {
    expect(doc.documentElement.getAttribute('lang')).toBe(lang);
    expect(doc.documentElement.getAttribute('dir')).toBe(dir);
  });

  it('has every image it shows or links to', () => {
    const refs = [
      ...srcs(doc),
      ...Array.from(doc.querySelectorAll('figure a[href^="img/"]'), (a) => a.getAttribute('href')!),
    ];
    expect(refs.length).toBeGreaterThan(20);
    expect(refs.filter((src) => !shipped.has(src))).toEqual([]);
  });

  it('describes every image for screen readers', () => {
    const bare = Array.from(doc.querySelectorAll('img')).filter(
      (img) => !img.getAttribute('alt')?.trim(),
    );
    expect(bare.map((img) => img.getAttribute('src'))).toEqual([]);
  });

  it('links only to sections that exist', () => {
    const ids = new Set(Array.from(doc.querySelectorAll('[id]'), (el) => el.id));
    const broken = Array.from(doc.querySelectorAll('a[href^="#"]'), (a) =>
      a.getAttribute('href')!.slice(1),
    ).filter((id) => !ids.has(id));
    expect(broken).toEqual([]);
  });

  it('keeps ids unique', () => {
    const ids = Array.from(doc.querySelectorAll('[id]'), (el) => el.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('runs no scripts and loads nothing from other sites', () => {
    expect(doc.querySelectorAll('script').length).toBe(0);
    const csp =
      doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ??
      '';
    expect(csp).toContain("default-src 'none'");
  });
});

describe('user guide languages', () => {
  const en = PAGES[0]!.doc;
  const ar = PAGES[1]!.doc;

  it('ships no images that no page uses', () => {
    const used = new Set([...srcs(en), ...srcs(ar)]);
    expect([...shipped].filter((n) => !used.has(n))).toEqual([]);
  });

  it('has the same sections, in the same order, in both languages', () => {
    const ids = (d: Document) => Array.from(d.querySelectorAll('[id]'), (el) => el.id);
    expect(ids(ar)).toEqual(ids(en));
  });

  it('shows the same pictures, in the same order, in both languages', () => {
    expect(srcs(ar).map(baseName)).toEqual(srcs(en).map(baseName));
  });

  it('has the same table of contents links in both languages', () => {
    const toc = (d: Document) =>
      Array.from(d.querySelectorAll('.toc a'), (a) => a.getAttribute('href'));
    expect(toc(ar)).toEqual(toc(en));
  });
});
