// src/three/user-models-scene.ts
// The 3D view's copy of the models the user placed on the site (v0.20.0): their real meshes, with
// the colours and textures of the file, standing on the terrain and casting and receiving shadows.
import * as THREE from 'three';
import { modelMatrix } from '../model/placed-model';
import type { SiteModel } from '../model/types';
import { getRuntimeModel, placedModels } from '../state/placed-models';
import { wgs84ToLocalMeters } from '../geo/projection';
import { sampleTerrainElevationAtLocalXY } from './meshes';

export interface UserModelsSceneOptions {
  /** Terrain height that the scene's z = 0 stands for (the lowest point of the loaded ground). */
  baseReferenceZ: number;
  wireframe: boolean;
  /** Draw every model in plain clay instead of its own materials. */
  clay: boolean;
}

/** One group holding every placed model that is inside the loaded area, or null when there is none. */
export function buildUserModelsGroup(
  model: SiteModel,
  options: UserModelsSceneOptions,
): THREE.Group | null {
  const placed = model.userModels;
  if (!placed || placed.length === 0) return null;
  const metas = placedModels.peek();
  const group = new THREE.Group();
  group.name = 'user-models';
  const clayMaterial = options.clay
    ? new THREE.MeshStandardMaterial({ color: '#f1ede4', roughness: 0.85, side: THREE.DoubleSide })
    : null;

  for (const um of placed) {
    const meta = metas.find((m) => m.id === um.id);
    const imported = getRuntimeModel(um.id);
    if (!meta || !imported) continue;
    const anchor = wgs84ToLocalMeters(meta.lon, meta.lat, model.origin);
    let ground = Infinity;
    for (const [x, y] of um.groundSamples) {
      ground = Math.min(
        ground,
        sampleTerrainElevationAtLocalXY(x, y, model.terrain, model.origin) - options.baseReferenceZ,
      );
    }
    if (!Number.isFinite(ground)) ground = 0;

    const holder = new THREE.Group();
    holder.name = `user-model:${um.id}`;
    holder.matrixAutoUpdate = false;
    holder.matrix.fromArray(modelMatrix(imported.bounds, meta, anchor, ground));
    holder.matrixWorldNeedsUpdate = true;

    for (const part of imported.parts) {
      const source = part.material;
      const material = clayMaterial
        ? clayMaterial.clone()
        : Array.isArray(source)
          ? source.map((m) => m.clone())
          : source.clone();
      for (const m of Array.isArray(material) ? material : [material]) {
        (m as THREE.Material & { wireframe?: boolean }).wireframe = options.wireframe;
      }
      const mesh = new THREE.Mesh(part.geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { modelId: um.id };
      holder.add(mesh);
    }
    group.add(holder);
  }
  return group.children.length > 0 ? group : null;
}
