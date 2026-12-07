import * as polygonClippingNamespace from 'polygon-clipping';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};

const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

const COORD_SNAP_TOLERANCE_DEG = 1e-7;
const LINE_ENDPOINT_TOLERANCE_DEG = 1e-6;

function getStableFeatureId(feature: GeoJSON.Feature): string {
  const propId = feature.properties?.['id'];
  if (typeof propId === 'string' && propId.length > 0) {
    return propId;
  }
  if (typeof propId === 'number') {
    return String(propId);
  }
  if (feature.id !== undefined && feature.id !== null && String(feature.id).length > 0) {
    return String(feature.id);
  }
  return '';
}

function toClippingMultiPolygon(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): polygonClippingNamespace.MultiPolygon {
  if (geometry.type === 'Polygon') {
    const rings: polygonClippingNamespace.Polygon = geometry.coordinates.map((ring) =>
      ring.map((pt): polygonClippingNamespace.Pair => [pt[0] ?? 0, pt[1] ?? 0]),
    );
    return [rings];
  }

  return geometry.coordinates.map((poly) =>
    poly.map((ring) =>
      ring.map((pt): polygonClippingNamespace.Pair => [pt[0] ?? 0, pt[1] ?? 0]),
    ),
  );
}

/**
 * Snaps nearly-identical coordinate values (within `1e-7` degrees) across fragments
 * of the same feature so that shared tile edges align cleanly during boolean union.
 */
function snapGroupCoordinates(
  geoms: polygonClippingNamespace.MultiPolygon[],
): polygonClippingNamespace.MultiPolygon[] {
  const canonicalX: number[] = [];
  const canonicalY: number[] = [];

  const snapScalar = (val: number, bucket: number[]): number => {
    for (let i = 0; i < bucket.length; i++) {
      const existing = bucket[i];
      if (existing !== undefined && Math.abs(existing - val) <= COORD_SNAP_TOLERANCE_DEG) {
        return existing;
      }
    }
    bucket.push(val);
    return val;
  };

  return geoms.map((multiPoly) =>
    multiPoly.map((poly) =>
      poly.map((ring) =>
        ring.map(
          (pt): polygonClippingNamespace.Pair => [
            snapScalar(pt[0], canonicalX),
            snapScalar(pt[1], canonicalY),
          ],
        ),
      ),
    ),
  );
}

