// src/ui/app-notice.tsx
import { signal } from '@preact/signals';
import { t, type TranslationKey } from '../i18n';

/**
 * App-wide notice shown above the status bar, e.g. when a lazy-loaded chunk
 * fails after a redeploy. Stored as a translation key so it follows the UI language.
 */
export const appNotice = signal<TranslationKey | null>(null);

export function showAppNotice(key: TranslationKey): void {
  appNotice.value = key;
}

export function dismissAppNotice(): void {
  appNotice.value = null;
}

export function AppNoticeBanner() {
  const key = appNotice.value;
  if (!key) return null;
  return (
    <div
      role="alert"
      data-testid="app-notice"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '44px',
        transform: 'translateX(-50%)',
        zIndex: 1000,
        maxWidth: 'min(560px, calc(100vw - 32px))',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        padding: '10px 12px',
        borderRadius: '8px',
        border: '1px solid var(--border-strong)',
        background: 'var(--bg-surface)',
        color: 'var(--text-primary)',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.18)',
        fontSize: '0.8rem',
      }}
    >
      <span style={{ flex: 1 }}>{t(key)}</span>
      <button
        type="button"
        data-testid="app-notice-reload"
        onClick={() => window.location.reload()}
        style={{
          padding: '4px 10px',
          borderRadius: '5px',
          border: 'none',
          background: 'var(--accent)',
          color: 'var(--accent-contrast)',
          cursor: 'pointer',
          fontSize: '0.78rem',
        }}
      >
        {t('reloadPageBtn')}
      </button>
      <button
        type="button"
        data-testid="app-notice-dismiss"
        onClick={dismissAppNotice}
        style={{
          padding: '4px 8px',
          borderRadius: '5px',
          border: '1px solid var(--border-subtle)',
          background: 'transparent',
          color: 'var(--text-secondary)',
          cursor: 'pointer',
          fontSize: '0.78rem',
        }}
      >
        {t('dismissNotice')}
      </button>
    </div>
  );
}
