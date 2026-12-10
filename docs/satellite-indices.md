# Satellite Indices

The **Satellite Indices** page (menu: Field Data → Satellite Indices) lets you:
1. upload a layer of field boundaries;
2. queue a run that chooses indices, dates, and how values are harmonised (monthly mean by default);
3. look at the results per field (trend chart, harvests, seasons, expected harvest) and download them.

Every uploaded polygon is a **parcel** with a unique **PlotNo**. The **Farmer Register** attaches farmers to parcels by PlotNo, and the **Loan Register** records loans to farmers against their parcels, so a loan can be read alongside the satellite result of each parcel it is secured on.

All data sits in the Supabase database (Postgres + PostGIS). The app is a static site. The satellite work is done by a Python worker (`pipeline/`) on GitHub Actions.

## Database design

Everything is in the `public` schema. The migration is `supabase/migrations/20261210120000_satellite_indices.sql`.

```
upload ──► layers (register) ──► lyr_<name>  (one table per upload: the file's columns + geom)
                                      │
run ─────► index_runs ────────────────┤
                                      ▼
            worker ──► indices              raw: one row per field per clear scene, one column per index
                          │
                          ▼
                       indices_harmonized   for graphs: one row per field per month / week, one column per index
                          │
                          ▼
                       harvest_events ─► crop_seasons ─► field_status

lyr_<name> row ──► parcels (plot_no) ◄── farmer_parcels ──► farmers ◄── loans ──► loan_parcels ──► parcels
```

A farmer can hold several parcels, and a parcel can have several farmers (joint owners, family). A loan belongs to one farmer and is secured on one or more of that farmer's parcels.

| Table | One row per | Main columns |
|---|---|---|
| `layers` | uploaded layer | name, table_name, source_file, feature_count, bbox, columns (source name, table column, type), plot_no_column, field_id_column, plant_date_column, crop_cycle_column |
| `lyr_<name>` | feature in that upload | gid, plot_no (unique), *every kept column from the file with its own type*, geom (MultiPolygon, EPSG:4326, spatial index), area_ha |
| `index_runs` | run | layer_id, feature_gids (only these rows; empty = all), indices, start_date, end_date, period (month/week/scene), stat (mean/median/max), cloud settings, detect_seasons, status, progress |
| `indices` | field × clear scene | run_id, layer_id, gid, scene_date, satellite, clear_pixels, field_pixels, clear_fraction, ndre, cire, cigreen, cvi, ndvi, evi, ndmi |
| `indices_harmonized` | field × period | run_id, layer_id, gid, period, stat, period_start, n_scenes, clear_fraction, ndre, cire, … |
| `harvest_events` | harvest found | gid, plot_no, field_code, harvest_date, window_start, window_end, ndre_before, ndre_after |
| `crop_seasons` | season | gid, plot_no, field_code, season_no, crop_cycle, start_date, end_date, status, length_months, peak_ndre, weeks_full_canopy |
| `field_status` | field × run | gid, plot_no, field_code, recorded_plant_date, recorded_cycle, periods_with_data, latest, date_check, cycle_now, stage, expected_harvest_from / typical / to, cane_confidence |

