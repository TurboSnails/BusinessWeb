// L-095 / L-154 的 ETF 比例复权（execution-audit-cn-2026-11-30/run.py etf_events + build_P 的 JS 版，
// 与 etf-adjust-audit-2026-11-30/audit.mjs events/buildP 同一算法）。四价（开高低收）同一变换：
//   g_t = g_{t-1}/C_{t-1} · (C_t·m_t + D_t)，开高低同理；末日锚定为不复权价。拆分作用日取折算日起 5 个交易日内
//   「按折算比例折算后开盘价相对前收最接近不变」的那天。基数 > 0，所以原价的 high ≥ max(open, close) 在变换后保持。

/** @param {Array<[string, number, number, number, number]>} kline  [日, 开, 收, 高, 低]（东财不复权，kline.<code>_fqt0） */
export const rawBarsOf = kline => kline.map(([date, open, close, high, low]) => ({ date, open, close, high, low }))

/** @param {{dividends: Array<{ex:string, per10:number}>, splits: Array<{date:string, ratio:string}>}} fhsp */
export function etfEvents(bars, fhsp) {
  const dates = bars.map(b => b.date)
  const onOrAfter = d => dates.findIndex(x => x >= d)
  const divs = []
  for (const x of fhsp?.dividends ?? []) {
    const i = onOrAfter(x.ex)
    if (i > 0) divs.push({ idx: i, D: x.per10 / 10, ex: x.ex })
  }
  const splits = []
  for (const s of fhsp?.splits ?? []) {
    const m = /^([\d.]+):([\d.]+)$/.exec(s.ratio)
    if (!m) continue
    const k = Number(m[2]) / Number(m[1])
    const i = onOrAfter(s.date)
    if (i <= 0) continue
    let j = i, best = Infinity
    for (let x = i; x < Math.min(bars.length, i + 5); x++) {
      const e = Math.abs(Math.log(bars[x].open * k / bars[x - 1].close))
      if (e < best) { best = e; j = x }
    }
    splits.push({ idx: j, k, date: s.date, actDate: bars[j].date })
  }
  return { divs, splits }
}

/** 比例复权，返回与 bars 等长的 {date, open, high, low, close} */
export function buildP(bars, { divs, splits }) {
  const n = bars.length
  const D = new Array(n).fill(0), M = new Array(n).fill(1)
  for (const d of divs) D[d.idx] += d.D
  for (const s of splits) M[s.idx] *= s.k
  const g = new Array(n).fill(1), go = new Array(n), gh = new Array(n), gl = new Array(n)
  go[0] = bars[0].open / bars[0].close; gh[0] = bars[0].high / bars[0].close; gl[0] = bars[0].low / bars[0].close
  for (let t = 1; t < n; t++) {
    const base = g[t - 1] / bars[t - 1].close
    g[t] = base * (bars[t].close * M[t] + D[t])
    go[t] = base * (bars[t].open * M[t] + D[t])
    gh[t] = base * (bars[t].high * M[t] + D[t])
    gl[t] = base * (bars[t].low * M[t] + D[t])
  }
  const s = bars[n - 1].close / g[n - 1]
  return bars.map((b, t) => ({ date: b.date, open: go[t] * s, high: gh[t] * s, low: gl[t] * s, close: g[t] * s }))
}

/** 一只 ETF 从原始 kline 到复权四价 */
export function adjustEtf(code, raw) {
  const bars = rawBarsOf(raw.kline[`${code}_fqt0`])
  const ev = etfEvents(bars, raw.fhsp[code])
  return { raw: bars, adj: buildP(bars, ev), events: ev }
}
