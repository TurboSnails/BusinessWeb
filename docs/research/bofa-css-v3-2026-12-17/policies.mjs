// node docs/research/bofa-css-v3-2026-12-17/policies.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readData } from './run.mjs'
import { tenMonthTrendOk, ON_WINDOW } from '../../../scripts/lib/stress-signal.mjs'
import { POLICY_IDS, countVotes, policyWeights, simulatePath } from '../../../scripts/lib/stress-policies.mjs'

export const summaryFile = new URL('../../../src/features/us-market/stressPolicies.json', import.meta.url)
const windows = {early:['2013','2019'], late:['2020','2026'], after2020:['2021','2026'], all:['2013','2026']}
const pct = v => +(v * 100).toFixed(3)

export function targets(rows, lag) {
  const axis = rows.map(r => r.d), prices = rows.map(r => r.p)
  const shares = rows.map((row,i) => countVotes(row.v2, rows[i-lag]?.extra ?? '-------').share)
  const trends = new Map()
  return rows.map(({d,p},i) => {
    const month = d.slice(0,7)
    if (!trends.has(month)) trends.set(month, tenMonthTrendOk(axis, prices, i))
    const peak = Math.max(...shares.slice(Math.max(0,i+1-ON_WINDOW),i+1))
    return { date:d, close:p, weights:policyWeights(peak,trends.get(month)) }
  })
}

function period(input, from, to) {
  const rows = input.filter(r => r.date >= from && r.date.slice(0,4) <= to)
  if (rows.some(r => !r.weights)) throw Error('缺少趋势历史')
  const years = (Date.parse(rows.at(-1).date)-Date.parse(rows[0].date))/86400000/365.25
  const annual = m => pct((1+m.total)**(1/years)-1)
  return Object.fromEntries(POLICY_IDS.map(id => {
    const m = simulatePath(rows,id)
    const fixed = simulatePath(rows,id,0,m.exposure)
    return [id,{cagr:annual(m),maxDD:pct(m.maxDD),exposure:pct(m.exposure),trades:m.trades,
      fixed:annual(fixed),fixedDD:pct(fixed.maxDD),missedUp:pct(m.missedUp),avoidedDown:pct(m.avoidedDown),
      fees:[0,10,20].map(bp=>annual(simulatePath(rows,id,bp)))}]
  }))
}

export function study() {
  const {rows} = readData()
  return Object.fromEntries([1,2,5].map(lag => {
    const daily = targets(rows,lag)
    return [lag,Object.fromEntries(Object.entries(windows).map(([id,range]) => [id,period(daily,...range)]))]
  }))
}
if (fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(summaryFile,JSON.stringify(study(),null,2)+'\n')
