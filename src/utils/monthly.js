// Group satellite passes into monthly composites (mean of the clear passes in each month).
const avg = (rows, k) => {
  const v = rows.map(r => r[k]).filter(x => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const r = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d)

export function toMonthly(passes = []) {
  const groups = new Map()
  for (const p of passes) {
    const key = p.date.slice(0, 7)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(p)
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, rows]) => ({
    key,
    date: rows[rows.length - 1].date,
    passes: rows.length,
    health: Math.round(avg(rows, 'health')),
    ndre_score: Math.round(avg(rows, 'ndre_score')),
    cvi_score: Math.round(avg(rows, 'cvi_score')),
    ndre: r(avg(rows, 'ndre'), 3),
    ndre_expected: r(avg(rows, 'ndre_expected'), 3),
    cvi: r(avg(rows, 'cvi'), 2),
    cvi_expected: r(avg(rows, 'cvi_expected'), 2),
    age_months: r(avg(rows, 'age_months'), 1),
  }))
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const monthLabel = key => `${MON[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`
export const monthShort = key => MON[Number(key.slice(5, 7)) - 1]
