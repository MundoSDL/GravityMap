// src/ui/BuildingDiagramLegend.tsx
// The key of a building diagram (v0.11.0), under its row while it is on: a swatch, label and
// count per class, then how many buildings the data says nothing about.
import { useMemo } from 'preact/hooks';
import {
  countBuildingDiagram,
  NO_DATA_COLOR,
  type BuildingDiagramId,
  type DiagramClass,
} from '../analysis/building-diagrams';
import { siteModel } from '../data/site-loader';
import { t } from '../i18n/index';
import type { BuildingUse } from '../model/types';
import { USE_LABEL } from './BuildingInspector';

/** The label of one class, e.g. "6–10 m", "4–5", "before 1919" or "Residential". */
export function diagramClassLabel(diagram: BuildingDiagramId, cls: DiagramClass): string {
  if (diagram === 'use') return t(USE_LABEL[cls.key as BuildingUse]);
  const from = cls.from ?? 0;
  const to = cls.to;
  if (diagram === 'height') {
    if (from <= 0 && to !== undefined) return t('diagramBandUnder', { to: `${to} m` });
    if (to === undefined) return t('diagramBandOver', { from: `${from} m` });
    return t('diagramBandRange', { from: String(from), to: `${to} m` });
  }
  if (diagram === 'age') {
    if (from <= 0 && to !== undefined) return t('diagramAgeBefore', { to: String(to) });
    if (to === undefined) return t('diagramAgeAfter', { from: String(from) });
    return t('diagramBandRange', { from: String(from), to: String(to - 1) });
  }
  // Floors are whole numbers: a band ends one below the next band's start.
  if (to === undefined) return t('diagramBandOver', { from: String(from) });
  if (to - 1 === from) return String(from);
  return t('diagramBandRange', { from: String(from), to: String(to - 1) });
}

export function BuildingDiagramLegend({ diagram }: { diagram: BuildingDiagramId }) {
  const model = siteModel.value;
  const counts = useMemo(
    () => (model ? countBuildingDiagram(diagram, model.layers.building) : null),
    [model, diagram],
  );
  if (!counts) return null;
  return (
    <div class="layer-note building-legend" data-testid={`building-legend-${diagram}`}>
      <ul>
        {counts.byClass.map(({ cls, count }) => (
          <li key={cls.key} class={count === 0 ? 'empty' : undefined}>
            <span class="building-legend-swatch" style={{ background: cls.color }} aria-hidden="true" />
            <span class="building-legend-label">{diagramClassLabel(diagram, cls)}</span>
            <span class="building-legend-count mono">{count}</span>
          </li>
        ))}
        <li class={counts.noData === 0 ? 'empty' : undefined}>
          <span class="building-legend-swatch" style={{ background: NO_DATA_COLOR }} aria-hidden="true" />
          <span class="building-legend-label">{t('diagramNoData')}</span>
          <span class="building-legend-count mono">{counts.noData}</span>
        </li>
      </ul>
      <span class="building-legend-coverage" data-testid={`building-coverage-${diagram}`}>
        {t('diagramCoverage', { n: counts.total - counts.noData, total: counts.total })}
      </span>
    </div>
  );
}
