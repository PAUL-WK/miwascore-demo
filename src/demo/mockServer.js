// ─────────────────────────────────────────────────────────────────────────────
// In-browser mock of the four AgriSense services (accounts, db, gis, credit).
// Plugged into axios as an adapter, so every service/store/view runs unchanged.
// State lives in localStorage so demo actions (approve, reject, register)
// survive a page reload. Call resetDemoData() to start again.
// ─────────────────────────────────────────────────────────────────────────────
import {
  generateDemoData, buildTrackRecord, buildScoreHistory, buildMilestones,
  repaymentScoreFrom, rng, uid, iso, isoDate, addMonths, monthsBetween,
  PARCELS_LAYER_ID, cycleLabel, chsAt,
} from './seed.js'
import { toMonthly } from '../utils/monthly.js'

const STORAGE_KEY = 'agrisense-demo-db-v6'
// Seed on import so pages that read the layer setting before any API call find it
queueMicrotask(() => load())
let db = null
const r = rng(Date.now() % 100000)

function load() {
  if (db) return db
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.version === 6) { db = parsed; ensureParcelsLayerSetting(); return db }
    }
  } catch { /* fall through */ }
  db = generateDemoData()
  save()
  ensureParcelsLayerSetting()
  return db
}
// The portal remembers which GIS layer holds each bank's parcels; point it at the demo layer
function ensureParcelsLayerSetting() {
  try {
    for (const c of db.clients) {
      const key = `financePortal_parcelsLayer_${c.id}`
      if (!localStorage.getItem(key)) localStorage.setItem(key, PARCELS_LAYER_ID)
    }
  } catch { /* storage blocked: the Layers page can still configure it */ }
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)) } catch { /* storage full or blocked: keep in memory */ }
}
export function resetDemoData() {
  try {
    localStorage.removeItem(STORAGE_KEY)
    Object.keys(localStorage).filter(k => k.startsWith('financePortal_')).forEach(k => localStorage.removeItem(k))
  } catch { /* ignore */ }
  db = null
  load()
}

// ── response helpers ────────────────────────────────────────────────────────
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const ok = (data, extra = {}) => ({ status: 200, body: { status: { code: 0, description: 'OK' }, data, ...extra } })
const raw = data => ({ status: 200, body: data })
const notFound = what => { throw new HttpError(404, `${what} not found`) }
const page = (list, p = 0, s = 20) => {
  p = Number(p) || 0; s = Number(s) || 20
  return { content: list.slice(p * s, p * s + s), totalElements: list.length, totalPages: Math.max(1, Math.ceil(list.length / s)), number: p, size: s }
}
const parseBody = d => {
  if (d == null || d instanceof FormData) return d
  if (typeof d === 'string') { try { return JSON.parse(d) } catch { return d } }
  return d
}
const latestScore = code => load().scores[code]?.[0] ?? null

// Loan as the bank sees it: applicant, current field condition, exposure, open alerts
function loanView(l) {
  const d = load()
  const f = d.farmers.find(x => x.id === l.farmer_id)
  const p = d.parcels.find(x => x.parcelCode === l.parcel_id)
  const h = d.scores[l.parcel_id] || []
  const now = h[0], prev = h[Math.min(3, h.length - 1)]
  const disbursed = (l.milestones || []).reduce((a, m) => a + (m.disbursed_amount_kes || 0), 0)
  const open = d.alerts.filter(a => a.loan_application_id === l.id && !a.resolved)
  return {
    ...l,
    farmer_name: f?.fullName ?? null,
    farmer_code: f?.farmerCode ?? null,
    farmer_phone: f?.phoneNumber ?? null,
    village: p?.village ?? null,
    area_ha: p?.areaHectares ?? null,
    crop_cycle: p ? cycleLabel(p.ratoonCycleNumber) : null,
    expected_harvest_date: p?.expectedHarvestDate ?? null,
    current_score: now?.composite_score ?? null,
    current_chs: now?.crop_health_score ?? null,
    chs_change_30d: now && prev ? Math.round((now.crop_health_score - prev.crop_health_score) * 10) / 10 : null,
    current_ceiling_kes: now?.loan_ceiling_kes ?? null,
    current_crop_value_kes: now?.predicted_revenue_kes ?? null,
    disbursed_kes: disbursed,
    open_alert_count: open.length,
  }
}
const loanForParcel = code => load().loans.find(l => l.parcel_id === code && ['ACTIVE', 'APPROVED', 'UNDER_REVIEW', 'SUBMITTED'].includes(l.status))

// ── farmers ─────────────────────────────────────────────────────────────────
function farmerView(f) {
  const d = load()
  const codes = d.assignments.filter(a => a.farmerId === f.id).map(a => a.featureId)
  const cycles = codes.flatMap(c => d.trackRecords[c]?.cycles || [])
  return {
    ...f,
    featureCount: codes.length,
    totalHarvests: cycles.filter(c => c.delivered_tonnes != null).length,
    totalYieldTonnes: Math.round(cycles.reduce((a, c) => a + (c.delivered_tonnes || 0), 0)),
  }
}
function parcelView(p) {
  const d = load()
  const a = d.assignments.find(x => x.featureId === p.parcelCode && x.isPrimary) || d.assignments.find(x => x.featureId === p.parcelCode)
  const f = a ? d.farmers.find(x => x.id === a.farmerId) : null
  const { quality, sideSeller, distress, soilScore, repaymentScore, ...rest } = p
  return { ...rest, farmerId: f?.id ?? null, farmerCode: f?.farmerCode ?? null, farmerName: f?.fullName ?? null, farmerPhone: f?.phoneNumber ?? null }
}
function assignmentView(a) {
  const f = load().farmers.find(x => x.id === a.farmerId)
  return { ...a, farmerName: f?.fullName, farmerCode: f?.farmerCode, farmerPhone: f?.phoneNumber }
}
const matchText = (q, ...vals) => vals.some(v => v && String(v).toLowerCase().includes(q))

