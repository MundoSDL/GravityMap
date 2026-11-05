#!/usr/bin/env node
// scripts/verify-endpoints.mjs
// Verifies all external endpoints from Section 4 of OPENSITE_BUILD_PLAN.md (Rule 3)

const ORIGIN = 'http://localhost:5173';
const USER_AGENT = 'GravityMap/0.1.0 (https://github.com/gravitymap; open-source architectural site analysis)';

async function checkEndpoint(name, url, options = {}) {
  const start = Date.now();
  try {
    const headers = {
      Origin: ORIGIN,
      'User-Agent': USER_AGENT,
      ...(options.headers || {}),
    };
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
    });
    const elapsedMs = Date.now() - start;
    const cors = res.headers.get('access-control-allow-origin');
    const acceptRanges = res.headers.get('accept-ranges');
    const contentRanges = res.headers.get('content-range');
    const contentType = res.headers.get('content-type');
    let sample = '';
    if (options.readSample && res.ok) {
      const text = await res.text();
      sample = text.slice(0, 280).replace(/\s+/g, ' ');
    }
    return {
      name,
      url,
      status: res.status,
      ok: res.ok,
      elapsedMs,
      cors,
      acceptRanges,
      contentRanges,
      contentType,
      sample,
    };
  } catch (err) {
    return {
      name,
      url,
      status: 0,
      ok: false,
      elapsedMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function discoverOvertureReleases() {
  // List prefixes under tiles/ in s3://overturemaps-extras-us-west-2
  const listUrl =
    'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=tiles/&delimiter=/';
  try {
    const res = await fetch(listUrl, {
      headers: { Origin: ORIGIN },
    });
    const xml = await res.text();
    const matches = [...xml.matchAll(/<Prefix>tiles\/([^/<]+)\/<\/Prefix>/g)].map((m) => m[1]);
    matches.sort();
    return {
      status: res.status,
      cors: res.headers.get('access-control-allow-origin'),
      releases: matches,
      latest: matches[matches.length - 1] || null,
      previous: matches.length > 1 ? matches[matches.length - 2] : null,
    };
  } catch (err) {
    return { status: 0, error: String(err), releases: [], latest: null, previous: null };
  }
}

async function main() {
  console.log('Discovering Overture releases...');
  const overture = await discoverOvertureReleases();
  console.log('Overture release discovery:', JSON.stringify(overture, null, 2));

  const release = overture.latest || '2026-10-21.0';

  const checks = [
    {
      name: 'OpenFreeMap Style — Positron',
      url: 'https://tiles.openfreemap.org/styles/positron',
      readSample: true,
    },
    {
      name: 'OpenFreeMap Style — Bright',
      url: 'https://tiles.openfreemap.org/styles/bright',
      method: 'HEAD',
    },
    {
      name: 'OpenFreeMap Style — Dark',
      url: 'https://tiles.openfreemap.org/styles/dark',
      method: 'HEAD',
    },
    {
      name: 'OpenFreeMap Style — Liberty',
      url: 'https://tiles.openfreemap.org/styles/liberty',
      method: 'HEAD',
    },
    {
      name: 'OpenFreeMap Planet TileJSON',
      url: 'https://tiles.openfreemap.org/planet',
      readSample: true,
    },
    {
      name: `Overture PMTiles — buildings (${release}) Range Request`,
      url: `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/buildings.pmtiles`,
      headers: { Range: 'bytes=0-127' },
    },
    {
      name: `Overture PMTiles — transportation (${release}) Range Request`,
      url: `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/transportation.pmtiles`,
      headers: { Range: 'bytes=0-127' },
    },
    {
      name: `Overture PMTiles — base (${release}) Range Request`,
      url: `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/base.pmtiles`,
      headers: { Range: 'bytes=0-127' },
    },
    {
      name: `Overture PMTiles — places (${release}) Range Request`,
      url: `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/places.pmtiles`,
      headers: { Range: 'bytes=0-127' },
    },
    {
      name: 'AWS Terrain Tiles (Terrarium) — Trier sample tile (z14/8503/5595)',
      url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/8503/5595.png',
      method: 'HEAD',
    },
    {
      name: 'Open-Meteo Archive API — Trier wind sample',
      url: 'https://archive-api.open-meteo.com/v1/archive?latitude=49.756&longitude=6.641&start_date=2025-01-01&end_date=2025-01-02&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timezone=auto',
      readSample: true,
    },
    {
      name: 'Photon Geocoder — Trier Hauptmarkt',
      url: 'https://photon.komoot.io/api/?q=Trier%20Hauptmarkt&limit=2',
      readSample: true,
    },
    {
      name: 'Nominatim Geocoder — Trier Hauptmarkt',
      url: 'https://nominatim.openstreetmap.org/search?format=jsonv2&q=Trier%20Hauptmarkt&limit=1',
      readSample: true,
    },
    {
      name: 'Rhineland-Palatinate ALKIS WFS GetCapabilities',
      url: 'https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi?SERVICE=WFS&REQUEST=GetCapabilities',
      readSample: true,
    },
    {
      name: 'EOX Sentinel-2 Cloudless WMTS GetCapabilities',
      url: 'https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml',
      readSample: true,
    },
  ];

  const results = [];
  for (const c of checks) {
    console.log(`Checking: ${c.name}...`);
    const r = await checkEndpoint(c.name, c.url, c);
    results.push(r);
  }

  console.log('\n--- RESULTS ---');
  console.log(JSON.stringify({ overture, results }, null, 2));
}

main();