function computePlanarPolygonArea(poly: polygonClippingNamespace.Polygon): number {
  const outer = poly[0];
  if (!outer || outer.length < 3) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < outer.length - 1; i++) {
    const p1 = outer[i];
    const p2 = outer[i + 1];
    if (p1 && p2) {
      sum += p1[0] * p2[1] - p2[0] * p1[1];
    }
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Stitches `Polygon` and `MultiPolygon` fragments that share the same feature ID
 * across adjacent vector tiles into unified `Polygon` or `MultiPolygon` features.
 */
export function stitchPolygonFragments(
  features: GeoJSON.Feature[],
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[] {
  const polyFeatures = features.filter(
    (f): f is GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> =>
      Boolean(
        f &&
          f.geometry &&
          (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'),
      ),
  );

  const grouped = new Map<string, GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[]>();
  const ungrouped: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[] = [];

  for (const feature of polyFeatures) {
    const id = getStableFeatureId(feature);
    if (!id) {
      ungrouped.push(feature);
      continue;
    }
    const existing = grouped.get(id);
    if (existing) {
      existing.push(feature);
    } else {
      grouped.set(id, [feature]);
    }
  }

  const output: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[] = [];

  for (const [id, group] of grouped.entries()) {
    const first = group[0];
    if (!first) {
      continue;
    }

    if (group.length === 1) {
      output.push(first);
      continue;
    }

    const rawGeoms = group.map((f) => toClippingMultiPolygon(f.geometry));
    const snappedGeoms = snapGroupCoordinates(rawGeoms);
    const firstGeom = snappedGeoms[0];
    const restGeoms = snappedGeoms.slice(1);

    if (!firstGeom) {
      output.push(first);
      continue;
    }

    try {
      const unioned = polygonClipping.union(firstGeom, ...restGeoms);
      const props = first.properties ? { ...first.properties } : {};
      const featureId = first.id ?? id;

      if (unioned.length === 0) {
        output.push(first);
      } else if (unioned.length === 1 && unioned[0]) {
        output.push({
          type: 'Feature',
          id: featureId,
          properties: props,
          geometry: {
            type: 'Polygon',
            coordinates: unioned[0],
          },
        });
      } else {
        // Check if one polygon dominates (>99% of total planar area), filtering out tiny quantization slivers
        const areas = unioned.map((p) => computePlanarPolygonArea(p));
        const totalArea = areas.reduce((acc, a) => acc + a, 0);
        let maxIdx = 0;
        let maxArea = 0;
        for (let i = 0; i < areas.length; i++) {
          const areaVal = areas[i] ?? 0;
          if (areaVal > maxArea) {
            maxArea = areaVal;
            maxIdx = i;
          }
        }

        const dominantPoly = unioned[maxIdx];
        if (totalArea > 0 && maxArea / totalArea >= 0.99 && dominantPoly) {
          output.push({
            type: 'Feature',
            id: featureId,
            properties: props,
            geometry: {
              type: 'Polygon',
              coordinates: dominantPoly,
            },
          });
        } else {
          output.push({
            type: 'Feature',
            id: featureId,
            properties: props,
            geometry: {
              type: 'MultiPolygon',
              coordinates: unioned,
            },
          });
        }
      }
    } catch {
      // Fallback: combine all polygon rings into a MultiPolygon
      const fallbackCoords = rawGeoms.flatMap((m) => m);
      output.push({
        type: 'Feature',
        id: first.id ?? id,
        properties: first.properties ? { ...first.properties } : {},
        geometry: {
          type: 'MultiPolygon',
          coordinates: fallbackCoords,
        },
      });
    }
  }

  for (const feature of ungrouped) {
    output.push(feature);
  }

  return output;
}

function pointsMatch(a: GeoJSON.Position, b: GeoJSON.Position): boolean {
  const dx = (a[0] ?? 0) - (b[0] ?? 0);
  const dy = (a[1] ?? 0) - (b[1] ?? 0);
  return Math.hypot(dx, dy) <= LINE_ENDPOINT_TOLERANCE_DEG;
}

function mergeLineChains(chains: GeoJSON.Position[][]): GeoJSON.Position[][] {
  const working = chains
    .filter((c) => c.length >= 2)
    .map((c) => c.map((pt) => [...pt]));

  let mergedAny = true;
  while (mergedAny && working.length > 1) {
    mergedAny = false;

    outerLoop: for (let i = 0; i < working.length; i++) {
      for (let j = i + 1; j < working.length; j++) {
        const chainA = working[i];
        const chainB = working[j];
        if (!chainA || !chainB || chainA.length < 2 || chainB.length < 2) {
          continue;
        }

        const aStart = chainA[0];
        const aEnd = chainA[chainA.length - 1];
        const bStart = chainB[0];
        const bEnd = chainB[chainB.length - 1];

        if (!aStart || !aEnd || !bStart || !bEnd) {
          continue;
        }

        if (pointsMatch(aEnd, bStart)) {
          working[i] = [...chainA, ...chainB.slice(1)];
          working.splice(j, 1);
          mergedAny = true;
          break outerLoop;
        }

        if (pointsMatch(bEnd, aStart)) {
          working[i] = [...chainB, ...chainA.slice(1)];
          working.splice(j, 1);
          mergedAny = true;
          break outerLoop;
        }

        if (pointsMatch(aEnd, bEnd)) {
          const reversedB = [...chainB].reverse();
          working[i] = [...chainA, ...reversedB.slice(1)];
          working.splice(j, 1);
          mergedAny = true;
          break outerLoop;
        }

        if (pointsMatch(aStart, bStart)) {
          const reversedA = [...chainA].reverse();
          working[i] = [...reversedA, ...chainB.slice(1)];
          working.splice(j, 1);
          mergedAny = true;
          break outerLoop;
        }
      }
    }
  }

  return working;
}

/**
 * Stitches `LineString` and `MultiLineString` fragments sharing the same feature ID
 * across tile boundaries by joining segments whose endpoints match within `1e-6` degrees.
 */
export function stitchLineFragments(
  features: GeoJSON.Feature[],
): GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>[] {
  const lineFeatures = features.filter(
    (f): f is GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString> =>
      Boolean(
        f &&
          f.geometry &&
          (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString'),
      ),
  );

  const grouped = new Map<
    string,
    GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>[]
  >();
  const ungrouped: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>[] = [];

  for (const feature of lineFeatures) {
    const id = getStableFeatureId(feature);
    if (!id) {
      ungrouped.push(feature);
      continue;
    }
    const existing = grouped.get(id);
    if (existing) {
      existing.push(feature);
    } else {
      grouped.set(id, [feature]);
    }
  }

  const output: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>[] = [];

  for (const [id, group] of grouped.entries()) {
    const first = group[0];
    if (!first) {
      continue;
    }

    if (group.length === 1) {
      output.push(first);
      continue;
    }

    const rawChains: GeoJSON.Position[][] = [];
    for (const item of group) {
      if (item.geometry.type === 'LineString') {
        rawChains.push(item.geometry.coordinates);
      } else {
        for (const line of item.geometry.coordinates) {
          rawChains.push(line);
        }
      }
    }

    const mergedChains = mergeLineChains(rawChains);
    const props = first.properties ? { ...first.properties } : {};
    const featureId = first.id ?? id;

    if (mergedChains.length === 0) {
      output.push(first);
    } else if (mergedChains.length === 1 && mergedChains[0]) {
      output.push({
        type: 'Feature',
        id: featureId,
        properties: props,
        geometry: {
          type: 'LineString',
          coordinates: mergedChains[0],
        },
      });
    } else {
      output.push({
        type: 'Feature',
        id: featureId,
        properties: props,
        geometry: {
          type: 'MultiLineString',
          coordinates: mergedChains,
        },
      });
    }
  }

  for (const feature of ungrouped) {
    output.push(feature);
  }

  return output;
}

/**
 * Deduplicates features by their stable ID (`feature.properties?.id ?? feature.id`),
 * preserving features without an ID.
 */
export function deduplicateFeaturesById<T extends GeoJSON.Feature>(features: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const feature of features) {
    const id = getStableFeatureId(feature);
    if (!id) {
      result.push(feature);
      continue;
    }
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push(feature);
  }

  return result;
}

/**
 * Cuts polygon features to an area (the site and its context buffer), so a large land, land use
 * or water polygon that only touches the site ends at the edge of the context instead of at the
 * edge of the tiles it was read from. Lines and points pass through unchanged; polygons left
 * with nothing inside the area are dropped.
 */
export function clipPolygonsToArea<T extends GeoJSON.Feature>(
  features: T[],
  area: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
): T[] {
  const clip = toClippingMultiPolygon(area.geometry);
  const out: T[] = [];
  for (const feature of features) {
    const geom = feature.geometry;
    if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) {
      out.push(feature);
      continue;
    }
    let result: polygonClippingNamespace.MultiPolygon;
    try {
      result = polygonClipping.intersection(toClippingMultiPolygon(geom), clip);
    } catch {
      // Degenerate rings can make the clipper throw: keep the feature as it was.
      out.push(feature);
      continue;
    }
    const polys = result.filter((p) => p[0] && p[0].length >= 4);
    if (polys.length === 0) continue;
    const geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon =
      polys.length === 1
        ? { type: 'Polygon', coordinates: polys[0]! }
        : { type: 'MultiPolygon', coordinates: polys };
    out.push({ ...feature, geometry });
  }
  return out;
}
