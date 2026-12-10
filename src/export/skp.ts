// src/export/skp.ts
import { create, METRES_TO_INCHES } from 'openskp';
import type { SiteModel } from '../model/types';
import {
  extractSite3DGeometry,
  getCombinedAttribution,
  resolveExport3DOptions,
  type Export3DOptions,
  type Vec3,
} from './export-3d-types';

type Point3 = [number, number, number];

function toInches(v: Vec3): Point3 {
  return [
    Math.round(v.x * METRES_TO_INCHES * 1000) / 1000,
    Math.round(v.y * METRES_TO_INCHES * 1000) / 1000,
    Math.round(v.z * METRES_TO_INCHES * 1000) / 1000,
  ];
}

function toInches2D(x: number, y: number, z: number): Point3 {
  return [
    Math.round(x * METRES_TO_INCHES * 1000) / 1000,
    Math.round(y * METRES_TO_INCHES * 1000) / 1000,
    Math.round(z * METRES_TO_INCHES * 1000) / 1000,
  ];
}

/**
 * Serializes a `SiteModel` into a SketchUp `.skp` byte buffer (`Uint8Array`) using `openskp`.
 *
 * Follows `openskp`'s strict archive section ordering:
 * 1. Register all materials FIRST (`addMaterial`)
 * 2. Register all layers/tags SECOND (`addLayer`)
 * 3. Add root-level faces, polylines, and attribution leader text in inches (`METRES_TO_INCHES`).
 *
 * Note: Emits legacy SketchUp v17 (2013–2020) format, which all newer SketchUp versions open natively.
 */
