// ─────────────────────────────────────────────────────────────────────────────
// Demo dataset generator — MiwaScore / AgriSense Finance Portal
//
// Builds a self-contained, deterministic dataset for one sugarcane miller zone
// (Mumias, Kakamega County) so the portal can run with no backend services.
// All people, IDs and numbers are SAMPLE DATA for demonstration only.
// ─────────────────────────────────────────────────────────────────────────────

export const PARCELS_LAYER_ID = '17032f20-a7b8-4e25-afbe-09d34fec86de'
export const CANE_PRICE_KES_PER_T = 5300

// Scoring weights from the MiwaScore design (CHS 40 / area 25 / soil 20 / repayment 15)
export const WEIGHTS = { chs: 0.40, area: 0.25, soil: 0.20, repayment: 0.15 }
export const ADVANCE_RATE = { LOW: 0.50, MEDIUM: 0.35, HIGH: 0.20 }

// Milestone tranches: share of loan, growth month, minimum CHS to release
export const MILESTONE_PLAN = [
  { name: 'PLANTING',      month: 0,  share: 0.35, minChs: 40 },
  { name: 'ESTABLISHMENT', month: 3,  share: 0.25, minChs: 50 },
  { name: 'GRAND_GROWTH',  month: 7,  share: 0.25, minChs: 55 },
  { name: 'PRE_HARVEST',   month: 12, share: 0.15, minChs: 60 },
]

// ── deterministic helpers ────────────────────────────────────────────────────
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick  = (r, arr) => arr[Math.floor(r() * arr.length)]
const range = (r, lo, hi) => lo + r() * (hi - lo)
const int   = (r, lo, hi) => Math.floor(range(r, lo, hi + 1))
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d
export const uid = (r, prefix = '') =>
  prefix + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const v = Math.floor(r() * 16)
    return (c === 'x' ? v : (v & 0x3) | 0x8).toString(16)
  })

const DAY = 86400000
export const addDays   = (d, n) => new Date(new Date(d).getTime() + n * DAY)
export const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + Math.floor(n)); return addDays(x, Math.round((n % 1) * 30)) }
export const iso     = d => new Date(d).toISOString()
export const isoDate = d => new Date(d).toISOString().slice(0, 10)
export const monthsBetween = (a, b) => (new Date(b) - new Date(a)) / (30.44 * DAY)

// ── geography: Mumias miller zone ───────────────────────────────────────────
const VILLAGES = [
  { village: 'Shibale',   subCounty: 'Mumias East', ward: 'East Wanga',    lat: 0.3480, lon: 34.5020 },
  { village: 'Ekero',     subCounty: 'Mumias West', ward: 'Etenje',        lat: 0.3110, lon: 34.4760 },
  { village: 'Lureko',    subCounty: 'Mumias East', ward: 'Lusheya/Lubinu', lat: 0.3710, lon: 34.5230 },
  { village: 'Musanda',   subCounty: 'Mumias West', ward: 'Musanda',       lat: 0.2760, lon: 34.4580 },
  { village: 'Matungu',   subCounty: 'Matungu',     ward: 'Koyonzo',       lat: 0.3930, lon: 34.4730 },
  { village: 'Khalaba',   subCounty: 'Matungu',     ward: 'Khalaba',       lat: 0.3650, lon: 34.4510 },
  { village: 'Mayoni',    subCounty: 'Matungu',     ward: 'Mayoni',        lat: 0.4180, lon: 34.4520 },
  { village: 'Shianda',   subCounty: 'Mumias East', ward: 'Malaha/Isongo', lat: 0.2930, lon: 34.5280 },
]

