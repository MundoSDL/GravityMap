// src/ui/LazyPanel.tsx
// Loads a tool's panel code the first time it is shown (Phase 10 download rule), then keeps it
// mounted so its state survives hiding.
import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/index';

export interface LazyPanelProps {
  /** True once the panel should be shown; loading starts then and is never undone. */
  active: boolean;
  load: () => Promise<ComponentType>;
  testId: string;
}

export function LazyPanel({ active, load, testId }: LazyPanelProps) {
  const [Panel, setPanel] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active || Panel || failed) return;
    let cancelled = false;
    load()
      .then((c) => {
        if (!cancelled) setPanel(() => c);
      })
      .catch((err: unknown) => {
        console.error(`Failed to load ${testId}`, err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, Panel, failed, load, testId]);

  if (Panel) return <Panel />;
  if (failed) {
    return (
      <p class="field-hint" role="alert" data-testid={`${testId}-failed`}>
        {t('toolLoadFailed')}
      </p>
    );
  }
  return active ? (
    <p class="field-hint" data-testid={`${testId}-loading`}>
      {t('toolLoading')}
    </p>
  ) : null;
}
