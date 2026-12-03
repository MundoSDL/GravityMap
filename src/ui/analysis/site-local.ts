// src/ui/analysis/site-local.ts
// The loaded site in local metres, shared by the Phase 10 tool panels (computed once per load).
import { computed } from '@preact/signals';
import { pointInPolygon, siteToLocal, type LocalBuilding } from '../../analysis/metrics';
import { siteModel } from '../../data/site-loader';

export const siteLocal = computed(() => (siteModel.value ? siteToLocal(siteModel.value) : null));

/** Buildings whose outline centre lies inside the drawn site. */
export const buildingsOnSite = computed<LocalBuilding[]>(() => {
  const s = siteLocal.value;
  if (!s) return [];
  return s.buildings.filter((b) =>
    b.polygons.some((poly) => {
      const ring = poly[0] ?? [];
      if (ring.length === 0) return false;
      const x = ring.reduce((a, p) => a + p[0], 0) / ring.length;
      const y = ring.reduce((a, p) => a + p[1], 0) / ring.length;
      return pointInPolygon(x, y, s.site);
    }),
  );
});