const FIRST_M = ['Wycliffe', 'Josephat', 'Fredrick', 'Patrick', 'Benard', 'Moses', 'Kennedy', 'Geoffrey', 'Peter', 'Edwin', 'Samuel', 'Vincent', 'Collins', 'Bonface', 'Stephen', 'Elphas', 'Joseph', 'Wilberforce', 'Cleophas', 'Hesbon']
const FIRST_F = ['Beatrice', 'Mercy', 'Agnes', 'Rose', 'Everlyne', 'Caroline', 'Lilian', 'Janet', 'Florence', 'Nancy', 'Dorcas', 'Margaret', 'Phanice', 'Grace', 'Jacinta', 'Ruth', 'Sarah', 'Mary', 'Violet', 'Emily']
const LAST    = ['Wanga', 'Were', 'Makokha', 'Wekesa', 'Shikuku', 'Wafula', 'Barasa', 'Wanyama', 'Simiyu', 'Khaemba', 'Wangila', 'Ashioya', 'Mukhwana', 'Musungu', 'Shitanda', 'Mumbo', 'Khamala', 'Okumu', 'Oundo', 'Nyongesa', 'Lumumba', 'Opati']
const VARIETIES = [
  { name: 'CO 421',      code: 'CO421',  maturity: 18 },
  { name: 'CO 945',      code: 'CO945',  maturity: 18 },
  { name: 'KEN 83-737',  code: 'K83737', maturity: 17 },
  { name: 'N14',         code: 'N14',    maturity: 16 },
  { name: 'D 8484',      code: 'D8484',  maturity: 16 },
]
const SOILS   = [{ name: 'Clay loam', score: 82 }, { name: 'Loam', score: 88 }, { name: 'Sandy loam', score: 66 }, { name: 'Sandy clay', score: 74 }]
const TENURE  = ['Family land (no title)', 'Family land (no title)', 'Clan land', 'Freehold title', 'Leasehold']
const TILLAGE = ['Tractor ploughed', 'Ox ploughed', 'Minimum tillage']
const PRODUCTS = ['Cane Crop Advance', 'Ratoon Input Loan', 'Harvest Bridge Loan']

// Polygon (lon,lat ring) for a rotated rectangle of a given area in hectares
function parcelPolygon(r, lat, lon, ha) {
  const aspect = range(r, 1.3, 2.6)
  const area   = ha * 10000
  const w = Math.sqrt(area / aspect), h = w * aspect
  const theta = range(r, 0, Math.PI)
  const mLat = 110574, mLon = 111320 * Math.cos(lat * Math.PI / 180)
  const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
  const ring = corners.map(([x, y]) => {
    const jx = x * range(r, 0.92, 1.08), jy = y * range(r, 0.92, 1.08)
    const rx = jx * Math.cos(theta) - jy * Math.sin(theta)
    const ry = jx * Math.sin(theta) + jy * Math.cos(theta)
    return [round(lon + rx / mLon, 6), round(lat + ry / mLat, 6)]
  })
  ring.push(ring[0])
  return { type: 'Polygon', coordinates: [ring] }
}

// Outgrower blocks: fields sit side by side in strips, with unfinanced neighbours in between
function makeBlockAllocator(r) {
  const blocks = {}
  const fillers = []
  let fillerNo = 0
  const toPoly = (b, x0, y0, w, h) => {
    const mLat = 110574, mLon = 111320 * Math.cos(b.lat * Math.PI / 180)
    const pts = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(([x, y]) => {
      const rx = x * Math.cos(b.theta) - y * Math.sin(b.theta)
      const ry = x * Math.sin(b.theta) + y * Math.cos(b.theta)
      return [round(b.lon + rx / mLon, 6), round(b.lat + ry / mLat, 6)]
    })
    pts.push(pts[0])
    return { type: 'Polygon', coordinates: [pts] }
  }
  function place(b, ha) {
    const h = b.stripLen
    const w = ha * 10000 / h
    if (b.x + w > b.rowWidth) { b.x = 0; b.row++ }
    const geom = toPoly(b, b.x, b.row * (h + 6), w, h)
    b.x += w + 4
    return geom
  }
  function next(v, ha) {
    let b = blocks[v.village]
    if (!b) b = blocks[v.village] = { lat: v.lat + range(r, -0.004, 0.004), lon: v.lon + range(r, -0.004, 0.004), theta: range(r, -0.5, 0.5), stripLen: range(r, 150, 210), rowWidth: range(r, 700, 950), x: 0, row: 0 }
    // 0–2 neighbouring cane plots that the bank has not financed
    const n = r() < 0.35 ? 0 : r() < 0.7 ? 1 : 2
    for (let i = 0; i < n; i++) {
      const fha = round(range(r, 0.3, 2.2), 2)
      fillers.push({ type: 'Feature', id: `OG-${String(++fillerNo).padStart(4, '0')}`, geometry: place(b, fha), properties: { plot_no: `OG-${String(fillerNo).padStart(4, '0')}`, area_ha: fha, village: v.village, kind: 'outgrower' } })
    }
    return place(b, ha)
  }
  return { next, fillers }
}

