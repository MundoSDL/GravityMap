// src/ui/export-dialog-state.ts
// Eager, tiny state for the Export dialog. The dialog component itself
// (ExportDialog.tsx) is lazy-loaded by App the first time it opens, so the
// open/close signal and the global Ctrl/Cmd+E shortcut must live here.
import { signal } from '@preact/signals';

export const isExportDialogOpen = signal<boolean>(false);

export function openExportDialog(): void {
  isExportDialogOpen.value = true;
}

export function closeExportDialog(): void {
  isExportDialogOpen.value = false;
}

/**
 * Installs the global shortcut: `Ctrl/Cmd + E` toggles the dialog, `Escape` closes it.
 * Returns a cleanup function.
 */
export function installExportDialogShortcut(): () => void {
  const handleKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'e' || e.key === 'E')) {
      e.preventDefault();
      isExportDialogOpen.value = !isExportDialogOpen.value;
    } else if (e.key === 'Escape' && isExportDialogOpen.value) {
      e.preventDefault();
      closeExportDialog();
    }
  };
  window.addEventListener('keydown', handleKeyDown);
  return () => window.removeEventListener('keydown', handleKeyDown);
}
