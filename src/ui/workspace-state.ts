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
export const PLANNED_TABS: readonly StudyTabId[] = ['section', 'explode', 'views', 'fabricate'];

export const studyTab = signal<StudyTabId>('analysis');

export function openStudyTab(tab: StudyTabId): void {
  studyTab.value = tab;
}
