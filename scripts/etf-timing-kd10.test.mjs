// L-123：Y1 规则的 JS 移植（scripts/research/etf-strategy-oos/kd10.mjs）与 Train TS 原版（kd10-signals.ts）逐笔一致。
// 用 esbuild 打包 TS 原版（本地与装了依赖的 CI 都有；数据工作流不跑测试），在随机日线与 L-095 真实日线（影子运行同一种比例复权合成）上比对。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { bullFromTiming, bullLookup, equityFromSignals, kd10Signals } from './research/etf-strategy-oos/kd10.mjs'
import { ratioTiming, frozenTimingGold, timingGold } from './research/etf-strategy-oos/strategies.mjs'
import { proportionalFromPair } from './lib/proportional-adjust.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
let TS = null, why = ''
try {
  const { build } = await import('esbuild')
  const entry = `export { kd10Signals, bullLookup } from '${root}train/notes-site/src/lib/kd10-signals'\nexport { macdCloseSignals as executableSignals } from '${root}src/features/etf-signal-plans/macd-signals'\nexport { macdCloseSignals } from '${root}train/notes-site/src/lib/macd-signals'\n`
  const { outputFiles } = await build({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' })
  TS = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
} catch (e) { why = `esbuild 或 Train 源码不可用：${e.message}` }
const skip = TS ? false : why

/** 比较原版返回值（signals / holding / pendingBuy）；移植版多出的 pendingSell 单独核对 */
function same(js, ts, label) {
  assert.deepEqual(js.signals, ts.signals, `${label} signals`)
  assert.equal(js.holding, ts.holding, `${label} holding`)
  assert.deepEqual(js.pendingBuy, ts.pendingBuy, `${label} pendingBuy`)
}

// ---------------------------------------------------------------- 随机日线：带跳空、十字星、平盘，择时含缺口与熊市
function walk(n, seed) {
  let s = seed >>> 0
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
  const out = []; let px = 1 + rnd()
  for (let i = 0; i < n; i++) {
    const date = new Date(Date.UTC(2015, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
    const open = px * (1 + (rnd() - 0.5) * 0.03)
    const close = rnd() < 0.03 ? open : open * (1 + (rnd() - 0.5) * 0.05)
    const high = Math.max(open, close) * (1 + rnd() * 0.02), low = Math.min(open, close) * (1 - rnd() * 0.02)
    out.push({ date, open, high, low, close }); px = close
  }
  return out
}

test('随机日线：信号、持仓、挂单与 TS 原版完全相同（含 window 回测写法）', { skip }, () => {
  let sigs = 0, kdBuys = 0, bearExits = 0, pendSell = 0
  for (let seed = 1; seed <= 60; seed++) {
    const bars = walk(400 + seed * 7, seed), bench = walk(bars.length, seed + 1000)
    const timing = ratioTiming(bars.filter((_, i) => i % 11 !== 5), bench) // 人为挖掉一些日子，检验「沿用最近一天」
    const points = [...timing].map(([date, bull]) => ({ date, bull }))
    for (const cut of [bars.length, bars.length - 1, bars.length - 3]) {
      const b = bars.slice(0, cut)
      const js = kd10Signals(b, bullLookup(points)), ts = TS.kd10Signals(b, TS.bullLookup(points))
      same(js, ts, `seed ${seed} cut ${cut}`)
      if (cut === bars.length) { sigs += js.signals.length; kdBuys += js.signals.filter((x) => x.reason === '站上10日线').length; bearExits += js.signals.filter((x) => x.reason === '熊市破10日线').length }
    }
    const window = { from: bars[200].date, to: bars[bars.length - 20].date }
    same(kd10Signals(bars, bullFromTiming(timing), { window }), TS.kd10Signals(bars, TS.bullLookup(points), { window }), `seed ${seed} window`)
    // 无择时（全按牛市）
    same(kd10Signals(bars, () => undefined), TS.kd10Signals(bars, () => undefined), `seed ${seed} no-timing`)
  }
  assert.ok(sigs > 500 && kdBuys > 20 && bearExits > 20, `样本覆盖不足：${sigs} / ${kdBuys} / ${bearExits}`)
  // 移植版多出的 pendingSell / 已有的 pendingBuy：逐根截断，挂单必须在下一根变成同原因的开盘成交
  for (const seed of [3, 17, 41]) {
    const bars = walk(700, seed), timing = ratioTiming(bars, walk(700, seed + 1000)), bull = bullFromTiming(timing)
    for (let cut = 130; cut < bars.length; cut++) {
      const r = kd10Signals(bars.slice(0, cut), bull)
      const pend = r.pendingSell ?? r.pendingBuy
      if (!pend) continue
      if (r.pendingSell) pendSell++
      const next = kd10Signals(bars.slice(0, cut + 1), bull).signals.at(-1)
      assert.deepEqual([next.side, next.date, next.signalDate, next.reason, next.price], [r.pendingSell ? 'sell' : 'buy', bars[cut].date, bars[cut - 1].date, pend.reason, bars[cut].open])
    }
  }
  assert.ok(pendSell > 0, '没有覆盖到买入当天触发卖出的情形')
})

// ---------------------------------------------------------------- 真实日线：L-095 快照的不复权 + 前复权，按影子运行的 proportionalFromPair 合成
const RAW_GZ = `${root}docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz`
test('真实日线（76 只冻结名单，影子运行同一种比例复权）：与 TS 原版逐笔一致，统一记账与 macdCloseSignals ≡ timingGold 的写法一致', { skip: skip || (!fs.existsSync(RAW_GZ) && '缺 L-095 快照') }, () => {
  const RAW = JSON.parse(zlib.gunzipSync(fs.readFileSync(RAW_GZ)).toString('utf8'))
  const kl = (code, fqt) => RAW.kline[`${code}_fqt${fqt}`]?.map(([date, open, close, high, low]) => ({ date, open, close, high, low }))
  const EV = JSON.parse(fs.readFileSync(`${root}scripts/research/etf-strategy-oos/adjust-events.json`, 'utf8'))
  const adj = (code) => proportionalFromPair(kl(code, 0), kl(code, 1), { splits: EV.splits?.[code] ?? [] })
  const universe = JSON.parse(fs.readFileSync(`${root}scripts/research/etf-strategy-oos/universe.json`, 'utf8')).items
  const div = adj('510880'), tCyb = ratioTiming(adj('159915'), div), tHs = ratioTiming(adj('510300'), div)
  const pts = [...tCyb].map(([date, bull]) => ({ date, bull }))
  let n = 0, total = 0, kdBuys = 0
  for (const { code } of universe) {
    if (!kl(code, 0) || !kl(code, 1)) continue
    const bars = adj(code)
    const js = kd10Signals(bars, bullFromTiming(tCyb)), ts = TS.kd10Signals(bars, TS.bullLookup(pts))
    same(js, ts, code)
    // 统一记账：L 的信号按同一套记账得到的权益与 timingGold 逐日一致（L-122 CLARIFY-1 第 4 条的核对，在影子日线上重做）
    const g = frozenTimingGold(bars, tHs), e = equityFromSignals(bars, TS.macdCloseSignals(bars, { bull: TS.bullLookup([...tHs].map(([date, bull]) => ({ date, bull }))) }).signals)
    for (let i = 0; i < bars.length; i++) assert.ok(Math.abs(g.eq[i] / e.eq[i] - 1) < 1e-12 && g.pos[i] === e.pos[i], `${code} ${bars[i].date} 记账`)
    const current = timingGold(bars, tHs)
    const plan = TS.executableSignals(bars, { bull: TS.bullLookup([...tHs].map(([date, bull]) => ({ date, bull }))) })
    const actual = equityFromSignals(bars, plan.signals)
    for (const signal of plan.signals) assert.ok(signal.date > signal.signalDate)
    assert.deepEqual(actual.pos, current.pos)
    assert.deepEqual(actual.eq, current.eq)
    n++; total += js.signals.length; kdBuys += js.signals.filter((x) => x.reason === '站上10日线').length
  }
  assert.ok(n >= 70, `只比到 ${n} 只`)
  assert.ok(total > 4000 && kdBuys > 1000, `${total} / ${kdBuys}`)
})

test('bullLookup：沿用最近一天；无读数（null / 早于第一天）返回 undefined', () => {
  const f = bullLookup([{ date: '2026-01-05', bull: true }, { date: '2026-01-02', bull: null }, { date: '2026-01-07', bull: false }])
  assert.equal(f('2026-01-01'), undefined)
  assert.equal(f('2026-01-02'), undefined)
  assert.equal(f('2026-01-06'), true)
  assert.equal(f('2026-01-07'), false)
  assert.equal(f('2027-01-01'), false)
})
