// src/export/obj.ts
import { strToU8, zipSync } from 'fflate';
import type { SiteModel } from '../model/types';
import {
  extractSite3DGeometry,
  getCombinedAttribution,
  resolveExport3DOptions,
  type Export3DOptions,
  type Triangle3D,
} from './export-3d-types';

const MTL_TEMPLATE = `# OpenSite Material Library (site.mtl)
newmtl Buildings
Ka 0.92 0.91 0.89
Kd 0.92 0.91 0.89
Ks 0.05 0.05 0.05
d 1.0
illum 2

newmtl Context_Buildings
Ka 0.78 0.77 0.75
Kd 0.78 0.77 0.75
Ks 0.04 0.04 0.04
d 1.0
illum 2

newmtl Building_Parts
Ka 0.88 0.87 0.85
Kd 0.88 0.87 0.85
Ks 0.05 0.05 0.05
d 1.0
illum 2

newmtl Terrain
Ka 0.85 0.83 0.78
Kd 0.85 0.83 0.78
Ks 0.02 0.02 0.02
d 1.0
illum 2

newmtl Roads
Ka 0.45 0.46 0.48
Kd 0.45 0.46 0.48
Ks 0.02 0.02 0.02
d 1.0
illum 2

newmtl Water
Ka 0.56 0.75 0.87
Kd 0.56 0.75 0.87
Ks 0.15 0.15 0.15
d 1.0
illum 2

newmtl Green
Ka 0.68 0.79 0.64
Kd 0.68 0.79 0.64
Ks 0.02 0.02 0.02
d 1.0
illum 2
`;

/**
 * Generates Wavefront `.obj` and `.mtl` strings from a `SiteModel`.
 * Includes UTM origin and mandatory attribution comments, `mtllib site.mtl`,
 * and separate named layer groups (`g buildings`, `g building_parts`, `g terrain`, `g roads`, `g water`, `g green`).
 */
