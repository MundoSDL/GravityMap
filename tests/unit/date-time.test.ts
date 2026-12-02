import { describe, expect, it } from 'vitest';
import { formatClock, nextPlayTime, TIME_MAX, TIME_MIN } from '../../src/ui/DateTimePanel';

const SOURCES = import.meta.glob<string>('../../src/ui/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('global Date · Time control', () => {
  it('formats the time of day', () => {
    expect(formatClock(5 * 60)).toBe('05:00');
    expect(formatClock(14 * 60 + 35)).toBe('14:35');
  });

  it('plays the day in steps and stops at the end of the slider', () => {
    expect(nextPlayTime(TIME_MIN)).toBe(TIME_MIN + 10);
    expect(nextPlayTime(TIME_MAX - 10)).toBe(TIME_MAX);
    expect(nextPlayTime(TIME_MAX)).toBeNull();
  });

  it('is the only date control: no other tool sets the date or time itself', () => {
    for (const [path, src] of Object.entries(SOURCES)) {
      if (path.endsWith('/DateTimePanel.tsx')) continue;
      expect(src, path).not.toMatch(/type="date"|setSunDateIso|setSunTimeMinutes|applySolarPreset/);
    }
  });
});
