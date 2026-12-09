// tests/unit/parcels-satellite.test.ts
import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import {
  buildLuxembourgParcelWfsUrl,
  buildRlpAlkisWfsUrl,
  detectParcelRegion,
  fetchRegionalParcelsForBbox,
  importUserParcelFileContent,
  parseRlpAlkisGmlToFeatures,
} from '../../src/data/adapters/parcels';
import { DATA_SOURCES, getSourceMetadata } from '../../src/data/sources';
import { wgs84ToJtm } from '../../src/geo/jordan';
import { setLocale, t } from '../../src/i18n';
import {
  SATELLITE_LAYER_ID,
  SATELLITE_PROVIDERS,
  SATELLITE_SOURCE_ID,
  satelliteProvider,
  setSatelliteProvider,
  getSatelliteBeforeLayerId,
  syncSatelliteMapLayer,
} from '../../src/map/satellite-layers';
import { ALLOWED_HOSTS, handleProxyRequest } from '../../proxy/src/index';

describe('Phase 7 — Multi-Provider Satellite Imagery & Cadastral Parcels', () => {
  it('defaults to High-Res Esri World Imagery (Maxar 0.3–0.5m, Zoom 19) and switches providers cleanly', () => {
    expect(satelliteProvider.value).toBe('esri-world');
    expect(SATELLITE_PROVIDERS['esri-world'].maxzoom).toBe(19);
    expect(SATELLITE_PROVIDERS['esri-world'].sourceId).toBe('esri-world');
    expect(SATELLITE_PROVIDERS['eox-s2'].maxzoom).toBe(16);
    expect(SATELLITE_PROVIDERS['rlp-dop20'].maxzoom).toBe(20);

    expect(getSourceMetadata('esri-world')?.commercialUseAllowed).toBe(false);
    expect(getSourceMetadata('rlp-dop20')?.commercialUseAllowed).toBe(true);
    expect(getSourceMetadata('dls-jordan-import')?.commercialUseAllowed).toBe(true);
    expect(DATA_SOURCES['esri-world']?.name).toContain('Esri World Imagery');

    const sources = new Map<string, { type: string; tiles: string[]; maxzoom: number; attribution: string }>();
    const layers = new Map<string, { id: string; visibility: string }>();

    const mockMap = {
      isStyleLoaded: () => true,
      getSource: vi.fn((id: string) => sources.get(id)),
      addSource: vi.fn(
        (
          id: string,
          spec: { type: string; tiles: string[]; maxzoom: number; attribution: string },
        ) => {
          sources.set(id, spec);
        },
      ),
      removeSource: vi.fn((id: string) => {
        sources.delete(id);
      }),
      getLayer: vi.fn((id: string) => layers.get(id)),
      addLayer: vi.fn((spec: { id: string; layout?: { visibility?: string } }) => {
        layers.set(spec.id, {
          id: spec.id,
          visibility: spec.layout?.visibility ?? 'visible',
        });
      }),
      removeLayer: vi.fn((id: string) => {
        layers.delete(id);
      }),
      setLayoutProperty: vi.fn((id: string, prop: string, val: string) => {
        const layer = layers.get(id);
        if (layer && prop === 'visibility') {
          layer.visibility = val;
        }
      }),
      moveLayer: vi.fn(),
    } as unknown as maplibregl.Map;

    // 1. Initial sync with default Esri World Imagery
    syncSatelliteMapLayer(mockMap, true, 'esri-world');
    expect(sources.get(SATELLITE_SOURCE_ID)?.maxzoom).toBe(19);
    expect(sources.get(SATELLITE_SOURCE_ID)?.tiles[0]).toContain('World_Imagery/MapServer/tile');
    expect(layers.get(SATELLITE_LAYER_ID)?.visibility).toBe('visible');

    // 2. Switch to EOX Sentinel-2 (Zoom 16)
    setSatelliteProvider('eox-s2');
    syncSatelliteMapLayer(mockMap, true, 'eox-s2');
    expect(sources.get(SATELLITE_SOURCE_ID)?.maxzoom).toBe(16);
    expect(sources.get(SATELLITE_SOURCE_ID)?.tiles[0]).toContain('s2cloudless-2020_3857');

    // 3. Switch to Germany RLP DOP20 20cm Aerial Orthophoto (Zoom 20)
    setSatelliteProvider('rlp-dop20');
    syncSatelliteMapLayer(mockMap, true, 'rlp-dop20');
    expect(sources.get(SATELLITE_SOURCE_ID)?.maxzoom).toBe(20);
    expect(sources.get(SATELLITE_SOURCE_ID)?.tiles[0]).toContain('rp_dop20.fcgi');

    // Restore default provider
    setSatelliteProvider('esri-world');
    expect(satelliteProvider.value).toBe('esri-world');
  });

  it('keeps satellite imagery below a basemap\'s 3D buildings (Liberty) and GravityMap overlays', () => {
    type StubLayer = { id: string; type: string };
    const makeMap = (styleLayers: StubLayer[]) => {
      const layers = [...styleLayers];
      const sources = new Map<string, unknown>();
      return {
        layers,
        map: {
          isStyleLoaded: () => true,
          getStyle: () => ({ layers }),
          getSource: (id: string) => sources.get(id),
          addSource: (id: string, spec: unknown) => sources.set(id, spec),
          getLayer: (id: string) => layers.find((l) => l.id === id),
          addLayer: (spec: StubLayer, beforeId?: string) => {
            const at = beforeId ? layers.findIndex((l) => l.id === beforeId) : -1;
            layers.splice(at < 0 ? layers.length : at, 0, { id: spec.id, type: spec.type });
          },
          moveLayer: (id: string, beforeId?: string) => {
            const [moved] = layers.splice(layers.findIndex((l) => l.id === id), 1);
            const at = beforeId ? layers.findIndex((l) => l.id === beforeId) : -1;
            if (moved) layers.splice(at < 0 ? layers.length : at, 0, moved);
          },
          setLayoutProperty: () => undefined,
        } as unknown as maplibregl.Map,
      };
    };
    const liberty: StubLayer[] = [
      { id: 'background', type: 'background' },
      { id: 'landcover', type: 'fill' },
      { id: 'road_primary', type: 'line' },
      { id: 'building', type: 'fill' },
      { id: 'building-3d', type: 'fill-extrusion' },
      { id: 'place_label', type: 'symbol' },
    ];

    // No site loaded: the imagery must go below Liberty's extruded buildings, not on top.
    const bare = makeMap(liberty);
    expect(getSatelliteBeforeLayerId(bare.map)).toBe('building-3d');
    syncSatelliteMapLayer(bare.map, true, 'esri-world');
    const order = bare.layers.map((l) => l.id);
    expect(order.indexOf(SATELLITE_LAYER_ID)).toBeLessThan(order.indexOf('building-3d'));

    // Site overlays drawn after the labels: the 3D basemap buildings still come first.
    const withSite = makeMap([
      ...liberty,
      { id: 'gravitymap-layer-building-3d', type: 'fill-extrusion' },
    ]);
    syncSatelliteMapLayer(withSite.map, true, 'esri-world');
    const siteOrder = withSite.layers.map((l) => l.id);
    expect(siteOrder.indexOf(SATELLITE_LAYER_ID)).toBeLessThan(siteOrder.indexOf('building-3d'));

    // An existing satellite layer above the 3D buildings is moved back below them.
    const stale = makeMap([...liberty, { id: SATELLITE_LAYER_ID, type: 'raster' }]);
    syncSatelliteMapLayer(stale.map, true, 'esri-world');
    const staleOrder = stale.layers.map((l) => l.id);
    expect(staleOrder.indexOf(SATELLITE_LAYER_ID)).toBeLessThan(staleOrder.indexOf('building-3d'));

    // 2D basemap (no extrusions): the overlay order is unchanged (below the first overlay).
    const positron = makeMap([
      { id: 'background', type: 'background' },
      { id: 'place_label', type: 'symbol' },
      { id: 'gravitymap-layer-road-casing', type: 'line' },
    ]);
    expect(getSatelliteBeforeLayerId(positron.map)).toBe('gravitymap-layer-road-casing');
  });

  it('detects parcel regions for Amman (jordan-dls), Trier (rlp-alkis), Luxembourg City (lux-cadastre), and generic locations', () => {
    // Amman, Jordan (31.9539° N, 35.9106° E)
    expect(detectParcelRegion(31.9539, 35.9106)).toBe('jordan-dls');
    // Trier Hauptmarkt, Germany (49.7567° N, 6.6414° E)
    expect(detectParcelRegion(49.7567, 6.6414)).toBe('rlp-alkis');
    // Luxembourg City, Luxembourg (49.6116° N, 6.1319° E)
    expect(detectParcelRegion(49.6116, 6.1319)).toBe('lux-cadastre');
    // Tokyo, Japan
    expect(detectParcelRegion(35.6762, 139.6503)).toBe('generic');

    const rlpUrl = buildRlpAlkisWfsUrl([6.638, 49.754, 6.644, 49.759], 'https://proxy.example.workers.dev');
    expect(rlpUrl).toContain('https://proxy.example.workers.dev?url=');
    expect(decodeURIComponent(rlpUrl)).toContain('geo5.service24.rlp.de/wfs/alkis_rp.fcgi');
    expect(decodeURIComponent(rlpUrl)).toContain('TYPENAMES=ave:Flurstueck');

    const luxUrl = buildLuxembourgParcelWfsUrl([6.128, 49.609, 6.135, 49.614]);
    expect(luxUrl).toContain('wfs.geoportail.lu/cadastre_wfs');
    expect(luxUrl).toContain('TYPENAMES=cp:CadastralParcel');
  });

  it('returns parcel status as a translation key with an English message', async () => {
    const amman = await fetchRegionalParcelsForBbox([35.9, 31.9, 35.95, 31.96], 31.95, 35.92);
    expect(amman.status.key).toBe('parcelStatusJordan');
    expect(amman.statusMessage).toContain('Jordan DLS cadastral parcels');

    const paris = await fetchRegionalParcelsForBbox([2.34, 48.85, 2.36, 48.86], 48.856, 2.352);
    expect(paris.status.key).toBe('parcelStatusUnsupportedRegion');

    try {
      await setLocale('de');
      expect(t(paris.status.key, paris.status.params)).toContain('Rheinland-Pfalz');
      // statusMessage stays English whatever the UI language is.
      const again = await fetchRegionalParcelsForBbox([2.34, 48.85, 2.36, 48.86], 48.856, 2.352);
      expect(again.statusMessage).toContain('Rhineland-Palatinate');
    } finally {
      await setLocale('en');
    }
  });

  it('parses RLP ALKIS GML <ave:Flurstueck> responses into normalized ParcelProps features with area_m2 > 0', () => {
    const sampleGml = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0"
                       xmlns:gml="http://www.opengis.net/gml/3.2"
                       xmlns:ave="http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0">
  <wfs:member>
    <ave:Flurstueck gml:id="DERP1234000001">
      <ave:flstkennz>072615001001240002__</ave:flstkennz>
      <ave:flurstuecksnummer>124/2</ave:flurstuecksnummer>
      <ave:geometrie>
        <gml:Polygon gml:id="P1" srsName="urn:ogc:def:crs:EPSG::4326">
          <gml:exterior>
            <gml:LinearRing>
              <gml:posList>
                49.75650 6.64100
                49.75650 6.64140
                49.75680 6.64140
                49.75680 6.64100
                49.75650 6.64100
              </gml:posList>
            </gml:LinearRing>
          </gml:exterior>
        </gml:Polygon>
      </ave:geometrie>
    </ave:Flurstueck>
  </wfs:member>
</wfs:FeatureCollection>`;

    const features = parseRlpAlkisGmlToFeatures(sampleGml);
    expect(features).toHaveLength(1);

    const parcel = features[0]!;
    expect(parcel.properties.layer).toBe('parcel');
    expect(parcel.properties.source.sourceId).toBe('rlp-alkis');
    expect(parcel.properties.label).toBe('072615001001240002__');
    expect(parcel.properties.area_m2).toBeGreaterThan(800);
    expect(parcel.properties.area_m2).toBeLessThan(1200);

    // Verify axis-order swap from WFS 2.0 (lat, lon) to GeoJSON [lon, lat]
    const firstCoord = parcel.geometry.coordinates[0]![0]!;
    expect(firstCoord[0]).toBeCloseTo(6.641, 4);
    expect(firstCoord[1]).toBeCloseTo(49.7565, 4);
  });

  it('imports both WGS84 GeoJSON parcels and Jordanian DLS parcels in JTM (EPSG:28193) metric coordinates (GeoJSON & DXF)', () => {
    // 1. Standard WGS84 GeoJSON parcel
    const wgs84GeoJson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { parcel_id: 'AMM-WGS84-101' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [35.9104, 31.9537],
                [35.9108, 31.9537],
                [35.9108, 31.9541],
                [35.9104, 31.9541],
                [35.9104, 31.9537],
              ],
            ],
          },
        },
      ],
    });

    const wgs84Parcels = importUserParcelFileContent(wgs84GeoJson, 'amman-wgs84.geojson');
    expect(wgs84Parcels).toHaveLength(1);
    expect(wgs84Parcels[0]!.properties.label).toBe('AMM-WGS84-101');
    expect(wgs84Parcels[0]!.properties.source.sourceId).toBe('dls-jordan-import');
    expect(wgs84Parcels[0]!.properties.area_m2).toBeGreaterThan(1500);

    // 2. Jordanian DLS parcel in JTM (EPSG:28193) metric coordinates around Amman (35.9106° E, 31.9539° N)
    const centerJtm = wgs84ToJtm(35.9106, 31.9539);
    const e0 = centerJtm.easting;
    const n0 = centerJtm.northing;

    // 30m × 25m metric parcel in JTM (750 m²)
    const jtmGeoJson = JSON.stringify({
      type: 'Feature',
      properties: { number: 'DLS-ABDALI-402' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [e0, n0],
            [e0 + 30, n0],
            [e0 + 30, n0 + 25],
            [e0, n0 + 25],
            [e0, n0],
          ],
        ],
      },
    });

    const jtmParcels = importUserParcelFileContent(jtmGeoJson, 'abdali-jtm.geojson');
    expect(jtmParcels).toHaveLength(1);

    const reprojectedParcel = jtmParcels[0]!;
    expect(reprojectedParcel.properties.label).toBe('DLS-ABDALI-402');
    expect(reprojectedParcel.properties.number).toBe('DLS-ABDALI-402');
    expect(reprojectedParcel.properties.area_m2).toBeGreaterThan(735);
    expect(reprojectedParcel.properties.area_m2).toBeLessThan(765);

    const firstVertex = (reprojectedParcel.geometry as GeoJSON.Polygon).coordinates[0]![0]!;
    expect(firstVertex[0]).toBeCloseTo(35.9106, 3);
    expect(firstVertex[1]).toBeCloseTo(31.9539, 3);

    // 3. DXF LWPOLYLINE in JTM (EPSG:28193) metric coordinates
    const sampleDxf = [
      '0', 'SECTION',
      '2', 'ENTITIES',
      '0', 'LWPOLYLINE',
      '5', 'JTM-DXF-88',
      '8', 'PARCELS',
      '10', String(e0),
      '20', String(n0),
      '10', String(e0 + 20),
      '20', String(n0),
      '10', String(e0 + 20),
      '20', String(n0 + 20),
      '10', String(e0),
      '20', String(n0 + 20),
      '0', 'ENDSEC',
      '0', 'EOF',
    ].join('\n');

    const dxfParcels = importUserParcelFileContent(sampleDxf, 'amman-cadastre.dxf');
    expect(dxfParcels).toHaveLength(1);
    const dxfFirstVertex = (dxfParcels[0]!.geometry as GeoJSON.Polygon).coordinates[0]![0]!;
    expect(dxfFirstVertex[0]).toBeCloseTo(35.9106, 3);
    expect(dxfFirstVertex[1]).toBeCloseTo(31.9539, 3);
    expect(dxfParcels[0]!.properties.area_m2).toBeGreaterThan(390);
    expect(dxfParcels[0]!.properties.area_m2).toBeLessThan(410);
  });

  it('enforces strict host allow-list and HTTPS-only GET in the Cloudflare Worker CORS proxy', async () => {
    expect(ALLOWED_HOSTS.has('geo5.service24.rlp.de')).toBe(true);
    expect(ALLOWED_HOSTS.has('geo4.service24.rlp.de')).toBe(true);
    expect(ALLOWED_HOSTS.has('wfs.geoportail.lu')).toBe(true);

    const env = { ALLOWED_ORIGIN: 'https://mundosdl.github.io' };
    const init = (method = 'GET'): RequestInit => ({
      method,
      headers: { Origin: 'https://mundosdl.github.io' },
    });

    const postRes = await handleProxyRequest(
      new Request('https://proxy.workers.dev/?url=https://geo5.service24.rlp.de/wfs', init('POST')),
      env,
    );
    expect(postRes.status).toBe(405);

    const forbiddenHostRes = await handleProxyRequest(
      new Request('https://proxy.workers.dev/?url=https://evil.example.com/data', init()),
      env,
    );
    expect(forbiddenHostRes.status).toBe(403);

    const httpOnlyRes = await handleProxyRequest(
      new Request('https://proxy.workers.dev/?url=http://geo5.service24.rlp.de/wfs', init()),
      env,
    );
    expect(httpOnlyRes.status).toBe(403);
  });
});
