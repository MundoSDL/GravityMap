import { describe, expect, it } from 'vitest';
import { PLANNED_TABS, STUDY_TABS } from '../../src/ui/workspace-state';

describe('three-column workspace', () => {
  it('has the eight study tabs in the fixed order from the plan', () => {
    expect(STUDY_TABS).toEqual([
      'diagrams',
      'analysis',
      'metrics',
      'section',
      'explode',
      'views',
      'fabricate',
      'report',
    ]);
  });

  it('marks only tabs without tools as planned', () => {
    for (const id of PLANNED_TABS) expect(STUDY_TABS).toContain(id);
    expect(PLANNED_TABS).not.toContain('analysis');
    expect(PLANNED_TABS).not.toContain('report');
  });
});