| `parcels` | polygon in any layer | plot_no (primary key), layer_id, gid, field_code, area_ha |
| `farmers` | farmer | farmer_no (FRM-000001), full_name, id_number (unique), phone, attributes (other columns from the import, as JSON) |
| `farmer_parcels` | farmer × parcel | farmer_id, plot_no, role (owner, co-owner, …), share_pct |
| `loans` | loan | loan_no (LN-000001), farmer_id, amount_kes, purpose, status, applied_on, disbursed_on, due_date, notes |
| `loan_parcels` | loan × parcel | loan_id, plot_no (must be one of the farmer's parcels) |

`gid` links every result row back to its row in the layer table: `lyr_<name>.gid`. `plot_no` links it to the parcel, and through it to farmers and loans.

**PlotNo.** If the upload has a PlotNo column, its values are used (trimmed, upper case). Blank values, and every row when there is no PlotNo column, get the next code from `PLT-000001`, `PLT-000002`, …. PlotNo is unique across all layers; an upload with a PlotNo that already exists is refused.

Views for the app (they follow the same access rules as the tables): `parcel_latest_status` (each parcel's result from its latest finished run), `parcel_overview` (parcel, layer, farmers, latest result), `farmer_overview` (farmer with parcel count, area, PlotNos, loans and outstanding amount) and `loan_overview` (loan with farmer details, PlotNos and area).

### Functions

The browser can't create tables, so these do it. They check column names and types on the server, and only signed-in users can call them.

| Function | What it does |
|---|---|
| `create_layer(name, source_file, geometry_type, columns, field_id_column, plant_date_column, crop_cycle_column, plot_no_column)` | Creates `lyr_<name>` with the given columns, a spatial index and access rules, and registers it in `layers`. If the name is taken, it adds `_2`, `_3`, … |
| `insert_layer_features(layer_id, features)` | Loads GeoJSON features into the table, for the first upload and when adding features later. Geometries are made valid and stored as MultiPolygon, `area_ha` is computed, a PlotNo is generated where none is given, each row is added to `parcels`, and the new rows' `gid`s are returned. |
| `layer_fields(layer_id)` | gid, field code, plant date, crop cycle and geometry: what the worker needs. |
| `layer_rows(layer_id, limit, offset)` | A page of the table's rows without geometry, for the app's View data. |
| `drop_layer(layer_id)` | Drops the table and removes its runs, results and parcels. Refused while any of its parcels is on a loan. |
| `import_farmers(rows)` | Adds or updates farmers and attaches them to parcels by PlotNo; returns a report (see below). |
| `add_index_column(name)` | Adds a new index column to `indices` and `indices_harmonized` (service role only). |

### Querying in SQL (pgAdmin / Supabase SQL editor)

```sql
-- monthly NDRE and CIre for one layer and run, with the layer's own columns
select l.field_code, l.cycle, h.period_start, h.ndre, h.cire, h.n_scenes
from indices_harmonized h
join lyr_pilot_fields_dec_2026 l on l.gid = h.gid
where h.run_id = '<run id>'
order by l.field_code, h.period_start;

-- fields whose records missed a harvest
select field_code, recorded_cycle, cycle_now, harvests_after_record
from field_status where run_id = '<run id>' and harvests_after_record > 0;
```

## Indices

| Column | Index | Formula (Sentinel-2 bands) |
|---|---|---|
| `ndre` | NDRE | (B8 − B5) / (B8 + B5) |
| `cire` | Chlorophyll Index, red edge | B7 / B5 − 1 |
| `cigreen` | Chlorophyll Index, green | B8 / B3 − 1 |
| `cvi` | Chlorophyll Vegetation Index | B8 × B4 / B3² |
| `ndvi` | NDVI | (B8 − B4) / (B8 + B4) |
| `evi` | EVI | 2.5 (B8 − B4) / (B8 + 6 B4 − 7.5 B2 + 1) |
| `ndmi` | NDMI | (B8 − B11) / (B8 + B11) |

**To add an index**, e.g. SAVI:
1. Run `select public.add_index_column('savi');` once in the Supabase SQL editor.
2. Add it to `pipeline/indices.py` (formula and bands).
3. Add it to `src/utils/satelliteIndices.js` (label and chart axis).

## How a run is computed

1. **Raw values (`indices`).** For every Sentinel-2 surface-reflectance scene over the layer (`COPERNICUS/S2_SR_HARMONIZED`), cloud is masked with Cloud Score+. Each field gets the mean of each index over its clear pixels, plus the share of the field that was clear.
   - A scene is kept when at least the run's minimum share is clear (70% by default).
   - If two satellite tiles cover a field on the same day, the fuller one is kept.
2. **Harmonised values (`indices_harmonized`).** Raw values are combined per calendar month (or week, Monday start) using the run's statistic: mean, median or maximum. "Each scene" keeps one row per scene.
3. **Harvests and seasons** (optional). These use NDRE week by week; NDRE is added to the run if it wasn't chosen. Weekly is used even for monthly runs, because a cut-and-regrow dip lasts only 3–6 weeks.
   - **Harvest:** a sharp drop to low NDRE after at least 14 weeks of unbroken full canopy. Only cane holds a full canopy that long.
   - **Date check:** compares the recorded plant/ratoon date with the satellite. A plant crop should show bare soil at the date followed by a long canopy. A ratoon should show a harvest just before the date.
   - **Seasons:** run from the recorded date to each later harvest. **Cycle now** is the recorded cycle plus any later harvests.
   - **Stage and expected harvest:** based on the current season's age. Plant crops take 18–24 months and ratoons 14–20 months.
   - **Cane confidence:** high, medium or low, from how long the field holds a full canopy.

   The NDRE thresholds in `pipeline/seasons.py` are starting values. Check them on fields with known dates.

## Setup (once)

### 1. Supabase
1. Create a project. Its database has PostGIS available.
2. In the **SQL editor**, run `supabase/migrations/20261210120000_satellite_indices.sql`. It turns on PostGIS in the `extensions` schema.
3. Go to **Authentication → Sign In / Providers**, turn off **Allow new users to sign up**, and add your team under **Authentication → Users**.
4. From **Project Settings → API**, note:
   - the project URL;
   - the `anon` key, for the app;
   - the `service_role` key, for the worker only. Never put it in the app or in the repository.

### 2. Google Earth Engine service account
1. Use a Google Cloud project registered for Earth Engine, with the **Earth Engine API** enabled.
2. Create a service account with the roles **Earth Engine Resource Viewer** and **Service Usage Consumer**.
3. Add a JSON key to it and download the file.

### 3. GitHub (Settings → Secrets and variables → Actions)
- **Secrets:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEE_SERVICE_ACCOUNT_JSON` (the whole JSON key), `GEE_PROJECT`.
- **Variables:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, used when the app is built for GitHub Pages.

For local development, put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`.

## Using it

1. **Upload layer.**
   - Accepted files:

     | Format | File | Notes |
     |---|---|---|
     | GeoPackage | `.gpkg` | Any coordinate system; reprojected to EPSG:4326. If there are several layers, you pick one (polygon layers come first) |
     | Shapefile | `.zip` containing `.shp`, `.shx`, `.dbf`, `.prj` | Reprojected using the `.prj` |
     | GeoJSON | `.geojson` / `.json` | EPSG:4326 |
     | KML / KMZ | `.kml` / `.kmz` | EPSG:4326 |
     | CSV | `.csv` with a `wkt`, `geom`, `geometry`, `the_geom`, `shape` or `boundary` column | WKT text or PostGIS hex (pgAdmin export); `wkt` is used first; EPSG:4326 |

     Only polygons and multipolygons are loaded. A pgAdmin export without an extension needs renaming to `.csv`.
   - Every column becomes a table column. You can rename columns, change their types, or untick ones you don't want stored, such as farmer names or phone numbers.
   - Choose the PlotNo, field ID, plant/ratoon date and crop cycle columns. Without a PlotNo column, or where a value is blank, a code is generated (`PLT-000001`, …). The table is created as `lyr_<layer name>`.
2. **Add features later (optional).** On a layer, choose **Options → Add features** to append rows to its table, e.g. a field you are verifying:
   - **Upload file:** any accepted format. The file's columns are matched to the table's columns by name, and you can change the match. Columns the table doesn't have are not stored.
   - **Draw on map:** the layer's fields are shown for reference. Draw one or more polygons and fill in their PlotNo (or leave it blank to generate one) and values in the form below the map. Corners can be dragged to adjust a shape.

   New rows get the next `gid`s. Earlier runs don't include them. After adding, **Run indices for these** queues a run on just the new rows (`index_runs.feature_gids`). A whole-layer run uses every row in the table when the worker starts it.
3. **New run.** Choose the layer, indices, dates, period and value per period, cloud screening, and whether to find harvests and seasons.
4. **Wait for the worker.** It picks queued runs up within about 15 minutes. To start sooner, run **Satellite index runs** from the Actions tab.
5. **Read the results.**
   - **Summary:** overall counts and progress.
   - **Fields:** reads `field_status`.
   - **Trend:** reads `indices_harmonized`, `harvest_events` and `crop_seasons`.
   - **Downloads:** Harmonised CSV, Scenes CSV (raw `indices`) and Field status CSV.

## Farmers and loans

**Farmer Register** (menu: Field Data → Farmer Register)
- **Import farmers** reads a CSV with one row per farmer per parcel: a farmer with three parcels has three rows. Map the columns for PlotNo, Name, Contact, ID number, and optionally the role on the parcel and the share (%). Other columns can be kept as extra details on the farmer.
- Farmers are matched by **ID number**: a farmer whose ID number is already in the register is updated, not added again. Rows without an ID number are grouped by name and contact within the same file, but a later import can't match them.
- The report after an import lists the rows whose PlotNo isn't in any layer (the farmer is saved, the parcel isn't attached) and the rows skipped because they have no name.
- The **Parcels** tab lists every parcel with its farmers and latest satellite result; tick **Only parcels without a farmer** to find gaps.
- A farmer's record shows their details, their parcels (with stage, date check and cane confidence from the latest run) and their loans.

**Loan Register** (menu: Field Data → Loan Register)
- **New loan**: choose the farmer, amount, dates and purpose, then tick the parcels the loan is for. Only that farmer's parcels are offered, and the database refuses any other.
- Status moves Draft → Submitted → Under review → Approved → Disbursed → Repaid → Closed, with Rejected and Defaulted on the way. Disbursing records the disbursement and due dates.
- A loan's record shows each parcel's latest satellite result and counts the parcels with no run yet, not cane-like or low confidence, and recorded dates that don't match.

## Running the worker yourself

```bash
pip install -r pipeline/requirements.txt
export SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... GEE_PROJECT=...
export GEE_SERVICE_ACCOUNT_JSON="$(cat key.json)"
python -m pipeline.worker
```

Tests: `python -m pytest pipeline/tests`. They use synthetic fields with known harvests and need no Earth Engine or Supabase access.

## Limits and notes

- GitHub runs scheduled workflows only from the default branch, so the 15-minute schedule starts once this is merged into `main`.
- For 1,000 fields over about four years, expect roughly 30–90 minutes per run. Each workflow run may take up to 5 hours.
- Sentinel-2 surface reflectance with cloud scores is reliable over Kenya from about 2019.
- Months with no clear scene are missing from `indices_harmonized`. `field_status.periods_with_data` shows how complete each field is.
