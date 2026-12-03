// src/ui/DesignNote.tsx
// A plain sentence of advice under a result (Phase 10). The wording comes from design-notes.ts.
import type { DesignNote as Note } from '../analysis/design-notes';
import { t } from '../i18n/index';

export function DesignNote({ note, testId }: { note: Note | null; testId: string }) {
  if (!note) return null;
  return (
    <p class="design-note" data-testid={testId}>
      {t(note.key, note.params)}
    </p>
  );
}
