// src/export/stl.ts
import type { SiteModel } from '../model/types';
import {
  computeTriangleUnitNormal,
  extractSite3DGeometry,
  getCombinedAttribution,
  resolveExport3DOptions,
  type Export3DOptions,
  type Triangle3D,
} from './export-3d-types';

/**
 * Serializes a `SiteModel` into a binary `.stl` `Uint8Array`.
 *
 * - 80-byte ASCII header (`"OpenSite STL | " + attribution`)
 * - 4-byte `uint32` little-endian triangle count
 * - 50 bytes per triangle:
 *   - `3 × float32` unit normal `(nx, ny, nz)`
 *   - `9 × float32` vertices `(v0, v1, v2)`
 *   - `uint16` attribute byte count (`0`)
 *
 * Supports `stlScaleRatio` (`1` = meters, `> 1` = millimeters at `1:stlScaleRatio`, e.g. `1:1000` -> `1 m = 1 mm`)
 * and `watertightBasePlate` (closed 2-manifold plinth + buildings for 3D printing).
 */
export function serializeSiteToStlBytes(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
): Uint8Array {
  const options = resolveExport3DOptions({
    ...rawOptions,
    format: 'stl',
  });

  // For STL, if watertightBasePlate is enabled, always include the closed terrain plinth
  const geom = extractSite3DGeometry(model, options);
  const attribution = getCombinedAttribution(model.sourcesUsed);

  // Scale factor: 1 = 1:1 meters; >1 = millimeters at 1:N (e.g. 1:1000 -> multiply meters by 1000/1000 = 1.0 mm)
  const scaleFactor =
    options.stlScaleRatio > 1 ? 1000 / options.stlScaleRatio : 1;

  const allTriangles: Triangle3D[] = [];

  if (geom.terrain && (options.includeTerrain || options.watertightBasePlate)) {
    allTriangles.push(...geom.terrain.triangles);
  }

  if (options.includeBuildings) {
    for (const bldg of geom.buildings) {
      // Offset building Z by a tiny fraction (0.0023 m) when sitting on flat terrain so building floor caps
      // never share coincident edges with the terrain top surface, preserving strict 2-manifold edge pairing.
      const zEps = options.watertightBasePlate ? 0.0023 : 0;
      for (const tri of bldg.triangles) {
        if (zEps !== 0) {
          allTriangles.push({
            v0: { x: tri.v0.x, y: tri.v0.y, z: tri.v0.z + zEps },
            v1: { x: tri.v1.x, y: tri.v1.y, z: tri.v1.z + zEps },
            v2: { x: tri.v2.x, y: tri.v2.y, z: tri.v2.z + zEps },
            normal: tri.normal,
          });
        } else {
          allTriangles.push(tri);
        }
      }
    }
  }

  // Only include non-manifold ribbon overlays when watertightBasePlate is false
  if (!options.watertightBasePlate && options.includeRoadsAndContours) {
    for (const r of geom.roadRibbons) {
      allTriangles.push(...r.triangles);
    }
  }

  const triCount = allTriangles.length;
  const totalByteLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(totalByteLength);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const headerStr = `OpenSite STL | ${attribution}`.slice(0, 79);
  for (let i = 0; i < headerStr.length; i += 1) {
    const code = headerStr.charCodeAt(i);
    bytes[i] = code < 128 ? code : 63;
  }

  // 4-byte uint32 triangle count
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let i = 0; i < triCount; i += 1) {
    const tri = allTriangles[i]!;
    const v0 = {
      x: Math.fround(tri.v0.x * scaleFactor),
      y: Math.fround(tri.v0.y * scaleFactor),
      z: Math.fround(tri.v0.z * scaleFactor),
    };
    const v1 = {
      x: Math.fround(tri.v1.x * scaleFactor),
      y: Math.fround(tri.v1.y * scaleFactor),
      z: Math.fround(tri.v1.z * scaleFactor),
    };
    const v2 = {
      x: Math.fround(tri.v2.x * scaleFactor),
      y: Math.fround(tri.v2.y * scaleFactor),
      z: Math.fround(tri.v2.z * scaleFactor),
    };

    const unitNormal = computeTriangleUnitNormal(v0, v1, v2);

    // Normal (3 x float32)
    view.setFloat32(offset, unitNormal.x, true);
    view.setFloat32(offset + 4, unitNormal.y, true);
    view.setFloat32(offset + 8, unitNormal.z, true);

    // Vertex 0 (3 x float32)
    view.setFloat32(offset + 12, v0.x, true);
    view.setFloat32(offset + 16, v0.y, true);
    view.setFloat32(offset + 20, v0.z, true);

    // Vertex 1 (3 x float32)
    view.setFloat32(offset + 24, v1.x, true);
    view.setFloat32(offset + 28, v1.y, true);
    view.setFloat32(offset + 32, v1.z, true);

    // Vertex 2 (3 x float32)
    view.setFloat32(offset + 36, v2.x, true);
    view.setFloat32(offset + 40, v2.y, true);
    view.setFloat32(offset + 44, v2.z, true);

    // Attribute byte count (uint16 = 0)
    view.setUint16(offset + 48, 0, true);

    offset += 50;
  }

  return bytes;
}

