// 第二种实现（Node，与 rescore.py 不共用代码）：先为每只证券拼出一条连续价格线，再按「股数 × 价格」算组合净值；
// 回撤用「之后的最低点 ÷ 当时净值」倒序算；β 用原始矩公式。只核对现组合的关键数字。
// 用法：node scripts/verify.mjs（在本目录下运行）
import { readFileSync, writeFileSync } from 'node:fs'

const cfg = JSON.parse(readFileSync('scripts/config-current.json', 'utf8'))
const main = JSON.parse(readFileSync('outputs/rescore.json', 'utf8'))
const [head, ...lines] = readFileSync('inputs/daily_adjclose.csv', 'utf8').trim().split('\n').map(l => l.split(','))
const col = Object.fromEntries(head.map((h, i) => [h, i]))
const table = lines.filter(l => l[col.SPY] !== '' && l[0] <= cfg.end)
const day = table.map(l => l[0])
const N = day.length
const px = t => table.map(l => (l[col[t]] === '' ? NaN : Number(l[col[t]])))
const names = Object.keys(cfg.holdings)
const price = Object.fromEntries([...new Set([...names, ...Object.values(cfg.pureProxy), 'SPY', 'QQQ'])].map(t => [t, px(t)]))
// 缺价日沿用上一根
const filled = Object.fromEntries(Object.entries(price).map(([t, p]) => { let last = NaN; return [t, p.map(v => (last = Number.isNaN(v) ? last : v))] }))
const move = (t, i) => (Number.isNaN(price[t][i]) || Number.isNaN(filled[t][i - 1]) ? null : filled[t][i] / filled[t][i - 1])

function beta(t, b) {
  let n = 0, sx = 0, sy = 0, sxy = 0, sxx = 0, seen = 0
  for (let i = 1; i < N; i++) {
    const y = move(t, i), x = move(b, i)
    if (y === null || x === null || ++seen <= 40) continue
    n++; sx += x; sy += y; sxy += x * y; sxx += x * x
  }
  return (n * sxy - sx * sy) / (n * sxx - sx * sx)
}
const line = step => { const out = [1]; for (let i = 1; i < N; i++) out.push(out[i - 1] * step(i)); return out }
const scaled = (b, k) => i => { const m = move(b, i); return m === null ? null : 1 + k * (m - 1) }
const betas = Object.fromEntries(names.map(t => [t, beta(t, cfg.pureProxy[t])]))
const lineOf = {
  replay: t => {
    const b = cfg.replayProxy[t], k = betas[t]
    return line(i => move(t, i) ?? (b ? scaled(b, k)(i) ?? (cfg.noQqqFallback.includes(t) ? 1 : scaled('QQQ', k)(i)) : 1) ?? 1)
  },
  pure: t => line(i => scaled(cfg.pureProxy[t], betas[t])(i) ?? 1),
  real: t => line(i => move(t, i) ?? (cfg.realProxy[t] ? move(cfg.realProxy[t], i) : 1) ?? 1),
}
const value = Object.fromEntries(names.map(t => [t, cfg.holdings[t] * filled[t][N - 1]]))
const total = Object.values(value).reduce((a, b) => a + b, cfg.cash)

function nav(lines, weights, from, to, monthly) {
  const a = day.findIndex(d => d >= from), z = day.findLastIndex(d => d <= to)
  let units = {}, cash = 1
  const buy = (v, i) => { cash = v; for (const t in weights) { units[t] = v * weights[t] / lines[t][i]; cash -= v * weights[t] } }
  const worth = i => Object.keys(units).reduce((s, t) => s + units[t] * lines[t][i], cash)
  buy(1, a)
  const out = [1]
  for (let i = a + 1; i <= z; i++) {
    // 当月第一个交易日按上一收盘调回；L-142 的真实回测窗口首日不额外调仓（净值相同，不影响结果）
    if (monthly && i - 1 > a && day[i].slice(0, 7) !== day[i - 1].slice(0, 7)) buy(worth(i - 1), i - 1)
    out.push(worth(i))
  }
  const years = (Date.parse(day[z]) - Date.parse(day[a])) / 86400000 / 365.25
  let low = Infinity, mdd = 0
  for (let i = out.length - 1; i >= 0; i--) { low = Math.min(low, out[i]); mdd = Math.min(mdd, low / out[i] - 1) }
  return { cagr: (out.at(-1) ** (1 / years) - 1) * 100, mdd: mdd * 100 }
}
const w = Object.fromEntries(names.map(t => [t, value[t] / total]))
const linesFor = kind => Object.fromEntries(names.map(t => [t, lineOf[kind](t)]))
const spy = { SPY: filled.SPY }
const real = nav(linesFor('real'), w, cfg.realStart, cfg.end, true)
const pure = nav(linesFor('pure'), w, '2001-08-01', cfg.end, true)
const replay = linesFor('replay')
const worst = names.reduce((s, t) => {
  let low = Infinity, m = 0
  for (let i = N - 1; i >= 0; i--) if (!Number.isNaN(price[t][i])) { low = Math.min(low, price[t][i]); m = Math.min(m, low / price[t][i] - 1) }
  return s + w[t] * m
}, 0) * 100
const rows = [
  ['真实价格回测 年化', real.cagr, main.real.portfolio.cagr], ['真实价格回测 最大回撤', real.mdd, main.real.portfolio.mdd],
  ['SPY 同窗口 年化', nav(spy, { SPY: 1 }, cfg.realStart, cfg.end, false).cagr, main.real.spy.cagr],
  ['纯 β 年化', pure.cagr, main.pureBeta.portfolio.cagr], ['纯 β 最大回撤', pure.mdd, main.pureBeta.portfolio.mdd],
  ['SPY 长窗口 年化', nav(spy, { SPY: 1 }, '2001-08-01', cfg.end, false).cagr, main.pureBeta.spy.cagr],
  ['SPY 长窗口 最大回撤', nav(spy, { SPY: 1 }, '2001-08-01', cfg.end, false).mdd, main.pureBeta.spy.mdd],
  ...main.crises.map(c => [c.label + ' 最深', nav(replay, w, c.start, c.end, false).mdd, c.mdd]),
  ['同时跌到各自最深', worst, main.simultaneousWorst],
]
let bad = 0
const text = rows.map(([k, a, b]) => { const ok = Math.abs(a - b) <= 0.0501; if (!ok) bad++; return `${ok ? '一致' : '不一致'}  ${k}：第二实现 ${a.toFixed(3)}，主脚本 ${b}` }).join('\n')
writeFileSync('outputs/verify.log', text + '\n')
console.log(text)
process.exit(bad ? 1 : 0)