// Satellite-estimated cane yield (t/ha) for a cycle type and field quality
export function cycleYieldTha(ratoon, quality) {
  const base = 64 * Math.pow(0.91, ratoon)          // plant crop ~64 t/ha, ~9% decline per ratoon
  return base * (0.70 + 0.45 * quality)
}
export const cycleLabel = n => (n === 0 ? 'Plant crop' : `Ratoon ${n}`)

// CHS for a field at a given crop age (months) — follows the cane growth curve
export function chsAt(ageMonths, quality, r) {
  // CHS compares the field with neighbouring fields of the same age, so it is
  // driven by field condition; a small seasonal dip after harvest/at maturity
  const stageAdj = ageMonths < 1.5 ? -6 : ageMonths > 15 ? -4 : 0
  return clamp(100 * (0.15 + 0.8 * quality) + stageAdj + range(r, -3, 3), 5, 97)
}

export function riskBand(score) {
  return score >= 70 ? 'LOW' : score >= 40 ? 'MEDIUM' : 'HIGH'
}

// Build a full score object for a parcel at a point in time
export function buildScore(r, parcel, chs, when, repaymentScore) {
  const ageM     = Math.max(0, monthsBetween(parcel.plantingDate, when))
  const areaMatch = clamp(100 - Math.abs(parcel.declaredAreaHa - parcel.areaHectares) / parcel.declaredAreaHa * 160, 20, 100)
  const soil      = parcel.soilScore
  const composite = WEIGHTS.chs * chs + WEIGHTS.area * areaMatch + WEIGHTS.soil * soil + WEIGHTS.repayment * repaymentScore
  const band      = riskBand(composite)
  const tha       = cycleYieldTha(parcel.ratoonCycleNumber, parcel.quality) * (0.62 + 0.45 * chs / 100)
  const tonnes    = tha * parcel.areaHectares
  const revenue   = tonnes * CANE_PRICE_KES_PER_T
  const ceiling   = Math.floor(revenue * ADVANCE_RATE[band] / 1000) * 1000
  return {
    id: uid(r),
    parcel_id: parcel.parcelCode,
    farmer_id: parcel.farmerId,
    crop_health_score: round(chs),
    farm_risk_score: round((WEIGHTS.area * areaMatch + WEIGHTS.soil * soil) / (WEIGHTS.area + WEIGHTS.soil)),
    farmer_reliability_score: round(repaymentScore),
    composite_score: round(composite),
    risk_band: band,
    area_match_score: round(areaMatch),
    soil_score: soil,
    verified_area_ha: round(parcel.areaHectares, 2),
    declared_area_ha: round(parcel.declaredAreaHa, 2),
    predicted_yield_t_ha: round(tha),
    predicted_yield_tonnes_total: round(tonnes),
    predicted_yield_confidence: round(clamp(0.62 + 0.25 * parcel.quality + (ageM > 6 ? 0.08 : 0), 0.5, 0.95), 2),
    predicted_revenue_kes: Math.round(revenue),
    advance_rate: ADVANCE_RATE[band],
    loan_ceiling_kes: ceiling,
    growth_stage_month: Math.round(ageM),
    expected_harvest_date: isoDate(parcel.expectedHarvestDate),
    score_valid_until: isoDate(addDays(when, 30)),
    eo_job_id: 'EO-' + uid(r).slice(0, 8).toUpperCase(),
    date_created: iso(when),
  }
}

