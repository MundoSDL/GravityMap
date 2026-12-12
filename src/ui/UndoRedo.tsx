// src/ui/UndoRedo.tsx
// The Undo and Redo buttons in the top bar, and the short message that says what was undone.
import { Redo2, Undo2 } from 'lucide-preact';
import { t } from '../i18n/index';
import { redoLabel, undoLabel } from '../state/history';
import { canRedo, canUndo, historyToast, redo, undo } from './history-actions';

export function UndoRedoButtons() {
  const undoWhat = undoLabel.value;
  const redoWhat = redoLabel.value;
  const undoTitle = undoWhat ? t('undoTitleWhat', { what: t(undoWhat) }) : t('undoTitle');
  const redoTitle = redoWhat ? t('redoTitleWhat', { what: t(redoWhat) }) : t('redoTitle');
  return (
    <div
      role="group"
      aria-label={t('historyGroupLabel')}
      class="segmented"
      data-testid="history-buttons"
    >
      <button
        type="button"
        data-testid="undo-btn"
        class="history-btn"
        disabled={!canUndo.value}
        title={undoTitle}
        aria-label={t('undoBtn')}
        onClick={undo}
      >
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="redo-btn"
        class="history-btn"
        disabled={!canRedo.value}
        title={redoTitle}
        aria-label={t('redoBtn')}
        onClick={redo}
      >
        <Redo2 size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Says what Undo or Redo just did; read out by screen readers, gone after two seconds. */
export function HistoryToast() {
  const toast = historyToast.value;
  let text = '';
  if (toast) {
    const what = toast.what ? t(toast.what) : '';
    text =
      toast.kind === 'undone'
        ? t('historyUndone', { what })
        : toast.kind === 'redone'
          ? t('historyRedone', { what })
          : toast.kind === 'nothingToUndo'
            ? t('historyNothingUndo')
            : t('historyNothingRedo');
  }
  return (
    <div class="history-toast-region" role="status" aria-live="polite">
      {toast && (
        <div class="history-toast" data-testid="history-toast" key={toast.n}>
          {text}
        </div>
      )}
    </div>
  );
}
