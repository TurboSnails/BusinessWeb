// L-004 / L-056 / L-062 等：死叉用当日收盘算、又按当日收盘卖。改成次日收盘卖，15 个全收益指数重算（2011 起数据，窗口 2015-01 起与 2011-01 起）。
import { readFileSync } from 'node:fs'
import { timingGold, ratioTiming, windowStats } from '../../../../../scripts/research/etf-strategy-oos/strategies.mjs'
const J = JSON.parse(readFileSync(new URL('../../../etf-volume-2026-11-25/inputs.json', import.meta.url)))
const FAKE = new Set(['2008-01-01', '2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01', '2018-06-18'])
const bars = r => r.rows.filter(x => !FAKE.has(x[0]) && x[0] >= '2010-06-01').map(([date, close]) => ({ date, open: close, close }))
const T = J.timing, bull = ratioTiming(bars(T['000300']), bars(T['000922']))
const med = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2 }
for (const [a, b] of [['2011-01-01', null], ['2014-12-31', null], ['2015-01-01', null], ['2019-12-31', null], ['2020-01-01', null]]) {
  const R = Object.entries(J.targets).map(([code, t]) => {
    const b0 = bars(t), h = windowStats(b0, b0.map(x => x.close), a, b)
    const old = windowStats(b0, timingGold(b0, bull, { fill: 'close', legacyClose: true }).eq, a, b)
    const nw = windowStats(b0, timingGold(b0, bull, { fill: 'close' }).eq, a, b)
    return { code, h, old, nw }
  })
  const pass = k => R.filter(r => { const d = r[k].annual - r.h.annual; return d > Math.abs(r[k].dd) - Math.abs(r.h.dd) && d >= -1 }).length
  console.log(a, 'n', R.length, ...['h', 'old', 'nw'].map(k => `${k} 年化中位 ${med(R.map(r => r[k].annual)).toFixed(2)} 回撤中位 ${med(R.map(r => r[k].dd)).toFixed(2)}`), '过线数 旧', pass('old'), '新', pass('nw'),
    '| 逐个指数「年化差」的中位', ...['old', 'nw'].map(k => `${k} ${med(R.map(r => r[k].annual - r.h.annual)).toFixed(2)}`))
  if (a === '2015-01-01') for (const r of R) console.log(' ', r.code, 'h', r.h.annual.toFixed(2), r.h.dd.toFixed(1), 'old', r.old.annual.toFixed(2), r.old.dd.toFixed(1), 'new', r.nw.annual.toFixed(2), r.nw.dd.toFixed(1))
}