// Past cycles reconstructed from the satellite archive + weighbridge records
export function buildTrackRecord(r, parcel, today) {
  const cycles = []
  let end = new Date(parcel.plantingDate)               // current cycle started when the last one was cut
  const currentRatoon = parcel.ratoonCycleNumber
  // Observe up to 5 past cycles; if the stand is young, include the previous stand before replanting
  const pastTypes = []
  for (let n = currentRatoon - 1; n >= 0 && pastTypes.length < 5; n--) pastTypes.push(n)
  if (pastTypes.length < 3) {
    const prevStandLast = int(r, 2, 4)
    for (let n = prevStandLast; n >= 0 && pastTypes.length < 4; n--) pastTypes.push({ prev: true, n })
  }
  for (const t of pastTypes) {
    const n = typeof t === 'number' ? t : t.n
    const dur = (n === 0 ? 18 : 16) + range(r, -1.5, 1.5)
    const start = addMonths(end, -dur)
    if (start.getFullYear() < 2016) break                    // Sentinel-2 archive starts 2015/16
    const tha  = cycleYieldTha(n, parcel.quality) * range(r, 0.9, 1.08)
    const sat  = tha * parcel.areaHectares
    let status = 'MATCHED', delivered = sat * range(r, 0.91, 1.06)
    if (parcel.sideSeller && cycles.length === 0) { status = 'NO_DELIVERY'; delivered = null }
    else if (parcel.sideSeller && r() < 0.4)      { status = 'PARTIAL'; delivered = sat * range(r, 0.35, 0.6) }
    cycles.push({
      cycle_label: (typeof t === 'number' ? '' : 'Previous stand · ') + cycleLabel(n),
      ratoon_number: n,
      start_date: isoDate(start),
      harvest_date: isoDate(end),
      duration_months: round(dur),
      peak_ndre: round(clamp(0.33 + 0.12 * parcel.quality + range(r, -0.015, 0.015) - n * 0.005, 0.26, 0.48), 2),
      sat_yield_t_ha: round(tha),
      sat_yield_tonnes: round(sat),
      delivered_tonnes: delivered == null ? null : round(delivered),
      mill: 'Mumias Sugar (Mumias Mill)',
      delivery_status: status,
    })
    end = start
  }
  cycles.reverse()
  const matched = cycles.filter(c => c.delivery_status === 'MATCHED')
  const tha = cycles.map(c => c.sat_yield_t_ha)
  const avg = tha.length ? tha.reduce((a, b) => a + b, 0) / tha.length : null
  const ratoons = cycles.filter(c => c.ratoon_number > 0)
  const plant   = cycles.find(c => c.ratoon_number === 0)
  const decline = plant && ratoons.length
    ? (1 - (ratoons.reduce((a, c) => a + c.sat_yield_t_ha, 0) / ratoons.length) / plant.sat_yield_t_ha) * 100
    : null
  const errs = matched.map(c => Math.abs(c.sat_yield_tonnes - c.delivered_tonnes) / c.delivered_tonnes * 100)
  return {
    parcel_id: parcel.parcelCode,
    generated_at: iso(today),
    data_sources: ['Sentinel-2 L2A (10 m, ~5-day revisit)', 'Sentinel-1 SAR (cloud gaps)', 'Miller weighbridge delivery records'],
    cycles,
    summary: {
      cycles_observed: cycles.length,
      years_covered: cycles.length ? round(monthsBetween(cycles[0].start_date, cycles[cycles.length - 1].harvest_date) / 12) : 0,
      avg_sat_yield_t_ha: avg == null ? null : round(avg),
      ratoon_decline_pct: decline == null ? null : round(decline),
      delivery_match_rate: cycles.length ? round(matched.length / cycles.length * 100) : null,
      sat_vs_weighbridge_error_pct: errs.length ? round(errs.reduce((a, b) => a + b, 0) / errs.length) : null,
      total_delivered_tonnes: round(cycles.reduce((a, c) => a + (c.delivered_tonnes || 0), 0)),
      side_selling_flags: cycles.filter(c => c.delivery_status !== 'MATCHED').length,
    },
  }
}

// Repayment-history score from the track record (delivery behaviour = repayment proxy)
export function repaymentScoreFrom(track, hasPriorLoan, r) {
  const m = track.summary.delivery_match_rate ?? 70
  return clamp(m * 0.8 + (hasPriorLoan ? 15 : 8) + range(r, -4, 4), 15, 98)
}

