// scripts/build-legal.ts
// Generates the privacy policy, "What we store" and terms of use pages in English, German and
// Arabic as static HTML in public/legal/. They are not part of the app bundle, so they add
// nothing to the first download. Run: npm run legal
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECIPIENTS } from '../src/privacy/recipients.ts';
import {
  IDB_DATABASE,
  IDB_KEY_PREFIX,
  IDB_STORE,
  LOCAL_KEY_PREFIX,
  STORAGE_ITEMS,
} from '../src/privacy/storage-inventory.ts';
import {
  CONTACT_EMAIL,
  CONTENT,
  LAST_UPDATED,
  OPERATOR,
  REPO_URL,
  type Lang,
  type LangContent,
  type PageId,
} from './legal-content.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'legal');
const LANGS: Lang[] = ['en', 'de', 'ar'];
const PAGES: PageId[] = ['privacy', 'storage', 'terms'];

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "Clear my data" on the storage page: same keys as src/privacy/clear-data.ts. */
const CLEAR_SCRIPT = `(function () {
  var b = document.getElementById('clear'), m = document.getElementById('clear-msg');
  b.hidden = false;
  b.addEventListener('click', function () {
    if (!confirm(b.getAttribute('data-confirm'))) return;
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && k.indexOf('${LOCAL_KEY_PREFIX}') === 0) localStorage.removeItem(k);
      }
    } catch (e) {}
    function done() { m.textContent = b.getAttribute('data-done'); }
    try {
      var r = indexedDB.open('${IDB_DATABASE}');
      r.onupgradeneeded = function () { r.result.createObjectStore('${IDB_STORE}'); };
      r.onerror = done;
      r.onsuccess = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('${IDB_STORE}')) { db.close(); return done(); }
        var tx = db.transaction('${IDB_STORE}', 'readwrite'), st = tx.objectStore('${IDB_STORE}');
        st.getAllKeys().onsuccess = function (e) {
          e.target.result.forEach(function (key) {
            if (typeof key === 'string' && key.indexOf('${IDB_KEY_PREFIX}') === 0) st.delete(key);
          });
        };
        tx.oncomplete = tx.onerror = function () { db.close(); done(); };
      };
    } catch (e) { done(); }
  });
})();`;
const CLEAR_HASH = createHash('sha256').update(CLEAR_SCRIPT).digest('base64');

const LOGO =
  '<svg width="22" height="22" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.3" fill="none" stroke="#c9572e" stroke-width="1.9"/><circle cx="10" cy="10" r="4.9" fill="none" stroke="#e8a07a" stroke-width="1.9"/><circle cx="10" cy="10" r="2.1" fill="currentColor"/></svg>';

const STYLE = `@font-face{font-family:Montserrat;font-weight:400;font-display:swap;src:url(../fonts/montserrat-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:Montserrat;font-weight:500;font-display:swap;src:url(../fonts/montserrat-latin-500-normal.woff2) format('woff2')}
@font-face{font-family:Manrope;font-weight:600;font-display:swap;src:url(../fonts/manrope-latin-600-normal.woff2) format('woff2')}
:root{--bg:#f0f0f0;--card:#fafafa;--fg:#1e1e1e;--mu:#5e5e5e;--ln:rgba(0,0,0,.12);--ac:#a8441f;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#2b2b2b;--card:#333;--fg:#e6e6e6;--mu:#a6a6a6;--ln:rgba(255,255,255,.14);--ac:#f0a27e}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:400 14px/1.6 Montserrat,'Helvetica Neue',Arial,sans-serif}
:lang(ar) body,body:lang(ar){font-family:system-ui,'Segoe UI',Tahoma,sans-serif;font-size:15px}
a{color:var(--ac)}
a:focus-visible,button:focus-visible{outline:2px solid #1f6feb;outline-offset:2px}
header,main,footer{max-width:860px;margin:0 auto;padding:0 20px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;padding-top:18px;padding-bottom:14px;border-bottom:1px solid var(--ln)}
.brand{display:flex;align-items:center;gap:3px;font-family:Manrope,Montserrat,'Helvetica Neue',Arial,sans-serif;font-weight:600;color:var(--fg);text-decoration:none}
nav{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
nav [aria-current]{color:var(--fg);font-weight:500;text-decoration:none}
.langs{margin-inline-start:auto}
h1{font-size:24px;font-weight:500;margin:26px 0 2px;line-height:1.25}
h2{font-size:15px;font-weight:500;margin:26px 0 6px}
.upd{color:var(--mu);font-size:12px;margin:0 0 8px}
ul{padding-inline-start:20px}
li{margin:4px 0}
.tw{overflow-x:auto;margin:8px 0}
table{border-collapse:collapse;width:100%;font-size:13px;background:var(--card)}
th,td{border:1px solid var(--ln);padding:7px 9px;text-align:start;vertical-align:top}
th{font-weight:500}
code{font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.mu{color:var(--mu);font-size:12px}
button{font:inherit;font-weight:500;height:34px;padding:0 18px;border-radius:4px;border:1px solid var(--fg);background:var(--fg);color:var(--bg);cursor:pointer}
footer{margin-top:36px;padding-top:14px;padding-bottom:28px;border-top:1px solid var(--ln)}`;

