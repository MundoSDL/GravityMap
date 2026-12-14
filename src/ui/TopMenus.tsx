// src/ui/TopMenus.tsx
// The top-bar menus of the three-column workspace (Phase 9): Project, Style, Sources, Help.
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentLocale, t, type TranslationKey } from '../i18n/index';
import { clearSiteContext } from '../data/site-loader';
import { resetStyleToDefault } from '../style/state';
import { resetLayerList } from '../state/layers';
import { legalUrl } from '../privacy/legal-links';
import { activeSupportLinks } from '../support/links';
import { openAboutModal, openProjectModal } from './ProjectAndHelpModals';
import { startTour } from './tour/tour-state';
import { openStudyTab } from './workspace-state';

interface MenuItem {
  label: TranslationKey;
  testId: string;
  /** Runs the item; or `href` opens a page in a new tab. */
  run?: () => void;
  href?: () => string;
  /** Opens a page on another site: adds `noreferrer` to the link. */
  external?: boolean;
  /** Shows a small "New" tag while the visitor has not yet seen the current release's news. */
  newsTag?: boolean;
}

interface MenuDef {
  id: string;
  testId: string;
  label: TranslationKey;
  items: MenuItem[];
}

const MENUS: MenuDef[] = [
  {
    id: 'project',
    testId: 'menu-project',
    label: 'menuProject',
    items: [
      { label: 'menuProjectFile', testId: 'open-project-modal-btn', run: openProjectModal },
      {
        label: 'menuResetAll',
        testId: 'reset-site-and-style-btn',
        run: () => {
          clearSiteContext();
          resetStyleToDefault();
          resetLayerList();
        },
      },
    ],
  },
  {
    id: 'style',
    testId: 'menu-style',
    label: 'menuStyle',
    items: [
      {
        label: 'menuDiagramStyle',
        testId: 'menu-diagram-style',
        run: () => openStudyTab('diagrams'),
      },
      { label: 'menuResetStyle', testId: 'menu-reset-style', run: resetStyleToDefault },
    ],
  },
  {
    id: 'sources',
    testId: 'menu-sources',
    label: 'menuSources',
    items: [
      { label: 'menuDataSources', testId: 'menu-data-sources', run: openAboutModal },
      {
        label: 'menuWhatWeStore',
        testId: 'menu-what-we-store',
        href: () => legalUrl('storage', currentLocale.value),
      },
    ],
  },
  {
    id: 'help',
    testId: 'menu-help',
    label: 'menuHelp',
    items: [
      {
        label: 'menuGuide',
        testId: 'menu-guide',
        href: () => (currentLocale.value === 'ar' ? 'guide/ar.html' : 'guide/index.html'),
      },
      { label: 'startTourBtn', testId: 'menu-tour', run: startTour },
      { label: 'menuWelcome', testId: 'menu-welcome', run: () => window.gmWelcome?.open() },
      { label: 'menuWhatsNew', testId: 'menu-whats-new', run: () => window.gmWelcome?.open('news'), newsTag: true },
      {
        label: 'legalPrivacy',
        testId: 'menu-privacy',
        href: () => legalUrl('privacy', currentLocale.value),
      },
      { label: 'menuAbout', testId: 'open-about-modal-btn', run: openAboutModal },
    ],
  },
  // Donations: its own menu next to Help, hidden when no support link is set.
  ...(activeSupportLinks().length > 0
    ? [
        {
          id: 'donate',
          testId: 'menu-donate',
          label: 'menuDonate' as const,
          items: activeSupportLinks().map((l): MenuItem => ({
            label: l.label,
            testId: `menu-donate-${l.id}`,
            href: () => l.url,
            external: true,
          })),
        },
      ]
    : []),
];

/** True until the visitor has seen the current release's What's new (set up in index.html). */
function useNewsFresh(): boolean {
  const [fresh, setFresh] = useState(() => !!window.gmNewsFresh);
  useEffect(() => {
    const onSeen = () => setFresh(false);
    window.addEventListener('gm:news-seen', onSeen);
    return () => window.removeEventListener('gm:news-seen', onSeen);
  }, []);
  return fresh;
}

function Menu({
  menu,
  open,
  setOpen,
}: {
  menu: MenuDef;
  open: boolean;
  setOpen: (o: boolean) => void;
}) {
  const newsFresh = useNewsFresh();
  const hasNews = newsFresh && menu.items.some((i) => i.newsTag);
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const onListKey = (e: KeyboardEvent) => {
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(i + step + items.length) % items.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  return (
    <div class="menu">
      <button
        ref={buttonRef}
        type="button"
        class="menu-btn"
        data-testid={menu.testId}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {t(menu.label)}
        {hasNews && <span class="menu-dot" data-testid={`${menu.testId}-news-dot`} aria-hidden="true" />}
      </button>
      {open && (
        <div
          ref={listRef}
          class="menu-list"
          role="menu"
          aria-label={t(menu.label)}
          onKeyDown={onListKey}
        >
          {menu.items.map((item) =>
            item.href ? (
              <a
                key={item.testId}
                role="menuitem"
                class="menu-item"
                data-testid={item.testId}
                href={item.href()}
                target="_blank"
                rel={item.external ? 'noopener noreferrer' : 'noopener'}
                onClick={() => close(false)}
              >
                {t(item.label)}
              </a>
            ) : (
              <button
                key={item.testId}
                type="button"
                role="menuitem"
                class="menu-item"
                data-testid={item.testId}
                onClick={() => {
                  close(false);
                  item.run?.();
                }}
              >
                {t(item.label)}
                {item.newsTag && newsFresh && (
                  <span class="menu-new" data-testid="menu-whats-new-tag">
                    {t('menuNew')}
                  </span>
                )}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function TopMenus() {
  const [openId, setOpenId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  // Clicking anywhere outside the menu bar closes the open menu.
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [openId]);

  return (
    <nav ref={barRef} class="menu-bar" aria-label="GravityMap" data-testid="menu-bar">
      {MENUS.map((m) => (
        <Menu
          key={m.id}
          menu={m}
          open={openId === m.id}
          setOpen={(o) => setOpenId(o ? m.id : null)}
        />
      ))}
    </nav>
  );
}
