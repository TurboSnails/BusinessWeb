// 朋友 Train 提醒创业板组规则 Y1（择时 + B+KD10）的纯 JS 移植，供 L-123 前推并行记录（y1-parallel.mjs）使用。
// 原版：train/notes-site/src/lib/kd10-signals.ts（kd10Signals、bullLookup）与 macd-signals.ts（MACD_WARMUP、windowBounds），
// 2026-12-01 版（SHA-256 dac5741b…，L-122 回测用的同一份）。数据工作流不装 npm 依赖、不能直接加载 TS，所以逐字移植，只去掉类型标注；
// 唯一的增加是返回值多一个 pendingSell（买入当天触发卖出、挂到下一交易日开盘），原版算出来但不返回，记录当日信号需要它。
// scripts/etf-timing-kd10.test.mjs 用 esbuild 打包 TS 原版，在随机日线与真实日线上断言两边的信号、持仓、挂单完全相同。
// 规则（与原版注释一致）：
// - 择时为牛市时，空仓出现 ① MACD(12,26,9) 金叉，或 ② 收盘由 10 日线下/平 站上 10 日线 且 KDJ(9,3,3) 的 K−D ≥ 5.3 → 下一交易日开盘买入；择时为熊市时不开新仓。
// - 持仓时 MACD 死叉，或 当天择时为熊市 且收盘跌破 10 日线 → 当日收盘卖出；买入当天触发（T+1 不能卖）则下一交易日开盘卖出。
// - 择时缺数据按牛市处理；某日无比值时沿用之前最近一天。前 warmup 根只用于预热指标，不产生买卖。
// 历史统计，不构成投资建议。

export const MACD_WARMUP = 120
export const KD10_THRESHOLD = 5.3

/** 与 macd-signals.ts 的 windowBounds 相同 */
export function windowBounds(bars, warmup, window) {
  if (!window) return [warmup, bars.length - 1]
  let lo = bars.findIndex((bar, i) => i >= warmup && bar.date >= window.from)
  if (lo < 0) lo = bars.length
  let hi = -1
  for (let i = bars.length - 1; i >= 0; i--) if (bars[i].date <= window.to) { hi = i; break }
  return [lo, hi]
}

/**
 * bars：[{date, open, high, low, close}] 升序；bullOf(date) → true / false / undefined（无数据，按牛市）。
 * 返回 { signals, holding, pendingBuy, pendingSell }；signals 每条 { date, side, price, signalDate, reason, ret?, forced? }。
 */