export function serializeSiteToSkpBytes(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
): Uint8Array {
  const options = resolveExport3DOptions({
    ...rawOptions,
    format: 'skp',
    watertightBasePlate: false,
  });

  // Downsample terrain grid to at most 24x24 cells so SKP archive edge-sharing stays < 50 ms
  const geom = extractSite3DGeometry(model, options, 24);
  const attribution = getCombinedAttribution(model.sourcesUsed);

  const builder = create();

  // 1. Register all materials FIRST
  const matBuildings = builder.addMaterial('Buildings', [235, 232, 227, 255], 1.0);
  const matContextBuildings = builder.addMaterial('Context_Buildings', [199, 196, 191, 255], 1.0);
  const matTerrain = builder.addMaterial('Terrain', [217, 212, 199, 255], 1.0);
  const matWater = builder.addMaterial('Water', [143, 191, 222, 255], 1.0);
  const matGreen = builder.addMaterial('Green', [173, 201, 163, 255], 1.0);
  const matRoads = builder.addMaterial('Roads', [115, 118, 122, 255], 1.0);

  // 2. Register all layers (tags) SECOND
  const layerBuildings = builder.addLayer('buildings', {
    color: [235, 232, 227, 255],
  });
  const layerTerrain = builder.addLayer('terrain', {
    color: [217, 212, 199, 255],
  });
  const layerWater = builder.addLayer('water', {
    color: [143, 191, 222, 255],
  });
  const layerGreen = builder.addLayer('green', {
    color: [173, 201, 163, 255],
  });
  const layerRoads = builder.addLayer('roads', {
    color: [115, 118, 122, 255],
  });
  const layerContours = builder.addLayer('contours', {
    color: [168, 144, 112, 255],
  });
  const layerBoundary = builder.addLayer('site_boundary', {
    color: [220, 38, 38, 255],
  });

  // Keep references so no unused variable lint warnings occur
  void matRoads;
  void layerWater;
  void layerGreen;
  void layerRoads;
  void layerContours;
  void layerBoundary;

  // 3. Add faces & polylines in inches
  // 3a. Buildings (vertical wall quad faces + roof face)
  for (const bldg of geom.buildings) {
    const bldgMat = bldg.isInSite ? matBuildings : matContextBuildings;
    if (bldg.freeform) {
      // A model the user placed: its own triangles.
      for (const tri of bldg.triangles) {
        builder.addFace([toInches(tri.v0), toInches(tri.v1), toInches(tri.v2)], {
          material: bldgMat,
          layer: layerBuildings,
          autoTriangulate: true,
        });
      }
      continue;
    }
    const ring = bldg.outerRing2D;
    if (ring.length < 3) continue;

    // Vertical walls
    for (let i = 0; i < ring.length; i += 1) {
      const p1 = ring[i]!;
      const p2 = ring[(i + 1) % ring.length]!;
      if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < 0.05) continue;

      const quad: Point3[] = [
        toInches2D(p1[0], p1[1], bldg.baseZ),
        toInches2D(p2[0], p2[1], bldg.baseZ),
        toInches2D(p2[0], p2[1], bldg.topZ),
        toInches2D(p1[0], p1[1], bldg.topZ),
      ];
      builder.addFace(quad, {
        material: bldgMat,
        layer: layerBuildings,
        autoTriangulate: true,
      });
    }

    // Roof cap
    const roofPoints: Point3[] = ring.map(([x, y]) => toInches2D(x, y, bldg.topZ));
    const holePoints: Point3[][] = bldg.holes2D.map((hole) =>
      hole.map(([hx, hy]) => toInches2D(hx, hy, bldg.topZ)),
    );
    builder.addFace(roofPoints, {
      material: bldgMat,
      layer: layerBuildings,
      autoTriangulate: true,
      holes: holePoints.length > 0 ? holePoints : undefined,
    });
  }

  // 3b. Terrain grid faces
  if (geom.terrain && options.includeTerrain && geom.terrain.stepped) {
    // Terraced ground: flat treads and vertical risers, so no soft or smooth edges.
    for (const tri of geom.terrain.triangles) {
      builder.addFace([toInches(tri.v0), toInches(tri.v1), toInches(tri.v2)], {
        material: matTerrain,
        layer: layerTerrain,
        autoTriangulate: true,
      });
    }
  } else if (geom.terrain && options.includeTerrain) {
    const { cols, rows, topVertices } = geom.terrain;
    for (let r = 0; r < rows - 1; r += 1) {
      for (let c = 0; c < cols - 1; c += 1) {
        const v00 = topVertices[r * cols + c]!;
        const v10 = topVertices[r * cols + (c + 1)]!;
        const v11 = topVertices[(r + 1) * cols + (c + 1)]!;
        const v01 = topVertices[(r + 1) * cols + c]!;

        builder.addFace([toInches(v00), toInches(v10), toInches(v11), toInches(v01)], {
          material: matTerrain,
          layer: layerTerrain,
          autoTriangulate: true,
          softEdges: true,
          smoothEdges: true,
        });
      }
    }
  }

  // 3c. Water & Green surface triangles
  for (const w of geom.waterMeshes) {
    for (const tri of w.triangles) {
      builder.addFace([toInches(tri.v0), toInches(tri.v1), toInches(tri.v2)], {
        material: matWater,
        layer: layerWater,
        autoTriangulate: true,
      });
    }
  }
  for (const g of geom.greenMeshes) {
    for (const tri of g.triangles) {
      builder.addFace([toInches(tri.v0), toInches(tri.v1), toInches(tri.v2)], {
        material: matGreen,
        layer: layerGreen,
        autoTriangulate: true,
      });
    }
  }

  // 3d. Roads, contours & site boundary polylines
  for (const road of geom.roadPolylines) {
    if (road.points.length >= 2) {
      builder.addPolyline(road.points.map(toInches), { closed: false });
    }
  }
  for (const contour of geom.contourPolylines) {
    if (contour.points.length >= 2) {
      builder.addPolyline(contour.points.map(toInches), { closed: false });
    }
  }
  if (geom.boundaryPolyline && geom.boundaryPolyline.points.length >= 3) {
    builder.addPolyline(geom.boundaryPolyline.points.map(toInches), {
      closed: true,
    });
  }

  // 3e. Leader text attribution note at the site corner
  const cornerX = geom.bounds.minX * METRES_TO_INCHES;
  const cornerY = geom.bounds.minY * METRES_TO_INCHES;
  // openskp cannot encode strings of 255+ chars, so the full attribution is split
  // into stacked notes instead of being truncated (attribution must stay complete).
  const noteLines = splitSkpTextLines(`GravityMap (${model.origin.utmEpsg}) | ${attribution}`);
  noteLines.forEach((line, i) => {
    builder.addText(
      line,
      [cornerX, cornerY - i * SKP_NOTE_LINE_SPACING_IN, 0],
      i === 0 ? [0, -120, 60] : undefined,
    );
  });

  return builder.toBytes();
}

/** openskp rejects strings with `length >= 255`. */
export const SKP_MAX_TEXT_CHARS = 254;
/** Vertical spacing between stacked attribution notes (inches, ~1.5 m). */
const SKP_NOTE_LINE_SPACING_IN = 60;

/**
 * Splits text into chunks of at most `SKP_MAX_TEXT_CHARS`, preferring the
 * attribution separators (` · `, ` | `, `, `), then spaces, then a hard cut.
 */
export function splitSkpTextLines(text: string, max = SKP_MAX_TEXT_CHARS): string[] {
  const lines: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = -1;
    for (const sep of [' · ', ' | ', ', ', ' ']) {
      const idx = window.lastIndexOf(sep);
      if (idx > 0) {
        cut = sep === ', ' ? idx + 1 : idx;
        break;
      }
    }
    if (cut <= 0) cut = max;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).replace(/^\s*[·|]?\s*/, '');
  }
  if (rest.length > 0) lines.push(rest);
  return lines;
}

/**
 * Exports a `SiteModel` as a SketchUp `.skp` `Blob`.
 */
export async function exportSiteToSkpBlob(
  model: SiteModel,
  options?: Partial<Export3DOptions>,
): Promise<Blob> {
  const bytes = serializeSiteToSkpBytes(model, options);
  return new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.sketchup.skp',
  });
}