// Simple CQL subset: `field = 'x'`, `field > 3`, `field LIKE '%x%'`, joined by AND
function applyCql(features, cql) {
  if (!cql) return features
  const clauses = cql.split(/\s+AND\s+/i).map(c => c.trim()).filter(Boolean)
  return features.filter(f => clauses.every(c => {
    const m = c.match(/^(\w+)\s*(=|!=|<>|>=|<=|>|<|LIKE|ILIKE)\s*(.+)$/i)
    if (!m) return true
    const [, key, op, rawVal] = m
    const v = f.properties?.[key]
    const val = rawVal.trim().replace(/^'(.*)'$/, '$1')
    const num = Number(val)
    switch (op.toUpperCase()) {
      case '=': return String(v) === val
      case '!=': case '<>': return String(v) !== val
      case '>': return Number(v) > num
      case '<': return Number(v) < num
      case '>=': return Number(v) >= num
      case '<=': return Number(v) <= num
      default: {
        const re = new RegExp('^' + val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i')
        return re.test(String(v ?? ''))
      }
    }
  }))
}

// Create a parcel + its satellite record (simulates EO processing on registration)
function createParcelFromPayload(payload, farmerId) {
  const d = load()
  const idx = d.parcels.length + 1
  const code = `MUM-P${String(idx).padStart(4, '0')}`
  const ring = payload.boundary?.coordinates?.[0] || payload.geometry?.coordinates?.[0]
  const geom = { type: 'Polygon', coordinates: [ring] }
  const ha = ring ? polygonAreaHa(ring) : 1
  const [lon, lat] = ring ? centroid(ring) : [34.49, 0.33]
  const today = new Date()
  const ratoon = Number(payload.ratoonCycleNumber) || 0
  const planting = payload.plantingDate || isoDate(addMonths(today, -4))
  const maturity = ratoon === 0 ? 18 : 16
  const parcel = {
    id: uid(r), parcelCode: code, parcelName: payload.parcelName || code, localName: null,
    farmerId: farmerId ?? null, boundaryGeojson: geom,
    centroidGeojson: { type: 'Point', coordinates: [lon, lat] },
    areaHectares: Math.round(ha * 100) / 100, declaredAreaHa: payload.declaredAreaHa != null ? Number(payload.declaredAreaHa) : Math.round(ha * 100) / 100,
    village: payload.village || payload.ward || '', declaredPlantingDate: payload.declaredPlantingDate || null, outgrowerAccount: payload.outgrowerAccount || null,
    county: payload.county || 'Kakamega', subCounty: payload.subCounty || null, ward: payload.ward || null,
    varietyName: payload.varietyName || 'CO 421', varietyCode: (payload.varietyName || 'CO421').replace(/[^A-Z0-9]/gi, ''), maturityMonths: maturity,
    tillageMethodName: null, irrigationTypeName: 'Rain-fed',
    plantingDate: planting,
    expectedHarvestDate: payload.expectedHarvestDate || isoDate(addMonths(planting, maturity)),
    ratoonCycleNumber: ratoon, lastHarvestDate: ratoon > 0 ? planting : null, lastHarvestYieldTonnes: null,
    soilType: payload.soilType || 'Clay loam', soilScore: 80,
    landTenureType: payload.landTenureType || 'Family land (no title)',
    millerZone: 'Mumias', isActive: true, dateCreated: iso(today),
    quality: payload.quality ?? (0.6 + r() * 0.3), sideSeller: false, distress: null,
  }
  d.parcels.push(parcel)
  d.features.push({
    type: 'Feature', id: code, geometry: geom,
    properties: {
      plot_no: code, parcel_name: parcel.parcelName, village: parcel.village, sub_county: parcel.subCounty || '',
      area_ha: parcel.areaHectares, variety: parcel.varietyName, crop_cycle: cycleLabel(ratoon),
      planting_date: planting, soil_type: parcel.soilType, miller_zone: 'Mumias', layer_id: PARCELS_LAYER_ID,
    },
  })
  const tr = buildTrackRecord(r, parcel, today)
  d.trackRecords[code] = tr
  parcel.repaymentScore = repaymentScoreFrom(tr, false, r)
  d.scores[code] = buildScoreHistory(r, parcel, today, parcel.repaymentScore)
  if (farmerId) d.assignments.push({ id: uid(r), farmerId, featureId: code, plotNo: code, layerId: PARCELS_LAYER_ID, isPrimary: true, dateCreated: iso(today) })
  return parcel
}
function polygonAreaHa(ring) {
  const [lon0, lat0] = centroid(ring)
  const mLat = 110574, mLon = 111320 * Math.cos(lat0 * Math.PI / 180)
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = [(ring[i][0] - lon0) * mLon, (ring[i][1] - lat0) * mLat]
    const [x2, y2] = [(ring[i + 1][0] - lon0) * mLon, (ring[i + 1][1] - lat0) * mLat]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a / 2) / 10000
}
function centroid(ring) {
  const pts = ring.slice(0, -1)
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
}

