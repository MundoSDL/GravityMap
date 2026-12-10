// src/ui/LayerList.tsx
// The layer list (Phase 9; analysis overlays since v0.8.0): drag to reorder (the list order is
// the draw order on the map), rename, a colour chip per context layer, and show/hide. Keyboard: on a grip, the up and down arrow
// keys move the layer.
import { ChevronDown, ChevronRight, Eye, EyeOff, RotateCw, SlidersHorizontal } from 'lucide-preact';
import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { placesPartial, placesStatus, retryPlaces } from '../data/places-loader';
import {
  landCoverData,
  ndviData,
  surfaceTempData,
  trafficData,
  zoningData,
  overlayBusy,
  overlayFailed,
  overlayNeedsTool,
  overlayVisible,
  retryOverlay,
  toggleOverlay,
} from '../data/overlay-loader';
import { layerVisibility, siteModel, toggleLayerVisibility } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  isContextLayer,
  layerColor,
  layerNames,
  layerOrder,
  moveLayerInSection,
  sectionLayers,
  LAYER_SECTIONS,
  renameLayer,
  withLayerColor,
  LAYER_NAME_MAX,
  type ContextLayerId,
  type LayerSectionId,
  type ListLayerId,
  type OverlayLayerId,
} from '../state/layers';
import { activeStylePreset } from '../style/state';
import { DIAGRAM_CLASSES, type BuildingDiagramId } from '../analysis/building-diagrams';
import { DIAGRAM_OF_LAYER, isBuildingDiagramLayer } from '../state/building-diagram';
import { BuildingDiagramLegend } from './BuildingDiagramLegend';
import {
  LAND_COVER_SWATCH,
  LandCoverLegend,
  NDVI_SWATCH,
  NdviLegend,
  SURFACE_TEMP_SWATCH,
  SurfaceTempLegend,
} from './SatelliteLegend';
import {
  TRAFFIC_SWATCH,
  TrafficLegend,
  ZONING_SWATCH,
  ZoningLegend,
} from './TrafficZoningLegend';
import type { SiteModel } from '../model/types';
import {
  TILE_GROUPS,
  tileLayerDef,
  tileLayersOf,
  type TileGroupId,
  type TileLayerId,
} from '../map/tile-layers';
import {
  collapsedGroups,
  moveTileLayerTo,
  renameTileLayer,
  setTileColor,
  tileColor,
  tileNames,
  tileOrder,
  tileVisible,
  toggleGroupCollapsed,
  toggleTileGroup,
  toggleTileLayer,
  type ListGroupId,
} from '../state/tile-layers';

/** Group names, in list order: sun, wind, buildings, site, the rest, then the map-tile groups. */
export const GROUP_NAME: Record<ListGroupId, TranslationKey> = {
  sun: 'layerGroupSun',
  wind: 'layerGroupWind',
  buildings: 'layerGroupBuildings',
  site: 'layerGroupSite',
  satellite: 'layerGroupSatellite',
  other: 'layerGroupOther',
  facilities: 'layerGroupFacilities',
  businesses: 'layerGroupBusinesses',
  utilities: 'layerGroupUtilities',
  labels: 'layerGroupLabels',
  boundaries: 'layerGroupBoundaries',
  streets: 'layerGroupStreets',
  water: 'layerGroupWater',
  green: 'layerGroupGreen',
};

export function tileNameKey(id: TileLayerId): TranslationKey {
  return `tile.${id}` as TranslationKey;
}

export function tileAboutKey(id: TileLayerId): TranslationKey {
  return `tileAbout.${id}` as TranslationKey;
}

