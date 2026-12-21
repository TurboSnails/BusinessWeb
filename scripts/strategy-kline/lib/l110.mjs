// L-110「红利低波动态底仓 + 沪深 300 影子择时」K 线导出的纯计算（不写文件；写文件见 ../export-l110.mjs）。
// 历史条目 = L-154（three-strategies-2026-12-16/run.py lowvol() simulate normal/base，LV-F2 修正版）的 JS 同构：
//   死叉改为下一交易日收盘卖出、按漂移后的实际权重收费、两腿每日恢复目标；年费 0.2%（两腿各 /252）、现金 1.5%/252、单边 0.1%。
// 前推条目 = 原 L-110 冻结规则（金叉次日收盘买、死叉当日收盘卖、按仓位变化收费），读 public/data/lv-timing-forward/l110.json，不与修正版拼接。
// 输入：研究原始 data-raw/erp-timing-cn/raw 不入库，本机也没有；用仓库内已冻结的同源序列重建
//   （L-056 inputs-clean ≤2010-12-31、L-018 inputs 2011 至 2026-11-25、L-062 inputs-extra 尾段与 H20269），并以研究公布值对账。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ROOT } from './envelope.mjs'
import { macdCross, bullFlags, erpIndex, erpAt, zSeries, derive, ledger, spansOf, WEIGHTS, col } from '../../lib/lv-timing-forward.mjs'

export const FILES = {
  clean: 'docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json',
  l018: 'docs/research/etf-volume-2026-11-25/inputs.json',
  extra: 'docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json',
  results: 'docs/research/three-strategies-2026-12-16/results.json',
  forward: 'public/data/lv-timing-forward/l110.json',
}
export const SHA256 = {
  clean: '353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0',
  l018: '3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5',
  extra: '8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df',
}
/** git show 2577f4645:public/data/equity-bond-spread.json 的 blob 对象号与内容摘要（冻结；不可变对象） */
export const ERP_OBJECT = { commit: '2577f4645', path: 'public/data/equity-bond-spread.json', blob: 'cc78a5be8343c32d4b2d1359ad16202e87b6441d', sha256: '35ec620cdcef1cdeec2ff30aa77357cd1edcfbb4688977d7fc537886bad172bf' }

export const END = '2026-11-27'
export const START_DAY = '2014-01-02'
export const COST = 0.001
export const FEE_ANNUAL = 0.002
export const RF = 0.015 / 252
export const FEE = 0.002 / 252
const FAKE = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01'])

const sha256 = buf => createHash('sha256').update(buf).digest('hex')
export const sha12 = buf => sha256(buf).slice(0, 12)

function readFrozen(root, key) {
  const buf = fs.readFileSync(path.join(root, FILES[key]))
  if (SHA256[key] && sha256(buf) !== SHA256[key]) throw new Error(`${FILES[key]} 摘要与冻结值不符`)
  return { buf, json: JSON.parse(buf) }
}

/** git 对象读取（只读）；对象号与内容摘要都核对 */
export function readErpObject(root = ROOT) {
  const o = ERP_OBJECT
  let blob, buf
  try {
    blob = execFileSync('git', ['rev-parse', `${o.commit}:${o.path}`], { cwd: root, encoding: 'utf8' }).trim()
    buf = execFileSync('git', ['show', `${o.commit}:${o.path}`], { cwd: root, maxBuffer: 1 << 28 })
  } catch (e) {
    throw new Error(`读不到 git 对象 ${o.commit}:${o.path}（浅克隆需要先 git fetch --unshallow）：${e.message}`)
  }
  if (blob !== o.blob || sha256(buf) !== o.sha256) throw new Error(`git 对象 ${o.commit}:${o.path} 与冻结摘要不符`)
  return { rows: JSON.parse(buf).rows, blob, sha: o.sha256 }
}

