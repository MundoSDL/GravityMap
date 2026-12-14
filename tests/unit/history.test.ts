// tests/unit/history.test.ts
// The shared undo/redo history (v1.1.0): how changes are grouped into steps and put back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@preact/signals';
import {
  checkpoint,
  forgetHistoryDomain,
  MAX_HISTORY_STEPS,
  QUIET_MS,
  redoDepth,
  redoHistory,
  redoLabel,
  registerHistoryDomain,
  resetHistory,
  resetHistoryForTests,
  sameFields,
  sameItems,
  undoDepth,
  undoHistory,
  undoLabel,
  withoutHistory,
} from '../../src/state/history';

const items = signal<string[]>([]);
const count = signal(0);

beforeEach(() => {
  vi.useFakeTimers();
  resetHistoryForTests();
  items.value = [];
  count.value = 0;
  registerHistoryDomain({
    id: 'items',
    label: 'historySketches',
    read: () => items.value,
    write: (v) => {
      items.value = v;
    },
  });
  registerHistoryDomain({
    id: 'count',
    label: 'historySections',
    read: () => count.value,
    write: (v) => {
      count.value = v;
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  resetHistoryForTests();
});

describe('steps', () => {
  it('undoes and redoes one change', () => {
    items.value = ['a'];
    checkpoint();
    expect(undoDepth.value).toBe(1);
    expect(undoHistory()).toBe('historySketches');
    expect(items.value).toEqual([]);
    expect(redoDepth.value).toBe(1);
    expect(redoHistory()).toBe('historySketches');
    expect(items.value).toEqual(['a']);
    expect(undoDepth.value).toBe(1);
    expect(redoDepth.value).toBe(0);
  });

  it('returns null when there is nothing to undo or redo', () => {
    expect(undoHistory()).toBeNull();
    expect(redoHistory()).toBeNull();
  });

  it('keeps changes made in one go in one step, across tools', () => {
    items.value = ['a'];
    count.value = 3;
    checkpoint();
    expect(undoDepth.value).toBe(1);
    undoHistory();
    expect(items.value).toEqual([]);
    expect(count.value).toBe(0);
  });

  it('joins changes that come close together, such as a drag, into one step', () => {
    items.value = ['a'];
    vi.advanceTimersByTime(QUIET_MS - 50);
    items.value = ['a', 'b'];
    vi.advanceTimersByTime(QUIET_MS - 50);
    items.value = ['a', 'b', 'c'];
    vi.advanceTimersByTime(QUIET_MS + 10);
    expect(undoDepth.value).toBe(1);
    undoHistory();
    expect(items.value).toEqual([]);
  });

  it('starts a new step after a pause, or at a checkpoint', () => {
    items.value = ['a'];
    vi.advanceTimersByTime(QUIET_MS + 10);
    items.value = ['a', 'b'];
    checkpoint();
    items.value = ['a', 'b', 'c'];
    checkpoint();
    expect(undoDepth.value).toBe(3);
    undoHistory();
    expect(items.value).toEqual(['a', 'b']);
    undoHistory();
    expect(items.value).toEqual(['a']);
  });

  it('undoes the step that is still being collected', () => {
    items.value = ['a'];
    undoHistory();
    expect(items.value).toEqual([]);
  });

  it('drops a change that was put back before the step closed', () => {
    const before = items.value;
    items.value = ['a'];
    items.value = before;
    checkpoint();
    expect(undoDepth.value).toBe(0);
  });

  it('forgets what could be redone when something new is done', () => {
    items.value = ['a'];
    checkpoint();
    undoHistory();
    expect(redoDepth.value).toBe(1);
    items.value = ['z'];
    checkpoint();
    expect(redoDepth.value).toBe(0);
    expect(redoHistory()).toBeNull();
  });

  it('keeps only the latest steps', () => {
    for (let i = 0; i < MAX_HISTORY_STEPS + 20; i += 1) {
      count.value = i + 1;
      checkpoint();
    }
    expect(undoDepth.value).toBe(MAX_HISTORY_STEPS);
  });

  it('names the next undo and redo', () => {
    count.value = 1;
    checkpoint();
    expect(undoLabel.value).toBe('historySections');
    expect(redoLabel.value).toBeNull();
    undoHistory();
    expect(undoLabel.value).toBeNull();
    expect(redoLabel.value).toBe('historySections');
  });

  it('does not record what undo itself writes', () => {
    items.value = ['a'];
    checkpoint();
    undoHistory();
    checkpoint();
    expect(undoDepth.value).toBe(0);
    expect(redoDepth.value).toBe(1);
  });
});

describe('loading work', () => {
  it('does not record changes made without history', () => {
    items.value = ['a'];
    checkpoint();
    withoutHistory(() => {
      items.value = ['loaded'];
    });
    checkpoint();
    expect(undoDepth.value).toBe(1);
    undoHistory();
    // The step before the load goes back to what that step had before it.
    expect(items.value).toEqual([]);
  });

  it('forgets every step on reset', () => {
    items.value = ['a'];
    checkpoint();
    undoHistory();
    resetHistory();
    expect(undoDepth.value).toBe(0);
    expect(redoDepth.value).toBe(0);
    items.value = ['b'];
    checkpoint();
    undoHistory();
    expect(items.value).toEqual([]);
  });

  it('takes one tool out of the steps and drops steps left empty', () => {
    items.value = ['a'];
    checkpoint();
    items.value = ['a', 'b'];
    count.value = 2;
    checkpoint();
    forgetHistoryDomain('count');
    expect(undoDepth.value).toBe(2);
    undoHistory();
    expect(items.value).toEqual(['a']);
    expect(count.value).toBe(2);

    count.value = 5;
    checkpoint();
    forgetHistoryDomain('items');
    undoHistory();
    expect(count.value).toBe(2);
    expect(undoDepth.value).toBe(0);
  });
});

describe('work in progress', () => {
  it('records a held domain once, when it is let go', () => {
    const shape = signal<number[]>([]);
    const busy = signal(false);
    registerHistoryDomain({
      id: 'shape',
      label: 'historyBoundary',
      read: () => {
        void busy.value;
        return shape.value;
      },
      hold: () => busy.value,
      write: (v) => {
        shape.value = v;
      },
    });
    busy.value = true;
    shape.value = [1];
    checkpoint();
    shape.value = [1, 2];
    checkpoint();
    shape.value = [1, 2, 3];
    expect(undoDepth.value).toBe(0);
    busy.value = false;
    checkpoint();
    expect(undoDepth.value).toBe(1);
    undoHistory();
    expect(shape.value).toEqual([]);
    redoHistory();
    expect(shape.value).toEqual([1, 2, 3]);
  });
});

describe('equality', () => {
  it('treats lists with the same items as the same', () => {
    const a = {};
    expect(sameItems([], [])).toBe(true);
    expect(sameItems([a], [a])).toBe(true);
    expect(sameItems([a], [{}])).toBe(false);
    expect(sameItems([a], [])).toBe(false);
  });

  it('compares the fields of a composite value by reference', () => {
    const a = [1];
    expect(sameFields({ x: a, y: 1 }, { x: a, y: 1 })).toBe(true);
    expect(sameFields({ x: a, y: 1 }, { x: [1], y: 1 })).toBe(false);
    expect(sameFields({ x: a }, { x: a, y: 1 } as never)).toBe(false);
  });
});
