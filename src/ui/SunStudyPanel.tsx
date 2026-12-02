// src/ui/SunStudyPanel.tsx
import {
  AlertCircle,
  Clock,
  Compass,
  Download,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Sun,
  SunMedium,
} from 'lucide-preact';
import type { SolarPresetId, SunPathDiagramData, SunPathTrack } from '../analysis/sun';
import {
  analysisError,
  applySolarPreset,
  computeSiteSunHours,
  isLoadingShadows,
  isLoadingSunHours,
  refreshShadowsForCurrentSite,
  setSunDateIso,
  setSunTimeMinutes,
  setSunTimeToSolarNoon,
  shadowsVisible,
  solarPosition,
  sunDateIso,
  sunHoursBands,
  sunHoursVisible,
  sunPathDiagram,
  sunPathOverlayVisible,
  sunTimeMinutes,
  toggleShadows,
  toggleSunHours,
  toggleSunPathOverlay,
} from '../data/analysis-loader';
import { t, type TranslationKey } from '../i18n/index';

const PRESET_BUTTONS: Array<{
  id: SolarPresetId;
  labelKey: TranslationKey;
  monthDay: string;
  titleKey: TranslationKey;
}> = [
  { id: 'spring_equinox', labelKey: 'sunDateMar20', monthDay: '03-20', titleKey: 'sunSpringEquinox' },
  { id: 'summer_solstice', labelKey: 'sunDateJun21', monthDay: '06-21', titleKey: 'sunSummerSolstice' },
  { id: 'autumn_equinox', labelKey: 'sunDateSep22', monthDay: '09-22', titleKey: 'sunAutumnEquinox' },
  { id: 'winter_solstice', labelKey: 'sunDateDec21', monthDay: '12-21', titleKey: 'sunWinterSolstice' },
];

const SUN_HOURS_COLOR_RAMP = [
  { hours: '0h', color: '#312e81' },
  { hours: '0.5h', color: '#1d4ed8' },
  { hours: '2h', color: '#0284c7' },
  { hours: '4h', color: '#14b8a6' },
  { hours: '6h', color: '#facc15' },
  { hours: '8h', color: '#f59e0b' },
  { hours: '10h+', color: '#ea580c' },
];

const CARDINAL_DIRECTIONS = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
];

function getCardinal(deg: number): string {
  const norm = (((deg % 360) + 360) % 360);
  const idx = Math.round(norm / 22.5) % 16;
  return CARDINAL_DIRECTIONS[idx] ?? 'N';
}

function formatMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

/**
 * Downloads the stereographic sun path diagram SVG element as a standalone .svg file.
 */
