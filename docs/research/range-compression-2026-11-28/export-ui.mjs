#!/usr/bin/env node
// L-048 → src/features/strategy-lab/data/range-compression.json
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const r = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d)

const med = (xs) => {
  const a = xs.filter(x => x != null && Number.isFinite(x)).sort((x, y) => x - y)
  if (!a.length) return null
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
const b0_2019 = round(med(r.results.map(x => x.windows['2019起']?.B0?.annual)))

const pack = (id) => {
  const d = r.decision[id]
  const c = r.correlation[id]
  return {
    verdict: d.verdict,
    confirm: d.confirm,
    gates: d.gates,
    medianAnnual: round(d.medianAnnual),
    medianAnnualB0: round(d.medianAnnualB0),
    medianDd: round(d.medianDd, 1),
    medianDdB0: round(d.medianDdB0, 1),
    medianAnnual2011: round(d.medianAnnual2011),
    medianAnnual2019: round(d.medianAnnual2019),
    medianAnnualB0_2019: b0_2019,
    medianTrades: d.medianTrades,
    medianSignals: d.medianSignals,
    medianExposure: round(d.medianExposure, 3),
    corr: {
      nEvents: c.nEvents,
      rho20: round(c.fwd20?.rho, 3),
      n20: c.fwd20?.n ?? 0,
      rho60: round(c.fwd60?.rho, 3),
      n60: c.fwd60?.n ?? 0,
      medFwd20: round(c.meanFwd20, 4),
      medFwd60: round(c.meanFwd60, 4),
    },
  }
}

const out = {
  id: 'L-048',
  generatedFrom: 'docs/research/range-compression-2026-11-28/results.json',
  generatedAt: r.generatedAt,
  params: r.params,
  exploratoryParams: r.exploratoryParams,
  candidates: { C1: pack('C1'), C2: pack('C2') },
  exploratory: { E1: pack('E1'), E2: pack('E2') },
  nTargets: r.results.length,
}
writeFileSync(here('../../../src/features/strategy-lab/data/range-compression.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok → src/features/strategy-lab/data/range-compression.json')
