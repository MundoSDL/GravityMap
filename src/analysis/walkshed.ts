// src/analysis/walkshed.ts
// Phase 10 walkshed: how far one can walk from the middle of the site along the loaded streets
// and paths in 5, 10 and 15 minutes. Dijkstra over a graph built from the road lines in the
// browser; no routing server. Lines join where they share a vertex (Overture splits segments at
// junctions). Only the loaded area is known, so longer walks stop at its edge.
import type { RoadClass } from '../model/types';
import type { LocalPolygon, Ring } from './metrics';

/** Walking speed, m/s (about 5 km/h). */
export const WALK_SPEED_MS = 1.4;
export const WALK_MINUTES = [5, 10, 15] as const;
/** Streets are fetched this far around the site centre: the 15-minute walk plus a margin. */
export const WALK_FETCH_RADIUS_M = 1400;
/** Classes a person cannot walk along. */
const NOT_WALKABLE = new Set<RoadClass>(['motorway', 'rail', 'subway']);
/** Vertices closer than this are the same junction, metres. */
const SNAP_M = 0.5;
/** A reachable node this close to the edge of the loaded streets means the walk was cut. */
const EDGE_M = 20;

export interface WalkRoad {
  line: Ring;
  class: RoadClass;
}

export interface WalkGraph {
  nodes: Array<[number, number]>;
  /** Adjacency: for each node, [neighbour, length in metres]. */
  adj: Array<Array<[number, number]>>;
}

export function buildWalkGraph(roads: WalkRoad[]): WalkGraph {
  const index = new Map<string, number>();
  const nodes: Array<[number, number]> = [];
  const adj: Array<Array<[number, number]>> = [];
  const nodeOf = ([x, y]: [number, number]): number => {
    const key = `${Math.round(x / SNAP_M)},${Math.round(y / SNAP_M)}`;
    let i = index.get(key);
    if (i === undefined) {
      i = nodes.length;
      index.set(key, i);
      nodes.push([x, y]);
      adj.push([]);
    }
    return i;
  };
  for (const r of roads) {
    if (NOT_WALKABLE.has(r.class)) continue;
    for (let k = 1; k < r.line.length; k++) {
      const a = nodeOf(r.line[k - 1]!);
      const b = nodeOf(r.line[k]!);
      if (a === b) continue;
      const [ax, ay] = nodes[a]!;
      const [bx, by] = nodes[b]!;
      const len = Math.hypot(bx - ax, by - ay);
      adj[a]!.push([b, len]);
      adj[b]!.push([a, len]);
    }
  }
  return { nodes, adj };
}

/** Shortest walking distance from `start` to every node (Infinity where unreachable). */
export function shortestDistances(graph: WalkGraph, start: number, startCost = 0): Float64Array {
  const dist = new Float64Array(graph.nodes.length).fill(Infinity);
  if (start < 0 || start >= graph.nodes.length) return dist;
  dist[start] = startCost;
  // Binary heap of [distance, node].
  const heap: Array<[number, number]> = [[startCost, start]];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  while (heap.length > 0) {
    const [d, u] = pop();
    if (d > dist[u]!) continue;
    for (const [v, w] of graph.adj[u]!) {
      const nd = d + w;
      if (nd < dist[v]!) {
        dist[v] = nd;
        push([nd, v]);
      }
    }
  }
  return dist;
}

export function centroid(site: LocalPolygon): [number, number] {
  const ring = site[0] ?? [];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const f = xj * yi - xi * yj;
    a += f;
    cx += (xj + xi) * f;
    cy += (yj + yi) * f;
  }
  if (a === 0) return ring[0] ?? [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

export interface WalkshedSegment {
  line: [[number, number], [number, number]];
  /** Index into WALK_MINUTES of the first band that reaches the whole segment. */
  band: number;
}

export interface WalkshedResult {
  start: [number, number];
  /** Straight-line distance from the site centre to the nearest street, metres. */
  accessM: number;
  segments: WalkshedSegment[];
  /** Street length reachable within each band, metres. */
  lengthM: number[];
  /**
   * The first band whose walk reaches the edge of the loaded streets, so its length and those of
   * longer bands are only lower bounds; null when no walk is cut short.
   */
  cutBand: number | null;
}

export function computeWalkshed(
  site: LocalPolygon,
  roads: WalkRoad[],
  speed = WALK_SPEED_MS,
): WalkshedResult | null {
  const graph = buildWalkGraph(roads);
  if (graph.nodes.length === 0) return null;
  const start = centroid(site);
  let nearest = 0;
  let nearestD = Infinity;
  graph.nodes.forEach(([x, y], i) => {
    const d = Math.hypot(x - start[0], y - start[1]);
    if (d < nearestD) {
      nearestD = d;
      nearest = i;
    }
  });
  const dist = shortestDistances(graph, nearest, nearestD);
  const limits = WALK_MINUTES.map((m) => m * 60 * speed);
  const segments: WalkshedSegment[] = [];
  const lengthM = limits.map(() => 0);
  graph.adj.forEach((edges, a) => {
    for (const [b, len] of edges) {
      if (b < a) continue;
      const far = Math.max(dist[a]!, dist[b]!);
      if (far === Infinity) continue;
      const band = limits.findIndex((l) => far <= l);
      if (band < 0) continue;
      segments.push({ line: [graph.nodes[a]!, graph.nodes[b]!], band });
      for (let k = band; k < limits.length; k++) lengthM[k] = (lengthM[k] ?? 0) + len;
    }
  });
  // The walk is cut short where a reachable node lies at the edge of the loaded streets.
  const xs = graph.nodes.map((n) => n[0]);
  const ys = graph.nodes.map((n) => n[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  let edgeDist = Infinity;
  graph.nodes.forEach(([x, y], i) => {
    const edgeGap = Math.min(x - minX, maxX - x, y - minY, maxY - y);
    if (edgeGap <= EDGE_M) edgeDist = Math.min(edgeDist, dist[i]!);
  });
  const cut = limits.findIndex((l) => edgeDist < l);
  return { start, accessM: nearestD, segments, lengthM, cutBand: cut < 0 ? null : cut };
}
