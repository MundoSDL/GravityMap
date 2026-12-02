// src/ui/tour/Tour.tsx
// The optional first-run tour (Phase 9). Lazy-loaded by App.tsx; its texts live here, not in the
// i18n dictionaries, so nothing of the tour is in the first download.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { currentLocale, type LocaleId } from '../../i18n';
import { markTourSeen, tourMode } from './tour-state';

interface Step {
  /** CSS selector of the element the step points at. */
  target: string;
  title: string;
  body: string;
}

interface TourText {
  offerTitle: string;
  offerBody: string;
  offerYes: string;
  offerNo: string;
  back: string;
  next: string;
  done: string;
  skip: string;
  /** `{n}` and `{total}` are filled in. */
  progress: string;
  steps: [string, string][];
}

const TARGETS = [
  '.search-bar-container',
  '[data-testid="draw-toolbar"]',
  '[data-testid="load-site-btn"]',
  '.panel-right',
  '[data-testid="open-export-dialog-btn"]',
  '[data-testid="menu-help"]',
];

export const TOUR_TEXT: Record<LocaleId, TourText> = {
  en: {
    offerTitle: 'New here?',
    offerBody: 'Take a one-minute tour of the main steps.',
    offerYes: 'Show me',
    offerNo: 'No thanks',
    back: 'Back',
    next: 'Next',
    done: 'Done',
    skip: 'Skip tour',
    progress: 'Step {n} of {total}',
    steps: [
      ['Find a place', 'Search for a city, address or landmark, or pan the map to your site.'],
      [
        'Draw your site',
        'Draw the site boundary as a circle, rectangle or polygon. Exact sizes go in the fields below.',
      ],
      [
        'Load the context',
        'Load buildings, roads, terrain and parcels around the site from open data.',
      ],
      [
        'Study the site',
        'The study tabs on the right: diagram style, analysis (terrain, sun, shadows, wind), key figures and the report.',
      ],
      [
        'Export',
        'Export drawings as SVG, PDF or DXF, models for Rhino, SketchUp or 3D printing, and the site report.',
      ],
      [
        'Help',
        'The Help menu has this tour, the welcome screen, privacy, and About with the licences.',
      ],
    ],
  },
  de: {
    offerTitle: 'Neu hier?',
    offerBody: 'Eine einminütige Tour durch die wichtigsten Schritte.',
    offerYes: 'Zeigen',
    offerNo: 'Nein, danke',
    back: 'Zurück',
    next: 'Weiter',
    done: 'Fertig',
    skip: 'Tour überspringen',
    progress: 'Schritt {n} von {total}',
    steps: [
      [
        'Ort finden',
        'Suchen Sie nach einer Stadt, Adresse oder Sehenswürdigkeit, oder verschieben Sie die Karte zu Ihrem Standort.',
      ],
      [
        'Standort zeichnen',
        'Zeichnen Sie die Standortgrenze als Kreis, Rechteck oder Polygon. Exakte Maße geben Sie in den Feldern darunter ein.',
      ],
      [
        'Umgebung laden',
        'Laden Sie Gebäude, Straßen, Gelände und Flurstücke rund um den Standort aus offenen Daten.',
      ],
      [
        'Standort untersuchen',
        'Die Untersuchungen rechts: Diagrammstil, Analyse (Gelände, Sonne, Schatten, Wind), Kennzahlen und der Bericht.',
      ],
      [
        'Exportieren',
        'Exportieren Sie Zeichnungen als SVG, PDF oder DXF, Modelle für Rhino, SketchUp oder 3D-Druck und den Standortbericht.',
      ],
      [
        'Hilfe',
        'Im Hilfe-Menü finden Sie diese Tour, den Willkommensbildschirm, den Datenschutz und „Über“ mit den Lizenzen.',
      ],
    ],
  },
  ar: {
    offerTitle: 'جديد هنا؟',
    offerBody: 'جولة لمدة دقيقة على الخطوات الرئيسية.',
    offerYes: 'أرني',
    offerNo: 'لا، شكرًا',
    back: 'السابق',
    next: 'التالي',
    done: 'تم',
    skip: 'تخطَّ الجولة',
    progress: 'الخطوة {n} من {total}',
    steps: [
      ['ابحث عن مكان', 'ابحث عن مدينة أو عنوان أو معلم، أو حرّك الخريطة إلى موقعك.'],
      [
        'ارسم موقعك',
        'ارسم حدود الموقع كدائرة أو مستطيل أو مضلع. أدخل الأبعاد الدقيقة في الحقول أدناه.',
      ],
      ['حمّل المحيط', 'حمّل المباني والطرق والتضاريس وقطع الأراضي حول الموقع من بيانات مفتوحة.'],
      [
        'ادرس الموقع',
        'تبويبات الدراسة في الجهة المقابلة: نمط المخطط، والتحليل (التضاريس والشمس والظلال والرياح)، والمؤشرات، والتقرير.',
      ],
      [
        'التصدير',
        'صدّر الرسومات بصيغ SVG أو PDF أو DXF، والنماذج لـ Rhino أو SketchUp أو الطباعة ثلاثية الأبعاد، وتقرير الموقع.',
      ],
      [
        'المساعدة',
        'في قائمة المساعدة تجد هذه الجولة وشاشة الترحيب والخصوصية، وصفحة «حول» مع التراخيص.',
      ],
    ],
  },
};

