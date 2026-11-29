import fs from 'node:fs'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const read = (name) => JSON.parse(fs.readFileSync(path.join(HERE, name), 'utf8'))
const results = read('results.json')
const crosscheck = read('crosscheck.json')
const metric = (value) => value ? {
  annual: value.annual,
  total: value.total,
  mdd: value.mdd,
  vol: value.vol,
  sharpe: value.sharpe,
  calmar: value.calmar,
  avgPosition: value.avgPosition,
  trades: value.trades,
  mddVsStaticPp: value.mddVsStaticPp ?? 0,
} : null
const strategies = Object.fromEntries(Object.entries(results.strategies).map(([name, windows]) => [name,
  Object.fromEntries(Object.entries(windows).map(([key, value]) => [key, { ...metric(value), static: metric(value.static) }])),
]))
const variants = Object.fromEntries(Object.entries(results.variants).map(([name, value]) => [name, {
  full: metric(value.full),
  hold: metric(value.hold),
  windows: value.windows ? Object.fromEntries(Object.entries(value.windows).map(([key, row]) => [key, metric(row)])) : undefined,
}]))
const mapCrashes = (crashes) => Object.fromEntries(Object.entries(crashes).map(([name, rows]) => [name,
  Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, metric(value)])),
]))
const longVariants = Object.fromEntries(Object.entries(results.long.variants).map(([name, value]) => [name, {
  full: metric(value.full),
  hold: metric(value.hold),
  crash2007to2008: metric(value.crash2007to2008),
  holdFull: metric(value.holdFull),
  holdCrash2007to2008: metric(value.holdCrash2007to2008),
}]))
const output = {
  study: results.study,
  status: results.status,
  data: results.data,
  dividendCheck: results.dividendCheck,
  windows: results.windows,
  strategies,
  crashes: mapCrashes(results.crashes),
  variants,
  long: {
    start: results.long.start,
    windows: results.long.windows,
    strategies: Object.fromEntries(Object.entries(results.long.strategies).map(([name, windows]) => [name,
      Object.fromEntries(Object.entries(windows).map(([key, value]) => [key, { ...metric(value), static: metric(value.static) }])),
    ])),
    crashes: mapCrashes(results.long.crashes),
    variants: longVariants,
    gates: results.long.gates,
    historicalPass: results.long.historicalPass,
    originalSignalUnchanged: results.long.originalSignalUnchanged,
    min12Start: results.long.min12Start,
  },
  latest: results.latest,
  crosscheck,
}
const root = path.resolve(HERE, '../../..')
const out = path.join(root, 'src/features/strategy-lab/data/dividend-spread-cycle.json')
fs.writeFileSync(out, JSON.stringify(output, null, 2) + '\n')
console.log(`已写入 ${out}`)
