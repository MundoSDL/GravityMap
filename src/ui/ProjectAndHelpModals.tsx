// src/ui/ProjectAndHelpModals.tsx
import { signal } from '@preact/signals';
import { version as appVersion } from '../../package.json';
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FolderOpen,
  HelpCircle,
  Keyboard,
  Layers,
  MapPin,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { showAppNotice } from './app-notice';
import { clearMyData } from '../privacy/clear-data';
import { legalUrl } from '../privacy/legal-links';
import { activeSupportLinks, LICENCE_URL, SOURCE_URL } from '../support/links';
import { startTour } from './tour/tour-state';
import { getUniqueDataSources } from '../data/sources';
import {
  currentLocale,
  LOCALE_LABELS,
  setLocale,
  t,
  type LocaleId,
  type TranslationKey,
} from '../i18n/index';
import { projectName } from '../state/project';
import {
  buildDebugDiagnosticsReport,
  clearAllCachedTilesAndClimate,
  downloadCurrentProjectFile,
  estimateAppCacheStats,
  validateAndApplyOpenSiteProjectJson,
} from '../storage/project-file';

const supportLinks = activeSupportLinks();

/** A small coffee cup for the Ko-fi button, drawn here so nothing is loaded from Ko-fi. */
function KofiCup() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 7h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V7Z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
      <path
        d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      <path
        d="M10 14.6s-2.3-1.4-2.3-3a1.3 1.3 0 0 1 2.3-.8 1.3 1.3 0 0 1 2.3.8c0 1.6-2.3 3-2.3 3Z"
        fill="#ff5e5b"
      />
      <path d="M5 21h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  );
}

export const isAboutModalOpen = signal<boolean>(false);
export const isProjectModalOpen = signal<boolean>(false);

export function openAboutModal(): void {
  isProjectModalOpen.value = false;
  isAboutModalOpen.value = true;
}

export function closeAboutModal(): void {
  isAboutModalOpen.value = false;
}

export function openProjectModal(): void {
  isAboutModalOpen.value = false;
  isProjectModalOpen.value = true;
}

export function closeProjectModal(): void {
  isProjectModalOpen.value = false;
}

const LOCALE_ORDER: readonly LocaleId[] = ['en', 'de', 'ar'] as const;

/**
 * Compact `EN | DE | عربي` segmented language switcher pill for the Top Bar.
 */
export function LanguageSwitcher() {
  const active = currentLocale.value;

  return (
    <div
      data-testid="language-switcher"
      role="group"
      aria-label={t('languageLabel')}
      class="segmented"
    >
      {LOCALE_ORDER.map((loc) => {
        const isSelected = active === loc;
        return (
          <button
            key={loc}
            type="button"
            data-testid={`lang-btn-${loc}`}
            aria-pressed={isSelected}
            onClick={() => {
              void setLocale(loc).then((ok) => {
                if (!ok) showAppNotice('chunkLoadFailedLocale');
              });
            }}
            title={`${t('languageLabel')}: ${LOCALE_LABELS[loc]}`}
          >
            {LOCALE_LABELS[loc]}
          </button>
        );
      })}
    </div>
  );
}

const KEYBOARD_SHORTCUTS: ReadonlyArray<{ key: string; action: TranslationKey }> = [
  { key: 'R', action: 'kbRectangle' },
  { key: 'C', action: 'kbCircle' },
  { key: 'P', action: 'kbPolygon' },
  { key: 'S', action: 'kbSelect' },
  { key: '2', action: 'kb2D' },
  { key: '3', action: 'kb3D' },
  { key: 'N', action: 'kbNorth' },
  { key: 'Ctrl/Cmd + Z', action: 'kbUndo' },
  { key: 'Ctrl/Cmd + Shift + Z', action: 'kbRedo' },
  { key: 'Ctrl/Cmd + E', action: 'kbExport' },
  { key: 'Esc', action: 'kbEscape' },
  { key: 'Delete', action: 'kbDelete' },
];

