// src/ui/DateTimePanel.tsx
// The one global Date · Time control (Phase 9), in the left panel. It drives every sun tool:
// shadows, sun path, sun hours and the 3D view's sunlight. No tool has its own date control.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SolarPresetId } from '../analysis/sun';
import {
  applySolarPreset,
  setSunDateIso,
  setSunTimeMinutes,
  setSunTimeToSolarNoon,
  solarPosition,
  sunDateIso,
  sunTimeMinutes,
} from '../data/analysis-loader';
import { siteModel } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';

const PRESETS: Array<{
  id: SolarPresetId;
  label: TranslationKey;
  title: TranslationKey;
  monthDay: string;
}> = [
  { id: 'spring_equinox', label: 'sunDateMar20', title: 'sunSpringEquinox', monthDay: '03-20' },
  { id: 'summer_solstice', label: 'sunDateJun21', title: 'sunSummerSolstice', monthDay: '06-21' },
  { id: 'autumn_equinox', label: 'sunDateSep22', title: 'sunAutumnEquinox', monthDay: '09-22' },
  { id: 'winter_solstice', label: 'sunDateDec21', title: 'sunWinterSolstice', monthDay: '12-21' },
];

const QUICK_TIMES = [9 * 60, 12 * 60, 15 * 60];

/** The time slider's range, 05:00 to 21:00. */
export const TIME_MIN = 5 * 60;
export const TIME_MAX = 21 * 60;
const PLAY_STEP_MIN = 10;
const PLAY_TICK_MS = 160;

export function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** The next time while playing the day, or null at the end of the day. */
export function nextPlayTime(minutes: number): number | null {
  const next = minutes + PLAY_STEP_MIN;
  return next > TIME_MAX ? null : next;
}

export function DateTimePanel() {
  const dateIso = sunDateIso.value;
  const minutes = sunTimeMinutes.value;
  const timezone = solarPosition.value?.ianaTimezone ?? 'UTC';
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!playing) return;
    if (sunTimeMinutes.value >= TIME_MAX) setSunTimeMinutes(TIME_MIN);
    timer.current = setInterval(() => {
      const next = nextPlayTime(sunTimeMinutes.value);
      if (next === null) setPlaying(false);
      else setSunTimeMinutes(next);
    }, PLAY_TICK_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
  }, [playing]);

  return (
    <div class="date-time" data-testid="date-time-panel">
      <p class="field-hint">{t('dateTimeHint')}</p>

      <label class="field-label" for="gm-date">
        <span>{t('sunDateSeason')}</span>
        <span class="field-aside">{timezone}</span>
      </label>
      <input
        id="gm-date"
        class="field-input"
        type="date"
        data-testid="date-input"
        value={dateIso}
        onChange={(e) => {
          const v = e.currentTarget.value;
          if (v) setSunDateIso(v);
        }}
      />
      <div class="chip-row">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            class="chip"
            data-testid={`date-preset-${p.id}`}
            aria-pressed={dateIso.endsWith(p.monthDay)}
            title={t(p.title)}
            onClick={() => applySolarPreset(p.id)}
          >
            {t(p.label)}
          </button>
        ))}
      </div>

      <label class="field-label" for="gm-time">
        <span>{t('sunTimeOfDay')}</span>
        <span class="field-aside mono" data-testid="sun-time-badge">
          {formatClock(minutes)}
        </span>
      </label>
      <input
        id="gm-time"
        class="field-range"
        type="range"
        data-testid="time-slider"
        min={TIME_MIN}
        max={TIME_MAX}
        step={5}
        value={minutes}
        aria-valuetext={formatClock(minutes)}
        onInput={(e) => setSunTimeMinutes(Number(e.currentTarget.value))}
      />
      <div class="chip-row chip-row-time">
        {QUICK_TIMES.map((m) => (
          <button
            key={m}
            type="button"
            class="chip mono"
            aria-pressed={minutes === m}
            onClick={() => setSunTimeMinutes(m)}
          >
            {formatClock(m)}
          </button>
        ))}
        <button
          type="button"
          class="chip"
          title={t('sunSolarNoonTitle')}
          disabled={!siteModel.value}
          onClick={setSunTimeToSolarNoon}
        >
          {t('sunSolarNoon')}
        </button>
      </div>

      <button
        type="button"
        class="btn-secondary play-btn"
        data-testid="play-day-btn"
        aria-pressed={playing}
        onClick={() => setPlaying(!playing)}
      >
        {playing ? `❚❚ ${t('pauseDay')}` : `▶ ${t('playDay')}`}
      </button>
    </div>
  );
}
