# AgriSense Finance Portal: MiwaScore demo

A browser-only demo of satellite-verified crop credit for sugarcane outgrowers (Mumias zone). No backend or database: the four AgriSense services are mocked in the browser and all data is sample data.

What it shows:
- Field verification in four steps: Verify, Track record, Size and monitor, Recover
- New field check: upload KML / KMZ / GeoJSON or draw a field, save it with the farmer's declaration, run the steps one at a time or in bulk
- Crop health from CVI and NDRE, with monthly maps, a timeline and trend graphs
- Risk maps for the loan portfolio over time
- Satellite Indices: upload a layer (it becomes its own table with all its columns), choose indices (NDRE, Chlorophyll Index and others), dates and harmonisation, and run them on Sentinel-2 through Google Earth Engine; raw values, harmonised series and harvest/season results are stored in Supabase (Postgres + PostGIS). Every polygon gets a unique PlotNo (given in the upload, or generated as PLT-000001, …)
- Farmer Register and Loan Register: import farmers from CSV and attach them to parcels by PlotNo (matched by ID number on re-import; one farmer can hold several parcels and a parcel several farmers), and record loans to farmers against their parcels, next to each parcel's latest satellite result. These pages and Satellite Indices need Supabase and a GEE service account, see `docs/satellite-indices.md`

Run locally:

```bash
npm ci
npm run dev
```

Sign in with the pre-filled demo account. Every push to `main` deploys the site to GitHub Pages (`.github/workflows/pages.yml`).