// ── field verification (the four steps) ─────────────────────────────────────
const hashCode = str => { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const r2 = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d

function verificationFor(code) {
  const d = load()
  const p = d.parcels.find(x => x.parcelCode === code) || notFound('Parcel')
  const tr = d.trackRecords[code]
  const hist = d.scores[code] || []
  const latest = hist[0]
  if (!latest) throw new HttpError(404, 'No satellite score for this field yet')
  const rr = rng(hashCode(code))
  const today = new Date()
  const DAY = 86400000

  // Step 1 · Verify: area, cane presence, crop age, land use
  const mapped = p.areaHectares, declared = p.declaredAreaHa
  const diffPct = r2((declared - mapped) / mapped * 100, 1)
  const areaStatus = Math.abs(diffPct) <= 10 ? 'MATCH' : diffPct > 10 ? 'OVERSTATED' : 'UNDERSTATED'
  const ageMonths = r2(monthsBetween(p.plantingDate, today), 1)
  const healthPasses = healthFor(code).passes
  const nowPass = healthPasses[healthPasses.length - 1]
  const nExpNow = ndreExpected(ageMonths)
  const ndreNow = nowPass ? nowPass.ndre : r2(toReading(latest.crop_health_score, nExpNow), 3)
  const ndreMin = r2(toReading(ageMonths < 2 ? 5 : 37, nExpNow), 3)   // below this the canopy is too thin for its age
  const canopyPct = Math.round(Math.min(99, 55 + 44 * p.quality))
  const declaredStart = p.declaredPlantingDate || isoDate(new Date(new Date(p.plantingDate).getTime() + Math.round((rr() - 0.5) * 50) * DAY))
  const startDiffDays = Math.round(Math.abs(new Date(declaredStart) - new Date(p.plantingDate)) / DAY)
  const caneDetected = ndreNow >= ndreMin

  // NDRE series, last 18 months, one value every 10 days (Sentinel-2), with the value expected for the crop age
  const cycles = (tr?.cycles || []).map(c => ({ start: new Date(c.start_date), end: new Date(c.harvest_date), n: c.ratoon_number }))
  const series = []
  for (let t = today.getTime() - 540 * DAY; t <= today.getTime(); t += 10 * DAY) {
    const dt = new Date(t)
    let age
    if (dt >= new Date(p.plantingDate)) age = monthsBetween(p.plantingDate, dt)
    else {
      const c = cycles.find(c => dt >= c.start && dt < c.end)
      age = c ? monthsBetween(c.start, dt) : 0.1
    }
    const exp = ndreExpected(age)
    const val = toReading(chsAt(age, p.quality, rr), exp)
    series.push({ date: isoDate(dt), ndre: r2(val, 3), expected: r2(exp, 3) })
  }
  // recent passes match the crop health readings exactly
  healthPasses.slice(-12).forEach(hp => {
    const sd = new Date(hp.date).getTime()
    const i = series.reduce((best, x, k) => Math.abs(new Date(x.date) - sd) < Math.abs(new Date(series[best].date) - sd) ? k : best, 0)
    series[i].ndre = hp.ndre; series[i].expected = hp.ndre_expected
  })
  const harvests = cycles.filter(c => c.end >= new Date(today.getTime() - 540 * DAY)).map(c => isoDate(c.end))

  const verifyFlags = []
  if (!caneDetected) verifyFlags.push('Cane canopy below the expected level for its age')
  if (areaStatus === 'OVERSTATED') verifyFlags.push(`Declared area is ${diffPct}% larger than the mapped field`)
  if (areaStatus === 'UNDERSTATED') verifyFlags.push('Declared area is smaller than the mapped field')
  if (startDiffDays > 30) verifyFlags.push(`Declared planting date differs from the satellite date by ${startDiffDays} days`)

  // Step 2 · Track record
  const sm = tr?.summary || {}
  const trackFlags = []
  if ((sm.cycles_observed || 0) < 2) trackFlags.push('Fewer than two past harvests observed')
  if ((sm.delivery_match_rate ?? 100) < 80) trackFlags.push(`${sm.side_selling_flags} past harvest(s) without a matching weighbridge delivery`)

  // Step 3 · Size and monitor
  const prev = hist[Math.min(3, hist.length - 1)]
  const chsDrop = r2(prev.crop_health_score - latest.crop_health_score, 1)
  const loan = d.loans.find(l => l.parcel_id === code && ['ACTIVE', 'APPROVED', 'UNDER_REVIEW', 'SUBMITTED'].includes(l.status))
  const openAlerts = loan ? d.alerts.filter(a => a.loan_application_id === loan.id && !a.resolved) : []
  const has = t => openAlerts.some(a => a.alert_type === t)
  const monitors = [
    { key: 'chs_drop', label: 'Crop health drop', rule: 'Score falls 15 or more points within 30 days', status: chsDrop >= 15 || has('CHS_THRESHOLD_BREACH') ? 'ALERT' : 'OK', reading: `${chsDrop > 0 ? '−' : '+'}${Math.abs(chsDrop)} points in 30 days` },
    { key: 'drought', label: 'Drought stress', rule: 'Crop health below 50 for two passes in a row', status: latest.crop_health_score < 50 && (hist[1]?.crop_health_score ?? 100) < 50 ? 'ALERT' : 'OK', reading: `Crop health ${latest.crop_health_score}` },
    { key: 'fire', label: 'Fire or sudden loss', rule: 'NDRE falls more than 0.12 in one pass outside the harvest window', status: 'OK', reading: 'No sudden loss detected' },
    { key: 'neglect', label: 'Neglect', rule: 'No growth for 60 days on a crop under 10 months', status: 'OK', reading: 'Growth on track for crop age' },
  ]
  const tha = latest.predicted_yield_t_ha
  const sizing = {
    verified_area_ha: mapped,
    forecast_yield_t_ha: tha,
    forecast_tonnes: latest.predicted_yield_tonnes_total,
    cane_price_kes_per_t: 5300,
    expected_value_kes: latest.predicted_revenue_kes,
    risk_band: latest.risk_band,
    miwascore: latest.composite_score,
    advance_rate: latest.advance_rate,
    loan_limit_kes: latest.loan_ceiling_kes,
    confidence: latest.predicted_yield_confidence,
  }

  // Step 4 · Recover
  const maturity = p.maturityMonths || 16
  const hd = new Date(p.expectedHarvestDate)
  const due = loan ? Math.round((loan.approved_amount_kes ?? loan.requested_amount_kes) * (1 + loan.interest_rate_annual * loan.loan_tenor_months / 12)) : null
  const lastCycle = tr?.cycles?.[tr.cycles.length - 1]
  const recover = {
    harvest_window_start: isoDate(new Date(hd.getTime() - 21 * DAY)),
    harvest_window_end: isoDate(new Date(hd.getTime() + 21 * DAY)),
    expected_harvest_date: p.expectedHarvestDate,
    maturity_months: maturity,
    crop_age_months: ageMonths,
    maturity_pct: Math.min(100, Math.round(ageMonths / maturity * 100)),
    mill: 'Mumias Sugar (Mumias Mill)',
    outgrower_account: p.outgrowerAccount || 'MSC-' + String(hashCode(code) % 900000 + 100000),
    loan_id: loan?.id ?? null,
    amount_due_kes: due,
    checkoff_cover: due ? r2(latest.predicted_revenue_kes / due) : null,
    last_delivery_date: lastCycle?.delivered_tonnes != null ? lastCycle.harvest_date : null,
    last_delivery_tonnes: lastCycle?.delivered_tonnes ?? null,
    side_selling_flags: sm.side_selling_flags || 0,
    rule: 'If satellite shows the field harvested and no weighbridge delivery is recorded within 14 days, the bank is alerted.',
  }
  const recoverFlags = []
  if (recover.side_selling_flags) recoverFlags.push('History of harvests without delivery: confirm check-off with the miller')
  if (recover.checkoff_cover != null && recover.checkoff_cover < 1.8) recoverFlags.push(`Expected cane value covers the amount due ${recover.checkoff_cover}× (policy 1.8×)`)

  const sizeStatus = latest.risk_band === 'LOW' ? 'PASS' : latest.risk_band === 'MEDIUM' ? 'REVIEW' : 'FAIL'
  const steps = {
    verify: { status: !caneDetected ? 'FAIL' : verifyFlags.length ? 'REVIEW' : 'PASS', flags: verifyFlags },
    track: { status: trackFlags.length ? 'REVIEW' : 'PASS', flags: trackFlags },
    size: { status: monitors.some(m => m.status === 'ALERT') && sizeStatus === 'PASS' ? 'REVIEW' : sizeStatus, flags: monitors.filter(m => m.status === 'ALERT').map(m => m.label + ': ' + m.reading) },
    recover: { status: recoverFlags.length ? 'REVIEW' : 'PASS', flags: recoverFlags },
  }
  const all = Object.values(steps).map(x => x.status)
  const f = d.farmers.find(x => x.id === d.assignments.find(a => a.featureId === code)?.farmerId)
  return {
    parcel_id: code, farmer_id: f?.id ?? null, farmer_name: f?.fullName ?? null, village: p.village,
    checked_at: latest.date_created, satellite: 'Sentinel-2, 10 m',
    result: all.includes('FAIL') ? 'NOT_VERIFIED' : all.includes('REVIEW') ? 'VERIFIED_WITH_FLAGS' : 'VERIFIED',
    steps,
    verify: {
      mapped_area_ha: mapped, declared_area_ha: declared, area_diff_pct: diffPct, area_status: areaStatus,
      cane_detected: caneDetected, ndre_now: ndreNow, ndre_expected_min: ndreMin, canopy_cover_pct: canopyPct,
      detected_start_date: p.plantingDate, declared_start_date: declaredStart, start_diff_days: startDiffDays,
      crop_age_months: ageMonths, crop_cycle: cycleLabel(p.ratoonCycleNumber), variety: p.varietyName,
      cane_seasons: sm.cycles_observed || 0, years_checked: sm.years_covered || 0,
      ndre_series: series, harvests_detected: harvests,
    },
    track: tr,
    size: { ...sizing, monitors, tranches: [
      { name: 'Planting', month: 0, share: 35, gate: 40 }, { name: 'Establishment', month: 3, share: 25, gate: 50 },
      { name: 'Grand growth', month: 7, share: 25, gate: 55 }, { name: 'Pre-harvest', month: 12, share: 15, gate: 60 },
    ] },
    recover,
  }
}


// ── crop health from CVI and NDRE ───────────────────────────────────────────
// Each index is compared with the value expected for healthy cane of the same age:
//   index score = 100 × (reading ÷ expected − 0.55) ÷ 0.5, limited to 0–100
//   crop health = ½ NDRE score + ½ CVI score
// NDRE = (NIR − RedEdge) / (NIR + RedEdge)          Sentinel-2 B8, B5
// CVI  = NIR × Red / Green²                         Sentinel-2 B8, B4, B3
const ndreExpected = a => 0.10 + 0.32 * (1 - Math.exp(-a / 2.8)) - (a > 14 ? (a - 14) * 0.012 : 0)
const cviExpected  = a => 1.6 + 4.6 * (1 - Math.exp(-a / 3.0)) - (a > 14 ? (a - 14) * 0.15 : 0)
const toReading = (score, expected) => expected * (0.55 + 0.5 * score / 100)
const toScore = (reading, expected) => Math.max(0, Math.min(100, 100 * (reading / expected - 0.55) / 0.5))

function healthFor(code) {
  const d = load()
  const p = d.parcels.find(x => x.parcelCode === code) || notFound('Parcel')
  const tr = d.trackRecords[code]
  const hist = d.scores[code] || []
  const rr = rng(hashCode(code + ':health'))
  const DAY = 86400000
  const today = new Date()
  const cycles = (tr?.cycles || []).map(c => ({ start: new Date(c.start_date), end: new Date(c.harvest_date) }))
  // newest score history passes are used as-is so alerts and tranches match this chart
  const known = hist.map(sc => ({ t: new Date(sc.date_created).getTime(), chs: sc.crop_health_score }))
  const oldestKnown = known.length ? Math.min(...known.map(k => k.t)) : today.getTime()

  const dates = []
  for (let t = oldestKnown - 10 * DAY; t > today.getTime() - 365 * DAY; t -= 10 * DAY) dates.push({ t })
  known.forEach(k => dates.push({ t: k.t, chs: k.chs }))
  dates.sort((a, b) => a.t - b.t)

  const passes = []
  for (const x of dates) {
    const dt = new Date(x.t)
    let age
    if (dt >= new Date(p.plantingDate)) age = monthsBetween(p.plantingDate, dt)
    else {
      const c = cycles.find(c => dt >= c.start && dt < c.end)
      if (!c) continue                                // no cane on the field yet
      age = monthsBetween(c.start, dt)
    }
    const cloudy = x.chs == null && rr() < 0.14
    if (cloudy) { rr(); continue }                   // no clear optical image that pass
    let chs = x.chs ?? chsAt(age, p.quality, rr)
    chs = Math.max(4, Math.min(96, chs))
    const e = (rr() - 0.5) * 8                        // NDRE and CVI disagree a little
    const nExp = ndreExpected(age), cExp = cviExpected(age)
    const ndre = toReading(chs + e, nExp), cvi = toReading(chs - e, cExp)
    const ndreScore = toScore(ndre, nExp), cviScore = toScore(cvi, cExp)
    passes.push({
      date: isoDate(dt), age_months: r2(age, 1),
      ndre: r2(ndre, 3), ndre_expected: r2(nExp, 3), ndre_score: Math.round(ndreScore),
      cvi: r2(cvi, 2), cvi_expected: r2(cExp, 2), cvi_score: Math.round(cviScore),
      health: Math.round(0.5 * ndreScore + 0.5 * cviScore),
    })
  }
  const harvests = cycles.filter(c => c.end >= new Date(today.getTime() - 365 * DAY) && c.end <= today).map(c => isoDate(c.end))
  return {
    parcel_id: code,
    satellite: 'Sentinel-2, 10 m, one pass about every 10 days (cloudy passes skipped)',
    method: 'Crop health = ½ NDRE score + ½ CVI score. Each index is scored against healthy cane of the same age.',
    seed: hashCode(code),
    harvests,
    passes,
  }
}

// ── auth ────────────────────────────────────────────────────────────────────
function authPayload(email, clientId) {
  const d = load()
  const current = d.clients.find(c => c.id === clientId) || d.clients[0]
  return {
    user: {
      id: 'demo-user', email: email || 'demo@agrisense.co.ke', firstName: 'Demo', lastName: 'Credit Officer',
      phoneNumber: '+254700000000', roleName: 'CREDIT_OFFICER', userType: 'USER',
      organizationName: current.name, clients: d.clients, dateCreated: d.seededAt,
    },
    accessToken: 'demo-token-' + Date.now(), refreshToken: 'demo-refresh', expiresIn: 86400,
    currentClient: current, availableClients: d.clients,
  }
}

// ── routes ──────────────────────────────────────────────────────────────────
const routes = {
  accounts: [
    ['POST', /^\/v1\/auth$/, ({ body }) => ok(authPayload(body?.email))],
    ['POST', /^\/v1\/auth\/switch-client$/, ({ params }) => ok(authPayload(null, params.clientId))],
    ['POST', /^\/v1\/auth\/refresh$/, () => ok(authPayload())],
    ['POST', /^\/v1\/auth\/password\/forgot$/, () => ok(null, { message: 'Demo mode: no email is sent.' })],
    ['POST', /^\/v1\/auth\/password\/reset$/, () => ok(null)],
  ],

  db: [
    ['GET', /^\/v1\/farmers$/, ({ params }) => {
      const list = load().farmers.slice().sort((a, b) => b.dateCreated.localeCompare(a.dateCreated)).map(farmerView)
      return ok(page(list, params.page, params.size))
    }],
    ['GET', /^\/v1\/farmers\/search$/, ({ params }) => {
      const q = String(params.query || '').toLowerCase()
      const list = load().farmers.filter(f => matchText(q, f.fullName, f.farmerCode, f.phoneNumber, f.nationalId, f.village)).map(farmerView)
      return ok(page(list, params.page, params.size))
    }],
    ['GET', /^\/v1\/farmers\/([^/]+)\/parcels$/, ({ m }) => {
      const d = load()
      const codes = d.assignments.filter(a => a.farmerId === m[1]).map(a => a.featureId)
      return ok(d.parcels.filter(p => codes.includes(p.parcelCode)).map(parcelView))
    }],
    ['GET', /^\/v1\/farmers\/([^/]+)\/features$/, ({ m }) => ok(load().assignments.filter(a => a.farmerId === m[1]).map(assignmentView))],
    ['POST', /^\/v1\/farmers\/([^/]+)\/features\/bulk$/, ({ m, body }) => {
      const d = load()
      const out = (body || []).map(a => {
        const rec = { id: uid(r), farmerId: m[1], featureId: a.featureId, plotNo: a.plotNo, layerId: a.layerId || PARCELS_LAYER_ID, isPrimary: !!a.isPrimary, dateCreated: iso(new Date()) }
        d.assignments.push(rec); return assignmentView(rec)
      })
      save(); return ok(out)
    }],
    ['POST', /^\/v1\/farmers\/([^/]+)\/features$/, ({ m, body }) => {
      const d = load()
      const rec = { id: uid(r), farmerId: m[1], featureId: body.featureId, plotNo: body.plotNo, layerId: body.layerId || PARCELS_LAYER_ID, isPrimary: !!body.isPrimary, dateCreated: iso(new Date()) }
      d.assignments.push(rec); save(); return ok(assignmentView(rec))
    }],
    ['DELETE', /^\/v1\/farmers\/([^/]+)\/features\/(.+)$/, ({ m }) => {
      const d = load()
      d.assignments = d.assignments.filter(a => !(a.farmerId === m[1] && a.featureId === decodeURIComponent(m[2])))
      save(); return ok(null)
    }],
    ['POST', /^\/v1\/farmers\/imports\/prepare$/, async ({ body }) => {
      const file = body instanceof FormData ? body.get('file') : null
      if (!file) throw new HttpError(400, 'No file uploaded.')
      const text = await file.text()
      const lines = text.split(/\r?\n/).filter(l => l.trim())
      if (lines.length < 2) throw new HttpError(400, 'The CSV has no data rows.')
      const split = l => l.split(',').map(s => s.trim().replace(/^"|"$/g, ''))
      const heads = split(lines[0]).map(h => h.toLowerCase().replace(/[\s_-]+/g, ''))
      const get = (row, ...keys) => { for (const k of keys) { const i = heads.indexOf(k); if (i >= 0 && row[i]) return row[i] } return '' }
      const items = lines.slice(1).map(l => {
        const row = split(l)
        const item = {
          firstName: get(row, 'firstname', 'first'), lastName: get(row, 'lastname', 'surname', 'last'),
          phoneNumber: get(row, 'phone', 'phonenumber', 'mobile'), nationalId: get(row, 'nationalid', 'idnumber', 'id'),
          county: get(row, 'county') || 'Kakamega', subCounty: get(row, 'subcounty'), village: get(row, 'village'),
        }
        item.errors = []
        if (!item.firstName) item.errors.push('Missing first name')
        if (!item.phoneNumber && !item.nationalId) item.errors.push('Need a phone number or national ID')
        return item
      })
      return ok({ items, total: items.length })
    }],
    ['POST', /^\/v1\/farmers\/imports\/save\/([^/]+)$/, ({ body }) => {
      const d = load()
      const created = (body || []).map(it => newFarmer(it))
      d.farmers.push(...created); save()
      return ok(created.map(farmerView))
    }],
    ['GET', /^\/v1\/farmers\/([^/]+)$/, ({ m }) => {
      const f = load().farmers.find(x => x.id === m[1]) || notFound('Farmer')
      return ok(farmerView(f))
    }],
    ['POST', /^\/v1\/farmers\/([^/]+)$/, ({ body }) => {
      const f = newFarmer(body || {})
      load().farmers.push(f); save()
      return ok(farmerView(f))
    }],

    ['GET', /^\/v1\/parcels$/, ({ params }) => ok(page(load().parcels.map(parcelView), params.page, params.size))],
    ['GET', /^\/v1\/parcels\/search$/, ({ params }) => {
      const q = String(params.query || '').toLowerCase()
      return ok(page(load().parcels.filter(p => matchText(q, p.parcelCode, p.parcelName, p.village)).map(parcelView), params.page, params.size))
    }],
    ['GET', /^\/v1\/parcels\/([^/]+)$/, ({ m }) => {
      const p = load().parcels.find(x => x.id === m[1] || x.parcelCode === m[1]) || notFound('Parcel')
      return ok(parcelView(p))
    }],
    ['POST', /^\/v1\/parcels\/([^/]+)$/, ({ body }) => {
      const p = createParcelFromPayload(body || {}, body?.farmerId)
      save(); return ok(parcelView(p))
    }],

    ['GET', /^\/v1\/features$/, () => ok(load().features.map(f => ({
      id: f.id, featureId: f.id, plotNo: f.properties.plot_no, layerId: PARCELS_LAYER_ID,
      parcelName: f.properties.parcel_name, areaHa: f.properties.area_ha, village: f.properties.village,
    })))],
    ['POST', /^\/v1\/features\/sync$/, () => ok({ synced: load().features.length })],
    ['GET', /^\/v1\/features\/(.+)\/farmers$/, ({ m }) => {
      const id = decodeURIComponent(m[1])
      return ok(load().assignments.filter(a => a.featureId === id).map(assignmentView))
    }],
  ],

  gis: [
    ['GET', /^\/api\/v1\/layers$/, () => ok(load().layers)],
    ['POST', /^\/api\/v1\/layers$/, ({ body }) => {
      const layer = { id: uid(r), name: body.name, title: body.title || body.name, geometryType: body.geometryType || 'Polygon', client: body.client, dateCreated: iso(new Date()) }
      load().layers.unshift(layer); save(); return ok(layer)
    }],
    ['DELETE', /^\/api\/v1\/layers\/([^/]+)$/, ({ m }) => {
      if (m[1] === PARCELS_LAYER_ID) throw new HttpError(400, 'The demo parcels layer cannot be deleted. Use “Reset demo data” instead.')
      const d = load(); d.layers = d.layers.filter(l => l.id !== m[1]); save(); return ok(null)
    }],
    // Unfinanced outgrower plots in the same blocks (context for field maps)
    ['GET', /^\/api\/v1\/data\/zone-fields$/, () => raw({ type: 'FeatureCollection', features: load().zoneFields || [] })],
    ['GET', /^\/api\/v1\/data\/count\/([^/]+)$/, ({ m, params }) => {
      const list = m[1] === PARCELS_LAYER_ID ? load().features : []
      return ok(applyCql(list, params.cqlFilter).length)
    }],
    ['GET', /^\/api\/v1\/data\/([^/]+)$/, ({ m, params }) => {
      let list = m[1] === PARCELS_LAYER_ID ? load().features : []
      list = applyCql(list, params.cqlFilter)
      if (params.page != null || params.size != null) {
        const p = Number(params.page) || 0, s = Number(params.size) || 50
        list = list.slice(p * s, p * s + s)
      }
      return raw({ type: 'FeatureCollection', features: list })
    }],
    ['POST', /^\/api\/v1\/data\/import$/, async ({ body }) => {
      const file = body instanceof FormData ? body.get('file') : null
      if (!file) throw new HttpError(400, 'No file uploaded.')
      if (!/\.(geo)?json$/i.test(file.name)) throw new HttpError(400, 'Demo mode accepts GeoJSON uploads only (.geojson / .json). Shapefile and KML need the GIS service.')
      let fc
      try { fc = JSON.parse(await file.text()) } catch { throw new HttpError(400, 'Could not read the GeoJSON file.') }
      const polys = (fc.features || []).filter(f => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon')
      for (const f of polys) {
        const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0]
        createParcelFromPayload({ boundary: { coordinates: [ring] }, parcelName: f.properties?.name || f.properties?.parcel_name }, null)
      }
      save()
      return ok({ imported: polys.length, skipped: (fc.features || []).length - polys.length })
    }],
  ],

  credit: [
    ['GET', /^\/api\/v1\/credit\/parcels\/([^/]+)\/history$/, ({ m, params }) => {
      const list = load().scores[decodeURIComponent(m[1])] || []
      return ok(list.slice(0, Number(params.limit) || 20))
    }],
    ['GET', /^\/api\/v1\/credit\/parcels\/([^/]+)\/verification$/, ({ m }) => ok(verificationFor(decodeURIComponent(m[1])))],
    ['POST', /^\/api\/v1\/credit\/field-checks$/, ({ body }) => {
      // New field check: boundary from a KML/GeoJSON file or drawn on the map, plus what the farmer declares
      const d = load()
      const decl = body?.declaration || {}
      const ring = body?.geometry?.coordinates?.[0]
      if (!ring || ring.length < 4) throw new HttpError(400, 'A field boundary is needed')
      const h = hashCode(JSON.stringify(ring.map(c => c.map(v => v.toFixed(5)))))
      const DAY = 86400000
      const declared = decl.start_date || isoDate(addMonths(new Date(), -6))
      const shift = (h % 81) - 40                                  // satellite date within ±40 days of the declared one
      const satStart = isoDate(new Date(new Date(declared).getTime() + shift * DAY))
      const quality = 0.18 + ((h >>> 8) % 1000) / 1000 * 0.8       // same field, same answer
      const names = String(decl.farmer_name || 'New Farmer').trim().split(/\s+/)
      let farmer = d.farmers.find(f => f.fullName.toLowerCase() === String(decl.farmer_name || '').trim().toLowerCase())
      if (!farmer) {
        farmer = newFarmer({ firstName: names[0], lastName: names.slice(1).join(' ') || '', phoneNumber: decl.phone || null, village: decl.village || null, subCounty: decl.sub_county || null })
        d.farmers.push(farmer)
      }
      const p = createParcelFromPayload({
        boundary: { type: 'Polygon', coordinates: [ring] },
        parcelName: decl.plot_name || `${decl.village || 'New'} field`,
        village: decl.village, ward: decl.village, subCounty: decl.sub_county,
        declaredAreaHa: decl.declared_area_ha, varietyName: decl.variety,
        ratoonCycleNumber: decl.crop_cycle, plantingDate: satStart, declaredPlantingDate: declared,
        outgrowerAccount: decl.outgrower_account, quality,
      }, farmer.id)
      save()
      return ok({ parcel_id: p.parcelCode, farmer_id: farmer.id })
    }],
    ['GET', /^\/api\/v1\/credit\/parcels\/([^/]+)\/health$/, ({ m }) => ok(healthFor(decodeURIComponent(m[1])))],
    ['GET', /^\/api\/v1\/credit\/verifications$/, () => {
      const d = load()
      return ok(d.parcels.filter(p => d.scores[p.parcelCode]?.length).map(p => {
        const v = verificationFor(p.parcelCode)
        return { parcel_id: p.parcelCode, farmer_name: v.farmer_name, village: p.village, area_ha: p.areaHectares,
          declared_area_ha: p.declaredAreaHa, crop_cycle: v.verify.crop_cycle, crop_age_months: v.verify.crop_age_months,
          loan_limit_kes: v.size.loan_limit_kes, result: v.result, steps: Object.fromEntries(Object.entries(v.steps).map(([k, x]) => [k, x.status])), checked_at: v.checked_at }
      }))
    }],
    ['GET', /^\/api\/v1\/credit\/parcels\/([^/]+)\/track-record$/, ({ m }) => {
      const tr = load().trackRecords[decodeURIComponent(m[1])] || notFound('Track record')
      return ok(tr)
    }],
    ['POST', /^\/api\/v1\/loans\/?$/, ({ body }) => {
      const d = load()
      const p = d.parcels.find(x => x.parcelCode === body.parcel_id) || notFound('Parcel')
      const s = latestScore(p.parcelCode)
      if (!s) throw new HttpError(400, 'No credit score for this parcel yet.')
      if (body.requested_amount_kes > s.loan_ceiling_kes) throw new HttpError(400, `Amount exceeds the crop-based ceiling of KES ${s.loan_ceiling_kes.toLocaleString()}.`)
      const a = d.assignments.find(x => x.featureId === p.parcelCode)
      const now = new Date()
      const loan = {
        id: uid(r), farmer_id: a?.farmerId ?? null, parcel_id: p.parcelCode,
        bank_name: body.bank_name, loan_product_name: body.loan_product_name || 'Cane Crop Advance',
        requested_amount_kes: body.requested_amount_kes, approved_amount_kes: null,
        interest_rate_annual: body.interest_rate_annual, loan_tenor_months: body.loan_tenor_months,
        credit_score_at_application: s.composite_score, loan_ceiling_at_application: s.loan_ceiling_kes,
        predicted_revenue_at_application: s.predicted_revenue_kes,
        expected_repayment_date: isoDate(addMonths(p.expectedHarvestDate, 1)),
        status: 'SUBMITTED', submitted_at: iso(now), approved_at: null, date_created: iso(now), milestones: [],
      }
      loan.milestones = buildMilestones(r, loan, p, d.scores[p.parcelCode], now)
      d.loans.unshift(loan); save()
      return ok(loanView(loan))
    }],
    ['GET', /^\/api\/v1\/loans\/([^/]+)\/alerts$/, ({ m }) => ok(load().alerts.filter(a => a.loan_application_id === m[1]).sort((a, b) => b.date_created.localeCompare(a.date_created)))],
    ['POST', /^\/api\/v1\/loans\/([^/]+)\/approve$/, ({ m, body }) => {
      const d = load()
      const loan = d.loans.find(l => l.id === m[1]) || notFound('Loan')
      loan.status = 'APPROVED'
      loan.approved_amount_kes = Number(body.approved_amount_kes) || loan.requested_amount_kes
      if (body.interest_rate_annual) loan.interest_rate_annual = Number(body.interest_rate_annual)
      if (body.expected_repayment_date) loan.expected_repayment_date = body.expected_repayment_date
      loan.approved_at = iso(new Date())
      const p = d.parcels.find(x => x.parcelCode === loan.parcel_id)
      if (p) loan.milestones = buildMilestones(r, loan, p, d.scores[p.parcelCode], new Date())
      save(); return ok(loanView(loan))
    }],
    ['POST', /^\/api\/v1\/loans\/([^/]+)\/reject$/, ({ m, body }) => {
      const loan = load().loans.find(l => l.id === m[1]) || notFound('Loan')
      loan.status = 'REJECTED'; loan.rejection_reason = body?.rejection_reason || null
      save(); return ok(loanView(loan))
    }],
    ['GET', /^\/api\/v1\/loans\/([^/]+)$/, ({ m }) => ok(loanView(load().loans.find(l => l.id === m[1]) || notFound('Loan')))],

    ['GET', /^\/api\/v1\/bank\/portfolio$/, ({ params }) => {
      let list = load().loans.slice().sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
      if (params.status) list = list.filter(l => l.status === params.status)
      const skip = Number(params.skip) || 0, limit = Number(params.limit) || 50
      return ok(list.slice(skip, skip + limit).map(loanView))
    }],
    ['GET', /^\/api\/v1\/bank\/summary$/, () => ok(portfolioSummary())],
    ['GET', /^\/api\/v1\/bank\/alerts\/open$/, () => {
      const d = load()
      return ok(d.alerts.slice().sort((a, b) => b.date_created.localeCompare(a.date_created)).map(a => {
        const l = d.loans.find(x => x.id === a.loan_application_id)
        const f = l && d.farmers.find(x => x.id === l.farmer_id)
        return { ...a, parcel_id: l?.parcel_id ?? a.parcel_id, farmer_name: f?.fullName ?? null, exposure_kes: l?.approved_amount_kes ?? l?.requested_amount_kes ?? null }
      }))
    }],
    ['GET', /^\/api\/v1\/bank\/maps\/monthly$/, () => {
      // monthly crop health for every field, for the map timeline
      const d = load()
      const rows = d.parcels.filter(p => (d.scores[p.parcelCode] || []).length).map(p => {
        const s = latestScore(p.parcelCode), loan = loanForParcel(p.parcelCode)
        const f = d.farmers.find(x => x.id === d.assignments.find(a => a.featureId === p.parcelCode)?.farmerId)
        const hf = healthFor(p.parcelCode)
        return {
          parcel_id: p.parcelCode, farmer_name: f?.fullName ?? null, village: p.village, area_ha: p.areaHectares,
          loan_id: loan?.id ?? null, loan_status: loan?.status ?? null,
          exposure_kes: loan ? (loan.approved_amount_kes ?? loan.requested_amount_kes) : null,
          other_score: s ? Math.round((s.composite_score - 0.4 * s.crop_health_score) * 10) / 10 : null,
          seed: hf.seed, monthly: toMonthly(hf.passes).map(m => ({ key: m.key, health: m.health })),
        }
      })
      const keys = [...new Set(rows.flatMap(r => r.monthly.map(m => m.key)))].sort()
      return ok({
        months: keys,
        fields: rows.map(({ monthly, ...r }) => ({ ...r, health: keys.map(k => monthly.find(m => m.key === k)?.health ?? null) })),
      })
    }],
    ['GET', /^\/api\/v1\/bank\/maps\/portfolio-risk$/, () => ok(load().parcels.map(p => {
      const s = latestScore(p.parcelCode), loan = loanForParcel(p.parcelCode)
      return { parcel_id: p.parcelCode, risk_band: s?.risk_band ?? 'NO_DATA', agri_score: s?.composite_score ?? null, chs: s?.crop_health_score ?? null, loan_amount_kes: loan ? (loan.approved_amount_kes ?? loan.requested_amount_kes) : null, loan_id: loan?.id ?? null }
    }))],
    ['GET', /^\/api\/v1\/bank\/maps\/covenant-alerts$/, () => {
      const d = load()
      return ok(d.loans.filter(l => l.status === 'ACTIVE').map(l => {
        const open = d.alerts.filter(a => a.loan_application_id === l.id && !a.resolved)
        const s = latestScore(l.parcel_id)
        return { parcel_id: l.parcel_id, loan_id: l.id, agri_score: s?.composite_score ?? null, chs: s?.crop_health_score ?? null, loan_amount_kes: l.approved_amount_kes, alert_count: open.length, alerts: open.map(a => ({ alert_id: a.id, message: a.message })) }
      }))
    }],
    ['GET', /^\/api\/v1\/bank\/maps\/score-delta$/, () => ok(load().parcels.map(p => {
      const h = load().scores[p.parcelCode] || []
      const cur = h[0], prev = h[1] || h[0]
      const delta = cur && prev ? cur.crop_health_score - prev.crop_health_score : 0
      const band = delta >= 3 ? 'IMPROVING' : delta > -3 ? 'STABLE' : delta > -10 ? 'FALLING' : 'FALLING_FAST'
      return { parcel_id: p.parcelCode, delta_band: band, chs_delta: delta, current_chs: cur?.crop_health_score ?? null, previous_chs: prev?.crop_health_score ?? null, days_between_passes: 10, current_agri_score: cur?.composite_score ?? null, loan_id: loanForParcel(p.parcelCode)?.id ?? null }
    }))],
  ],
}

// Portfolio figures a credit manager reviews (computed here; the credit service returns the same shape)
function portfolioSummary() {
  const d = load()
  const views = d.loans.map(loanView)
  const counts = {}
  for (const l of d.loans) counts[l.status] = (counts[l.status] || 0) + 1
  const active = views.filter(l => l.status === 'ACTIVE')
  const committed = active.reduce((a, l) => a + (l.approved_amount_kes || 0), 0)
  const outstanding = active.reduce((a, l) => a + l.disbursed_kes, 0)
  const flagged = active.filter(l => l.open_alert_count > 0)
  const parExposure = flagged.reduce((a, l) => a + (l.approved_amount_kes || 0), 0)
  const cropValue = active.reduce((a, l) => a + (l.current_crop_value_kes || 0), 0)
  const pipeline = views.filter(l => ['SUBMITTED', 'UNDER_REVIEW'].includes(l.status))
  const band = s => (s == null ? 'HIGH' : s >= 70 ? 'LOW' : s >= 40 ? 'MEDIUM' : 'HIGH')
  const byBand = { LOW: { kes: 0, count: 0 }, MEDIUM: { kes: 0, count: 0 }, HIGH: { kes: 0, count: 0 } }
  for (const l of active) { const b = band(l.current_score); byBand[b].kes += l.approved_amount_kes || 0; byBand[b].count++ }
  // Expected check-off recoveries by month (principal + interest), next 12 months
  const now = new Date(), months = []
  for (let i = 0; i < 12; i++) {
    const m = new Date(now.getFullYear(), now.getMonth() + i, 1)
    months.push({ month: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`, expected_kes: 0, loans: 0 })
  }
  for (const l of views.filter(x => ['ACTIVE', 'APPROVED'].includes(x.status))) {
    const due = new Date(l.expected_repayment_date)
    const idx = (due.getFullYear() - now.getFullYear()) * 12 + due.getMonth() - now.getMonth()
    if (idx >= 0 && idx < 12) {
      months[idx].expected_kes += Math.round(l.approved_amount_kes * (1 + l.interest_rate_annual * l.loan_tenor_months / 12))
      months[idx].loans++
    }
  }
  const watchlist = flagged.map(l => {
    const alerts = d.alerts.filter(a => a.loan_application_id === l.id && !a.resolved)
    const worst = alerts.find(a => a.alert_type === 'RISK_EVENT_CRITICAL') || alerts.find(a => a.alert_type === 'CHS_THRESHOLD_BREACH') || alerts[0]
    const next = (l.milestones || []).find(m => m.status !== 'DISBURSED')
    return {
      loan_id: l.id, farmer_name: l.farmer_name, parcel_id: l.parcel_id, village: l.village,
      exposure_kes: l.approved_amount_kes, disbursed_kes: l.disbursed_kes,
      current_score: l.current_score, current_chs: l.current_chs, chs_change_30d: l.chs_change_30d,
      alert_count: alerts.length, top_alert_type: worst?.alert_type, top_alert: worst?.message,
      next_tranche: next ? { name: next.milestone_name, amount_kes: next.planned_amount_kes, status: next.status } : null,
    }
  }).sort((a, b) => b.exposure_kes - a.exposure_kes)
  return {
    as_of: iso(now),
    loan_counts_by_status: counts,
    total_disbursed_kes: d.loans.flatMap(l => l.milestones).reduce((a, m) => a + (m.disbursed_amount_kes || 0), 0),
    active_loans: active.length,
    committed_kes: committed,
    outstanding_kes: outstanding,
    undisbursed_kes: committed - outstanding,
    par_exposure_kes: parExposure,
    par_pct: committed ? Math.round(parExposure / committed * 1000) / 10 : 0,
    par_loans: flagged.length,
    crop_value_kes: cropValue,
    crop_cover_ratio: committed ? Math.round(cropValue / committed * 100) / 100 : null,
    pipeline_count: pipeline.length,
    pipeline_value_kes: pipeline.reduce((a, l) => a + l.requested_amount_kes, 0),
    pipeline_avg_score: pipeline.length ? Math.round(pipeline.reduce((a, l) => a + (l.credit_score_at_application || 0), 0) / pipeline.length * 10) / 10 : null,
    pipeline: pipeline.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at)).map(l => ({
      loan_id: l.id, farmer_name: l.farmer_name, parcel_id: l.parcel_id, requested_kes: l.requested_amount_kes,
      ceiling_kes: l.loan_ceiling_at_application, score: l.credit_score_at_application, status: l.status, submitted_at: l.submitted_at,
      days_waiting: Math.max(0, Math.round((now - new Date(l.submitted_at)) / 86400000)),
    })),
    exposure_by_band: byBand,
    repayment_schedule: months,
    repaid_loans: counts.REPAID || 0,
    open_covenant_alerts: d.alerts.filter(a => !a.resolved).length,
    watchlist,
    parcels_monitored: d.parcels.length,
    hectares_monitored: Math.round(d.parcels.reduce((a, p) => a + p.areaHectares, 0)),
    farmers: d.farmers.length,
    last_satellite_pass: d.scores[d.parcels[0].parcelCode]?.[0]?.date_created ?? null,
    miller_zone: 'Mumias',
  }
}

function newFarmer(body) {
  const d = load()
  const first = body.firstName || 'New', last = body.lastName || 'Farmer'
  return {
    id: uid(r), farmerCode: `MUM-F${String(d.farmers.length + 1).padStart(4, '0')}`,
    firstName: first, middleName: body.middleName || null, lastName: last, fullName: `${first} ${last}`.trim(),
    nationalId: body.nationalId || null, kraPin: body.kraPin || null,
    phoneNumber: body.phoneNumber || null, altPhoneNumber: body.altPhoneNumber || null,
    mpesaNumber: body.mpesaNumber || body.phoneNumber || null, email: body.email || null,
    gender: body.gender || null, dateOfBirth: body.dateOfBirth || null,
    county: body.county || 'Kakamega', subCounty: body.subCounty || null, ward: body.ward || null, village: body.village || null,
    bankName: body.bankName || null, accountNumber: body.accountNumber || null,
    isActive: true, dateCreated: iso(new Date()),
  }
}

// ── axios adapter ───────────────────────────────────────────────────────────
export function createDemoAdapter(service) {
  return async function demoAdapter(config) {
    const url = new URL(config.url, 'http://demo.local')
    const params = { ...Object.fromEntries(url.searchParams), ...(config.params || {}) }
    const method = (config.method || 'get').toUpperCase()
    const body = parseBody(config.data)
    await new Promise(res => setTimeout(res, 120 + Math.random() * 220))   // feel like a network call

    const table = routes[service] || []
    let result
    try {
      const route = table.find(([mth, re]) => mth === method && re.test(url.pathname))
      if (!route) throw new HttpError(404, `Demo mode: no handler for ${method} ${url.pathname}`)
      const m = url.pathname.match(route[1])
      result = await route[2]({ m, params, body })
    } catch (err) {
      const status = err.status || 500
      const response = { data: { message: err.message }, status, statusText: 'Error', headers: {}, config }
      const e = new Error(err.message)
      e.isAxiosError = true; e.response = response; e.config = config
      throw e
    }
    return { data: JSON.parse(JSON.stringify(result.body)), status: result.status, statusText: 'OK', headers: { 'content-type': 'application/json' }, config, request: {} }
  }
}

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== 'false'
export { monthsBetween }
