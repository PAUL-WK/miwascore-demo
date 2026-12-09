// 10 m cells (Sentinel-2 pixel size) inside a field, with a repeatable pattern of variation across the field.
import Feature from 'ol/Feature'
import Polygon from 'ol/geom/Polygon'
import { Style, Fill } from 'ol/style'
import { rng } from '@/demo/seed.js'
import { healthColor } from '@/components/credit/healthScale.js'

export const CELL = 10

export function buildCells(geom, props = {}) {
  const [x0, y0, x1, y1] = geom.getExtent()
  const cells = []
  for (let x = x0; x < x1; x += CELL) {
    for (let y = y0; y < y1; y += CELL) {
      if (!geom.intersectsExtent([x, y, x + CELL, y + CELL])) continue
      const f = new Feature({ geometry: new Polygon([[[x, y], [x + CELL, y], [x + CELL, y + CELL], [x, y + CELL], [x, y]]]), ...props })
      cells.push({ feature: f, u: (x + CELL / 2 - x0) / (x1 - x0 || 1), v: (y + CELL / 2 - y0) / (y1 - y0 || 1) })
    }
  }
  return cells
}

export function makePattern(seed) {
  const r = rng(seed || 1)
  return {
    waves: [0, 1, 2].map(() => ({ a: 2 + r() * 3, fu: 2 + r() * 5, fv: 2 + r() * 5, ph: r() * 6.28 })),
    patch: { u: 0.2 + r() * 0.6, v: 0.2 + r() * 0.6, rad: 0.18 + r() * 0.15 },
    seed: seed || 1,
  }
}

// cell values for a field score: gentle variation plus a weak patch that deepens as the score drops
export function cellValues(cells, pattern, score, salt = 0) {
  const jr = rng(pattern.seed + salt * 7919)
  const depth = Math.max(0, 66 - score) * 1.2
  const raw = cells.map(c => {
    let off = 0
    for (const w of pattern.waves) off += w.a * Math.sin(c.u * w.fu + c.v * w.fv + w.ph)
    const dd = ((c.u - pattern.patch.u) ** 2 + (c.v - pattern.patch.v) ** 2) / (pattern.patch.rad ** 2)
    off -= depth * Math.exp(-dd)
    off += (jr() - 0.5) * 4
    return off
  })
  const mean = raw.reduce((a, b) => a + b, 0) / (raw.length || 1)
  return raw.map(o => Math.max(0, Math.min(100, score + o - mean)))
}

// one style per whole score, reused across cells
const cache = new Map()
export function cellStyle(v) {
  const k = Math.round(v)
  if (!cache.has(k)) cache.set(k, new Style({ fill: new Fill({ color: healthColor(k, 0.82) }) }))
  return cache.get(k)
}

export const hashCode = str => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
