# Data sources

GravityMap runs on free and open data. Each source is credited in the app and in every export it appears in. Licences and the rules for commercial use are in [LICENSES.md](./LICENSES.md); the technical details of each endpoint are in [ENDPOINTS.md](./ENDPOINTS.md).

| Data | Source | Licence |
|---|---|---|
| Basemap | [OpenFreeMap](https://openfreemap.org), OpenMapTiles, [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL 1.0 |
| Buildings, roads, land use, water | [Overture Maps Foundation](https://overturemaps.org) | ODbL 1.0 |
| Elevation | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Terrarium) | Open data (SRTM, EU-DEM, USGS 3DEP and others) |
| Wind, and the weather for thermal comfort | [Open-Meteo](https://open-meteo.com), ERA5 reanalysis (Copernicus) | CC BY 4.0 |
| Thermal comfort index | UTCI, Bröde et al. 2012 ([utci.org](https://utci.org)); polynomial as published, checked against the MIT-licensed pythermalcomfort | Published method |
| Place search | [Photon](https://photon.komoot.io) and [Nominatim](https://nominatim.openstreetmap.org) | ODbL 1.0 |
| Satellite | [Sentinel-2 Cloudless](https://s2maps.eu) by EOX | CC BY 4.0 (2016); later years CC BY-NC-SA 4.0 |
| Satellite | [Esri World Imagery](https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer) | Esri terms; non-commercial viewing |
| Parcels, orthophotos (Germany) | [Rhineland-Palatinate LVermGeo](https://lvermgeo.rlp.de) ALKIS and DOP20 | dl-de/by-2-0 |
| Parcels (Luxembourg) | [Luxembourg cadastre](https://data.public.lu) (PCN) | CC0 1.0 |

Some imagery is free for non-commercial use only. Read [`docs/LICENSES.md`](./LICENSES.md) before any commercial use.