/** execution-audit run.py splice() 的 JS 同构：L-056 clean + L-018 中段 + L-062 尾段 */
export function splice(code, { clean, l018, extra }) {
  const a = clean.series[code].map(r => [r[0], r[1]])
  const src = (l018.targets[code] ?? l018.timing[code]).rows
  const b = src.filter(r => r[0] >= '2004-12-31' && r[0] <= '2010-12-31' && r[0] !== '2008-01-01').map(r => [r[0], r[1]])
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${code}：L-056 与 L-018 的 2010 年前序列不一致`)
  const mid = src.filter(r => r[0] > '2010-12-31' && r[0] <= '2026-11-25' && !FAKE.has(r[0])).map(r => [r[0], r[1]])
  const midMap = new Map(mid)
  const tail = extra.tail.series[code].map(r => [r[0], r[1]])
  for (const [d, c] of tail) if (d <= '2026-11-25' && midMap.get(d) !== c) throw new Error(`${code} ${d} 尾段与 L-018 不一致`)
  return [...a, ...mid, ...tail.filter(([d]) => d > '2026-11-25' && d <= END)]
}

/** 载入全部冻结输入，重建日历与五条序列 */
export function loadInputs(root = ROOT) {
  const clean = readFrozen(root, 'clean'), l018 = readFrozen(root, 'l018'), extra = readFrozen(root, 'extra')
  const inp = { clean: clean.json, l018: l018.json, extra: extra.json }
  const dedupe = rows => [...new Map(rows).entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))
  const px = dedupe(splice('000300', inp)), div = dedupe(splice('000922', inp))
  const tr = new Map(splice('H00300', inp)), pxMap = new Map(px), divMap = new Map(div)
  const cal = px.map(r => r[0])
  for (const d of cal) if (!tr.has(d) || !divMap.has(d)) throw new Error(`${d}：H00300 或 000922 缺收盘`)
  const lvRows = extra.json.lowvol.rows.filter(r => r[0].slice(5) !== '01-01')
  const lv = new Map(lvRows.map(r => [r[0], Number(r[1])]))
  const lvSeries = []
  let last = null
  for (const d of cal) { if (lv.has(d)) last = lv.get(d); lvSeries.push(last) }
  const erp = readErpObject(root)
  return {
    cal, px: cal.map(d => pxMap.get(d)), div: cal.map(d => divMap.get(d)), tr: cal.map(d => tr.get(d)), lv: lvSeries,
    lvRaw: new Map(lvRows.map(r => [r[0], Number(r[1])])), erp,
    full: { clean: sha256(clean.buf), l018: sha256(l018.buf), extra: sha256(extra.buf) },
    shas: { clean: sha12(clean.buf), l018: sha12(l018.buf), extra: sha12(extra.buf), erp: erp.sha.slice(0, 12) },
    files: { clean: FILES.clean, l018: FILES.l018, extra: FILES.extra },
  }
}

/** 股债息差 z（按 ERP 行滚动 750，至少 375）按日 ffill 到交易日历；z ≥ 1 → 0.7，> −1 → 0.5，否则 0.3（NaN 比较为假，得 0.3，与 numpy 一致） */
export function weightSeries(erpRows, cal) {
  const idx = erpIndex(erpRows)
  const z = cal.map(d => erpAt(idx, d)?.z ?? null)
  const w = z.map(v => (v !== null && v >= 1 ? 0.7 : v !== null && v > -1 ? 0.5 : 0.3))
  const wShift = [NaN, ...w.slice(0, -1)]
  return { z, w, wShift }
}

/** 修正版影子仓位：持仓遇死叉，下一交易日收盘卖；空仓遇「牛 + 金叉」，下一交易日收盘买（_base 里 new[i] 的递推） */
export function correctedTiming(gold, dead, bull) {
  const n = gold.length
  const pos = new Array(n).fill(0)
  for (let i = 121; i < n; i++) pos[i] = pos[i - 1] ? (dead[i - 1] ? 0 : 1) : (gold[i - 1] && bull[i - 1] ? 1 : 0)
  return pos
}

/** three-strategies run.py lowvol().simulate 的同一循环；返回逐日净值与每日收盘后的实际两腿权重 */
export function simulate({ weight, timing, rlv, rhs, start, cal }) {
  let a = weight[start - 1], h = (1 - weight[start - 1]) * timing[start - 1]
  const nav = [1], lvW = [a], hsW = [h]
  let v = 1
  let turns = 0
  for (let i = start; i < cal.length; i++) {
    const l = a * (1 + rlv[i] - FEE_ANNUAL / 252)
    const t = h * (1 + rhs[i] - FEE)
    const gross = l + t + (1 - a - h) * (1 + RF)
    const x = weight[i], y = (1 - weight[i]) * timing[i]
    const turnover = Math.abs(x - l / gross) + Math.abs(y - t / gross)
    turns += turnover
    a = x; h = y
    v *= gross * (1 - COST * turnover)
    nav.push(v); lvW.push(a); hsW.push(h)
  }
  return { nav, lvW, hsW, turns }
}

const pctChange = a => a.map((v, i) => (i === 0 ? NaN : v / a[i - 1] - 1))
const r4 = x => Math.round(x * 1e4) / 1e4

/** 全套历史计算（不含包装成条目） */
export function runHistory(inp) {
  const { cal } = inp
  const closes = inp.tr
  const { gold, dead } = macdCross(closes)
  const bull = bullFlags(inp.px, inp.div)
  const timing = correctedTiming(gold, dead, bull)
  const { z, w, wShift } = weightSeries(inp.erp.rows, cal)
  const start = cal.indexOf(START_DAY)
  if (start < 1) throw new Error('日历里没有 2014-01-02')
  const rlv = pctChange(inp.lv), rhs = pctChange(closes)
  const base = simulate({ weight: wShift, timing, rlv, rhs, start, cal })
  const hold = simulate({ weight: new Array(cal.length).fill(0), timing: new Array(cal.length).fill(1), rlv, rhs, start, cal })
  const days = cal.slice(start - 1)
  return { cal, start, days, closes, gold, dead, bull, timing, z, w, wShift, base, hold, rlv, rhs }
}

/** 逐日 DIF/DEA（与 timing 条目同一递推，用于写原因） */
export function macdValues(closes) {
  const dif = [], dea = []
  let f = closes[0], s = f, e = 0
  for (let i = 0; i < closes.length; i++) {
    if (i) { f += 2 / 13 * (closes[i] - f); s += 2 / 27 * (closes[i] - s) }
    const d = f - s
    e += 0.2 * (d - e)
    dif.push(d); dea.push(e)
  }
  return { dif, dea }
}

const n4 = v => v.toFixed(4)
const n2 = v => v.toFixed(2)

/** 历史条目的交易事件：影子择时变化（买/卖沪深 300 腿）与红利低波底仓档位变化（adjust）；每日恢复目标的小额再平衡不单列 */
export function historyTrades(h, ratioAvg) {
  const { cal, start, closes, timing, wShift, z } = h
  const { dif, dea } = macdValues(closes)
  const warm = []
  const research = []
  const legsOf = i => [{ code: 'H20269', weight: round6(wShift[i]) }, { code: 'H00300', weight: round6((1 - wShift[i]) * timing[i]) }]
  const mk = (i, kind) => {
    const s = i - 1
    const bullTxt = ratioAvg[s] ? `比值 ${n4(ratioAvg[s].ratio)} 高于 20 日均值 ${n4(ratioAvg[s].avg)}（牛市）` : ''
    const zTxt = z[s] === null ? '' : `股债息差 z ${n2(z[s])}`
    const bTxt = `红利低波底仓 ${(wShift[i - 1] * 100).toFixed(0)}% → ${(wShift[i] * 100).toFixed(0)}%`
    let side, reason
    const timingChanged = timing[i] !== timing[i - 1], weightChanged = wShift[i] !== wShift[i - 1]
    if (timingChanged) {
      side = timing[i] ? 'buy' : 'sell'
      reason = timing[i]
        ? `${cal[s]} 收盘：H00300 MACD 金叉（DIF ${n4(dif[s])} 上穿 DEA ${n4(dea[s])}），${bullTxt}；${cal[i]} 收盘买入沪深 300 腿（目标 ${((1 - wShift[i]) * 100).toFixed(0)}%）。`
        : `${cal[s]} 收盘：H00300 MACD 死叉（DIF ${n4(dif[s])} 下穿 DEA ${n4(dea[s])}）；修正版推迟一个交易日，${cal[i]} 收盘才卖出沪深 300 腿。`
      if (weightChanged) reason += `同日底仓也变：${zTxt}，${bTxt}。`
    } else {
      side = 'adjust'
      reason = `${cal[s]} 收盘写下 ${zTxt}（≥ +1 → 70%，≤ −1 → 30%，其余 50%）；${cal[i]} 收盘把${bTxt}，沪深 300 腿同步按剩余仓位 × 影子择时调整。`
    }
    return {
      signal: cal[s], exec: cal[i], execAt: 'close', effective: cal[i + 1] ?? null, side,
      targetWeight: round6((1 - wShift[i]) * timing[i] + wShift[i]), legs: legsOf(i),
      price: null, rawPrice: null, status: 'filled', reason, segment: kind,
    }
  }
  for (let i = 122; i < cal.length; i++) {
    if (timing[i] === timing[i - 1] && wShift[i] === wShift[i - 1]) continue
    ;(i >= start ? research : warm).push(mk(i, i >= start ? 'research' : 'warmup'))
  }
  // 单笔：沪深 300 腿从买入收盘到卖出收盘的全收益价差，扣买卖各 0.1%，不含年费
  let buy = null
  for (const e of [...warm, ...research]) {
    if (e.side === 'buy') buy = e
    else if (e.side === 'sell' && buy) {
      const c1 = closes[cal.indexOf(buy.exec)], c2 = closes[cal.indexOf(e.exec)]
      e.ret = round6((c2 / c1) * (1 - COST) ** 2 - 1)
      buy = null
    }
  }
  const opening = timing[start - 1] ? warm.filter(e => e.side === 'buy').at(-1) : null
  return { warm, research, opening }
}

export const round6 = v => Math.round(v * 1e6) / 1e6

/** 20 日比值与均值（写原因用） */
export function ratioAvgOf(px, div) {
  const ratio = px.map((p, i) => p / div[i])
  return ratio.map((r, i) => (i < 19 ? null : { ratio: r, avg: ratio.slice(i - 19, i + 1).reduce((s, v) => s + v, 0) / 20 }))
}

/** 前推：读记录文件，复算 nav（与记录同一函数）并整理成条目所需的行 */
export function loadForward(root = ROOT) {
  const raw = fs.readFileSync(path.join(root, FILES.forward))
  const rec = JSON.parse(raw)
  return { rec, sha: sha12(raw) }
}

export { derive, ledger, spansOf, WEIGHTS, col, zSeries, r4 }

/** 拼接分片的冻结清单：每个依赖文件（或 git 对象）与最终序列各一个摘要 */
export function sourcesManifest({ seriesId, code, inp, bars }) {
  const dep = (key, role) => ({ file: FILES[key], sha256: inp.full[key], role })
  const deps = code === 'H00300'
    ? [dep('clean', '≤2010-12-31 的 H00300、000300、000922'), dep('l018', '2011 至 2026-11-25 的 H00300（targets）、000300、000922（timing）'), dep('extra', '2026-11-26 起的尾段（tail.series）')]
    : [dep('extra', 'H20269 全史（lowvol.rows）与尾段'), dep('clean', '交易日历（000300）'), dep('l018', '交易日历（000300）')]
  return {
    kind: 'strategy-kline-sources', seriesId, code, dependencies: deps,
    calendar: '沪深 300（000300）交易日历，去掉 2018-06-18 休市日行；H20269 按日历向前填充',
    finalSeries: { rows: bars.length, first: bars[0][0], last: bars.at(-1)[0], sha256: sha256(JSON.stringify(bars)), note: 'sha256 = 行情分片 bars 数组的紧凑 JSON 的 SHA-256' },
    verify: '对每个 dependencies[i].file 取字节 SHA-256 应等于 sha256；finalSeries 对分片 bars 数组重算',
  }
}

/** 复验清单：读依赖文件重算摘要，并核对给定分片的最终序列；返回问题列表（空 = 通过） */
export function verifyManifest(manifest, bars, root = ROOT) {
  const problems = []
  for (const d of manifest.dependencies) {
    let got = null
    try { got = sha256(fs.readFileSync(path.join(root, d.file))) } catch { problems.push(`${d.file} 读不到`); continue }
    if (got !== d.sha256) problems.push(`${d.file} 摘要不符`)
  }
  if (sha256(JSON.stringify(bars)) !== manifest.finalSeries.sha256) problems.push('最终序列摘要不符')
  return problems
}