function GroupHeader({
  group,
  count,
  onToggleAll,
  allOn,
}: {
  group: ListGroupId;
  count?: string;
  onToggleAll?: () => void;
  allOn?: boolean;
}) {
  const name = t(GROUP_NAME[group]);
  const open = !collapsedGroups.value.has(group);
  return (
    <div class="layer-group-head" data-testid={`layer-group-${group}`}>
      <button
        type="button"
        class="layer-group-fold"
        data-testid={`layer-group-fold-${group}`}
        aria-expanded={open}
        aria-label={t('layerGroupFoldLabel', { name })}
        onClick={() => toggleGroupCollapsed(group)}
      >
        {open ? (
          <ChevronDown size={14} aria-hidden="true" />
        ) : (
          <ChevronRight size={14} aria-hidden="true" />
        )}
        <span class="layer-group-name">{name}</span>
      </button>
      {count && (
        <span class="layer-count" data-testid={`layer-group-count-${group}`}>
          {count}
        </span>
      )}
      {onToggleAll && (
        <button
          type="button"
          class="layer-eye"
          data-testid={`layer-group-toggle-${group}`}
          aria-pressed={allOn}
          aria-label={t('layerGroupShowLabel', { name })}
          title={t('layerGroupShowLabel', { name })}
          onClick={onToggleAll}
        >
          {allOn ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
      )}
    </div>
  );
}

function focusTileGrip(id: TileLayerId) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-testid="tile-grip-${id}"]`)?.focus(),
  );
}

/** One group of map-tile sub-layers: eye, colour, name, note, drag or arrow keys to reorder. */
function TileGroup({ group }: { group: TileGroupId }) {
  const order = tileOrder.value[group];
  const visible = tileVisible.value;
  const names = tileNames.value;
  const [dragId, setDragId] = useState<TileLayerId | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const on = order.filter((id) => visible.has(id)).length;
  const open = !collapsedGroups.value.has(group);
  return (
    <div class="layer-group" data-testid={`layer-group-wrap-${group}`}>
      <GroupHeader
        group={group}
        count={t('layerGroupCount', { on, total: tileLayersOf(group).length })}
        allOn={on === order.length}
        onToggleAll={() => toggleTileGroup(group)}
      />
      {open && (
        <ul class="layer-list" data-testid={`tile-list-${group}`}>
          {order.map((id, index) => {
            const def = tileLayerDef(id);
            const fallback = t(tileNameKey(id));
            const name = names[id] ?? fallback;
            const shown = visible.has(id);
            return (
              <li
                key={id}
                class={`layer-row${dragId === id ? ' dragging' : ''}${overIndex === index && dragId !== id ? ' drop-target' : ''}`}
                data-testid={`tile-row-${id}`}
                draggable
                onDragStart={(e) => {
                  setDragId(id);
                  e.dataTransfer?.setData('text/plain', id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  setOverIndex(index);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId) moveTileLayerTo(dragId, index);
                  setDragId(null);
                  setOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverIndex(null);
                }}
              >
                <button
                  type="button"
                  class="layer-grip"
                  data-testid={`tile-grip-${id}`}
                  aria-label={t('layerMoveLabel', { name })}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    moveTileLayerTo(id, index + (e.key === 'ArrowUp' ? -1 : 1));
                    focusTileGrip(id);
                  }}
                >
                  ⋮⋮
                </button>
                <input
                  type="color"
                  class={`layer-chip${def.parts.some((p) => p.kind === 'point') ? ' layer-chip-dot' : def.parts.every((p) => p.kind !== 'fill') ? ' layer-chip-line' : ''}`}
                  data-testid={`tile-color-${id}`}
                  aria-label={t('layerColorLabel', { name })}
                  value={tileColor(id)}
                  onInput={(e) => setTileColor(id, e.currentTarget.value)}
                />
                <input
                  type="text"
                  class="layer-name"
                  data-testid={`tile-name-${id}`}
                  aria-label={t('layerNameLabel', { name: fallback })}
                  maxLength={LAYER_NAME_MAX}
                  placeholder={fallback}
                  title={t(tileAboutKey(id))}
                  value={names[id] ?? ''}
                  onChange={(e) => renameTileLayer(id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      e.currentTarget.value = names[id] ?? '';
                      e.currentTarget.blur();
                    }
                  }}
                />
                <button
                  type="button"
                  class="layer-eye"
                  data-testid={`tile-toggle-${id}`}
                  aria-pressed={shown}
                  aria-label={t('layerShowLabel', { name })}
                  title={t('layerShowLabel', { name })}
                  onClick={() => toggleTileLayer(id)}
                >
                  {shown ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <span class="layer-note" data-testid={`tile-note-${id}`}>
                  {t(tileAboutKey(id))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Default names follow the site-analysis diagrams architects draw. */
export const DEFAULT_NAME: Record<ListLayerId, TranslationKey> = {
  building: 'layerBuildings',
  road: 'layerRoads',
  rail: 'layerRailways',
  parcel: 'layerParcels',
  water: 'layerWater',
  green: 'layerGreen',
  landuse: 'layerLanduse',
  relief: 'layerRelief',
  slope: 'layerSlope',
  contours: 'layerContours',
  'sun-hours': 'layerSunHours',
  shadow: 'layerShadow',
  'shadow-compare': 'layerShadowCompare',
  'land-cover': 'layerLandCover',
  ndvi: 'layerNdvi',
  'surface-temp': 'layerSurfaceTemp',
  traffic: 'layerTraffic',
  zoning: 'layerZoning',
  'building-height': 'layerBuildingHeight',
  'building-floors': 'layerBuildingFloors',
  'building-use': 'layerBuildingUse',
  'building-age': 'layerBuildingAge',
  'facade-sun': 'layerFacadeSun',
  'sky-view': 'layerSkyView',
  noise: 'layerNoise',
  'thermal-comfort': 'layerThermalComfort',
  walkshed: 'layerWalkshed',
  wind: 'layerWind',
  'sun-path': 'layerSunPath',
};

/** What each layer shows, as a tooltip on its name. */
export const LAYER_ABOUT: Record<ListLayerId, TranslationKey> = {
  building: 'layerAboutBuildings',
  road: 'layerAboutRoads',
  rail: 'layerAboutRailways',
  parcel: 'layerAboutParcels',
  water: 'layerAboutWater',
  green: 'layerAboutGreen',
  landuse: 'layerAboutLanduse',
  relief: 'layerAboutRelief',
  slope: 'layerAboutSlope',
  contours: 'layerAboutContours',
  'sun-hours': 'layerAboutSunHours',
  shadow: 'layerAboutShadow',
  'shadow-compare': 'layerAboutShadowCompare',
  'land-cover': 'layerAboutLandCover',
  ndvi: 'layerAboutNdvi',
  'surface-temp': 'layerAboutSurfaceTemp',
  traffic: 'layerAboutTraffic',
  zoning: 'layerAboutZoning',
  'building-height': 'layerAboutBuildingHeight',
  'building-floors': 'layerAboutBuildingFloors',
  'building-use': 'layerAboutBuildingUse',
  'building-age': 'layerAboutBuildingAge',
  'facade-sun': 'layerAboutFacadeSun',
  'sky-view': 'layerAboutSkyView',
  noise: 'layerAboutNoise',
  'thermal-comfort': 'layerAboutThermalComfort',
  walkshed: 'layerAboutWalkshed',
  wind: 'layerAboutWind',
  'sun-path': 'layerAboutSunPath',
};

/** A diagram's classes side by side, as hard stops. */
function diagramSwatch(d: BuildingDiagramId): string {
  const cs = DIAGRAM_CLASSES[d];
  const w = 100 / cs.length;
  return `linear-gradient(90deg, ${cs.map((c, i) => `${c.color} ${i * w}% ${(i + 1) * w}%`).join(', ')})`;
}

/** The colours each overlay draws with, as a small ramp in place of a colour picker. */
const OVERLAY_SWATCH: Record<OverlayLayerId, string> = {
  relief: 'linear-gradient(135deg, #ffffff, #71717a 60%, #3f3f46)',
  slope: 'linear-gradient(90deg, #dcfce7, #fef08a, #fdba74, #f87171)',
  contours: 'repeating-linear-gradient(180deg, transparent 0 3px, #8c6d46 3px 4px)',
  'sun-hours': 'linear-gradient(90deg, #312e81, #0284c7, #14b8a6, #facc15, #ea580c)',
  shadow: '#0f172a',
  'shadow-compare': 'repeating-linear-gradient(90deg, #c9572e 0 4px, transparent 4px 7px)',
  'facade-sun': 'linear-gradient(90deg, #5a6d8c, #e8a07a, #c9572e, #8f2d12)',
  'sky-view': 'linear-gradient(90deg, #2f3e66, #5878a8, #9ec1df, #dbeaf5)',
  noise: 'linear-gradient(90deg, #d9dfcf, #f0c9a5, #c9572e, #7a2e17)',
  'thermal-comfort':
    'linear-gradient(90deg, #4a74bd, #c4dcc9, #e9e5a6, #e08a43, #7d1d12)',
  walkshed: 'linear-gradient(90deg, #c9572e, #e8a07a, #9a7b6c)',
  wind: 'conic-gradient(#7a8fa6 0 70%, #c9572e 70% 85%, #7a8fa6 85%)',
  'sun-path': 'linear-gradient(90deg, #eab308, #f59e0b)',
  'land-cover': LAND_COVER_SWATCH,
  ndvi: NDVI_SWATCH,
  'surface-temp': SURFACE_TEMP_SWATCH,
  traffic: TRAFFIC_SWATCH,
  zoning: ZONING_SWATCH,
  'building-height': diagramSwatch('height'),
  'building-floors': diagramSwatch('floors'),
  'building-use': diagramSwatch('use'),
  'building-age': diagramSwatch('age'),
};

/** What the colours of an overlay mean, shown under its row while it is on. */
export const OVERLAY_LEGEND: Partial<Record<OverlayLayerId, TranslationKey>> = {
  noise: 'layerLegendNoise',
  traffic: 'layerLegendTraffic',
  'thermal-comfort': 'layerLegendThermalComfort',
  'sky-view': 'layerLegendSkyView',
  'facade-sun': 'layerLegendFacadeSun',
  'sun-hours': 'layerLegendSunHours',
  slope: 'layerLegendSlope',
  walkshed: 'layerLegendWalkshed',
  wind: 'layerLegendWind',
};

function featureCount(model: SiteModel, id: ContextLayerId): number {
  return id === 'water'
    ? model.layers.water.length + model.layers.waterway.length
    : model.layers[id].length;
}

function focusGrip(id: ListLayerId) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-testid="layer-grip-${id}"]`)?.focus(),
  );
}