export function generateObjAndMtlStrings(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
): { obj: string; mtl: string } {
  const options = resolveExport3DOptions({
    ...rawOptions,
    format: 'obj',
  });
  const geom = extractSite3DGeometry(model, options);
  const attribution = getCombinedAttribution(model.sourcesUsed);

  const lines: string[] = [
    '# GravityMap (OpenSite) 3D Wavefront OBJ Export',
    `# Project: ${options.projectTitle ?? model.id}`,
    `# Origin: ${model.origin.utmEpsg} Easting ${model.origin.easting} m, Northing ${model.origin.northing} m (Lon ${model.origin.lon.toFixed(6)}, Lat ${model.origin.lat.toFixed(6)})`,
    `# Units: meters (1.0 unit = 1.0 meter)`,
    `# Attribution: ${attribution}`,
    'mtllib site.mtl',
    '',
  ];

  let vertexCursor = 1;
  let normalCursor = 1;

  const fmt = (n: number): string => (Number.isFinite(n) ? n.toFixed(4) : '0.0000');

  const emitTriangleBatch = (
    groupName: string,
    materialName: string,
    triangles: ReadonlyArray<Triangle3D>,
  ): void => {
    if (triangles.length === 0) return;
    lines.push(`g ${groupName}`);
    lines.push(`usemtl ${materialName}`);

    for (const tri of triangles) {
      const { v0, v1, v2, normal } = tri;
      lines.push(`v ${fmt(v0.x)} ${fmt(v0.y)} ${fmt(v0.z)}`);
      lines.push(`v ${fmt(v1.x)} ${fmt(v1.y)} ${fmt(v1.z)}`);
      lines.push(`v ${fmt(v2.x)} ${fmt(v2.y)} ${fmt(v2.z)}`);
      lines.push(`vn ${fmt(normal.x)} ${fmt(normal.y)} ${fmt(normal.z)}`);

      const i0 = vertexCursor;
      const i1 = vertexCursor + 1;
      const i2 = vertexCursor + 2;
      const nIdx = normalCursor;
      lines.push(`f ${i0}//${nIdx} ${i1}//${nIdx} ${i2}//${nIdx}`);

      vertexCursor += 3;
      normalCursor += 1;
    }
    lines.push('');
  };

  // 1. Buildings (in-site vs context) & Building Parts
  const siteBuildingTris: Triangle3D[] = [];
  const contextBuildingTris: Triangle3D[] = [];
  const buildingPartTris: Triangle3D[] = [];

  for (const bldg of geom.buildings) {
    if (bldg.layer === 'building_part') {
      for (const tri of bldg.triangles) buildingPartTris.push(tri);
    } else if (bldg.isInSite) {
      for (const tri of bldg.triangles) siteBuildingTris.push(tri);
    } else {
      for (const tri of bldg.triangles) contextBuildingTris.push(tri);
    }
  }

  if (siteBuildingTris.length > 0 || contextBuildingTris.length > 0) {
    lines.push('g buildings');
    if (siteBuildingTris.length > 0) {
      lines.push('usemtl Buildings');
      for (const tri of siteBuildingTris) {
        const { v0, v1, v2, normal } = tri;
        lines.push(`v ${fmt(v0.x)} ${fmt(v0.y)} ${fmt(v0.z)}`);
        lines.push(`v ${fmt(v1.x)} ${fmt(v1.y)} ${fmt(v1.z)}`);
        lines.push(`v ${fmt(v2.x)} ${fmt(v2.y)} ${fmt(v2.z)}`);
        lines.push(`vn ${fmt(normal.x)} ${fmt(normal.y)} ${fmt(normal.z)}`);
        const i0 = vertexCursor;
        const i1 = vertexCursor + 1;
        const i2 = vertexCursor + 2;
        const nIdx = normalCursor;
        lines.push(`f ${i0}//${nIdx} ${i1}//${nIdx} ${i2}//${nIdx}`);
        vertexCursor += 3;
        normalCursor += 1;
      }
    }
    if (contextBuildingTris.length > 0) {
      lines.push('usemtl Context_Buildings');
      for (const tri of contextBuildingTris) {
        const { v0, v1, v2, normal } = tri;
        lines.push(`v ${fmt(v0.x)} ${fmt(v0.y)} ${fmt(v0.z)}`);
        lines.push(`v ${fmt(v1.x)} ${fmt(v1.y)} ${fmt(v1.z)}`);
        lines.push(`v ${fmt(v2.x)} ${fmt(v2.y)} ${fmt(v2.z)}`);
        lines.push(`vn ${fmt(normal.x)} ${fmt(normal.y)} ${fmt(normal.z)}`);
        const i0 = vertexCursor;
        const i1 = vertexCursor + 1;
        const i2 = vertexCursor + 2;
        const nIdx = normalCursor;
        lines.push(`f ${i0}//${nIdx} ${i1}//${nIdx} ${i2}//${nIdx}`);
        vertexCursor += 3;
        normalCursor += 1;
      }
    }
    lines.push('');
  }

  emitTriangleBatch('building_parts', 'Building_Parts', buildingPartTris);

  // 2. Terrain
  if (geom.terrain && geom.terrain.triangles.length > 0) {
    emitTriangleBatch('terrain', 'Terrain', geom.terrain.triangles);
  }

  // 3. Roads
  const roadTris: Triangle3D[] = [];
  for (const r of geom.roadRibbons) {
    roadTris.push(...r.triangles);
  }
  emitTriangleBatch('roads', 'Roads', roadTris);

  // 4. Water
  const waterTris: Triangle3D[] = [];
  for (const w of geom.waterMeshes) {
    waterTris.push(...w.triangles);
  }
  emitTriangleBatch('water', 'Water', waterTris);

  // 5. Green
  const greenTris: Triangle3D[] = [];
  for (const g of geom.greenMeshes) {
    greenTris.push(...g.triangles);
  }
  emitTriangleBatch('green', 'Green', greenTris);

  return {
    obj: lines.join('\n'),
    mtl: MTL_TEMPLATE,
  };
}

/**
 * Exports a `SiteModel` as a zipped `.zip` `Blob` containing `site.obj` and `site.mtl`.
 */
export async function exportSiteToObjZipBlob(
  model: SiteModel,
  options?: Partial<Export3DOptions>,
): Promise<Blob> {
  const { obj, mtl } = generateObjAndMtlStrings(model, options);
  const zipped = zipSync({
    'site.obj': strToU8(obj),
    'site.mtl': strToU8(mtl),
  });
  return new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' });
}
