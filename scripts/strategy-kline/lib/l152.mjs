// L-152「红利低波 + 四宽基」K 线导出的纯计算（不写文件；写文件见 ../export-l152.mjs）。
// 引擎：docs/research/lowvol-broad-2026-12-16/run.py（corrected.json：2020-01-02、单边 0.1%、base）。
// 四个子账户是 L-151 规则④（timingGold 同一循环，L-154 prices() 的复权开收）；红利低波 512890 是 L-108 inputs.json.gz 的 etf.512890。
// Python 只读导出引擎的逐日输入与输出（py/l152_export.py）；这里独立重算净值与股票总暴露，再与引擎、与研究公布值对账。
import { macdLines } from './l004.mjs'
import { navStats } from './reconcile.mjs'

export const CODES = ['510300', '510500', '512100', '159915']
export const NAMES = { 510300: '沪深 300 ETF', 510500: '中证 500 ETF', 512100: '中证 1000 ETF', 159915: '创业板 ETF', 512890: '红利低波 ETF' }
export const WARMUP = 120
const round6 = v => Math.round(v * 1e6) / 1e6
const round5 = v => Math.round(v * 1e5) / 1e5

/** 引擎输入 → 逐日净值（红利低波一腿 + 四子账户，不再平衡）、股票总暴露、红利低波占比；以及对照 */
export function recompute(frame) {
  const n = frame.dates.length
  const lvn = frame.lv.map(v => v / frame.lv[0])
  const leg = c => frame.t[c].map(v => v / frame.t[c][0])
  const holdLeg = c => frame.h[c].map(v => v / frame.h[c][0])
  const legs = Object.fromEntries(CODES.map(c => [c, leg(c)]))
  const holds = Object.fromEntries(CODES.map(c => [c, holdLeg(c)]))
  const nav = new Array(n), expo = new Array(n), lvShare = new Array(n)
  const timing = new Array(n), hold = new Array(n), lvHold = new Array(n)
  for (let i = 0; i < n; i++) {
    const vl = 0.5 * lvn[i]
    let vt = 0, vp = 0, tm = 0, hd = 0
    for (const c of CODES) { const v = 0.125 * legs[c][i]; vt += v; vp += v * frame.p[c][i]; tm += legs[c][i] / 4; hd += holds[c][i] / 4 }
    const total = vl + vt
    nav[i] = total; expo[i] = (vl + vp) / total; lvShare[i] = vl / total
    timing[i] = tm; hold[i] = hd; lvHold[i] = (lvn[i] + hd) / 2
  }
  return { nav, expo, lvShare, timing, hold, lvHold, lv: lvn }
}

/** 单个子账户的买卖事件：全历史（含暖机），信号日 = 前一交易日收盘，次日开盘成交（与 timingGold 一致） */
export function legEvents(code, L, start, bull, bars) {
  const n = L.dates.length
  const { dif, dea } = macdLines(L.adjClose)
  const cross = (i) => ({
    gold: i > 0 && dif[i - 1] <= dea[i - 1] && dif[i] > dea[i],
    dead: i > 0 && dif[i - 1] >= dea[i - 1] && dif[i] < dea[i],
  })
  const n4 = v => v.toFixed(4)
  const events = []
  let buyIdx = -1
  for (let i = 1; i < n; i++) {
    if (L.pos[i] === L.pos[i - 1]) continue
    const buy = L.pos[i] === 1, s = i - 1
    const bar = bars.get(L.dates[i])
    const ev = {
      signal: L.dates[s], exec: L.dates[i], execAt: 'open', effective: L.dates[i], side: buy ? 'buy' : 'sell',
      targetWeight: buy ? 1 : 0, legs: [{ code, weight: buy ? 1 : 0 }],
      price: bar ? round5(bar[1]) : null, rawPrice: L.rawOpen[i], status: 'filled',
      reason: buy
        ? `收盘 MACD 金叉（DIF ${n4(dif[s])} 上穿 DEA ${n4(dea[s])}），沪深 300 ETF ÷ 红利 ETF 比值处于牛市环境，次日开盘买入（这是 ${code} 子账户，占初始资金 12.5%）`
        : `收盘 MACD 死叉（DIF ${n4(dif[s])} 下穿 DEA ${n4(dea[s])}），次日开盘卖出（${code} 子账户）`,
      segment: L.dates[i] >= start ? 'research' : 'warmup',
    }
    if (buy) buyIdx = i
    else if (buyIdx >= 0) {
      // 这一段持有：买入前一日收盘的子账户净值 → 卖出日净值，含买卖各 0.1%
      ev.ret = round6(L.nav[i] / L.nav[buyIdx - 1] - 1)
      ev.benchRet = round6(L.adjOpen[i] / L.adjOpen[buyIdx] - 1)
    }
    events.push(ev)
  }
  // 末根 K 线的收盘信号还没成交（i ≥ 121 才出信号，与引擎一致）
  const last = n - 1, c = cross(last)
  const pending = last >= WARMUP + 1 ? (L.pos[last] === 1 ? (c.dead ? 'sell' : null) : (c.gold && bull.get(L.dates[last]) ? 'buy' : null)) : null
  if (pending) {
    events.push({
      signal: L.dates[last], exec: null, execAt: null, effective: null, side: pending, targetWeight: pending === 'buy' ? 1 : 0,
      legs: [{ code, weight: pending === 'buy' ? 1 : 0 }], status: 'pending', segment: 'research',
      reason: pending === 'buy' ? `收盘 MACD 金叉且处于牛市环境，下一交易日开盘买入（${code} 子账户，尚未成交）` : `收盘 MACD 死叉，下一交易日开盘卖出（${code} 子账户，尚未成交）`,
    })
  }
  return { events, pending, held: L.pos[n - 1] === 1 }
}

export const stat = nav => navStats(nav)