export function kd10Signals(bars, bullOf, { warmup = MACD_WARMUP, window } = {}) {
  const signals = []
  const n = bars.length
  if (!n) return { signals, holding: false }
  // MACD(12,26,9)
  const gold = [], dead = []
  let emaFast = bars[0].close, emaSlow = bars[0].close, dea = 0, prior
  for (let i = 0; i < n; i++) {
    if (i) { emaFast += 2 / 13 * (bars[i].close - emaFast); emaSlow += 2 / 27 * (bars[i].close - emaSlow) }
    const dif = emaFast - emaSlow; dea += 2 / 10 * (dif - dea)
    gold.push(!!prior && prior[0] <= prior[1] && dif > dea); dead.push(!!prior && prior[0] >= prior[1] && dif < dea)
    prior = [dif, dea]
  }
  // 10 日线上下、KDJ(9,3,3) 的 K−D
  const above = [], below = [], kd = []
  let sum = 0, k = 50, d = 50
  for (let i = 0; i < n; i++) {
    sum += bars[i].close; if (i >= 10) sum -= bars[i - 10].close
    const ma = i >= 9 ? sum / 10 : NaN
    // 收盘恰好等于均线时算「不在线上也不在线下」；浮点求和有微小误差，按相对 1e-9 视为相等（与原版一致）
    const eps = Math.abs(bars[i].close) * 1e-9
    above.push(i >= 9 && bars[i].close > ma + eps); below.push(i >= 9 && bars[i].close < ma - eps)
    let hi = -Infinity, lo = Infinity
    for (let j = Math.max(0, i - 8); j <= i; j++) { hi = Math.max(hi, bars[j].high); lo = Math.min(lo, bars[j].low) }
    const rsv = hi > lo ? 100 * (bars[i].close - lo) / (hi - lo) : 50
    k = (2 * k + rsv) / 3; d = (2 * d + k) / 3; kd.push(k - d)
  }
  const [lo, hi] = windowBounds(bars, warmup, window)
  let holding = false, entry = 0, entryIndex = -1
  let pending
  const exitReason = (i, bull) => dead[i] ? '死叉' : bull === false && below[i] ? '熊市破10日线' : undefined
  for (let i = 0; i <= hi; i++) {
    const bar = bars[i]
    if (pending) {
      if (pending.side === 'buy') { holding = true; entry = bar.open; entryIndex = i }
      else holding = false
      signals.push({ date: bar.date, side: pending.side, price: bar.open, signalDate: bars[i - 1].date, reason: pending.reason, ...(pending.side === 'sell' && entry > 0 ? { ret: bar.open / entry - 1 } : {}) })
      pending = undefined
    }
    if (i < lo) continue
    if (window && i === hi) {
      if (holding) { holding = false; signals.push({ date: bar.date, side: 'sell', price: bar.close, signalDate: bar.date, reason: '期末平仓', ret: entry > 0 ? bar.close / entry - 1 : undefined, forced: true }) }
      break
    }
    const bull = bullOf(bar.date)
    if (holding) {
      const why = exitReason(i, bull)
      if (!why) continue
      if (entryIndex === i) pending = { side: 'sell', reason: why }
      else { holding = false; signals.push({ date: bar.date, side: 'sell', price: bar.close, signalDate: bar.date, reason: why, ret: entry > 0 ? bar.close / entry - 1 : undefined }) }
      continue
    }
    if (bull === false) continue
    if (gold[i]) pending = { side: 'buy', reason: '金叉' }
    else if (i > 0 && above[i] && !above[i - 1] && kd[i] >= KD10_THRESHOLD) pending = { side: 'buy', reason: '站上10日线' }
  }
  return {
    signals, holding,
    pendingBuy: !window && pending?.side === 'buy' ? { signalDate: bars.at(-1).date, reason: pending.reason } : undefined,
    // 移植版增加：最后一根买入当天触发卖出，挂到下一交易日开盘（原版不返回）
    pendingSell: !window && pending?.side === 'sell' ? { signalDate: bars.at(-1).date, reason: pending.reason } : undefined,
  }
}

/** 把择时比值点做成按日期查询：某日无点时沿用之前最近一天；均线未形成或无数据返回 undefined。points: [{date, bull: boolean|null}] */
export function bullLookup(points) {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  return (date) => {
    let lo = 0, hi = sorted.length - 1, found = -1
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (sorted[mid].date <= date) { found = mid; lo = mid + 1 } else hi = mid - 1 }
    const bull = found < 0 ? null : sorted[found].bull
    return bull === null ? undefined : bull
  }
}

/** strategies.mjs 的 ratioTiming 结果（Map date → boolean）→ bullLookup（L-122 run.mjs 的 toPoints 写法） */
export const bullFromTiming = (timing) => bullLookup([...timing].map(([date, bull]) => ({ date, bull })))

/**
 * 信号列表 → 逐日权益（L-122 SPEC 第 2 节统一记账，照抄 run.mjs 的 equityFromSignals，只保留固定成本）：
 * 满仓进出；买入 units = cash·(1 − c) ÷ 成交价，卖出 cash = units·成交价·(1 − c)；每日按收盘记权益。
 */
export function equityFromSignals(bars, signals, cost = 0.001) {
  const at = new Map(bars.map((b, i) => [b.date, i]))
  const byI = new Map()
  for (const s of signals) { const i = at.get(s.date); if (i == null) throw new Error('信号日期不在日线里'); if (!byI.has(i)) byI.set(i, []); byI.get(i).push(s) }
  let cash = 1, units = 0
  const eq = new Array(bars.length), pos = new Array(bars.length)
  for (let i = 0; i < bars.length; i++) {
    for (const s of byI.get(i) ?? []) {
      if (s.side === 'buy' && !units) { units = cash * (1 - cost) / s.price; cash = 0 }
      else if (s.side === 'sell' && units) { cash = units * s.price * (1 - cost); units = 0 }
    }
    eq[i] = units ? units * bars[i].close : cash; pos[i] = units ? 1 : 0
  }
  return { eq, pos }
}