// Score history: one pass every 10 days, newest first
export function buildScoreHistory(r, parcel, today, repayment, passes = 12) {
  const out = []
  for (let i = passes - 1; i >= 0; i--) {
    const when = addDays(today, -3 - i * 10)
    const ageM = monthsBetween(parcel.plantingDate, when)
    if (ageM < 0) continue
    let chs = chsAt(ageM, parcel.quality, r)
    if (parcel.distress && i < parcel.distress.passes) chs -= parcel.distress.drop * (1 - i / parcel.distress.passes)
    out.push(buildScore(r, parcel, clamp(chs, 5, 98), when, repayment))
  }
  return out.reverse()
}

// ─────────────────────────────────────────────────────────────────────────────
export function generateDemoData(seed = 59) {
  const r = rng(seed)
  const today = new Date()
  today.setHours(9, 0, 0, 0)

  const clients = [
    { id: 'client-demo-bank', name: 'Demo Bank — Agri Lending', clientCode: 'DEMOBANK', sector: 'Commercial Bank', logoUrl: null },
    { id: 'client-demo-sacco', name: 'Mumias Outgrowers SACCO (demo)', clientCode: 'MOSACCO', sector: 'SACCO', logoUrl: null },
  ]

  // Farmers
  const farmers = []
  for (let i = 0; i < 36; i++) {
    const female = r() < 0.42
    const v = pick(r, VILLAGES)
    const first = pick(r, female ? FIRST_F : FIRST_M), last = pick(r, LAST)
    const phone = '07' + int(r, 10, 99) + int(r, 100000, 999999)
    farmers.push({
      id: uid(r),
      farmerCode: `MUM-F${String(i + 1).padStart(4, '0')}`,
      firstName: first, middleName: null, lastName: last,
      fullName: `${first} ${last}`,
      nationalId: String(int(r, 10000000, 39999999)),
      kraPin: `A00${int(r, 1000000, 9999999)}${String.fromCharCode(65 + int(r, 0, 25))}`,
      phoneNumber: phone, altPhoneNumber: null, mpesaNumber: phone,
      email: null,
      gender: female ? 'FEMALE' : 'MALE',
      dateOfBirth: isoDate(new Date(int(r, 1958, 1994), int(r, 0, 11), int(r, 1, 28))),
      county: 'Kakamega', subCounty: v.subCounty, ward: v.ward, village: v.village,
      bankName: r() < 0.5 ? 'Demo Bank' : null, accountNumber: r() < 0.5 ? String(int(r, 1000000000, 9999999999)) : null,
      isActive: true,
      dateCreated: iso(addDays(today, -int(r, 40, 700))),
      _home: v,
    })
  }

  // Parcels (GIS features + parcel records)
  const parcels = [], features = [], assignments = []
  const blocks = makeBlockAllocator(r)
  let pIdx = 0
  for (const f of farmers) {
    const n = r() < 0.55 ? 1 : r() < 0.75 ? 2 : 3
    for (let k = 0; k < n; k++) parcels.push(makeParcel(f, ++pIdx))
  }
  // Two unassigned plots for the "assign farmer" demo
  parcels.push(makeParcel(null, ++pIdx), makeParcel(null, ++pIdx))

  function makeParcel(farmer, idx) {
    const v = farmer?._home || pick(r, VILLAGES)
    const ha = round(range(r, 0.4, 3.4), 2)
    const boundary = blocks.next(v, ha)
    const ring = boundary.coordinates[0].slice(0, 4)
    const lon = ring.reduce((a, c) => a + c[0], 0) / 4, lat = ring.reduce((a, c) => a + c[1], 0) / 4
    const variety = pick(r, VARIETIES)
    const ratoon = pick(r, [0, 0, 1, 1, 2, 2, 3, 4])
    const ageM = range(r, 1, ratoon === 0 ? variety.maturity + 1 : variety.maturity - 1)
    const planting = addMonths(today, -ageM)
    const maturity = ratoon === 0 ? variety.maturity : variety.maturity - 2
    const soil = pick(r, SOILS)
    const quality = clamp(0.70 + (r() - 0.5) * 0.62, 0.22, 1)
    const code = `MUM-P${String(idx).padStart(4, '0')}`
    const overstated = r() < 0.18
    const parcel = {
      id: uid(r),
      parcelCode: code,
      parcelName: `${v.village} plot ${idx}`,
      localName: null,
      farmerId: farmer?.id ?? null,
      farmerCode: farmer?.farmerCode ?? null,
      farmerName: farmer?.fullName ?? null,
      farmerPhone: farmer?.phoneNumber ?? null,
      boundaryGeojson: boundary,
      centroidGeojson: { type: 'Point', coordinates: [round(lon, 6), round(lat, 6)] },
      areaHectares: ha,
      declaredAreaHa: round(ha * (overstated ? range(r, 1.25, 1.6) : range(r, 0.97, 1.06)), 2),
      county: 'Kakamega', subCounty: v.subCounty, ward: v.ward, village: v.village,
      varietyName: variety.name, varietyCode: variety.code, maturityMonths: maturity,
      tillageMethodName: pick(r, TILLAGE), irrigationTypeName: 'Rain-fed',
      plantingDate: isoDate(planting),
      expectedHarvestDate: isoDate(addMonths(planting, maturity)),
      ratoonCycleNumber: ratoon,
      lastHarvestDate: ratoon > 0 ? isoDate(planting) : null,
      lastHarvestYieldTonnes: null,
      soilType: soil.name, soilScore: soil.score,
      landTenureType: pick(r, TENURE),
      millerZone: 'Mumias',
      isActive: true,
      dateCreated: iso(addDays(today, -int(r, 30, 600))),
      quality,
      sideSeller: r() < 0.04,
      distress: null,
    }
    features.push({
      type: 'Feature',
      id: code,
      geometry: parcel.boundaryGeojson,
      properties: {
        plot_no: code,
        parcel_name: parcel.parcelName,
        village: v.village,
        sub_county: v.subCounty,
        area_ha: ha,
        variety: variety.name,
        crop_cycle: cycleLabel(ratoon),
        planting_date: parcel.plantingDate,
        soil_type: soil.name,
        miller_zone: 'Mumias',
        layer_id: PARCELS_LAYER_ID,
      },
    })
    if (farmer) {
      assignments.push({ id: uid(r), farmerId: farmer.id, featureId: code, plotNo: code, layerId: PARCELS_LAYER_ID, isPrimary: true, dateCreated: parcel.dateCreated })
    }
    return parcel
  }

  // Pick distressed parcels (falling CHS → covenant alerts)
  const distressed = new Set()
  while (distressed.size < 7) distressed.add(int(r, 0, parcels.length - 3))
  for (const i of distressed) parcels[i].distress = { passes: int(r, 2, 4), drop: range(r, 18, 34) }

  // A few genuinely weak fields: poor stand, sandy soil, declared area overstated
  const weak = new Set()
  while (weak.size < 7) { const i = int(r, 0, parcels.length - 1); if (!distressed.has(i)) weak.add(i) }
  for (const i of weak) {
    const p = parcels[i]
    p.quality = range(r, 0.05, 0.2)
    p.soilType = 'Sandy loam'; p.soilScore = 58
    features[i].properties.soil_type = 'Sandy loam'
    p.declaredAreaHa = round(p.areaHectares * range(r, 1.4, 1.8), 2)
    if (r() < 0.3) p.sideSeller = true
  }

  // Track records + score histories
  const trackRecords = {}, scores = {}
  for (const p of parcels) {
    const tr = buildTrackRecord(r, p, today)
    trackRecords[p.parcelCode] = tr
    const last = tr.cycles[tr.cycles.length - 1]
    p.lastHarvestYieldTonnes = last?.delivered_tonnes ?? null
    const rep = repaymentScoreFrom(tr, r() < 0.5, r)
    p.repaymentScore = rep
    scores[p.parcelCode] = buildScoreHistory(r, p, today, rep)
  }

  // Loans
  const loans = [], alerts = []
  const loanParcels = parcels.filter(p => p.farmerId && scores[p.parcelCode]?.length)
  const statusPlan = [
    ...Array(13).fill('ACTIVE'), ...Array(5).fill('SUBMITTED'), ...Array(3).fill('UNDER_REVIEW'),
    ...Array(2).fill('APPROVED'), ...Array(3).fill('REPAID'), ...Array(2).fill('REJECTED'),
  ]
  // Make sure distressed parcels carry ACTIVE loans so alerts appear
  // A realistic book: two financed fields under stress, a clean core, weaker fields last
  // (they land in the review queue and the declined pile, as screening would put them)
  const isWeak = p => p.quality < 0.55 || p.sideSeller
  const stressed = loanParcels.filter(p => p.distress && !isWeak(p))
  const clean = loanParcels.filter(p => !p.distress && !isWeak(p)).sort(() => r() - 0.5)
  const weakPool = loanParcels.filter(p => isWeak(p))
  const take = (arr, n) => arr.splice(0, n)
  // Follows statusPlan order: ACTIVE 13, SUBMITTED 5, UNDER_REVIEW 3, APPROVED 2, REPAID 3, REJECTED 2
  const ordered = [
    ...take(stressed, 2), ...take(clean, 11),
    ...take(clean, 3), ...take(weakPool, 2),
    ...take(clean, 2), ...take(weakPool, 1),
    ...take(clean, 2),
    ...take(clean, 3),
    ...take(weakPool, 2),
  ]
  statusPlan.forEach((status, i) => {
    const p = ordered[i]
    if (!p) return
    const hist = scores[p.parcelCode]
    const atApp = hist[hist.length - 1 - Math.min(hist.length - 1, status === 'ACTIVE' || status === 'REPAID' ? 6 : 0)]
    const latest = hist[0]
    const overCeiling = status === 'REJECTED'
    const requested = Math.round((overCeiling ? atApp.loan_ceiling_kes * range(r, 1.3, 1.8) : atApp.loan_ceiling_kes * range(r, 0.55, 0.95)) / 1000) * 1000
    const submitted = status === 'ACTIVE' || status === 'REPAID' ? addMonths(p.plantingDate, range(r, -0.3, 0.4)) : addDays(today, -int(r, 1, 18))
    const tenor = Math.max(6, Math.round(monthsBetween(submitted, p.expectedHarvestDate)) + 2)
    const rate = round(range(r, 0.13, 0.16), 3)
    const approvedAmt = ['ACTIVE', 'APPROVED', 'REPAID'].includes(status) ? requested : null
    const loan = {
      id: uid(r),
      farmer_id: p.farmerId,
      parcel_id: p.parcelCode,
      bank_name: 'Demo Bank — Agri Lending',
      loan_product_name: p.ratoonCycleNumber === 0 ? PRODUCTS[0] : pick(r, PRODUCTS),
      requested_amount_kes: requested,
      approved_amount_kes: approvedAmt,
      interest_rate_annual: rate,
      loan_tenor_months: tenor,
      credit_score_at_application: atApp.composite_score,
      loan_ceiling_at_application: atApp.loan_ceiling_kes,
      predicted_revenue_at_application: atApp.predicted_revenue_kes,
      expected_repayment_date: isoDate(addMonths(p.expectedHarvestDate, 1)),
      status,
      rejection_reason: overCeiling ? `Requested amount exceeds the crop-based ceiling of KES ${atApp.loan_ceiling_kes.toLocaleString()}.` : null,
      submitted_at: iso(submitted),
      approved_at: approvedAmt ? iso(addDays(submitted, int(r, 2, 9))) : null,
      milestones: [],
      date_created: iso(submitted),
    }
    if (status === 'REPAID') {
      loan.expected_repayment_date = isoDate(addDays(today, -int(r, 20, 120)))
      loan.submitted_at = iso(addMonths(today, -int(r, 16, 20)))
      loan.approved_at  = iso(addDays(loan.submitted_at, 5))
    }
    loan.milestones = buildMilestones(r, loan, p, hist, today)
    loans.push(loan)

    // Covenant alerts
    if (status === 'ACTIVE' && p.distress) {
      const prev = hist[Math.min(hist.length - 1, p.distress.passes)]
      const drop = round(prev.crop_health_score - latest.crop_health_score)
      alerts.push(mkAlert(loan, 'CHS_THRESHOLD_BREACH',
        `Crop Health Score on ${p.parcelCode} fell from ${prev.crop_health_score} to ${latest.crop_health_score} over ${p.distress.passes * 10} days` +
        (latest.crop_health_score < 50 ? ' — below the covenant minimum of 50.' : ` — a ${drop}-point fall breaches the 15-point drop covenant. Field visit recommended.`),
        addDays(today, -int(r, 1, 6))))
      const repay = approvedAmt * (1 + rate * tenor / 12)
      const cover = latest.predicted_revenue_kes / repay
      if (cover < 1.8) {
        alerts.push(mkAlert(loan, 'YIELD_BELOW_REPAYMENT',
          `Forecast cane revenue KES ${latest.predicted_revenue_kes.toLocaleString()} now covers repayment only ${cover.toFixed(2)}× (covenant minimum 1.8×).`,
          addDays(today, -int(r, 1, 5))))
      }
    }
    if (status === 'ACTIVE' && p.sideSeller) {
      alerts.push(mkAlert(loan, 'RISK_EVENT_CRITICAL',
        `Track record shows a past harvest on ${p.parcelCode} with no matching weighbridge delivery at Mumias Mill — possible side-selling. Confirm check-off arrangement before next tranche.`,
        addDays(today, -int(r, 2, 10))))
    }
    for (const m of loan.milestones) {
      if (m.status === 'CHS_CHECK_FAILED') {
        alerts.push(mkAlert(loan, 'MILESTONE_OVERDUE',
          `${m.milestone_name.replace('_', ' ')} tranche of KES ${m.planned_amount_kes.toLocaleString()} held: CHS ${m.chs_at_check} is below the release gate of ${m.min_chs_required}.`,
          addDays(today, -int(r, 1, 12))))
      }
    }
  })
  // A couple of resolved alerts for history
  const resolvedLoan = loans.find(l => l.status === 'ACTIVE' && !alerts.some(a => a.loan_application_id === l.id))
  if (resolvedLoan) {
    alerts.push({ ...mkAlert(resolvedLoan, 'CHS_THRESHOLD_BREACH', `Short dry spell lowered CHS on ${resolvedLoan.parcel_id} to 47; recovered to 66 after rains.`, addDays(today, -48)), resolved: true })
  }

  function mkAlert(loan, type, message, when) {
    return {
      id: uid(r), loan_application_id: loan.id, parcel_id: loan.parcel_id, alert_type: type, message,
      bank_notified: true, bank_notified_at: iso(when), resolved: false, date_created: iso(when),
    }
  }

  const layers = [
    { id: PARCELS_LAYER_ID, name: 'parcels', title: 'Mumias Cane Parcels', geometryType: 'Polygon', client: clients[0].id, dateCreated: iso(addDays(today, -400)) },
  ]

  farmers.forEach(f => delete f._home)
  return {
    version: 6,
    zoneFields: blocks.fillers,
    seededAt: iso(today),
    clients, farmers, parcels, features, assignments, layers,
    trackRecords, scores, loans, alerts,
  }
}

