// L-073：把 results.json 压成前端卡片用的小 JSON。
// 用法：node docs/research/divergent-rotation-2026-11-30/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, '../../..')
const r = JSON.parse(readFileSync(join(here, 'results.json'), 'utf8'))
const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d

const row = (t) => ({ cagr: round(t.cagr), maxDd: round(t.maxDd), sharpe: round(t.sharpe, 3) })
const main = Object.fromEntries(['MKT', 'EW', 'S1', 'C1', 'C2'].map((k) => [k, {
  ...row(r.main.table[k].full),
  post2011: round(r.main.table[k].post2011.cagr),
  turnover: round(r.main.turnover[k], 2),
}]))
const etf = Object.fromEntries(['SPY', 'EW', 'S1', 'C1', 'C2'].map((k) => [k, {
  ...row(r.etf.table[k].full),
  post2011: round(r.etf.table[k].post2011.cagr),
}]))

const EXPLORE = [
  ['X1_bearCash', 'X1', '熊市（24 个月为负）时改持国库券'],
  ['X1_bearEW', 'X1', '熊市时改持等权'],
  ['X1_bearHighVol', 'X1', '熊市且高波动才暂停（Daniel–Moskowitz）'],
  ['X2_upOnly', 'X2', '反向：强势才轮动'],
  ['X2_maTiming', 'X2', '参照：纯均线择时（跌破持国库券，其余大盘）'],
  ['X3_dispHigh', 'X3', '板块离散度高才轮动'],
  ['X3_corrLow', 'X3', '板块相关低才轮动'],
  ['X4_tierDefRotate', 'X4', '宏观偏防守才轮动（1950–2023）'],
  ['X5_momLowVol', 'X5', '动量前 5 中取低波 3 个'],
  ['X6_skipHot', 'X6', '剔除上月涨幅最大者'],
  ['X7_partial', 'X7', '每月只向目标走 1/3'],
  ['X7_core50', 'X7', '一半大盘 + 一半动量'],
  ['X8_dual', 'X8', '双动量：板块跑输国库券的那份放现金'],
  ['X10_earlyBear', 'X10', '早熊才轮动'],
]
const explore = EXPLORE.map(([id, group, label]) => {
  const x = r.explore[id]
  const k = x.kf
  const e = x.etf
  return {
    id, group, label,
    cagr: round(k.cagr), maxDd: round(k.maxDd), sharpe: round(k.sharpe, 3),
    dSharpeS1: round(k.dSharpe_S1, 3), dCagrMkt: round(k.dCagr_MKT), dMaxDdMkt: round(k.dMaxDd_MKT),
    etfDCagrSpy: e ? round(e.dCagr_SPY) : null, etfDMaxDdSpy: e ? round(e.dMaxDd_SPY) : null,
    etfPost2011DCagrSpy: e ? round(e.post2011dCagr_SPY) : null,
  }
})

const st = r.explore.X12_states
const ann = (g) => Object.entries(g).filter(([k]) => k !== 'label').map(([name, v]) => ({ name, months: v.months, annualized: round(v.annualized) }))
const states = { bear24: ann(st.bear24), ma10: ann(st.ma10), disp: ann(st.disp), tier: ann(st.tier) }

const d = r.explore.X9_dollar.rows
const dollar = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { cagr: round(v.full.cagr), maxDd: round(v.full.maxDd), post2014: round(v.post2014.cagr) }]))

const out = {
  id: 'L-073',
  date: '2026-11-30',
  prereg: r.prereg,
  windows: { main: r.windows.main, etf: r.windows.etf },
  main, etf,
  rotateMonths: r.main.rotateMonths,
  gates: r.gates,
  verdict: { C1: '证伪：不通过', C2: '证伪：不通过' },
  failed: Object.fromEntries(Object.entries(r.gates).map(([k, g]) => [k, Object.entries(g).filter(([, v]) => !v).map(([n]) => n)])),
  lag: Object.fromEntries(Object.entries(r.lag.stats).map(([k, v]) => [k, row(v)])),
  placebo: { C1: round(r.placebo.C1.pHolm, 3), C2: round(r.placebo.C2.pHolm, 3) },
  g5: { C1: { year: r.g5.C1.yearVsS1, sharpeC: round(r.g5.C1.sharpeC, 3), sharpeS1: round(r.g5.C1.sharpeS1, 3) },
        C2: { year: r.g5.C2.yearVsMkt, cagrC: round(r.g5.C2.cagrC), cagrMkt: round(r.g5.C2.cagrMkt) } },
  explore, states, dollar,
  current: r.etf.current,
}
for (const k of ['C1', 'C2']) {
  if (!r.verdict[k].startsWith('证伪')) throw new Error(`判定与卡片文案不符：${k} ${r.verdict[k]}`)
}
writeFileSync(join(repo, 'src/features/strategy-lab/data/divergent-rotation.json'), JSON.stringify(out, null, 1) + '\n')
console.log('wrote divergent-rotation.json')