/** One group of site and analysis layers: drag or arrow keys reorder it within the group. */
function SectionGroup({ section }: { section: LayerSectionId }) {
  const order = sectionLayers(section, layerOrder.value);
  const names = layerNames.value;
  const visibility = layerVisibility.value;
  const preset = activeStylePreset.value;
  const model = siteModel.value;
  const [dragId, setDragId] = useState<ListLayerId | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const nameOf = (id: ListLayerId) => names[id] ?? t(DEFAULT_NAME[id]);
  const isOn = (id: ListLayerId) => (isContextLayer(id) ? visibility[id] : overlayVisible(id));
  const on = order.filter(isOn).length;

  return (
    <div class="layer-group" data-testid={`layer-group-wrap-${section}`}>
      <GroupHeader group={section} count={t('layerGroupCount', { on, total: order.length })} />
      {!collapsedGroups.value.has(section) && (
        <ul class="layer-list" data-testid={`layer-list-${section}`}>
          {order.map((id, index) => {
            const name = nameOf(id);
            const context = isContextLayer(id);
            const visible = isOn(id);
            const needsTool = !context && overlayNeedsTool(id);
            const busy = !context && overlayBusy.value.has(id);
            const failed = !context && overlayFailed.value.has(id);
            const legend = !context && visible && !failed ? OVERLAY_LEGEND[id] : undefined;
            const diagram = isBuildingDiagramLayer(id) ? DIAGRAM_OF_LAYER[id] : null;
            return (
                <li
                  key={id}
                  class={`layer-row${dragId === id ? ' dragging' : ''}${overIndex === index && dragId !== id ? ' drop-target' : ''}`}
                  data-testid={`layer-row-${id}`}
                  draggable
                  onDragStart={(e) => {
                    setDragId(id);
                    e.dataTransfer?.setData('text/plain', id);
                    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setOverIndex(index);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId) moveLayerInSection(dragId, index);
                    setDragId(null);
                    setOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverIndex(null);
                  }}
                >
                  <button
                    type="button"
                    class="layer-grip"
                    data-testid={`layer-grip-${id}`}
                    aria-label={t('layerMoveLabel', { name })}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      moveLayerInSection(id, index + (e.key === 'ArrowUp' ? -1 : 1));
                      focusGrip(id);
                    }}
                  >
                    ⋮⋮
                  </button>
                  {context ? (
                    <input
                      type="color"
                      class="layer-chip"
                      data-testid={`layer-color-${id}`}
                      aria-label={t('layerColorLabel', { name })}
                      value={layerColor(preset, id)}
                      onInput={(e) => {
                        activeStylePreset.value = withLayerColor(
                          activeStylePreset.value,
                          id,
                          e.currentTarget.value,
                        );
                      }}
                    />
                  ) : (
                    <span
                      class="layer-chip layer-ramp"
                      aria-hidden="true"
                      style={{ background: OVERLAY_SWATCH[id] }}
                    />
                  )}
                  <input
                    type="text"
                    class="layer-name"
                    data-testid={`layer-name-${id}`}
                    aria-label={t('layerNameLabel', { name: t(DEFAULT_NAME[id]) })}
                    maxLength={LAYER_NAME_MAX}
                    placeholder={t(DEFAULT_NAME[id])}
                    title={t(LAYER_ABOUT[id])}
                    value={names[id] ?? ''}
                    onChange={(e) => renameLayer(id, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') {
                        e.currentTarget.value = names[id] ?? '';
                        e.currentTarget.blur();
                      }
                    }}
                  />
                  {model && context && (
                    <span class="layer-count mono" data-testid={`layer-count-${id}`}>
                      {featureCount(model, id)}
                    </span>
                  )}
                  {busy && (
                    <span class="layer-count" data-testid={`layer-busy-${id}`}>
                      {t('layerWorking')}
                    </span>
                  )}
                  {failed && !busy && (
                    <button
                      type="button"
                      class="layer-count layer-retry"
                      data-testid={`layer-retry-${id}`}
                      aria-label={t('layerRetryLabel', { name })}
                      title={t('layerRetryLabel', { name })}
                      onClick={() => retryOverlay(id)}
                    >
                      <RotateCw size={11} aria-hidden="true" />
                      <span data-testid={`layer-failed-${id}`}>{t('layerFailed')}</span>
                    </button>
                  )}
                  {needsTool ? (
                    <button
                      type="button"
                      class="layer-eye layer-setup"
                      data-testid={`layer-toggle-${id}`}
                      aria-label={t('layerSetUpLabel', { name })}
                      title={t('layerSetUpLabel', { name })}
                      onClick={() => toggleOverlay(id)}
                    >
                      <SlidersHorizontal size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="layer-eye"
                      data-testid={`layer-toggle-${id}`}
                      aria-pressed={visible}
                      aria-label={t('layerShowLabel', { name })}
                      title={t('layerShowLabel', { name })}
                      onClick={() => (context ? toggleLayerVisibility(id) : toggleOverlay(id))}
                    >
                      {visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  )}
                  {diagram && visible ? (
                    <BuildingDiagramLegend diagram={diagram} />
                  ) : id === 'land-cover' && visible && landCoverData.value ? (
                    <LandCoverLegend />
                  ) : id === 'ndvi' && visible && ndviData.value ? (
                    <NdviLegend />
                  ) : id === 'surface-temp' && visible && surfaceTempData.value ? (
                    <SurfaceTempLegend />
                  ) : id === 'traffic' && visible && trafficData.value ? (
                    <TrafficLegend />
                  ) : id === 'zoning' && visible && zoningData.value ? (
                    <ZoningLegend />
                  ) : legend ? (
                    <span class="layer-note layer-legend" data-testid={`layer-legend-${id}`}>
                      <span
                        class="layer-legend-ramp"
                        aria-hidden="true"
                        style={{ background: OVERLAY_SWATCH[id as OverlayLayerId] }}
                      />
                      {t(legend)}
                    </span>
                  ) : (
                    <span class="layer-note" data-testid={`layer-note-${id}`}>
                      {t(LAYER_ABOUT[id])}
                    </span>
                  )}
                </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Where facilities, businesses and utilities come from, and whether they have loaded. */
function PlacesNote() {
  const status = placesStatus.value;
  const anyOn = [...tileVisible.value].some((id) => tileLayerDef(id).source === 'places');
  return (
    <div class="layer-groups-note" data-testid="places-note">
      <p class="field-hint">{t('layerGroupPlacesNote')}</p>
      {anyOn && !siteModel.value && (
        <p class="field-hint" data-testid="places-need-site">
          {t('layerPlacesNeedSite')}
        </p>
      )}
      {status === 'loading' && (
        <p class="field-hint" role="status" data-testid="places-loading">
          {t('layerPlacesLoading')}
        </p>
      )}
      {status === 'ready' && placesPartial.value.length > 0 && (
        <p class="field-hint" data-testid="places-partial">
          {t('layerPlacesPartial')}
        </p>
      )}
      {status === 'error' && (
        <p class="field-hint" role="alert" data-testid="places-failed">
          {t('layerPlacesFailed')}{' '}
          <button
            type="button"
            class="layer-count layer-retry"
            data-testid="places-retry"
            onClick={() => retryPlaces()}
          >
            <RotateCw size={11} aria-hidden="true" />
            {t('layerPlacesRetry')}
          </button>
        </p>
      )}
    </div>
  );
}

export function LayerList() {
  return (
    <div class="layer-list-wrap">
      <p class="field-hint">{t('layersHint')}</p>
      {LAYER_SECTIONS.map((g) => (
        <SectionGroup key={g} section={g} />
      ))}
      {TILE_GROUPS.map((g) => (
        <Fragment key={g}>
          {g === 'facilities' && <PlacesNote />}
          {g === 'labels' && (
            <p class="field-hint layer-groups-note">{t('layerGroupTilesNote')}</p>
          )}
          <TileGroup group={g} />
        </Fragment>
      ))}
    </div>
  );
}