export function buildMilestones(r, loan, parcel, hist, today) {
  const amount = loan.approved_amount_kes ?? loan.requested_amount_kes
  const active = ['ACTIVE', 'REPAID'].includes(loan.status)
  return MILESTONE_PLAN.map(mp => {
    const due = addMonths(parcel.plantingDate, mp.month)
    const passed = new Date(due) <= today
    const score = hist.slice().reverse().find(s => new Date(s.date_created) >= due) || hist[0]
    let status = 'PENDING', chsAtCheck = null, disbursed = null, disbursedAt = null
    if (loan.status === 'REPAID') {
      status = 'DISBURSED'; chsAtCheck = round(range(r, 58, 85)); disbursed = Math.round(amount * mp.share); disbursedAt = iso(addMonths(loan.submitted_at, mp.month))
    } else if (active && passed) {
      chsAtCheck = score?.crop_health_score ?? null
      if (chsAtCheck != null && chsAtCheck >= mp.minChs) {
        status = 'DISBURSED'; disbursed = Math.round(amount * mp.share); disbursedAt = iso(addDays(due, 2))
      } else {
        status = 'CHS_CHECK_FAILED'
      }
    }
    return {
      id: uid(r),
      milestone_name: mp.name,
      growth_month: mp.month,
      planned_amount_kes: Math.round(amount * mp.share),
      disbursed_amount_kes: disbursed,
      min_chs_required: mp.minChs,
      chs_at_check: chsAtCheck,
      status,
      planned_date: isoDate(due),
      disbursed_at: disbursedAt,
    }
  })
}
