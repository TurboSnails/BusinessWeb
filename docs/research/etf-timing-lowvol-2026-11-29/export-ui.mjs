#!/usr/bin/env node
// L-062 页面数据。用法：node docs/research/etf-timing-lowvol-2026-11-29/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const results = read('./results.json')
const confirm = read('../../../src/features/strategy-lab/data/etf-timing-confirm.json')
const names = new Map(confirm.perIndex.map(({ code, name }) => [code, name]))
const strategies = ['R0', 'RLV', 'hold', 'lowvol', 'S']
const entries = Object.entries(results.perIndex)
const mapStrategies = fn => Object.fromEntries(strategies.map(key => [key, fn(key)]))
// 原结果以百分数存储，页面的 fmtPct 接收小数。
const ratio = percent => percent / 100
const median = values => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)]

const windows = Object.entries(results.windows).map(([id, dates]) => {
  const perIndex = entries.map(([code, row]) => {
    const stats = row[id]
    return {
      code,
      name: names.get(code),
      holdingShare: stats.k,
      strategies: mapStrategies(key => ({ annual: ratio(stats[key].annual), dd: ratio(stats[key].dd) })),
    }
  })
  return {
    id,
    dates,
    medians: mapStrategies(key => ({
      annual: median(perIndex.map(row => row.strategies[key].annual)),
      dd: median(perIndex.map(row => row.strategies[key].dd)),
    })),
    perIndex,
  }
})
const crashes = Object.entries(results.crashes).map(([id, dates]) => ({
  id,
  dates,
  medians: mapStrategies(key => ratio(median(entries.map(([, row]) => row.ALL.crash[id][key])))),
  deeper: results.extra.summary.ALL.rlvMinusR0.crashDeeper[id],
}))
const out = {
  n: entries.length,
  windows,
  crashes,
  annualHigherA: results.extra.summary.A.rlvMinusR0.annualHigher,
  annualHigherAll: results.extra.summary.ALL.rlvMinusR0.annualHigher,
  ddDeeperAll: results.extra.summary.ALL.rlvMinusR0.ddDeeper,
  vsStaticAll: results.summary.ALL.vsS.ok,
  lateCrashReturn: {
    original: ratio(median(entries.map(([code]) => results.extra.crashRet[code].B['2021-24'].R0))),
    lowvol: ratio(median(entries.map(([code]) => results.extra.crashRet[code].B['2021-24'].RLV))),
    higher: results.extra.summary.B.rlvMinusR0.crashRetHigher['2021-24'],
  },
}
writeFileSync(new URL('../../../src/features/strategy-lab/data/etf-timing-lowvol.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
