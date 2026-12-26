import { afterEach, describe, expect, it } from 'vitest';
import { installWelcomeGoto } from '../../src/ui/sketch-actions';
import { inputsHidden, openToolRequest, studyTab } from '../../src/ui/workspace-state';

describe('"Try it" on the What\'s new tab', () => {
  afterEach(() => {
    openToolRequest.value = null;
    inputsHidden.value = false;
    studyTab.value = 'diagrams';
  });

  it('takes a visitor to Rain and humidity in the Analysis tab and opens the left panel', () => {
    const stop = installWelcomeGoto();
    inputsHidden.value = true;
    window.dispatchEvent(new CustomEvent('gm:welcome-closed', { detail: { firstVisit: false, go: 'climate' } }));
    expect(studyTab.value).toBe('analysis');
    expect(openToolRequest.value?.id).toBe('climate');
    expect(inputsHidden.value).toBe(false);
    stop();
  });

  it('does nothing for a close without a target, or after the listener is removed', () => {
    const stop = installWelcomeGoto();
    window.dispatchEvent(new CustomEvent('gm:welcome-closed', { detail: { firstVisit: false, go: null } }));
    expect(openToolRequest.value).toBeNull();
    stop();
    window.dispatchEvent(new CustomEvent('gm:welcome-closed', { detail: { firstVisit: false, go: 'climate' } }));
    expect(openToolRequest.value).toBeNull();
  });
});
