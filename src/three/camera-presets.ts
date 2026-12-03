// src/three/camera-presets.ts
// Camera presets for the 3D view (Phase 11): free orbit, axonometric, one-point and two-point
// perspective. Pure maths with no Three.js import, so it can be unit-tested and used by the panel.
//
// Scene axes follow ThreeView: +X east, +Y up, +Z south (north is −Z). The site centre is the origin.

export type ViewPresetId = 'free' | 'axonometric' | 'one-point' | 'two-point';

export const VIEW_PRESETS: readonly ViewPresetId[] = [
  'free',
  'axonometric',
  'one-point',
  'two-point',
];

export type Vec3 = [number, number, number];

export interface CameraPose {
  projection: 'perspective' | 'orthographic';
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees (perspective only). */
  fovDeg: number;
  /** Half the visible height in metres at zoom 1 (orthographic only). */
  halfHeight: number;
  /** Orthographic zoom factor; 1 for perspective. */
  zoom: number;
}

/** What a preset needs to know about the loaded model. */
export interface SceneFrame {
  /** Diagonal of the loaded area in metres. */
  span: number;
  /** Ground height at the site centre, in scene metres. */
  groundY: number;
  /** Highest terrain point, in scene metres. */
  topY: number;
}

/** Isometric elevation: the view direction makes equal angles with all three axes. */
export const ISOMETRIC_ELEVATION_DEG = (Math.atan(1 / Math.SQRT2) * 180) / Math.PI;

const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Level views stand just inside the loaded area's south edge, so the ground fills the
 * foreground instead of ending in the model's cut edge. The area is about span / √2 wide.
 */
const LEVEL_SETBACK = 0.36;

/** Eye height of the level views: rooftop height, so near buildings do not fill the frame; the view stays horizontal. */
export function levelEyeHeight(frame: SceneFrame): number {
  return frame.groundY + clamp(frame.span * 0.1, 25, 80);
}

/** Camera pose for a preset. Level views look exactly horizontally, so verticals stay vertical. */
export function presetPose(preset: ViewPresetId, frame: SceneFrame): CameraPose {
  const span = Math.max(180, frame.span);
  switch (preset) {
    case 'axonometric': {
      // Parallel projection from the south-east at the isometric angle.
      const e = ISOMETRIC_ELEVATION_DEG * DEG;
      const d = span * 2;
      const target: Vec3 = [0, frame.groundY, 0];
      return {
        projection: 'orthographic',
        position: [
          d * Math.cos(e) * Math.SQRT1_2,
          frame.groundY + d * Math.sin(e),
          d * Math.cos(e) * Math.SQRT1_2,
        ],
        target,
        fovDeg: 42,
        halfHeight: span * 0.42,
        zoom: 1,
      };
    }
    case 'one-point': {
      // Picture plane faces north: east–west lines stay horizontal, north–south lines meet at
      // one vanishing point in the middle.
      const h = levelEyeHeight(frame);
      return {
        projection: 'perspective',
        position: [0, h, span * LEVEL_SETBACK],
        target: [0, h, 0],
        fovDeg: 50,
        halfHeight: 0,
        zoom: 1,
      };
    }
    case 'two-point': {
      // Level view from the south-east corner: both street directions recede to two
      // vanishing points on the horizon.
      const h = levelEyeHeight(frame);
      const d = span * LEVEL_SETBACK * Math.SQRT2;
      return {
        projection: 'perspective',
        position: [d * Math.SQRT1_2, h, d * Math.SQRT1_2],
        target: [0, h, 0],
        fovDeg: 50,
        halfHeight: 0,
        zoom: 1,
      };
    }
    case 'free':
    default: {
      const d = Math.min(1800, Math.max(220, frame.span * 0.68));
      return {
        projection: 'perspective',
        position: [d * 0.48, d * 0.58, d * 0.68],
        target: [0, frame.topY * 0.3, 0],
        fovDeg: 42,
        halfHeight: 0,
        zoom: 1,
      };
    }
  }
}

/** Unit vector from the camera to its target. */
export function viewDirection(pose: CameraPose): Vec3 {
  const dx = pose.target[0] - pose.position[0];
  const dy = pose.target[1] - pose.position[1];
  const dz = pose.target[2] - pose.position[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}

function isVec3(v: unknown): v is Vec3 {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6)
  );
}

/** Checks a pose read from storage or a project file; returns null if anything is off. */
export function normalizePose(raw: unknown): CameraPose | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.projection !== 'perspective' && r.projection !== 'orthographic') return null;
  if (!isVec3(r.position) || !isVec3(r.target)) return null;
  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  return {
    projection: r.projection,
    position: [...r.position],
    target: [...r.target],
    fovDeg: num(r.fovDeg, 10, 90, 42),
    halfHeight: num(r.halfHeight, 0, 1e5, 0),
    zoom: num(r.zoom, 0.05, 50, 1),
  };
}
