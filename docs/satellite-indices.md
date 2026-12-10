# Satellite Indices

The **Satellite Indices** page (menu: Field Data → Satellite Indices) lets you:
1. upload field boundaries as a field set;
2. queue a run that chooses indices, a period and an aggregation (monthly mean by default);
3. see the results per field (trend chart, detected harvests, seasons, expected harvest window) and download them as CSV.

The app itself stays a static site. The satellite work is done by a Python worker (`pipeline/`) running on GitHub Actions, and everything is stored in Supabase.

```
 App (GitHub Pages)            Supabase                        GitHub Actions (every 15 min)
 ───────────────────           ─────────────────────           ─────────────────────────────
 Upload fields  ─────────────► field_sets, sat_fields
 New run        ─────────────► sat_runs (QUEUED)  ◄──────────  worker claims run → RUNNING
                                                               Google Earth Engine:
                                                                 Sentinel-2 + Cloud Score+
                                                                 index per field per scene
                                                               aggregate, find harvests
 Results pages  ◄───────────── sat_values, sat_harvests, ◄──── save results → DONE
                               sat_field_summary
```

## Indices

| Index | Formula (Sentinel-2 bands) |
|---|---|
| NDRE | (B8 − B5) / (B8 + B5) |
| CIre | B7 / B5 − 1 (Chlorophyll Index, red edge) |
| CIgreen | B8 / B3 − 1 (Chlorophyll Index, green) |
| CVI | B8 × B4 / B3² (Chlorophyll Vegetation Index) |
| NDVI | (B8 − B4) / (B8 + B4) |
| EVI | 2.5 (B8 − B4) / (B8 + 6 B4 − 7.5 B2 + 1) |
| NDMI | (B8 − B11) / (B8 + B11) |

To add an index, add it to `pipeline/indices.py` and `src/utils/satelliteIndices.js`. No database change is needed, because values are stored as JSON per period.

## How a run is computed

1. **Scenes.** Every Sentinel-2 surface-reflectance scene over the fields in the period (`COPERNICUS/S2_SR_HARMONIZED`) is used. Cloud and shadow are masked with Cloud Score+ (`cs_cdf` at or above the run's cloud screening value).
2. **Per field, per scene.** The worker records the mean of each index over the clear pixels, and the share of the field that was clear. A scene counts only when at least the run's minimum share is clear (70% by default). If two satellite tiles cover a field on the same day, the fuller one is kept.
3. **Aggregation.** Values are grouped by calendar month (mean, median or maximum), by week (Monday start), or kept per scene.
4. **Harvests and seasons** (optional). This step uses NDRE week by week, and NDRE is added to the run automatically if it wasn't chosen. Weekly is used even for monthly runs because a cut-and-regrow dip only lasts 3–6 weeks.
   - **Harvest:** a sharp drop to low NDRE after at least 14 weeks of unbroken full canopy. Only cane holds a full canopy that long; maize or beans hold it for weeks. Each harvest has an estimated date and a date window, which is wider when cloud hid the exact week.
   - **Date check:** compares the recorded plant/ratoon date with the satellite. A plant crop should show bare soil at the date followed by a long canopy. A ratoon should show a harvest just before the date.
   - **Cycle now:** the recorded cycle plus any harvests found after the record. For example, RATOON 1 plus one harvest gives RATOON 2.
   - **Stage and expected harvest:** based on the current season's age. Plant crops take 18–24 months and ratoons 14–20 months.
   - **Cane confidence:** high, medium or low, from how long the field holds a full canopy.

   The NDRE thresholds in `pipeline/seasons.py` (`HIGH`, `LOW`, `BARE`) are starting values. Check them on fields with known dates before relying on the results.

## Setup (once)

### 1. Supabase
1. Create a project at supabase.com.
2. Open the **SQL editor**, paste `supabase/migrations/20261210120000_satellite_indices.sql`, and run it.
3. Go to **Authentication → Sign In / Providers** and turn off **Allow new users to sign up**. Then add your team under **Authentication → Users** (Add user, or Invite).
   - Every signed-in user can see all field sets and runs. Anonymous visitors can see nothing.
4. Go to **Project Settings → API** and note:
   - the project URL;
   - the `anon` public key, for the app;
   - the `service_role` key, for the worker only. Never put it in the app or in the repository.

### 2. Google Earth Engine service account
1. In Google Cloud, use or create a project registered for Earth Engine, and enable the **Earth Engine API**.
2. Go to **IAM & Admin → Service accounts** and create a service account. Give it the roles **Earth Engine Resource Viewer** and **Service Usage Consumer**.
3. Open the service account, go to **Keys**, choose **Add key → JSON**, and download the file.

### 3. GitHub (repository Settings → Secrets and variables → Actions)

**Secrets (for the worker):**

| Name | Value |
|---|---|
| `SUPABASE_URL` | the project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key |
| `GEE_SERVICE_ACCOUNT_JSON` | the whole content of the JSON key file |
| `GEE_PROJECT` | the Cloud project id |

**Variables (for the app build):**

| Name | Value |
|---|---|
| `SUPABASE_URL` | the project URL |
| `SUPABASE_ANON_KEY` | the anon public key |

Then push to `main`, or re-run the **Deploy demo to GitHub Pages** workflow, so the site is built with the Supabase settings.

For local development, put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`.

## Using it

1. **Upload fields.**
   - Accepted files: a zipped shapefile (`.shp`, `.shx`, `.dbf`, `.prj`), GeoJSON, KML/KMZ, or a CSV with a WKT geometry column. For example, export from pgAdmin with `ST_AsText(geom) AS wkt`.
   - Choose the field ID, plant/ratoon date and crop cycle columns. Other columns are dropped unless you tick the box to keep them, so farmer names or phone numbers don't get copied by accident.
2. **Start a run.** Click **New run**, then pick the field set, indices, dates, aggregation and cloud screening, and whether to find harvests and seasons. The run is queued.
3. **Wait for the worker.** The scheduled workflow picks queued runs up within about 15 minutes. To start sooner, run **Satellite index runs** from the Actions tab. The run page shows its progress.
4. **Read the results.**
   - **Summary:** overall counts.
   - **Fields:** one row per field, with an Options menu → View trend.
   - **Trend:** the chart, with the recorded date, the detected harvests and the expected harvest window marked.
   - **Downloads:** **Values CSV** has one row per field per period. **Field summary CSV** has the per-field results.

## Running the worker yourself

```bash
pip install -r pipeline/requirements.txt
export SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... GEE_PROJECT=...
export GEE_SERVICE_ACCOUNT_JSON="$(cat key.json)"
python -m pipeline.worker
```

Run the tests with `python -m pytest pipeline/tests`. They use synthetic fields with known harvests and need no Earth Engine or Supabase access.

## Limits and notes

- GitHub only runs scheduled workflows from the default branch, so the 15-minute schedule starts once this is merged into `main`.
- Each workflow run can take up to 5 hours. For 1,000 fields over about four years, expect roughly 30–90 minutes depending on Earth Engine load. Fields are processed in chunks of 40, one calendar year at a time.
- Sentinel-2 surface reflectance with cloud scores is reliable over Kenya from about 2019. Earlier dates have fewer usable scenes.
- Western Kenya is cloudy in the long rains, so some months will have no clear scene. They show as gaps, and the "months with data" column shows how complete each field is.
