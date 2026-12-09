// Colour scale and labels for crop health (0–100), shared by the chart and the map.
const STOPS = [
  [0, [153, 27, 27]],
  [35, [220, 38, 38]],
  [50, [234, 179, 8]],
  [70, [132, 204, 22]],
  [85, [22, 128, 61]],
  [100, [20, 83, 45]],
]

export function healthColor(v, alpha = 1) {
  const x = Math.max(0, Math.min(100, v))
  let i = 0
  while (i < STOPS.length - 2 && x > STOPS[i + 1][0]) i++
  const [a, ca] = STOPS[i], [b, cb] = STOPS[i + 1]
  const t = (x - a) / (b - a)
  const c = ca.map((k, j) => Math.round(k + (cb[j] - k) * t))
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`
}

export const healthLabel = v => (v == null ? 'N/A' : v >= 70 ? 'Good' : v >= 50 ? 'Fair' : 'Poor')
export const healthTone = v => (v == null ? 'slate' : v >= 70 ? 'green' : v >= 50 ? 'amber' : 'red')

export const HEALTH_GRADIENT = `linear-gradient(to right, ${[0, 20, 35, 50, 60, 70, 85, 100].map(v => healthColor(v)).join(', ')})`
