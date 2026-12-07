// src/three/iso-cut.ts
// The isometric section (v0.14.0): the 3D model with the quarter in front of two crossing
// section lines taken away, and the cut faces filled in: the ground in poché and the buildings
// cut through in clay.
import * as THREE from 'three';
import {
  computeSectionProfile,
  type IsoCutFrame,
  type SectionProfile,
  type SectionScene,
  type XY,
} from '../analysis/section-profile';

/** Planes (in world space) that, with clipIntersection, take away the chosen quarter. */
export function isoClipPlanes(
  frame: IsoCutFrame,
  quarter: [1 | -1, 1 | -1],
  localToWorld: THREE.Matrix4,
): THREE.Plane[] {
  const point = new THREE.Vector3(frame.p[0], frame.p[1], 0);
  // A fragment is clipped where it is on the negative side of every plane: the removed quarter
  // lies where side1 has the sign quarter[0] and side2 the sign quarter[1].
  const plane = (n: XY, sign: number) =>
    new THREE.Plane()
      .setFromNormalAndCoplanarPoint(new THREE.Vector3(-sign * n[0], -sign * n[1], 0), point)
      .applyMatrix4(localToWorld);
  return [plane(frame.n1, quarter[0]), plane(frame.n2, quarter[1])];
}

/** The side of each line a local point is on, as the quarter that holds it. */
export function quarterOf(frame: IsoCutFrame, x: number, y: number): [1 | -1, 1 | -1] {
  const dx = x - frame.p[0];
  const dy = y - frame.p[1];
  const s1 = frame.n1[0] * dx + frame.n1[1] * dy;
  const s2 = frame.n2[0] * dx + frame.n2[1] * dy;
  return [s1 >= 0 ? 1 : -1, s2 >= 0 ? 1 : -1];
}

interface FaceColours {
  ground: string;
  building: string;
  ink: string;
}

/** One cut face: the ground in poché along the half-line, buildings cut as clay rectangles. */
function buildFace(
  profile: SectionProfile,
  from: XY,
  to: XY,
  refZ: number,
  colours: FaceColours,
): THREE.Group {
  const group = new THREE.Group();
  const len = Math.max(1e-6, profile.length);
  const ux = (to[0] - from[0]) / len;
  const uy = (to[1] - from[1]) / len;
  const at = (s: number, z: number) => [from[0] + ux * s, from[1] + uy * s, z] as const;

  const bottom = profile.minZ - refZ - 6;
  const ground: number[] = [];
  const outline: number[] = [];
  for (let i = 0; i + 1 < profile.ground.length; i += 1) {
    const [s0, z0] = profile.ground[i]!;
    const [s1, z1] = profile.ground[i + 1]!;
    const a = at(s0, bottom);
    const b = at(s1, bottom);
    const c = at(s1, z1 - refZ);
    const d = at(s0, z0 - refZ);
    ground.push(...a, ...b, ...c, ...a, ...c, ...d);
    outline.push(...d, ...c);
  }
  const groundGeom = new THREE.BufferGeometry();
  groundGeom.setAttribute('position', new THREE.Float32BufferAttribute(ground, 3));
  groundGeom.computeVertexNormals();
  const groundMesh = new THREE.Mesh(
    groundGeom,
    new THREE.MeshBasicMaterial({ color: colours.ground, side: THREE.DoubleSide }),
  );
  groundMesh.name = 'iso-cut-ground';
  group.add(groundMesh);

  const blocks: number[] = [];
  for (const c of profile.cuts) {
    const z0 = c.groundZ - refZ + c.minH;
    const z1 = c.groundZ - refZ + c.topH;
    const a = at(c.s0, z0);
    const b = at(c.s1, z0);
    const p = at(c.s1, z1);
    const q = at(c.s0, z1);
    blocks.push(...a, ...b, ...p, ...a, ...p, ...q);
    outline.push(...a, ...b, ...b, ...p, ...p, ...q, ...q, ...a);
  }
  if (blocks.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(blocks, 3));
    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({
        color: colours.building,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mesh.name = 'iso-cut-buildings';
    group.add(mesh);
  }

  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(outline, 3));
  group.add(new THREE.LineSegments(lineGeom, new THREE.LineBasicMaterial({ color: colours.ink })));
  return group;
}

/** Both cut faces of the isometric section, in local CAD metres (as the world group). */
export function buildIsoCutFaces(
  scene: SectionScene,
  frame: IsoCutFrame,
  refZ: number,
  dark: boolean,
): THREE.Group {
  const colours: FaceColours = dark
    ? { ground: '#3a3631', building: '#e07a4f', ink: '#f4efe8' }
    : { ground: '#cfc7b8', building: '#c9572e', ink: '#1e1e1e' };
  const group = new THREE.Group();
  group.name = 'iso-cut';
  for (const [from, to] of [frame.face1, frame.face2]) {
    const profile = computeSectionProfile(scene, from, to, 1, 0);
    group.add(buildFace(profile, from, to, refZ, colours));
  }
  return group;
}