export interface ProjectAndHelpModalsProps {
  onImportParcelsContent?: (content: string, filename: string) => void;
}

export function ProjectAndHelpModals({ onImportParcelsContent }: ProjectAndHelpModalsProps) {
  const projectOpen = isProjectModalOpen.value;
  const aboutOpen = isAboutModalOpen.value;

  const projectFileInputRef = useRef<HTMLInputElement | null>(null);
  const parcelsFileInputRef = useRef<HTMLInputElement | null>(null);

  const [cacheStats, setCacheStats] = useState<{
    entryCount: number;
    formattedSize: string;
  }>({ entryCount: 0, formattedSize: '0 KB' });
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [debugCopied, setDebugCopied] = useState<boolean>(false);

  const refreshCacheStats = useCallback(async () => {
    const stats = await estimateAppCacheStats();
    setCacheStats({
      entryCount: stats.entryCount,
      formattedSize: stats.formattedSize,
    });
  }, []);

  useEffect(() => {
    if (projectOpen) {
      setStatusNotice(null);
      setErrorNotice(null);
      setDebugCopied(false);
      void refreshCacheStats();
    }
  }, [projectOpen, refreshCacheStats]);

  // Revert the "Copied!" label after 2 s so a second copy gives fresh feedback;
  // the timer is cleared if the modal closes or unmounts first.
  useEffect(() => {
    if (!debugCopied) return;
    const timer = setTimeout(() => setDebugCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [debugCopied]);

  useEffect(() => {
    if (!projectOpen && !aboutOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeProjectModal();
        closeAboutModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [projectOpen, aboutOpen]);

  const handleImportProjectFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setStatusNotice(null);
    setErrorNotice(null);
    try {
      const text = await file.text();
      const imported = validateAndApplyOpenSiteProjectJson(text);
      setStatusNotice(
        t('noticeProjectLoaded', { name: imported.projectName, style: imported.style.presetId }),
      );
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : t('noticeProjectFailed'));
    } finally {
      input.value = '';
    }
  };

  const handleImportParcelsFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setStatusNotice(null);
    setErrorNotice(null);
    try {
      const text = await file.text();
      if (onImportParcelsContent) {
        onImportParcelsContent(text, file.name);
        setStatusNotice(t('noticeParcelsImported', { file: file.name }));
      } else {
        setStatusNotice(t('noticeFileRead', { file: file.name, bytes: text.length }));
      }
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : t('noticeParcelsFailed'));
    } finally {
      input.value = '';
    }
  };

  const handleClearCache = async () => {
    const cleared = await clearAllCachedTilesAndClimate();
    await refreshCacheStats();
    setStatusNotice(t('noticeCacheCleared', { n: cleared }));
  };

  const handleClearMyData = async () => {
    if (!window.confirm(t('clearMyDataConfirm'))) return;
    await clearMyData();
    window.location.reload();
  };

  const handleCopyDebugInfo = async () => {
    const reportJson = buildDebugDiagnosticsReport();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(reportJson);
      }
    } catch {
      // Clipboard write may be restricted in non-HTTPS contexts
    }
    setDebugCopied(true);
    setStatusNotice(t('debugCopiedMsg'));
  };

  if (!projectOpen && !aboutOpen) {
    return null;
  }

  return (
    <>
      {/* 1. Project File, Parcels & Cache Modal */}
      {projectOpen && (
        <div
          data-testid="project-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeProjectModal();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'var(--bg-canvas)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            data-testid="project-modal-card"
            style={{
              width: '100%',
              maxWidth: '540px',
              background: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'var(--bg-muted)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FolderOpen size={18} style={{ color: 'var(--accent)' }} />
                <h2
                  id="project-modal-title"
                  style={{
                    margin: 0,
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('projectMenuTitle')}
                </h2>
              </div>
              <button
                type="button"
                data-testid="close-project-modal-btn"
                aria-label={t('closeProjectDialog')}
                onClick={closeProjectModal}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px',
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div
              style={{
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                maxHeight: '78vh',
                overflowY: 'auto',
              }}
            >
              {/* Active Project Name Input */}
              <div>
                <label
                  htmlFor="project-name-input"
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontWeight: 500,
                    color: 'var(--text-secondary)',
                    marginBottom: '6px',
                  }}
                >
                  {t('projectTitleLabel')}
                </label>
                <input
                  id="project-name-input"
                  data-testid="project-name-input"
                  type="text"
                  value={projectName.value}
                  onInput={(e) => {
                    projectName.value = (e.currentTarget as HTMLInputElement).value;
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '12px',
                    fontWeight: 500,
                  }}
                />
              </div>

              {/* Project Export / Import (.opensite.json) */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '8px',
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FileJson size={15} style={{ color: 'var(--accent)' }} />
                  <span>{t('projectFileHeading')}</span>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                  }}
                >
                  {t('projectFileText')}
                </p>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="export-project-json-btn"
                    onClick={downloadCurrentProjectFile}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--accent)',
                      background: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Download size={14} />
                    <span>{t('exportProjectJson')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="import-project-json-btn"
                    onClick={() => projectFileInputRef.current?.click()}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Upload size={14} />
                    <span>{t('importProjectJson')}</span>
                  </button>
                  <input
                    ref={projectFileInputRef}
                    data-testid="import-project-json-input"
                    type="file"
                    accept=".json,.opensite.json,application/json"
                    onChange={handleImportProjectFile}
                    style={{ display: 'none' }}
                  />
                </div>
              </div>

              {/* Cadastral Parcel Import (.geojson / .dxf — WGS84 & Jordan JTM EPSG:28193) */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '8px',
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <MapPin size={15} style={{ color: 'var(--accent)' }} />
                  <span>{t('parcelsHeading')}</span>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                  }}
                >
                  {t('parcelsText')}
                </p>
                <button
                  type="button"
                  data-testid="import-parcels-file-btn"
                  onClick={() => parcelsFileInputRef.current?.click()}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Upload size={14} />
                  <span>{t('importParcelsFile')}</span>
                </button>
                <input
                  ref={parcelsFileInputRef}
                  data-testid="import-parcels-file-input"
                  type="file"
                  accept=".geojson,.json,.dxf"
                  onChange={handleImportParcelsFile}
                  style={{ display: 'none' }}
                />
              </div>

              {/* Cache & Diagnostics Section */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: '8px',
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--text-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Database size={15} style={{ color: 'var(--accent)' }} />
                    <span>{t('cacheAndDiagnostics')}</span>
                  </div>
                  <span
                    class="mono"
                    data-testid="cache-stats-badge"
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-secondary)',
                      fontWeight: 500,
                    }}
                  >
                    {t('cacheItems', { n: cacheStats.entryCount, size: cacheStats.formattedSize })}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="clear-cache-btn"
                    onClick={handleClearCache}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <Trash2 size={13} />
                    <span>{t('clearCacheBtn')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="clear-my-data-btn"
                    onClick={handleClearMyData}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <Trash2 size={13} />
                    <span>{t('clearMyDataBtn')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="copy-debug-info-btn"
                    onClick={handleCopyDebugInfo}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    {debugCopied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{debugCopied ? t('copiedShort') : t('copyDebugInfoBtn')}</span>
                  </button>
                </div>
              </div>

              {statusNotice && (
                <div
                  data-testid="project-modal-status"
                  style={{
                    padding: '9px 12px',
                    borderRadius: '6px',
                    background: 'var(--ok-bg)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: 'var(--ok-text)',
                    fontSize: '12px',
                    fontWeight: 500,
                  }}
                >
                  {statusNotice}
                </div>
              )}

              {errorNotice && (
                <div
                  data-testid="project-modal-error"
                  style={{
                    padding: '9px 12px',
                    borderRadius: '6px',
                    background: 'var(--danger-bg)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: 'var(--danger)',
                    fontSize: '12px',
                    fontWeight: 500,
                  }}
                >
                  {errorNotice}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Landing / About / Licenses / Shortcuts Modal */}
      {aboutOpen && (
        <div
          data-testid="about-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="about-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAboutModal();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'var(--bg-canvas)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            data-testid="about-modal-card"
            style={{
              width: '100%',
              maxWidth: '780px',
              maxHeight: '85vh',
              background: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.28)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: '15px 20px',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'var(--bg-muted)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <HelpCircle size={18} style={{ color: 'var(--accent)' }} />
                <h2
                  id="about-modal-title"
                  style={{
                    margin: 0,
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('aboutModalTitle')}
                </h2>
                <span
                  class="mono"
                  dir="ltr"
                  data-testid="about-version"
                  style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                >
                  {t('brandVersion', { version: appVersion })}
                </span>
              </div>
              <button
                type="button"
                data-testid="start-tour-btn"
                onClick={() => {
                  closeAboutModal();
                  startTour();
                }}
                style={{
                  marginInlineStart: 'auto',
                  marginInlineEnd: '8px',
                  padding: '4px 10px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  fontSize: '12px',
                }}
              >
                {t('startTourBtn')}
              </button>
              <button
                type="button"
                data-testid="open-welcome-btn"
                onClick={() => {
                  closeAboutModal();
                  window.gmWelcome?.open();
                }}
                style={{
                  marginInlineEnd: '8px',
                  padding: '4px 10px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  fontSize: '12px',
                }}
              >
                {t('openWelcomeBtn')}
              </button>
              <button
                type="button"
                data-testid="close-about-modal-btn"
                aria-label={t('closeAboutDialog')}
                onClick={closeAboutModal}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px',
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div
              style={{
                padding: '20px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
              }}
            >
              <p
                data-testid="about-free-open-source"
                style={{
                  margin: 0,
                  fontSize: '12px',
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                }}
              >
                {t('aboutFreeOpenSource')}
              </p>

              <nav
                data-testid="about-source"
                aria-label={t('aboutSourceCode')}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '4px 14px',
                  fontSize: '11px',
                  color: 'var(--text-secondary)',
                }}
              >
                <a
                  href={SOURCE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="about-source-link"
                >
                  {t('aboutSourceCode')}
                </a>
                <a href={LICENCE_URL} target="_blank" rel="noopener noreferrer">
                  {t('aboutLicenceLink')}
                </a>
              </nav>

              {supportLinks.length > 0 && (
                <div
                  data-testid="about-support"
                  style={{ fontSize: '11px', color: 'var(--text-secondary)' }}
                >
                  <p style={{ margin: '0 0 4px' }}>{t('supportBody')}</p>
                  <nav
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '8px 14px',
                      marginTop: '8px',
                    }}
                  >
                    {supportLinks.map((l) =>
                      l.id === 'kofi' ? (
                        <a
                          key={l.id}
                          class="kofi-btn"
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="about-support-kofi"
                        >
                          <KofiCup />
                          {t('supportKofiBtn')}
                        </a>
                      ) : (
                        <a
                          key={l.id}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`about-support-${l.id}`}
                        >
                          {t(l.label)}
                        </a>
                      ),
                    )}
                  </nav>
                </div>
              )}

              <div
                data-testid="about-legal"
                style={{ fontSize: '11px', color: 'var(--text-secondary)' }}
              >
                <p style={{ margin: '0 0 4px' }}>{t('legalSectionBody')}</p>
                <nav
                  aria-label={t('legalSectionTitle')}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}
                >
                  <a
                    href={legalUrl('privacy', currentLocale.value)}
                    target="_blank"
                    rel="noopener"
                    data-testid="about-privacy-link"
                  >
                    {t('legalPrivacy')}
                  </a>
                  <a href={legalUrl('storage', currentLocale.value)} target="_blank" rel="noopener">
                    {t('legalStorage')}
                  </a>
                  <a href={legalUrl('terms', currentLocale.value)} target="_blank" rel="noopener">
                    {t('legalTerms')}
                  </a>
                </nav>
              </div>

              {/* 3-Step Visual Explainer (§7.2 / §7.5) */}
              <div>
                <h3
                  style={{
                    margin: '0 0 10px 0',
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Layers size={15} style={{ color: 'var(--accent)' }} />
                  <span>{t('howItWorksTitle')}</span>
                </h3>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '12px',
                  }}
                >
                  {[
                    {
                      title: t('step1Title'),
                      desc: t('step1Desc'),
                    },
                    {
                      title: t('step2Title'),
                      desc: t('step2Desc'),
                    },
                    {
                      title: t('step3Title'),
                      desc: t('step3Desc'),
                    },
                  ].map((step) => (
                    <div
                      key={step.title}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        background: 'var(--bg-muted)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                          marginBottom: '5px',
                        }}
                      >
                        {step.title}
                      </div>
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.45,
                        }}
                      >
                        {step.desc}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Data Sources & Open Licenses Registry (§6.14 & §12) */}
              <div>
                <h3
                  style={{
                    margin: '0 0 10px 0',
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ShieldCheck size={15} style={{ color: 'var(--accent)' }} />
                  <span>{t('dataSourcesAndLicenses')}</span>
                </h3>
                <div
                  style={{
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle)',
                    overflow: 'hidden',
                  }}
                >
                  <table
                    data-testid="data-sources-license-table"
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: '12px',
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          background: 'var(--bg-muted)',
                          textAlign: 'left',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <th style={{ padding: '8px 10px' }}>{t('thDataset')}</th>
                        <th style={{ padding: '8px 10px' }}>{t('thLicense')}</th>
                        <th style={{ padding: '8px 10px' }}>{t('thCommercial')}</th>
                        <th style={{ padding: '8px 10px' }}>{t('thAttribution')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {getUniqueDataSources().map((src) => (
                        <tr
                          key={src.id}
                          style={{
                            borderBottom: '1px solid var(--border-subtle)',
                          }}
                        >
                          <td style={{ padding: '8px 10px', fontWeight: 500 }}>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: 'var(--text-primary)',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <span>{src.name}</span>
                              <ExternalLink size={11} />
                            </a>
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <a
                              href={src.licenseUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: 'var(--accent)',
                                textDecoration: 'underline',
                              }}
                            >
                              {src.license}
                            </a>
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <span
                              style={{
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontWeight: 500,
                                fontSize: '11px',
                                background: src.commercialUse
                                  ? 'rgba(16, 185, 129, 0.14)'
                                  : 'rgba(245, 158, 11, 0.16)',
                                color: src.commercialUse ? 'var(--ok-text)' : 'var(--warn-text)',
                              }}
                            >
                              {src.commercialUse ? t('commercialYes') : t('commercialNo')}
                            </span>
                          </td>
                          <td
                            style={{
                              padding: '8px 10px',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {src.attribution}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Keyboard Shortcuts Reference Card */}
              <div>
                <h3
                  style={{
                    margin: '0 0 10px 0',
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Keyboard size={15} style={{ color: 'var(--accent)' }} />
                  <span>{t('keyboardShortcuts')}</span>
                </h3>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '6px',
                  }}
                >
                  {KEYBOARD_SHORTCUTS.map((item) => (
                    <div
                      key={item.key}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '6px',
                        background: 'var(--bg-muted)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                      }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>{t(item.action)}</span>
                      <kbd
                        class="mono"
                        style={{
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-strong)',
                          fontSize: '11px',
                          fontWeight: 500,
                        }}
                      >
                        {item.key}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
