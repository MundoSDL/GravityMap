// src/ui/workspace-state.ts
// Layout state for the three-column workspace (Phase 9): which study tab is open on the right.
import { signal } from '@preact/signals';

/** The eight study tabs, in their fixed order. */
export const STUDY_TABS = [
  'diagrams',
  'analysis',
  'metrics',
  'section',
  'explode',
  'views',
  'fabricate',
  'report',
] as const;

export type StudyTabId = (typeof STUDY_TABS)[number];

/** Tabs whose tools are not built yet; they show what is coming instead. */
export const PLANNED_TABS: readonly StudyTabId[] = ['section', 'fabricate'];

export const studyTab = signal<StudyTabId>('analysis');

export function openStudyTab(tab: StudyTabId): void {
  studyTab.value = tab;
}

export type ViewMode = '2d' | '3d';

/** True while the inputs panel on the left is folded away for room (the Explode tab does it). */
export const inputsHidden = signal(false);

/** Whether the centre shows the 2D map or the 3D view. */
export const viewMode = signal<ViewMode>('2d');

/** Asks the Analysis tab to open one tool section and bring it into view (from the layer list). */
export const openToolRequest = signal<{ id: string; n: number } | null>(null);