/**
 * Exports a `SiteModel` as a binary `.stl` `Blob`.
 */
export async function exportSiteToStlBlob(
  model: SiteModel,
  options?: Partial<Export3DOptions>,
): Promise<Blob> {
  const bytes = serializeSiteToStlBytes(model, options);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'model/stl' });
}

/**
 * Validates a binary `.stl` byte buffer:
 * - Checks `triangleCount > 0` and exact byte length `84 + 50 * triangleCount`
 * - Verifies every triangle normal is unit length (`|n| = 1.0 ± 1e-3`)
 * - Verifies closed 2-manifold watertightness: every directed edge `(u -> v)` is paired
 *   with an equal number of opposite directed edges `(v -> u)` across the mesh.
 */
export function verifyStlWatertightAndNormals(stlBytes: Uint8Array): {
  triangleCount: number;
  allNormalsUnitLength: boolean;
  isWatertightManifold: boolean;
} {
  if (stlBytes.byteLength < 84) {
    return {
      triangleCount: 0,
      allNormalsUnitLength: false,
      isWatertightManifold: false,
    };
  }

  const view = new DataView(
    stlBytes.buffer,
    stlBytes.byteOffset,
    stlBytes.byteLength,
  );
  const triangleCount = view.getUint32(80, true);
  if (
    triangleCount === 0 ||
    stlBytes.byteLength !== 84 + triangleCount * 50
  ) {
    return {
      triangleCount,
      allNormalsUnitLength: false,
      isWatertightManifold: false,
    };
  }

  let allNormalsUnitLength = true;
  const directedEdges = new Map<string, number>();

  const vKey = (x: number, y: number, z: number): string =>
    `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;

  const addEdge = (u: string, v: string): void => {
    const key = `${u}|${v}`;
    directedEdges.set(key, (directedEdges.get(key) ?? 0) + 1);
  };

  let offset = 84;
  for (let i = 0; i < triangleCount; i += 1) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    const nLen = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(nLen) || Math.abs(nLen - 1.0) > 1e-3) {
      allNormalsUnitLength = false;
    }

    const x0 = view.getFloat32(offset + 12, true);
    const y0 = view.getFloat32(offset + 16, true);
    const z0 = view.getFloat32(offset + 20, true);

    const x1 = view.getFloat32(offset + 24, true);
    const y1 = view.getFloat32(offset + 28, true);
    const z1 = view.getFloat32(offset + 32, true);

    const x2 = view.getFloat32(offset + 36, true);
    const y2 = view.getFloat32(offset + 40, true);
    const z2 = view.getFloat32(offset + 44, true);

    const k0 = vKey(x0, y0, z0);
    const k1 = vKey(x1, y1, z1);
    const k2 = vKey(x2, y2, z2);

    addEdge(k0, k1);
    addEdge(k1, k2);
    addEdge(k2, k0);

    offset += 50;
  }

  let isWatertightManifold = directedEdges.size > 0;
  for (const [edgeKey, count] of directedEdges.entries()) {
    const sepIdx = edgeKey.indexOf('|');
    const u = edgeKey.slice(0, sepIdx);
    const v = edgeKey.slice(sepIdx + 1);
    if (u === v) {
      isWatertightManifold = false;
      break;
    }
    const oppositeCount = directedEdges.get(`${v}|${u}`) ?? 0;
    if (oppositeCount !== count) {
      isWatertightManifold = false;
      break;
    }
  }

  return {
    triangleCount,
    allNormalsUnitLength,
    isWatertightManifold,
  };
}