export function stepsFor(locale: LocaleId): Step[] {
  return TOUR_TEXT[locale].steps.map(([title, body], i) => ({
    target: TARGETS[i] ?? 'body',
    title,
    body,
  }));
}

const CARD_W = 320;
const GAP = 12;
const PAD = 6;

const btn = {
  font: 'inherit',
  fontSize: '0.8rem',
  fontWeight: 500,
  padding: '6px 12px',
  borderRadius: '6px',
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  cursor: 'pointer',
} as const;
const primary = {
  ...btn,
  background: 'var(--accent)',
  borderColor: 'var(--accent)',
  color: 'var(--accent-contrast)',
};
const card = {
  position: 'fixed',
  zIndex: 1201,
  width: `min(${CARD_W}px, calc(100vw - 24px))`,
  padding: '16px',
  borderRadius: '8px',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-strong)',
  boxShadow: '0 10px 30px rgba(0,0,0,.3)',
  fontSize: '0.84rem',
  lineHeight: 1.5,
} as const;

/** Keeps Tab inside the card. */
function trapTab(e: KeyboardEvent, root: HTMLElement | null) {
  if (e.key !== 'Tab' || !root) return;
  const items = [...root.querySelectorAll<HTMLElement>('button')];
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function TourOffer({ text }: { text: TourText }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus(), []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby="tour-offer-title"
      aria-describedby="tour-offer-body"
      data-testid="tour-offer"
      onKeyDown={(e) => {
        if (e.key === 'Escape') markTourSeen();
        trapTab(e, ref.current);
      }}
      style={{ ...card, insetInlineEnd: '16px', bottom: '44px' }}
    >
      <h2 id="tour-offer-title" style={{ margin: '0 0 4px', fontSize: '0.95rem', fontWeight: 500 }}>
        {text.offerTitle}
      </h2>
      <p id="tour-offer-body" style={{ margin: '0 0 12px', color: 'var(--text-secondary)' }}>
        {text.offerBody}
      </p>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          style={primary}
          data-testid="tour-offer-yes"
          onClick={() => (tourMode.value = 'run')}
        >
          {text.offerYes}
        </button>
        <button type="button" style={btn} data-testid="tour-offer-no" onClick={markTourSeen}>
          {text.offerNo}
        </button>
      </div>
    </div>
  );
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

function TourSteps({ text, steps }: { text: TourText; steps: Step[] }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [, setTick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const step = steps[index] ?? steps[0];
  const last = index === steps.length - 1;

  useLayoutEffect(() => {
    const el = step ? document.querySelector<HTMLElement>(step.target) : null;
    if (!el || el.getClientRects().length === 0) {
      setBox(null);
      return;
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    // Large regions (a whole panel) are clipped to the viewport.
    const top = Math.max(r.top, 0);
    const left = Math.max(r.left, 0);
    setBox({
      top,
      left,
      width: Math.min(r.right, innerWidth) - left,
      height: Math.min(r.bottom, innerHeight) - top,
    });
  }, [step]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[data-tour-next]')?.focus();
  }, [index]);

  useEffect(() => {
    const onResize = () => setTick((t) => t + 1);
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);

  if (!step) return null;

  // Place the card below the target, else above, else beside it; always inside the viewport.
  let pos: { top: number; left: number };
  const w = Math.min(CARD_W, innerWidth - 24);
  const h = ref.current?.offsetHeight ?? 170;
  if (!box) {
    pos = { top: (innerHeight - h) / 2, left: (innerWidth - w) / 2 };
  } else {
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - h;
    let top: number;
    let left = box.left + box.width / 2 - w / 2;
    if (below + h <= innerHeight - 8) top = below;
    else if (above >= 8) top = above;
    else {
      // Tall target such as a side panel: put the card beside it.
      top = Math.min(Math.max(box.top + 24, 8), innerHeight - h - 8);
      left =
        box.left > innerWidth / 2 ? box.left - PAD - GAP - w : box.left + box.width + PAD + GAP;
    }
    pos = { top, left: Math.min(Math.max(left, 12), innerWidth - w - 12) };
  }

  const go = (i: number) => {
    if (i >= steps.length) markTourSeen();
    else setIndex(Math.max(0, i));
  };

  return (
    <>
      <div aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: 1200 }} />
      {box ? (
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          style={{
            position: 'fixed',
            zIndex: 1200,
            top: `${box.top - PAD}px`,
            left: `${box.left - PAD}px`,
            width: `${box.width + PAD * 2}px`,
            height: `${box.height + PAD * 2}px`,
            borderRadius: '8px',
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.55)',
            outline: '2px solid var(--accent)',
            pointerEvents: 'none',
            transition: 'all 0.2s ease',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'var(--bg-canvas)',
          }}
        />
      )}
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-step-title"
        aria-describedby="tour-step-body"
        data-testid="tour-card"
        onKeyDown={(e) => {
          if (e.key === 'Escape') markTourSeen();
          else if (e.key === 'ArrowRight' && !e.shiftKey)
            go(index + (document.dir === 'rtl' ? -1 : 1));
          else if (e.key === 'ArrowLeft' && !e.shiftKey)
            go(index + (document.dir === 'rtl' ? 1 : -1));
          trapTab(e, ref.current);
        }}
        style={{ ...card, top: `${pos.top}px`, left: `${pos.left}px` }}
      >
        <p
          style={{ margin: '0 0 2px', fontSize: '0.72rem', color: 'var(--text-secondary)' }}
          aria-live="polite"
        >
          {text.progress.replace('{n}', String(index + 1)).replace('{total}', String(steps.length))}
        </p>
        <h2
          id="tour-step-title"
          style={{ margin: '0 0 4px', fontSize: '0.95rem', fontWeight: 500 }}
        >
          {step.title}
        </h2>
        <p id="tour-step-body" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>
          {step.body}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            style={{ ...btn, border: 'none', paddingInline: 0 }}
            onClick={markTourSeen}
          >
            {text.skip}
          </button>
          <span style={{ flex: 1 }} />
          {index > 0 && (
            <button type="button" style={btn} onClick={() => go(index - 1)}>
              {text.back}
            </button>
          )}
          <button
            type="button"
            style={primary}
            data-tour-next
            data-testid="tour-next"
            onClick={() => go(index + 1)}
          >
            {last ? text.done : text.next}
          </button>
        </div>
      </div>
    </>
  );
}

export function Tour() {
  const mode = tourMode.value;
  const locale = currentLocale.value;
  const text = TOUR_TEXT[locale];
  if (mode === 'offer') return <TourOffer text={text} />;
  if (mode === 'run') return <TourSteps text={text} steps={stepsFor(locale)} />;
  return null;
}