function href(page: PageId, lang: Lang): string {
  return `${page}.${lang}.html`;
}

function fill(body: string, c: LangContent, lang: Lang): string {
  const contact = CONTACT_EMAIL
    ? `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`
    : c.contactMissing;
  return body
    .replaceAll('{op}', OPERATOR)
    .replaceAll('{contact}', contact)
    .replaceAll('{storage}', href('storage', lang))
    .replaceAll('{privacy}', href('privacy', lang))
    .replaceAll('{terms}', href('terms', lang))
    .replaceAll('{repo}', REPO_URL)
    .replaceAll('{recipients}', recipientsTable(c));
}

function recipientsTable(c: LangContent): string {
  const rows = RECIPIENTS.map((r) => {
    const hosts = r.hosts.map((h) => `<code dir="ltr">${esc(h)}</code>`).join('<br>');
    const where = c.regions[r.region] + (r.onOpen ? `<br><span class="mu">${c.onOpen}</span>` : '');
    return `<tr><td><a href="${esc(r.policyUrl)}" rel="noopener">${esc(r.name)}</a></td><td>${c.purposes[r.id]}</td><td>${hosts}</td><td>${where}</td></tr>`;
  }).join('\n');
  const head = c.recipientCols.map((h) => `<th scope="col">${h}</th>`).join('');
  return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>`;
}

function storageBody(c: LangContent): string {
  const rows = STORAGE_ITEMS.map((s) => {
    const key = `<code dir="ltr">${esc(s.key)}${s.prefix ? '…' : ''}</code>`;
    const how =
      s.retention.kind === 'cache'
        ? c.cacheRefresh.replace('{n}', String(s.retention.refreshDays))
        : c.untilCleared;
    return `<tr><td>${key}</td><td>${c.storageWhere[s.kind]}</td><td>${c.storageItems[s.id]}</td><td>${how}</td></tr>`;
  }).join('\n');
  const head = c.storageCols.map((h) => `<th scope="col">${h}</th>`).join('');
  return `${c.storageIntro}<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>
<h2 id="clear-my-data">${c.clearH}</h2>${c.clearBody}
<p><button id="clear" type="button" hidden data-confirm="${esc(c.clearConfirm)}" data-done="${esc(c.clearDone)}">${c.clearBtn}</button></p>
<p id="clear-msg" role="status" aria-live="polite"></p>
<noscript><p class="mu">${c.noScript}</p></noscript>`;
}

function page(page: PageId, lang: Lang): string {
  const c = CONTENT[lang];
  const sections =
    page === 'storage'
      ? storageBody(c)
      : (page === 'privacy' ? c.privacy : c.terms)
          .map((s) => `<h2>${s.h}</h2>\n${fill(s.body, c, lang)}`)
          .join('\n');
  const nav = PAGES.map((p) =>
    p === page
      ? `<a href="${href(p, lang)}" aria-current="page">${c.titles[p]}</a>`
      : `<a href="${href(p, lang)}">${c.titles[p]}</a>`,
  ).join('');
  const langs = LANGS.map((l) =>
    l === lang
      ? `<a href="${href(page, l)}" lang="${l}" hreflang="${l}" aria-current="true">${CONTENT[l].name}</a>`
      : `<a href="${href(page, l)}" lang="${l}" hreflang="${l}">${CONTENT[l].name}</a>`,
  ).join('');
  const csp = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    `script-src 'sha256-${CLEAR_HASH}'`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return `<!doctype html>
<!-- Generated by scripts/build-legal.ts from scripts/legal-content.ts. Edit those, then run: npm run legal -->
<html lang="${lang}" dir="${c.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${c.titles[page]} · GravityMap</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<a class="brand" href="../index.html">${LOGO}GravityMap</a>
<nav aria-label="${c.titles.privacy}, ${c.titles.storage}, ${c.titles.terms}">${nav}</nav>
<nav class="langs" aria-label="Language">${langs}</nav>
</header>
<main>
<h1>${c.titles[page]}</h1>
<p class="upd">${c.updated}: <time datetime="${LAST_UPDATED}">${LAST_UPDATED}</time></p>
${sections}
</main>
<footer><a href="../index.html">${c.back}</a></footer>
${page === 'storage' ? `<script>${CLEAR_SCRIPT}</script>\n` : ''}</body>
</html>
`;
}

mkdirSync(OUT, { recursive: true });
for (const lang of LANGS) {
  for (const p of PAGES) {
    writeFileSync(join(OUT, href(p, lang)), page(p, lang));
  }
}
console.log(`Wrote ${LANGS.length * PAGES.length} pages to public/legal/`);
