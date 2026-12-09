// src/ui/RoofColorsToggle.tsx
// The switch for roof colours (v0.19.0) and what it found, shown with the 3D view controls.
import { t } from '../i18n/index';
import { roofColorStatus, roofColorsOn } from '../state/roof-colors';

export function RoofColorsToggle({ compact = false }: { compact?: boolean }) {
  const status = roofColorStatus.value;
  const note =
    status.state === 'loading'
      ? t('roofColorsLoading')
      : status.state === 'done' && status.total > 0
        ? t('roofColorsFound', { found: status.found, total: status.total })
        : status.state === 'error'
          ? t('roofColorsError', { message: status.message })
          : null;
  return (
    <div class="roof-colors-toggle" data-testid="roof-colors-toggle">
      <label class="check-row">
        <input
          type="checkbox"
          data-testid="roof-colors-on"
          checked={roofColorsOn.value}
          onChange={(e) => (roofColorsOn.value = e.currentTarget.checked)}
        />
        <span title={t('roofColorsHint')}>{t('roofColorsShow')}</span>
      </label>
      {note && (
        <div
          class="field-hint"
          data-testid="roof-colors-status"
          role="status"
          style={compact ? { fontSize: '10px', padding: '0 8px 4px' } : undefined}
        >
          {note}
        </div>
      )}
    </div>
  );
}
