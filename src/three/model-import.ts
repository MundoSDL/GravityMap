// src/three/model-import.ts
// Reads a 3D model file (GLB, glTF, OBJ or STL) into triangles for placing on the site (v0.20.0).
// Loaded on demand, so the file readers stay out of the first download. Everything happens in the
// browser; the file is never uploaded.
import * as THREE from 'three';
import {
  MAX_MODEL_BYTES,
  MAX_MODEL_TRIANGLES,
  rawBoundsOf,
  type ModelFormat,
  type RawBounds,
} from '../model/placed-model';

export type ModelImportErrorCode =
  'too-large' | 'empty' | 'too-many-triangles' | 'external-files' | 'compressed' | 'unreadable';

export class ModelImportError extends Error {
  readonly code: ModelImportErrorCode;
  constructor(code: ModelImportErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ModelImportError';
    this.code = code;
  }
}

/** One mesh of the file, with its position in the file already applied. */
export interface ImportedPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

export interface ImportedModel {
  parts: ImportedPart[];
  /** All parts joined, in the file's own units and axes: x, y, z per vertex. */
  positions: Float32Array;
  indices: Uint32Array;
  bounds: RawBounds;
  triangleCount: number;
}

const DEFAULT_MATERIAL_COLOR = '#d9d4c7';

function defaultMaterial(): THREE.Material {
  return new THREE.MeshStandardMaterial({ color: DEFAULT_MATERIAL_COLOR, roughness: 0.85 });
}

function triangleCountOf(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex();
  const position = geometry.getAttribute('position');
  if (!position) return 0;
  return Math.floor((index ? index.count : position.count) / 3);
}

/** Turns what a loader returned into parts and one joined triangle list. */
export function collectModel(root: THREE.Object3D): ImportedModel {
  root.updateMatrixWorld(true);
  const parts: ImportedPart[] = [];
  let triangleCount = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const source = mesh.geometry;
    if (!source.getAttribute('position')) return;
    const geometry = source.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const material = mesh.material ?? defaultMaterial();
    parts.push({ geometry, material });
    triangleCount += triangleCountOf(geometry);
  });
  if (parts.length === 0 || triangleCount === 0) throw new ModelImportError('empty');
  if (triangleCount > MAX_MODEL_TRIANGLES) throw new ModelImportError('too-many-triangles');

  let vertexTotal = 0;
  for (const p of parts) vertexTotal += p.geometry.getAttribute('position')!.count;
  const positions = new Float32Array(vertexTotal * 3);
  const indices = new Uint32Array(triangleCount * 3);
  let vOffset = 0;
  let iOffset = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position')!;
    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);
    }
    const index = p.geometry.getIndex();
    const n = index ? index.count : pos.count;
    const tris = Math.floor(n / 3);
    for (let t = 0; t < tris * 3; t++) {
      indices[iOffset + t] = vOffset + (index ? index.getX(t) : t);
    }
    iOffset += tris * 3;
    vOffset += pos.count;
  }
  const bounds = rawBoundsOf(positions);
  if (!bounds) throw new ModelImportError('empty');
  return { parts, positions, indices, bounds, triangleCount };
}

/** A .gltf file can point at other files; only a self-contained one (data: links) can be read. */
function checkSelfContainedGltf(text: string): void {
  let json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new ModelImportError('unreadable');
  }
  const uris = [...(json.buffers ?? []), ...(json.images ?? [])]
    .map((x) => x.uri)
    .filter((u): u is string => typeof u === 'string');
  if (uris.some((u) => !u.startsWith('data:'))) throw new ModelImportError('external-files');
}

/** Reads a model file. Throws a `ModelImportError` with a code the panel can explain. */
export async function importModel(bytes: ArrayBuffer, format: ModelFormat): Promise<ImportedModel> {
  if (bytes.byteLength > MAX_MODEL_BYTES) throw new ModelImportError('too-large');
  if (bytes.byteLength === 0) throw new ModelImportError('empty');
  try {
    let root: THREE.Object3D;
    if (format === 'glb' || format === 'gltf') {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      let data: ArrayBuffer | string = bytes;
      if (format === 'gltf') {
        data = new TextDecoder().decode(bytes);
        checkSelfContainedGltf(data);
      }
      const gltf = await loader.parseAsync(data, '');
      root = gltf.scene;
    } else if (format === 'obj') {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
      root = new OBJLoader().parse(new TextDecoder().decode(bytes));
    } else {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      const geometry = new STLLoader().parse(bytes);
      root = new THREE.Mesh(geometry, defaultMaterial());
    }
    const model = collectModel(root);
    for (const part of model.parts) {
      const list = Array.isArray(part.material) ? part.material : [part.material];
      for (const m of list) m.side = THREE.DoubleSide;
    }
    return model;
  } catch (err) {
    if (err instanceof ModelImportError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (/draco|meshopt|ktx2|basis|extension/i.test(message)) {
      throw new ModelImportError('compressed', message);
    }
    throw new ModelImportError('unreadable', message);
  }
}
