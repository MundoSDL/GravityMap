// src/data/places-loader.ts
// Facilities, businesses, public transport stops and utilities for the loaded site (v0.10.0).
// Nothing is fetched until a row of those groups is switched on (or a walk is worked out). Then
// one request reads the Overture places and infrastructure tiles for the site, its context and
// the 15-minute walk around it, and keeps them for that site.
import { effect, signal } from '@preact/signals';
import type { PlaceFeature, PlaceProps } from './adapters/overture-places';
import { loadPlacesAround, siteModel } from './site-loader';
import type { SiteModel } from '../model/types';
import { WALK_FETCH_RADIUS_M } from '../analysis/walkshed';
import { tileLayerDef } from '../map/tile-layers';
import { tileVisible } from '../state/tile-layers';

export type PlacesStatus = 'idle' | 'loading' | 'ready' | 'error';

export const placesData = signal<GeoJSON.FeatureCollection<PlaceFeature['geometry'], PlaceProps> | null>(
  null,
);
export const placesStatus = signal<PlacesStatus>('idle');
/** Which half failed when the other loaded (places or infrastructure). */
export const placesPartial = signal<ReadonlyArray<'places' | 'infrastructure'>>([]);
let placesFor: string | null = null;
let pending: Promise<PlaceFeature[] | null> | null = null;

/** The box to read: the site and its context, and the 15-minute walk from its middle. */
export function placesArea(model: SiteModel): [number, number, number, number] {
  const ring = model.boundary.geometry.coordinates[0] ?? [];
  const cosLat = Math.max(0.05, Math.cos((model.origin.lat * Math.PI) / 180));
  const toLat = (m: number) => m / 111_320;
  const toLon = (m: number) => m / (111_320 * cosLat);
  const lons = ring.map((p) => p[0]!);
  const lats = ring.map((p) => p[1]!);
  const pad = model.contextBuffer_m + 20;
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2;
  const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
  return [
    Math.min(Math.min(...lons) - toLon(pad), cx - toLon(WALK_FETCH_RADIUS_M)),
    Math.min(Math.min(...lats) - toLat(pad), cy - toLat(WALK_FETCH_RADIUS_M)),
    Math.max(Math.max(...lons) + toLon(pad), cx + toLon(WALK_FETCH_RADIUS_M)),
    Math.max(Math.max(...lats) + toLat(pad), cy + toLat(WALK_FETCH_RADIUS_M)),
  ];
}

/** Loads the places of the current site once; later calls get the same result. */
export function ensurePlaces(): Promise<PlaceFeature[] | null> {
  const model = siteModel.value;
  if (!model) return Promise.resolve(null);
  if (placesFor === model.id) {
    if (placesStatus.value === 'ready') {
      return Promise.resolve((placesData.value?.features ?? []) as PlaceFeature[]);
    }
    if (pending) return pending;
  }
  placesFor = model.id;
  placesStatus.value = 'loading';
  placesPartial.value = [];
  const job = loadPlacesAround(placesArea(model))
    .then(({ features, failed }) => {
      if (placesFor !== model.id) return null;
      if (failed.length === 2) throw new Error('Overture places and infrastructure both failed');
      placesData.value = { type: 'FeatureCollection', features };
      placesPartial.value = failed;
      placesStatus.value = 'ready';
      return features;
    })
    .catch((err: unknown) => {
      if (placesFor !== model.id) return null;
      console.error('Loading places failed', err);
      placesStatus.value = 'error';
      return null;
    })
    .finally(() => {
      if (pending === job) pending = null;
    });
  pending = job;
  return job;
}

/** Tries again after a failure. */
export function retryPlaces(): void {
  placesFor = null;
  void ensurePlaces();
}

/** True while any row that draws places is on. */
function anyPlaceRowOn(): boolean {
  for (const id of tileVisible.value) if (tileLayerDef(id).source === 'places') return true;
  return false;
}

/**
 * Keeps the places in step with the site: dropped when the site changes, fetched when a row
 * that needs them is on. Returns the effect's dispose.
 */
export function watchPlaces(): () => void {
  return effect(() => {
    const model = siteModel.value;
    const wanted = anyPlaceRowOn();
    if (!model) {
      if (placesFor !== null) {
        placesFor = null;
        placesData.value = null;
        placesStatus.value = 'idle';
      }
      return;
    }
    if (placesFor !== null && placesFor !== model.id) {
      placesFor = null;
      placesData.value = null;
      placesStatus.value = 'idle';
    }
    if (wanted && placesStatus.peek() !== 'error') void ensurePlaces();
  });
}
