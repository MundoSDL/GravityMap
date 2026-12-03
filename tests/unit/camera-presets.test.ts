import { describe, expect, it } from 'vitest';
import {
  ISOMETRIC_ELEVATION_DEG,
  normalizePose,
  presetPose,
  viewDirection,
  type SceneFrame,
} from '../../src/three/camera-presets';
import {
  MAX_SAVED_VIEWS,
  normalizeSavedViews,
  cameraReader,
  savedViews,
  saveCurrentView,
  deleteSavedView,
} from '../../src/state/views';

const frame: SceneFrame = { span: 400, groundY: 5, topY: 20 };
const DEG = 180 / Math.PI;

describe('camera presets', () => {
  it('isometric elevation is atan(1/√2) ≈ 35.264°', () => {
    expect(ISOMETRIC_ELEVATION_DEG).toBeCloseTo(35.2644, 3);
  });

  it('axonometric is a parallel view at equal angles to all three axes', () => {
    const pose = presetPose('axonometric', frame);
    expect(pose.projection).toBe('orthographic');
    const [x, y, z] = viewDirection(pose);
    // Isometric: |dx| = |dy| = |dz| = 1/√3.
    expect(Math.abs(x)).toBeCloseTo(1 / Math.sqrt(3), 6);
    expect(Math.abs(y)).toBeCloseTo(1 / Math.sqrt(3), 6);
    expect(Math.abs(z)).toBeCloseTo(1 / Math.sqrt(3), 6);
    // Looking down, from the south-east (+X east, +Z south).
    expect(y).toBeLessThan(0);
    expect(pose.position[0]).toBeGreaterThan(0);
    expect(pose.position[2]).toBeGreaterThan(0);
    expect(pose.target).toEqual([0, 5, 0]);
    expect(pose.halfHeight).toBeGreaterThan(0);
  });

  it('one-point looks due north and exactly level', () => {
    const pose = presetPose('one-point', frame);
    expect(pose.projection).toBe('perspective');
    const [x, y, z] = viewDirection(pose);
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(0, 12);
    expect(z).toBeCloseTo(-1, 12);
    // Raised above the ground but well below the span.
    expect(pose.position[1]).toBeGreaterThanOrEqual(frame.groundY + 25);
    expect(pose.position[1]).toBeLessThanOrEqual(frame.groundY + 80);
  });

  it('two-point looks level along the diagonal, so verticals stay vertical', () => {
    const pose = presetPose('two-point', frame);
    const [x, y, z] = viewDirection(pose);
    expect(y).toBeCloseTo(0, 12);
    expect(Math.atan2(-x, -z) * DEG).toBeCloseTo(45, 9);
    // Neither street direction faces the picture plane: both recede.
    expect(Math.abs(x)).toBeGreaterThan(0.5);
    expect(Math.abs(z)).toBeGreaterThan(0.5);
  });

  it('free orbit matches the framing used before presets', () => {
    const pose = presetPose('free', { span: 1000, groundY: 0, topY: 30 });
    expect(pose.position).toEqual([680 * 0.48, 680 * 0.58, 680 * 0.68]);
    expect(pose.target).toEqual([0, 9, 0]);
  });

  it('rejects poses with missing or non-finite numbers', () => {
    expect(normalizePose(null)).toBeNull();
    expect(
      normalizePose({ projection: 'fisheye', position: [0, 0, 0], target: [0, 0, 0] }),
    ).toBeNull();
    expect(
      normalizePose({ projection: 'perspective', position: [0, NaN, 0], target: [0, 0, 0] }),
    ).toBeNull();
    const ok = normalizePose({
      projection: 'orthographic',
      position: [1, 2, 3],
      target: [0, 0, 0],
      zoom: 999,
    });
    expect(ok?.zoom).toBe(50);
    expect(ok?.fovDeg).toBe(42);
  });
});

describe('saved views', () => {
  const pose = presetPose('axonometric', frame);

  it('keeps at most six valid views and drops broken ones', () => {
    const raw = [
      { id: 'a', name: 'North', preset: 'axonometric', pose },
      { id: 'a', name: 'Dup id', preset: 'free', pose },
      { id: 'b', name: 'Broken', preset: 'free', pose: { projection: 'perspective' } },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `x${i}`,
        name: `V${i}`,
        preset: 'weird',
        pose,
      })),
    ];
    const views = normalizeSavedViews(raw);
    expect(views).toHaveLength(MAX_SAVED_VIEWS);
    expect(views[0]).toMatchObject({ id: 'a', name: 'North', preset: 'axonometric' });
    expect(views[1]!.id).not.toBe('a');
    expect(views[2]!.preset).toBe('free');
    expect(normalizeSavedViews('nope')).toEqual([]);
  });

  it('saves the camera only while the 3D view can be read, and never more than six', () => {
    savedViews.value = [];
    cameraReader.current = null;
    expect(saveCurrentView('A')).toBe(false);

    cameraReader.current = () => pose;
    for (let i = 0; i < MAX_SAVED_VIEWS; i += 1) expect(saveCurrentView(`V${i}`)).toBe(true);
    expect(saveCurrentView('Seventh')).toBe(false);
    expect(savedViews.value).toHaveLength(MAX_SAVED_VIEWS);

    deleteSavedView(savedViews.value[0]!.id);
    expect(savedViews.value).toHaveLength(MAX_SAVED_VIEWS - 1);
    cameraReader.current = null;
    savedViews.value = [];
  });
});
