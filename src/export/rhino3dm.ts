// src/export/rhino3dm.ts
import type { RhinoModule } from 'rhino3dm';
import rhinoWasmUrl from 'rhino3dm/rhino3dm.wasm?url';
import type { SiteModel } from '../model/types';
import {
  extractSite3DGeometry,
  getCombinedAttribution,
  resolveExport3DOptions,
  type Export3DOptions,
} from './export-3d-types';

let cachedRhinoPromise: Promise<RhinoModule> | null = null;

/**
 * Lazy-loads and initializes the `rhino3dm` WASM module once.
 */
export async function getRhino3dmModule(): Promise<RhinoModule> {
  if (!cachedRhinoPromise) {
    const nodeProcess = (
      globalThis as { process?: { versions?: { node?: string } } }
    ).process;
    const isNodeRuntime = Boolean(nodeProcess?.versions?.node);
    cachedRhinoPromise = import('rhino3dm').then((mod) =>
      isNodeRuntime
        ? mod.default()
        : mod.default({
            locateFile: (file: string) =>
              file.endsWith('.wasm') ? rhinoWasmUrl : file,
          }),
    );
  }
  return cachedRhinoPromise;
}

/**
 * Serializes a `SiteModel` into a native Rhino `.3dm` (`File3dm`) byte array (`Uint8Array`).
 *
 * - Sets model unit system to Meters (`rhino.UnitSystem.Meters`)
 * - Stores `opensite:origin` and `opensite:attribution` in document user strings (`doc.strings()`)
 * - Creates CAD layers (`buildings`, `building_parts`, `terrain`, `roads`, `contours`, `water`, `green`, `site_boundary`)
 * - Adds `rhino.Mesh` objects for buildings, terrain, water, and green areas
 * - Adds `rhino.PolylineCurve` objects for roads, 3D elevation contours, and site boundary
 */
export async function serializeSiteTo3dmBytes(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
): Promise<Uint8Array> {
  const options = resolveExport3DOptions({
    ...rawOptions,
    format: '3dm',
  });

  const rhino = await getRhino3dmModule();
  const geom = extractSite3DGeometry(model, options);
  const attribution = getCombinedAttribution(model.sourcesUsed);

  const doc = new rhino.File3dm();
  doc.applicationName = 'GravityMap (OpenSite)';
  doc.applicationUrl = 'https://opensite.arch';
  doc.applicationDetails = `Origin: ${model.origin.utmEpsg} (${model.origin.easting} E, ${model.origin.northing} N) | ${attribution}`;

  // 1. Set units to Meters
  doc.settings().modelUnitSystem = rhino.UnitSystem.Meters;

  // 2. Store origin and mandatory attribution in document user strings
  doc.strings().set('opensite:origin', JSON.stringify(model.origin));
  doc.strings().set('opensite:attribution', attribution);
  doc.strings().set('opensite:project', options.projectTitle ?? model.id);

  // 3. Create Rhino layers with architectural RGB colors
  const layerDefs: Array<{
    name: string;
    color: { r: number; g: number; b: number; a: number };
  }> = [
    { name: 'buildings', color: { r: 235, g: 232, b: 227, a: 255 } },
    { name: 'building_parts', color: { r: 215, g: 212, b: 206, a: 255 } },
    { name: 'terrain', color: { r: 217, g: 212, b: 199, a: 255 } },
    { name: 'roads', color: { r: 115, g: 118, b: 122, a: 255 } },
    { name: 'contours', color: { r: 168, g: 144, b: 112, a: 255 } },
    { name: 'water', color: { r: 143, g: 191, b: 222, a: 255 } },
    { name: 'green', color: { r: 173, g: 201, b: 163, a: 255 } },
    { name: 'site_boundary', color: { r: 220, g: 38, b: 38, a: 255 } },
  ];

  const layerIndexByName = new Map<string, number>();
  for (const def of layerDefs) {
    const idx = doc.layers().addLayer(def.name, def.color);
    layerIndexByName.set(def.name, idx);
  }

  // Helper to add a triangle mesh to Rhino document
  const addMeshToLayer = (
    vertices: ReadonlyArray<{ x: number; y: number; z: number }>,
    indices: ReadonlyArray<number>,
    layerName: string,
    objName: string,
  ): void => {
    if (vertices.length < 3 || indices.length < 3) return;
    const mesh = new rhino.Mesh();
    const vList = mesh.vertices();
    for (const v of vertices) {
      vList.add(v.x, v.y, v.z);
    }
    const fList = mesh.faces();
    for (let i = 0; i < indices.length; i += 3) {
      fList.addTriFace(indices[i]!, indices[i + 1]!, indices[i + 2]!);
    }
    mesh.normals().computeNormals();

    const attr = new rhino.ObjectAttributes();
    attr.layerIndex = layerIndexByName.get(layerName) ?? 0;
    attr.name = objName;
    doc.objects().addMesh(mesh, attr);
  };

  // 4. Add building meshes
  for (const bldg of geom.buildings) {
    const targetLayer =
      bldg.layer === 'building_part' ? 'building_parts' : 'buildings';
    addMeshToLayer(bldg.vertices, bldg.indices, targetLayer, bldg.id);
  }

  // 5. Add terrain mesh
  if (geom.terrain && geom.terrain.indices.length >= 3) {
    addMeshToLayer(
      geom.terrain.vertices,
      geom.terrain.indices,
      'terrain',
      'site_terrain',
    );
  }

  // 6. Add water & green meshes
  for (const w of geom.waterMeshes) {
    addMeshToLayer(w.vertices, w.indices, 'water', w.id);
  }
  for (const g of geom.greenMeshes) {
    addMeshToLayer(g.vertices, g.indices, 'green', g.id);
  }

  // Helper to add a 3D polyline curve to Rhino document
  const addPolylineToLayer = (
    points: ReadonlyArray<{ x: number; y: number; z: number }>,
    layerName: string,
    objName: string,
  ): void => {
    if (points.length < 2) return;
    const ptList = new rhino.Point3dList(points.length);
    for (const pt of points) {
      ptList.add(pt.x, pt.y, pt.z);
    }
    const curve = new rhino.PolylineCurve(ptList);
    const attr = new rhino.ObjectAttributes();
    attr.layerIndex = layerIndexByName.get(layerName) ?? 0;
    attr.name = objName;
    doc.objects().addCurve(curve, attr);
  };

  // 7. Add roads, contours, and site boundary polylines
  for (const road of geom.roadPolylines) {
    addPolylineToLayer(road.points, 'roads', road.id);
  }
  for (const contour of geom.contourPolylines) {
    addPolylineToLayer(contour.points, 'contours', contour.id);
  }
  if (geom.boundaryPolyline) {
    addPolylineToLayer(
      geom.boundaryPolyline.points,
      'site_boundary',
      'site_boundary',
    );
  }

  const rawBytes = doc.toByteArray();
  return new Uint8Array(rawBytes);
}

/**
 * Exports a `SiteModel` as a Rhino `.3dm` `Blob`.
 */
export async function exportSiteTo3dmBlob(
  model: SiteModel,
  options?: Partial<Export3DOptions>,
): Promise<Blob> {
  const bytes = await serializeSiteTo3dmBytes(model, options);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
}
