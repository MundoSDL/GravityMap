// src/map/place-icons.ts
// White category icons for the facilities, businesses and utilities dots (v0.10.0), drawn in the
// browser from the app's own Lucide icons, so no sprite sheet is downloaded. Each icon is added
// to the map as an image once; a basemap change clears a style's images, so they are re-added.
import { h, render, type ComponentType } from 'preact';
import type { LucideProps } from 'lucide-preact';
import {
  Banknote,
  Bed,
  Briefcase,
  Bus,
  Car,
  Cylinder,
  Drama,
  Dumbbell,
  Factory,
  GraduationCap,
  HandHeart,
  Hospital,
  Landmark,
  RadioTower,
  ShoppingBag,
  UtilityPole,
  Utensils,
  Zap,
} from 'lucide-preact';
import type * as maplibregl from 'maplibre-gl';
import { placeIconId, type TileLayerId } from './tile-layers';

export const PLACE_ICONS: Partial<Record<TileLayerId, ComponentType<LucideProps>>> = {
  education: GraduationCap,
  health: Hospital,
  culture: Drama,
  worship: HandHeart,
  sport: Dumbbell,
  'public-services': Landmark,
  'transit-stop': Bus,
  transport: Car,
  'food-drink': Utensils,
  retail: ShoppingBag,
  finance: Banknote,
  offices: Briefcase,
  lodging: Bed,
  pylon: UtilityPole,
  substation: Zap,
  'power-generation': Factory,
  telecom: RadioTower,
  'water-utility': Cylinder,
};

/** Icon size in device pixels; drawn at pixel ratio 2, so 16 px on the map at full size. */
const SIZE = 32;

/** The icon as a standalone SVG document. */
export function placeIconSvg(id: TileLayerId): string | null {
  const Icon = PLACE_ICONS[id];
  if (!Icon || typeof document === 'undefined') return null;
  const host = document.createElement('div');
  render(h(Icon, { size: SIZE, color: '#ffffff', strokeWidth: 2.4 }), host);
  let svg = host.innerHTML;
  render(null, host);
  if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

async function rasterize(svg: string): Promise<ImageData> {
  const img = new Image(SIZE, SIZE);
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}

const pending = new WeakMap<maplibregl.Map, Promise<boolean>>();

/**
 * Adds every category icon the map does not have yet. Resolves true when any was added, so the
 * caller can add the icon layers that were waiting for them.
 */
export function ensurePlaceIcons(map: maplibregl.Map): Promise<boolean> {
  const running = pending.get(map);
  if (running) return running;
  const missing = (Object.keys(PLACE_ICONS) as TileLayerId[]).filter(
    (id) => !map.hasImage(placeIconId(id)),
  );
  if (missing.length === 0) return Promise.resolve(false);
  const job = Promise.all(
    missing.map(async (id) => {
      const svg = placeIconSvg(id);
      if (!svg) return false;
      const image = await rasterize(svg);
      if (map.hasImage(placeIconId(id))) return false;
      map.addImage(placeIconId(id), image, { pixelRatio: 2 });
      return true;
    }),
  )
    .then((added) => added.some(Boolean))
    .catch((err: unknown) => {
      console.warn('Place icons could not be drawn; the dots show without them', err);
      return false;
    })
    .finally(() => pending.delete(map));
  pending.set(map, job);
  return job;
}
