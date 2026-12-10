import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { describe, expect, it } from 'vitest';
import { importModel, ModelImportError } from '../../src/three/model-import';

const enc = (s: string): ArrayBuffer => {
  const u = new TextEncoder().encode(s);
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
};

const CUBE_OBJ = `
v 0 0 0
v 4 0 0
v 4 3 0
v 0 3 0
v 0 0 2
v 4 0 2
v 4 3 2
v 0 3 2
f 1 3 2
f 1 4 3
f 5 6 7
f 5 7 8
f 1 2 6
f 1 6 5
f 2 3 7
f 2 7 6
f 3 4 8
f 3 8 7
f 4 1 5
f 4 5 8
`;

describe('reading model files', () => {
  it('reads an OBJ', async () => {
    const m = await importModel(enc(CUBE_OBJ), 'obj');
    expect(m.triangleCount).toBe(12);
    expect(m.bounds.max[0]).toBe(4);
    expect(m.bounds.max[1]).toBe(3);
    expect(m.bounds.max[2]).toBe(2);
    expect(m.parts.length).toBeGreaterThan(0);
    expect(m.positions.length).toBeGreaterThanOrEqual(24);
    expect(m.indices.length).toBe(36);
  });

  it('reads an ASCII STL', async () => {
    const stl = `solid t
facet normal 0 0 1
outer loop
vertex 0 0 5
vertex 10 0 5
vertex 0 10 5
endloop
endfacet
endsolid t`;
    const m = await importModel(enc(stl), 'stl');
    expect(m.triangleCount).toBe(1);
    expect(m.bounds.max[0]).toBe(10);
    expect(m.bounds.min[2]).toBe(5);
  });

  it('reads a GLB written by the glTF exporter', async () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 4, 6),
      new THREE.MeshStandardMaterial({ color: '#ff0000' }),
    );
    mesh.position.set(1, 2, 3);
    const scene = new THREE.Scene();
    scene.add(mesh);
    const glb = await new Promise<ArrayBuffer>((resolve, reject) => {
      new GLTFExporter().parse(scene, (r) => resolve(r as ArrayBuffer), reject, { binary: true });
    });
    const m = await importModel(glb, 'glb');
    expect(m.triangleCount).toBe(12);
    // The node's position is applied.
    expect(m.bounds.min[0]).toBeCloseTo(0);
    expect(m.bounds.max[0]).toBeCloseTo(2);
    expect(m.bounds.min[1]).toBeCloseTo(0);
    expect(m.bounds.max[1]).toBeCloseTo(4);
    expect(m.bounds.min[2]).toBeCloseTo(0);
    expect(m.bounds.max[2]).toBeCloseTo(6);
  });

  it('refuses a glTF that needs other files', async () => {
    const gltf = JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'model.bin', byteLength: 10 }],
    });
    await expect(importModel(enc(gltf), 'gltf')).rejects.toMatchObject({ code: 'external-files' });
  });

  it('says so when a file has nothing in it', async () => {
    await expect(importModel(enc('# nothing\n'), 'obj')).rejects.toBeInstanceOf(ModelImportError);
    await expect(importModel(new ArrayBuffer(0), 'glb')).rejects.toMatchObject({ code: 'empty' });
  });

  it('says so when a file is not a model', async () => {
    await expect(importModel(enc('not a glb at all'), 'glb')).rejects.toMatchObject({
      code: expect.stringMatching(/unreadable|compressed/),
    });
  });
});