function downloadSunPathSvg(dateIso: string): void {
  const svgEl = document.getElementById('gravitymap-sunpath-svg');
  if (!svgEl) return;

  const serializer = new XMLSerializer();
  let svgString = serializer.serializeToString(svgEl);

  if (!svgString.includes('xmlns="http://www.w3.org/2000/svg"')) {
    svgString = svgString.replace(
      '<svg ',
      '<svg xmlns="http://www.w3.org/2000/svg" ',
    );
  }

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sun-path-${dateIso}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Embedded Stereographic Sun Path SVG Diagram.
 */
function SunPathSvgDiagram({ diagram }: { diagram: SunPathDiagramData }) {
  const size = 220;
  const cx = size / 2; // 110
  const cy = size / 2; // 110
  const R = 88; // radius corresponding to 0° altitude horizon

  // Altitude rings: 15°, 30°, 45°, 60°, 75°
  const altitudeRings = [15, 30, 45, 60, 75];

  const buildPathD = (track: SunPathTrack): string => {
    const validPoints = track.points.filter((p) => p.altitude_deg >= -0.5);
    if (validPoints.length === 0) return '';
    return validPoints
      .map((p, i) => {
        const x = (cx + p.stereoX * R).toFixed(1);
        const y = (cy - p.stereoY * R).toFixed(1);
        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  };

  const activePos = diagram.activePosition;
  const hasActiveSun = activePos && activePos.altitude_deg > 0;
  const sunX = activePos ? cx + activePos.stereoX * R : cx;
  const sunY = activePos ? cy - activePos.stereoY * R : cy;

  return (
    <svg
      id="gravitymap-sunpath-svg"
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      style={{ display: 'block', margin: '0 auto', overflow: 'visible' }}
      aria-label={t('sunPathDiagramAria')}
    >
      <defs>
        <radialGradient id="sun-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fef08a" stop-opacity="0.9" />
          <stop offset="60%" stop-color="#fde047" stop-opacity="0.5" />
          <stop offset="100%" stop-color="#eab308" stop-opacity="0" />
        </radialGradient>
      </defs>

      {/* 1. Compass Outer Horizon Circle (0° altitude) */}
      <circle
        cx={cx}
        cy={cy}
        r={R}
        fill="#fafafa"
        stroke="#94a3b8"
        stroke-width="1.2"
      />

      {/* 2. Concentric Altitude Rings */}
      {altitudeRings.map((altDeg) => {
        const altRad = (altDeg * Math.PI) / 180;
        const rRing = R * (Math.cos(altRad) / (1 + Math.sin(altRad)));
        return (
          <g key={altDeg}>
            <circle
              cx={cx}
              cy={cy}
              r={rRing}
              fill="none"
              stroke="#e2e8f0"
              stroke-dasharray="2,3"
              stroke-width="0.8"
            />
            <text
              x={cx + 3}
              y={cy - rRing + 8}
              font-size="7"
              fill="#94a3b8"
              font-family="system-ui, sans-serif"
            >
              {altDeg}°
            </text>
          </g>
        );
      })}

      {/* 3. Radial Cardinal Axis Lines */}
      <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="#f1f5f9" stroke-width="0.75" />
      <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="#f1f5f9" stroke-width="0.75" />

      {/* 4. Solstice & Equinox Reference Solar Tracks */}
      {/* Summer Solstice (Jun 21) - warm gold */}
      <path
        d={buildPathD(diagram.tracks.summerSolstice)}
        fill="none"
        stroke="#f59e0b"
        stroke-width="1.2"
        stroke-dasharray="3,2"
      />
      {/* Equinox (Mar 20 / Sep 22) - emerald/teal */}
      <path
        d={buildPathD(diagram.tracks.equinox)}
        fill="none"
        stroke="#10b981"
        stroke-width="1.2"
        stroke-dasharray="3,2"
      />
      {/* Winter Solstice (Dec 21) - slate */}
      <path
        d={buildPathD(diagram.tracks.winterSolstice)}
        fill="none"
        stroke="#64748b"
        stroke-width="1.2"
        stroke-dasharray="3,2"
      />

      {/* 5. Active Selected Date Solar Track */}
      <path
        d={buildPathD(diagram.tracks.activeDate)}
        fill="none"
        stroke="#ea580c"
        stroke-width="2"
      />

      {/* Hourly Dots on Active Track */}
      {diagram.tracks.activeDate.hourlyPoints
        .filter((hp) => hp.altitude_deg >= 0)
        .map((hp) => {
          const px = cx + hp.stereoX * R;
          const py = cy - hp.stereoY * R;
          return (
            <circle
              key={hp.hour}
              cx={px}
              cy={py}
              r={1.8}
              fill="#ea580c"
            />
          );
        })}

      {/* 6. Active Sun Marker */}
      {hasActiveSun ? (
        <g>
          {/* Outer glow */}
          <circle cx={sunX} cy={sunY} r={11} fill="url(#sun-glow)" />
          {/* Dashed aura ring */}
          <circle
            cx={sunX}
            cy={sunY}
            r={7.5}
            fill="none"
            stroke="#ea580c"
            stroke-width="1.2"
            stroke-dasharray="2,2"
          />
          {/* Solid sun disc */}
          <circle
            cx={sunX}
            cy={sunY}
            r={4.5}
            fill="#facc15"
            stroke="#b45309"
            stroke-width="1.2"
          />
        </g>
      ) : (
        <text
          x={cx}
          y={cy + 4}
          text-anchor="middle"
          font-size="8"
          font-weight="600"
          fill="#94a3b8"
          font-family="system-ui, sans-serif"
        >
          {t('sunBelowHorizonDiagram')}
        </text>
      )}

      {/* 7. Cardinal Direction Labels */}
      <text
        x={cx}
        y={12}
        text-anchor="middle"
        font-size="9"
        font-weight="700"
        fill="#0f172a"
        font-family="system-ui, sans-serif"
      >
        N
      </text>
      <text
        x={cx}
        y={size - 3}
        text-anchor="middle"
        font-size="9"
        font-weight="600"
        fill="#64748b"
        font-family="system-ui, sans-serif"
      >
        S
      </text>
      <text
        x={size - 4}
        y={cy + 3}
        text-anchor="end"
        font-size="9"
        font-weight="600"
        fill="#64748b"
        font-family="system-ui, sans-serif"
      >
        E
      </text>
      <text
        x={4}
        y={cy + 3}
        text-anchor="start"
        font-size="9"
        font-weight="600"
        fill="#64748b"
        font-family="system-ui, sans-serif"
      >
        W
      </text>
    </svg>
  );
}

export function SunStudyPanel() {
  const isShadowsOn = shadowsVisible.value;
  const isSunHoursOn = sunHoursVisible.value;
  const isSunPathOn = sunPathOverlayVisible.value;
  const currentDateIso = sunDateIso.value;
  const currentMinutes = sunTimeMinutes.value;
  const solPos = solarPosition.value;
  const diagram = sunPathDiagram.value;
  const loading = isLoadingShadows.value || isLoadingSunHours.value;
  const errorMsg = analysisError.value;
  const bands = sunHoursBands.value;

  const altitudeDeg = solPos?.altitude_deg ?? 0;
  const bearingDeg = solPos?.bearing_deg ?? 0;
  const isDaylight = solPos ? solPos.isDaylight : altitudeDeg > 0;
  const timezone = solPos?.ianaTimezone ?? 'UTC';

  const shadowLen10m =
    solPos?.shadowLengthFor10m_m ??
    (isDaylight
      ? Math.min(500, 10 / Math.tan((altitudeDeg * Math.PI) / 180))
      : 0);

  return (
    <div
      class="sun-study-panel"
      data-testid="sun-study-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* 1. Header with Status */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sun size={18} style={{ color: 'var(--accent, #f59e0b)' }} />
          <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{t('sunHeading')}</span>
        </div>
        {loading && (
          <div
            data-testid="sun-loading-spinner"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              color: 'var(--accent, #f59e0b)',
            }}
          >
            <Loader2 size={13} class="spin" />
            <span>{t('commonComputing')}</span>
          </div>
        )}
      </div>

      {/* Error alert banner */}
      {errorMsg && (
        <div
          data-testid="sun-error-banner"
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.75rem',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '6px',
          }}
        >
          <AlertCircle size={14} style={{ marginTop: '2px', flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2. Date Picker & Solstice/Equinox Presets Card */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.74rem',
            fontWeight: 600,
            color: 'var(--text-secondary, #64748b)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <span>{t('sunDateSeason')}</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}>
            {timezone}
          </span>
        </div>

        <input
          type="date"
          value={currentDateIso}
          onChange={(e) => setSunDateIso(e.currentTarget.value)}
          style={{
            padding: '6px 8px',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle, #cbd5e1)',
            background: 'var(--bg-panel, #ffffff)',
            fontSize: '0.8rem',
            color: 'var(--text-primary, #0f172a)',
            fontFamily: 'inherit',
          }}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
          {PRESET_BUTTONS.map((p) => {
            const isActive = currentDateIso.endsWith(p.monthDay);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applySolarPreset(p.id)}
                title={t(p.titleKey)}
                style={{
                  padding: '5px 2px',
                  borderRadius: '4px',
                  border: isActive
                    ? '1px solid var(--accent, #f59e0b)'
                    : '1px solid var(--border-subtle, #e2e8f0)',
                  background: isActive ? '#fef3c7' : 'var(--bg-panel, #ffffff)',
                  color: isActive ? '#b45309' : 'var(--text-primary, #0f172a)',
                  fontWeight: isActive ? 600 : 500,
                  fontSize: '0.72rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                }}
              >
                {t(p.labelKey)}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Live Time Slider (05:00 to 21:00) */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.74rem',
              fontWeight: 600,
              color: 'var(--text-secondary, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            <Clock size={13} />
            <span>{t('sunTimeOfDay')}</span>
          </div>
          <span
            data-testid="sun-time-badge"
            style={{
              fontSize: '0.82rem',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: '4px',
              background: '#fef3c7',
              color: '#b45309',
              fontFamily: 'monospace',
            }}
          >
            {formatMinutes(currentMinutes)}
          </span>
        </div>

        <input
          type="range"
          min={300}
          max={1260}
          step={5}
          value={currentMinutes}
          onInput={(e) => setSunTimeMinutes(Number(e.currentTarget.value))}
          style={{ width: '100%', cursor: 'pointer', accentColor: 'var(--accent, #f59e0b)' }}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
          <button
            type="button"
            onClick={() => setSunTimeMinutes(9 * 60)}
            style={{
              padding: '4px 2px',
              fontSize: '0.7rem',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              borderRadius: '4px',
              background: currentMinutes === 9 * 60 ? '#fef3c7' : 'var(--bg-panel, #ffffff)',
              color: currentMinutes === 9 * 60 ? '#b45309' : 'inherit',
              cursor: 'pointer',
            }}
          >
            09:00
          </button>
          <button
            type="button"
            onClick={() => setSunTimeMinutes(12 * 60)}
            style={{
              padding: '4px 2px',
              fontSize: '0.7rem',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              borderRadius: '4px',
              background: currentMinutes === 12 * 60 ? '#fef3c7' : 'var(--bg-panel, #ffffff)',
              color: currentMinutes === 12 * 60 ? '#b45309' : 'inherit',
              cursor: 'pointer',
            }}
          >
            12:00
          </button>
          <button
            type="button"
            onClick={() => setSunTimeMinutes(15 * 60)}
            style={{
              padding: '4px 2px',
              fontSize: '0.7rem',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              borderRadius: '4px',
              background: currentMinutes === 15 * 60 ? '#fef3c7' : 'var(--bg-panel, #ffffff)',
              color: currentMinutes === 15 * 60 ? '#b45309' : 'inherit',
              cursor: 'pointer',
            }}
          >
            15:00
          </button>
          <button
            type="button"
            onClick={setSunTimeToSolarNoon}
            title={t('sunSolarNoonTitle')}
            style={{
              padding: '4px 2px',
              fontSize: '0.7rem',
              fontWeight: 600,
              border: '1px solid var(--border-subtle, #e2e8f0)',
              borderRadius: '4px',
              background: 'var(--bg-panel, #ffffff)',
              color: '#d97706',
              cursor: 'pointer',
            }}
          >
            {t('sunSolarNoon')}
          </button>
        </div>
      </div>

      {/* 4. Solar Telemetry Card (Altitude, Bearing, Timezone, 10m Shadow) */}
      <div
        data-testid="solar-telemetry-card"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8px',
        }}
      >
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'var(--bg-muted, #f8fafc)',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
            {t('sunAltitude')}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <SunMedium size={14} style={{ color: isDaylight ? '#f59e0b' : '#94a3b8' }} />
            <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
              {isDaylight ? `${altitudeDeg.toFixed(1)}°` : `${altitudeDeg.toFixed(1)}°`}
            </span>
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'var(--bg-muted, #f8fafc)',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
            {t('sunBearing')}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Compass size={14} style={{ color: 'var(--accent, #f59e0b)' }} />
            <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
              {bearingDeg.toFixed(1)}° {getCardinal(bearingDeg)}
            </span>
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'var(--bg-muted, #f8fafc)',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
            {t('sunTimezone')}
          </span>
          <span
            style={{
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--text-primary, #0f172a)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {timezone}
          </span>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'var(--bg-muted, #f8fafc)',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
            {t('sunShadow10m')}
          </span>
          <span
            style={{
              fontSize: '0.85rem',
              fontWeight: 700,
              color: isDaylight ? 'var(--text-primary, #0f172a)' : '#94a3b8',
            }}
          >
            {isDaylight ? `${shadowLen10m.toFixed(1)} m` : t('sunBelowHorizon')}
          </span>
        </div>
      </div>

      {/* 5. Layer Toggles Card (Cast Shadows, Sun-Hours Heatmap, On-Map Sun Path) */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            fontWeight: 600,
            color: 'var(--text-secondary, #64748b)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <Layers size={13} />
          <span>{t('sunMapOverlays')}</span>
        </div>

        {/* Cast Shadows Toggle */}
        <button
          type="button"
          onClick={toggleShadows}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 8px',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            background: isShadowsOn ? 'var(--bg-muted)' : 'var(--bg-panel, #ffffff)',
            color: 'var(--text-primary, #0f172a)',
            fontSize: '0.76rem',
            cursor: 'pointer',
          }}
        >
          <span>{t('sunCastShadows')}</span>
          {isShadowsOn ? (
            <Eye size={15} style={{ color: 'var(--accent, #f59e0b)' }} />
          ) : (
            <EyeOff size={15} style={{ color: '#94a3b8' }} />
          )}
        </button>

        {/* Sun-Hours Heatmap Toggle & Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <button
            type="button"
            onClick={toggleSunHours}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              background: isSunHoursOn ? 'var(--bg-muted)' : 'var(--bg-panel, #ffffff)',
              color: 'var(--text-primary, #0f172a)',
              fontSize: '0.76rem',
              cursor: 'pointer',
            }}
          >
            <span>{t('sunHoursHeatmap')}</span>
            {isSunHoursOn ? (
              <Eye size={15} style={{ color: 'var(--accent, #f59e0b)' }} />
            ) : (
              <EyeOff size={15} style={{ color: '#94a3b8' }} />
            )}
          </button>

          {isSunHoursOn && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '6px 8px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle, #e2e8f0)',
                borderRadius: '4px',
              }}
            >
              {/* Color Ramp Legend */}
              <div style={{ display: 'flex', width: '100%', height: '10px', borderRadius: '2px', overflow: 'hidden' }}>
                {SUN_HOURS_COLOR_RAMP.map((item) => (
                  <div
                    key={item.hours}
                    style={{ flex: 1, background: item.color }}
                    title={item.hours}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.64rem', color: '#64748b' }}>
                <span>0h</span>
                <span>2h</span>
                <span>4h</span>
                <span>6h</span>
                <span>8h</span>
                <span>10h+</span>
              </div>

              <button
                type="button"
                disabled={isLoadingSunHours.value}
                onClick={() => void computeSiteSunHours()}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-subtle, #cbd5e1)',
                  background: 'var(--bg-muted, #f8fafc)',
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  cursor: isLoadingSunHours.value ? 'not-allowed' : 'pointer',
                }}
              >
                {isLoadingSunHours.value
                  ? t('sunComputingGrid')
                  : bands.length > 0
                    ? t('sunRecalcGrid')
                    : t('sunComputeGrid')}
              </button>
            </div>
          )}
        </div>

        {/* On-Map Sun Path Toggle */}
        <button
          type="button"
          onClick={toggleSunPathOverlay}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 8px',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            background: isSunPathOn ? 'var(--bg-muted)' : 'var(--bg-panel, #ffffff)',
            color: 'var(--text-primary, #0f172a)',
            fontSize: '0.76rem',
            cursor: 'pointer',
          }}
        >
          <span>{t('sunPathOnMap')}</span>
          {isSunPathOn ? (
            <Eye size={15} style={{ color: 'var(--accent, #f59e0b)' }} />
          ) : (
            <EyeOff size={15} style={{ color: '#94a3b8' }} />
          )}
        </button>
      </div>

      {/* 6. Stereographic Sun Path SVG Diagram Card */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '12px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <div
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span
            style={{
              fontSize: '0.74rem',
              fontWeight: 600,
              color: 'var(--text-secondary, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {t('sunPathHeading')}
          </span>
          <button
            type="button"
            onClick={() => downloadSunPathSvg(currentDateIso)}
            title={t('sunDownloadSvgTitle')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '3px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle, #cbd5e1)',
              background: 'var(--bg-panel, #ffffff)',
              fontSize: '0.68rem',
              fontWeight: 600,
              color: 'var(--text-primary, #0f172a)',
              cursor: 'pointer',
            }}
          >
            <Download size={11} />
            <span>SVG</span>
          </button>
        </div>

        {diagram ? (
          <SunPathSvgDiagram diagram={diagram} />
        ) : (
          <div
            style={{
              padding: '30px 10px',
              color: 'var(--text-secondary, #64748b)',
              fontSize: '0.78rem',
              textAlign: 'center',
            }}
          >
            {t('sunEmptyDiagram')}
          </div>
        )}

        {/* Legend for tracks */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', fontSize: '0.66rem', color: '#64748b' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '2px', background: '#f59e0b' }} />
            <span>{t('sunDateJun21')}</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '2px', background: '#10b981' }} />
            <span>{t('sunLegendEquinox')}</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '2px', background: '#64748b' }} />
            <span>{t('sunDateDec21')}</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '2px', background: '#ea580c' }} />
            <span>{t('sunLegendActiveDate')}</span>
          </span>
        </div>
      </div>

      {/* 7. Refresh Shadows Button */}
      <button
        type="button"
        disabled={isLoadingShadows.value}
        onClick={() => void refreshShadowsForCurrentSite()}
        style={{
          padding: '7px 12px',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          background: 'var(--bg-panel, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          fontSize: '0.75rem',
          fontWeight: 500,
          cursor: isLoadingShadows.value ? 'not-allowed' : 'pointer',
          textAlign: 'center',
        }}
      >
        {isLoadingShadows.value ? t('sunComputingShadows') : t('sunRefreshShadows')}
      </button>
    </div>
  );
}
