// src/ui/analysis/tools-worker.ts
// The one site-tools worker shared by the Phase 10 tool panels.
import * as Comlink from 'comlink';
import type { SiteToolsWorkerApi } from '../../workers/site-tools.worker';

let remote: Comlink.Remote<SiteToolsWorkerApi> | null = null;

export function toolsWorker(): Comlink.Remote<SiteToolsWorkerApi> {
  remote ??= Comlink.wrap<SiteToolsWorkerApi>(
    new Worker(new URL('../../workers/site-tools.worker.ts', import.meta.url), { type: 'module' }),
  );
  return remote;
}
