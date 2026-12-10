#!/usr/bin/env node
// scripts/check-overture-attributes.mjs
// Counts which building attributes Overture's buildings.pmtiles actually fills in around a place,
// so a feature that depends on them (facade materials, roof colours, storeys) can be judged on
// real coverage before it is built. Reads the four z14 tiles around the point.
//
//   node scripts/check-overture-attributes.mjs --lat 31.9539 --lon 35.9106 [--release 2026-10-21.0]
import { gunzipSync } from 'node:zlib';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null))
    .filter(Boolean),
);
const lat = Number(args.lat);
const lon = Number(args.lon);
if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
  console.error('Usage: node scripts/check-overture-attributes.mjs --lat <deg> --lon <deg> [--release <id>]');
  process.exit(1);
}
const release = args.release ?? '2026-10-21.0';
const url = `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/buildings.pmtiles`;

const WATCH = [
  'height',
  'num_floors',
  'class',
  'subtype',
  'roof_shape',
  'roof_material',
  'roof_color',
  'facade_material',
  'facade_color',
];

const pm = new PMTiles(url);
const z = 14;
const n = 2 ** z;
const x0 = Math.floor(((lon + 180) / 360) * n);
const latRad = (lat * Math.PI) / 180;
const y0 = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);

let total = 0;
const filled = Object.fromEntries(WATCH.map((k) => [k, 0]));
const values = {};
for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
  const tile = await pm.getZxy(z, x0 + dx, y0 + dy);
  if (!tile) continue;
  let data = new Uint8Array(tile.data);
  if (data[0] === 0x1f && data[1] === 0x8b) data = new Uint8Array(gunzipSync(data));
  const layer = new VectorTile(new PbfReader(data)).layers.building;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i += 1) {
    const props = layer.feature(i).properties;
    total += 1;
    for (const k of WATCH) {
      const v = props[k];
      if (v === null || v === undefined || v === '') continue;
      filled[k] += 1;
      if (k.endsWith('_material') || k === 'roof_shape') {
        values[k] ??= {};
        values[k][v] = (values[k][v] ?? 0) + 1;
      }
    }
  }
}

console.log(`Overture ${release}, z${z} tiles around ${lat}, ${lon}: ${total} buildings`);
for (const k of WATCH) {
  const pct = total ? ((filled[k] / total) * 100).toFixed(1) : '0.0';
  console.log(`  ${k.padEnd(16)} ${String(filled[k]).padStart(6)}  ${pct.padStart(5)} %`);
}
for (const [k, v] of Object.entries(values)) {
  console.log(`  ${k}: ${JSON.stringify(v)}`);
}
