import { describe, expect, it } from 'vitest';
import guideHtml from '../../public/guide/index.html?raw';

/**
 * The user guide (public/guide/index.html) is a static page served next to the app and opened
 * from Help → User guide. Every picture it shows must ship with it, and every link inside the
 * page must land on a heading.
 */

const IMAGES: Record<string, string> = import.meta.glob<string>('../../public/guide/img/*', {
  query: '?url',
  import: 'default',
  eager: true,
});
const imageNames = new Set(Object.keys(IMAGES).map((p) => p.replace('../../public/guide/img/', '')));

const doc = new DOMParser().parseFromString(guideHtml, 'text/html');

describe('user guide page', () => {
  it('has every image it shows or links to', () => {
    const refs = [
      ...Array.from(doc.querySelectorAll('img'), (img) => img.getAttribute('src') ?? ''),
      ...Array.from(doc.querySelectorAll('a[href^="img/"]'), (a) => a.getAttribute('href') ?? ''),
    ];
    expect(refs.length).toBeGreaterThan(20);
    const missing = refs.filter((src) => !imageNames.has(src.replace(/^img\//, '')));
    expect(missing).toEqual([]);
  });

  it('describes every image for screen readers', () => {
    const bare = Array.from(doc.querySelectorAll('img')).filter((img) => !img.getAttribute('alt')?.trim());
    expect(bare.map((img) => img.getAttribute('src'))).toEqual([]);
  });

  it('links only to sections that exist', () => {
    const ids = new Set(Array.from(doc.querySelectorAll('[id]'), (el) => el.id));
    const broken = Array.from(doc.querySelectorAll('a[href^="#"]'), (a) => a.getAttribute('href')!.slice(1)).filter(
      (id) => !ids.has(id),
    );
    expect(broken).toEqual([]);
  });

  it('keeps ids unique', () => {
    const ids = Array.from(doc.querySelectorAll('[id]'), (el) => el.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('ships no images that the page does not use', () => {
    const used = new Set(Array.from(doc.querySelectorAll('img'), (img) => img.getAttribute('src')!.replace(/^img\//, '')));
    expect([...imageNames].filter((n) => !used.has(n))).toEqual([]);
  });
});
