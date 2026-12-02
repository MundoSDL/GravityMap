// src/ui/ProjectAndHelpModals.tsx
import { signal } from '@preact/signals';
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
import { startTour } from './tour/tour-state';
import { getUniqueDataSources } from '../data/sources';
import { currentLocale, LOCALE_LABELS, setLocale, t, type LocaleId } from '../i18n/index';
import { projectName } from '../state/project';
import {
  buildDebugDiagnosticsReport,
  clearAllCachedTilesAndClimate,
  downloadCurrentProjectFile,
  estimateAppCacheStats,
  validateAndApplyOpenSiteProjectJson,
} from '../storage/project-file';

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
      style={{
        display: 'inline-flex',
        padding: '2px',
        borderRadius: '7px',
        background: 'var(--bg-muted)',
        border: '1px solid var(--border-subtle)',
        gap: '2px',
      }}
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
            style={{
              padding: '3px 8px',
              borderRadius: '5px',
              border: 'none',
              background: isSelected ? 'var(--accent)' : 'transparent',
              color: isSelected ? '#ffffff' : 'var(--text-secondary)',
              fontSize: '0.73rem',
              fontWeight: 600,
              cursor: 'pointer',
              lineHeight: 1.3,
            }}
          >
            {LOCALE_LABELS[loc]}
          </button>
        );
      })}
    </div>
  );
}

const KEYBOARD_SHORTCUTS: ReadonlyArray<{ key: string; action: string }> = [
  { key: 'R', action: 'Draw Metric Rectangle Boundary' },
  { key: 'C', action: 'Draw Circle Boundary' },
  { key: 'P', action: 'Draw Custom Polygon Boundary' },
  { key: 'S', action: 'Select & Edit Boundary Vertices' },
  { key: '2', action: 'Switch to 2D Map & Diagram Viewport' },
  { key: '3', action: 'Switch to 3D Architectural Massing Viewport' },
  { key: 'N', action: 'Reset Map Compass North / Pitch' },
  { key: 'Ctrl/Cmd + E', action: 'Open 2D & 3D CAD / BIM Export Dialog' },
  { key: 'Esc', action: 'Cancel Drawing / Close Active Dialog' },
  { key: 'Delete', action: 'Clear Active Site Boundary' },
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
      setStatusNotice(`Loaded project "${imported.projectName}" (${imported.style.presetId}).`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to import project file.');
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
        setStatusNotice(`Imported cadastral parcels from "${file.name}".`);
      } else {
        setStatusNotice(`Read "${file.name}" (${text.length} bytes).`);
      }
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to read parcels file.');
    } finally {
      input.value = '';
    }
  };

  const handleClearCache = async () => {
    const cleared = await clearAllCachedTilesAndClimate();
    await refreshCacheStats();
    setStatusNotice(`Cleared ${cleared} cached tile/climate entries.`);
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
            background: 'rgba(15, 23, 42, 0.55)',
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
                    fontSize: '0.95rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('projectMenuTitle')}
                </h2>
              </div>
              <button
                type="button"
                data-testid="close-project-modal-btn"
                aria-label="Close Project Dialog"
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
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    marginBottom: '6px',
                  }}
                >
                  Active Project Title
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
                    fontSize: '0.84rem',
                    fontWeight: 600,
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
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FileJson size={15} style={{ color: 'var(--accent)' }} />
                  <span>OpenSite Project File (.opensite.json)</span>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.74rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                  }}
                >
                  Saves your site boundary polygon, building height overrides, style preset, color
                  palette, and solar/wind settings without redistributing raw Overture/OSM data
                  (§6.13).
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
                      color: '#ffffff',
                      fontSize: '0.78rem',
                      fontWeight: 600,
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
                      fontSize: '0.78rem',
                      fontWeight: 600,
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
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <MapPin size={15} style={{ color: 'var(--accent)' }} />
                  <span>Cadastral Parcels Upload (Jordan DLS / GAM JTM & Global)</span>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.74rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                  }}
                >
                  Upload official cadastral parcel polygons from GeoJSON or AutoCAD DXF.
                  Automatically detects WGS84 (<code class="mono">EPSG:4326</code>) and Jordan
                  Transverse Mercator (<code class="mono">EPSG:28193</code> JTM).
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
                    fontSize: '0.78rem',
                    fontWeight: 600,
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
                      fontSize: '0.78rem',
                      fontWeight: 700,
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
                      fontSize: '0.72rem',
                      color: 'var(--text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    {cacheStats.entryCount} items ({cacheStats.formattedSize})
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
                      fontSize: '0.75rem',
                      fontWeight: 600,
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
                      fontSize: '0.75rem',
                      fontWeight: 600,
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
                      fontSize: '0.75rem',
                      fontWeight: 600,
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
                    background: 'rgba(16, 185, 129, 0.12)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: '#065f46',
                    fontSize: '0.76rem',
                    fontWeight: 600,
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
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#991b1b',
                    fontSize: '0.76rem',
                    fontWeight: 600,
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
            background: 'rgba(15, 23, 42, 0.58)',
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
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('aboutModalTitle')}
                </h2>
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
                  fontSize: '0.78rem',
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
                  fontSize: '0.78rem',
                }}
              >
                {t('openWelcomeBtn')}
              </button>
              <button
                type="button"
                data-testid="close-about-modal-btn"
                aria-label="Close About Dialog"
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
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                }}
              >
                {t('aboutFreeOpenSource')}
              </p>

              <div
                data-testid="about-legal"
                style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}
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
                    fontSize: '0.84rem',
                    fontWeight: 700,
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
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: 'var(--text-primary)',
                          marginBottom: '5px',
                        }}
                      >
                        {step.title}
                      </div>
                      <div
                        style={{
                          fontSize: '0.73rem',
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
                    fontSize: '0.84rem',
                    fontWeight: 700,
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
                      fontSize: '0.73rem',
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
                        <th style={{ padding: '8px 10px' }}>Dataset</th>
                        <th style={{ padding: '8px 10px' }}>License</th>
                        <th style={{ padding: '8px 10px' }}>Commercial</th>
                        <th style={{ padding: '8px 10px' }}>Required Attribution</th>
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
                          <td style={{ padding: '8px 10px', fontWeight: 600 }}>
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
                                fontWeight: 600,
                                fontSize: '0.68rem',
                                background: src.commercialUse
                                  ? 'rgba(16, 185, 129, 0.14)'
                                  : 'rgba(245, 158, 11, 0.16)',
                                color: src.commercialUse ? 'var(--ok-text)' : 'var(--warn-text)',
                              }}
                            >
                              {src.commercialUse ? 'Yes' : 'Non-Commercial'}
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
                    fontSize: '0.84rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Keyboard size={15} style={{ color: 'var(--accent)' }} />
                  <span>Keyboard Shortcuts</span>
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
                        fontSize: '0.73rem',
                      }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>{item.action}</span>
                      <kbd
                        class="mono"
                        style={{
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-strong)',
                          fontSize: '0.7rem',
                          fontWeight: 700,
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
