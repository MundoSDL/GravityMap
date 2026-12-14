// src/report/text-image.ts
// The report's font draws Latin only. A label in another script (Arabic, Cyrillic, Chinese …)
// is therefore drawn by the browser into a small picture and placed on the sheet like text.
// Where no canvas exists (tests, old browsers) nothing is made and the caller uses a fallback.
import { sanitizePdfText } from './font';

export interface TextImage {
  /** PNG data URL. */
  dataUrl: string;
  /** Width / height of the picture. */
  aspect: number;
}

/** True when the report font would drop part of the text. */
export function needsTextImage(text: string): boolean {
  return [...text].some((ch) => ch.trim() !== '' && sanitizePdfText(ch) === '');
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

const FONT_STACK =
  '"Noto Sans Arabic", "Noto Sans", "Segoe UI", Tahoma, "Arial Unicode MS", "Helvetica Neue", Arial, sans-serif';

/** Draws one line of text into a PNG, or returns null when this environment cannot. */
export function renderTextImage(text: string, color = '#1e1e1e', weight: 400 | 500 = 500): TextImage | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const px = 64;
    const font = `${weight} ${px}px ${FONT_STACK}`;
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width);
    if (!Number.isFinite(width) || width <= 0) return null;
    const pad = Math.round(px * 0.18);
    canvas.width = width + pad * 2;
    canvas.height = Math.round(px * 1.5);
    // Resizing a canvas resets its state.
    const g = canvas.getContext('2d')!;
    g.font = font;
    g.fillStyle = color;
    g.textBaseline = 'middle';
    const rtl = RTL.test(text);
    g.direction = rtl ? 'rtl' : 'ltr';
    g.textAlign = rtl ? 'right' : 'left';
    g.fillText(text, rtl ? canvas.width - pad : pad, canvas.height / 2);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl.startsWith('data:image/png')) return null;
    return { dataUrl, aspect: canvas.width / canvas.height };
  } catch {
    return null;
  }
}
