// src/export/glb.ts
import type { SiteModel } from '../model/types';
import {
  extractSite3DGeometry,
  getCombinedAttribution,
  resolveExport3DOptions,
  type Export3DOptions,
  type Triangle3D,
} from './export-3d-types';

interface GlbLayerInput {
  name: string;
  baseColorFactor: [number, number, number, number];
  roughnessFactor: number;
  metallicFactor: number;
  triangles: Triangle3D[];
}

/**
 * Serializes a `SiteModel` into a valid glTF 2.0 binary `.glb` `Uint8Array`.
 *
 * - 12-byte GLB header (`magic = 0x46546C67` `"glTF"`, `version = 2`, `length`)
 * - JSON chunk (`0x4E4F534A` `"JSON"`, 4-byte padded with `0x20`)
 * - BIN chunk (`0x004E4942` `"BIN\0"`, 4-byte padded with `0x00`)
 * - Includes `asset.extras` with `origin` and `attribution` and one named node per layer.
 */
export function serializeSiteToGlbBytes(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
): Uint8Array {
  const options = resolveExport3DOptions({
    ...rawOptions,
    format: 'glb',
    watertightBasePlate: rawOptions?.watertightBasePlate ?? false,
  });

  const geom = extractSite3DGeometry(model, options);
  const attribution = getCombinedAttribution(model.sourcesUsed);

  const bldgTris: Triangle3D[] = [];
  for (const bldg of geom.buildings) {
    // A loop, not a spread: a placed model can have hundreds of thousands of triangles.
    for (const tri of bldg.triangles) bldgTris.push(tri);
  }

  const terrainTris: Triangle3D[] = geom.terrain ? geom.terrain.triangles : [];

  const roadTris: Triangle3D[] = [];
  for (const r of geom.roadRibbons) {
    roadTris.push(...r.triangles);
  }

  const waterTris: Triangle3D[] = [];
  for (const w of geom.waterMeshes) {
    waterTris.push(...w.triangles);
  }

  const greenTris: Triangle3D[] = [];
  for (const g of geom.greenMeshes) {
    greenTris.push(...g.triangles);
  }

  const rawLayerInputs: GlbLayerInput[] = [
    {
      name: 'buildings',
      baseColorFactor: [0.92, 0.91, 0.89, 1.0],
      roughnessFactor: 0.85,
      metallicFactor: 0.0,
      triangles: bldgTris,
    },
    {
      name: 'terrain',
      baseColorFactor: [0.85, 0.83, 0.78, 1.0],
      roughnessFactor: 0.95,
      metallicFactor: 0.0,
      triangles: terrainTris,
    },
    {
      name: 'roads',
      baseColorFactor: [0.45, 0.46, 0.48, 1.0],
      roughnessFactor: 0.9,
      metallicFactor: 0.0,
      triangles: roadTris,
    },
    {
      name: 'water',
      baseColorFactor: [0.56, 0.75, 0.87, 1.0],
      roughnessFactor: 0.25,
      metallicFactor: 0.05,
      triangles: waterTris,
    },
    {
      name: 'green',
      baseColorFactor: [0.68, 0.79, 0.64, 1.0],
      roughnessFactor: 0.95,
      metallicFactor: 0.0,
      triangles: greenTris,
    },
  ];
  const layerInputs: GlbLayerInput[] = rawLayerInputs.filter(
    (layer) => layer.triangles.length > 0,
  );

  const nodes: Array<{ name: string; mesh: number }> = [];
  const meshes: Array<{
    name: string;
    primitives: Array<{
      attributes: { POSITION: number; NORMAL: number };
      indices: number;
      material: number;
      mode: number;
    }>;
  }> = [];
  const materials: Array<{
    name: string;
    doubleSided: boolean;
    pbrMetallicRoughness: {
      baseColorFactor: [number, number, number, number];
      roughnessFactor: number;
      metallicFactor: number;
    };
  }> = [];
  const bufferViews: Array<{
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target: number;
  }> = [];
  const accessors: Array<{
    bufferView: number;
    byteOffset: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
  }> = [];

  const binChunks: Uint8Array[] = [];
  let binByteOffset = 0;

  const pushBinChunk = (arr: ArrayBufferView): { offset: number; length: number } => {
    const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const offset = binByteOffset;
    const length = u8.byteLength;
    binChunks.push(u8);
    binByteOffset += length;
    const pad = (4 - (binByteOffset % 4)) % 4;
    if (pad > 0) {
      binChunks.push(new Uint8Array(pad));
      binByteOffset += pad;
    }
    return { offset, length };
  };

  for (let i = 0; i < layerInputs.length; i += 1) {
    const layer = layerInputs[i]!;
    const triCount = layer.triangles.length;
    const vertexCount = triCount * 3;

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const indices = new Uint32Array(vertexCount);

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (let t = 0; t < triCount; t += 1) {
      const tri = layer.triangles[t]!;
      const verts = [tri.v0, tri.v1, tri.v2];
      for (let k = 0; k < 3; k += 1) {
        const v = verts[k]!;
        const vIdx = t * 3 + k;
        const pOff = vIdx * 3;
        // Convert Z-up metric coordinates (x East, y North, z Up) to glTF Y-up (x East, y Up, -z North) or preserve metric coordinates
        const px = Math.fround(v.x);
        const py = Math.fround(v.z);
        const pz = Math.fround(-v.y);

        positions[pOff] = px;
        positions[pOff + 1] = py;
        positions[pOff + 2] = pz;

        normals[pOff] = Math.fround(tri.normal.x);
        normals[pOff + 1] = Math.fround(tri.normal.z);
        normals[pOff + 2] = Math.fround(-tri.normal.y);

        indices[vIdx] = vIdx;

        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (pz < minZ) minZ = pz;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
        if (pz > maxZ) maxZ = pz;
      }
    }

    const posChunk = pushBinChunk(positions);
    const posBvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: posChunk.offset,
      byteLength: posChunk.length,
      target: 34962, // ARRAY_BUFFER
    });
    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posBvIdx,
      byteOffset: 0,
      componentType: 5126, // FLOAT
      count: vertexCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normChunk = pushBinChunk(normals);
    const normBvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: normChunk.offset,
      byteLength: normChunk.length,
      target: 34962, // ARRAY_BUFFER
    });
    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normBvIdx,
      byteOffset: 0,
      componentType: 5126, // FLOAT
      count: vertexCount,
      type: 'VEC3',
    });

    const idxChunk = pushBinChunk(indices);
    const idxBvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: idxChunk.offset,
      byteLength: idxChunk.length,
      target: 34963, // ELEMENT_ARRAY_BUFFER
    });
    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxBvIdx,
      byteOffset: 0,
      componentType: 5125, // UNSIGNED_INT
      count: vertexCount,
      type: 'SCALAR',
    });

    const matIdx = materials.length;
    materials.push({
      name: layer.name,
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: layer.baseColorFactor,
        roughnessFactor: layer.roughnessFactor,
        metallicFactor: layer.metallicFactor,
      },
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: layer.name,
      primitives: [
        {
          attributes: {
            POSITION: posAccIdx,
            NORMAL: normAccIdx,
          },
          indices: idxAccIdx,
          material: matIdx,
          mode: 4, // TRIANGLES
        },
      ],
    });

    nodes.push({
      name: layer.name,
      mesh: meshIdx,
    });
  }

  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'GravityMap (OpenSite)',
      copyright: attribution,
      extras: {
        origin: model.origin,
        attribution,
        projectTitle: options.projectTitle ?? model.id,
      },
    },
    scene: 0,
    scenes: [
      {
        name: 'OpenSite_Scene',
        nodes: nodes.map((_, idx) => idx),
      },
    ],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [
      {
        byteLength: Math.max(4, binByteOffset),
      },
    ],
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltfJson));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  const jsonChunkLength = jsonBytes.byteLength + jsonPad;

  const binChunkLength = Math.max(4, binByteOffset);
  const totalLength = 12 + 8 + jsonChunkLength + 8 + binChunkLength;

  const outBuffer = new ArrayBuffer(totalLength);
  const outBytes = new Uint8Array(outBuffer);
  const outView = new DataView(outBuffer);

  // 12-byte GLB header
  outView.setUint32(0, 0x46546c67, true); // "glTF"
  outView.setUint32(4, 2, true); // version 2
  outView.setUint32(8, totalLength, true);

  // JSON chunk header + payload (padded with spaces 0x20)
  outView.setUint32(12, jsonChunkLength, true);
  outView.setUint32(16, 0x4e4f534a, true); // "JSON"
  outBytes.set(jsonBytes, 20);
  for (let p = 0; p < jsonPad; p += 1) {
    outBytes[20 + jsonBytes.byteLength + p] = 0x20;
  }

  // BIN chunk header + payload (padded with 0x00)
  const binHeaderOffset = 20 + jsonChunkLength;
  outView.setUint32(binHeaderOffset, binChunkLength, true);
  outView.setUint32(binHeaderOffset + 4, 0x004e4942, true); // "BIN\0"

  let writeCursor = binHeaderOffset + 8;
  for (const chunk of binChunks) {
    outBytes.set(chunk, writeCursor);
    writeCursor += chunk.byteLength;
  }

  return outBytes;
}

/**
 * Exports a `SiteModel` as a binary glTF 2.0 `.glb` `Blob`.
 */
export async function exportSiteToGlbBlob(
  model: SiteModel,
  options?: Partial<Export3DOptions>,
): Promise<Blob> {
  const bytes = serializeSiteToGlbBytes(model, options);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'model/gltf-binary' });
}
