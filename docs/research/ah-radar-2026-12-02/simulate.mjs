#!/usr/bin/env node
// L-125 事前模拟：只用合成数据（不读任何真实行情、不读任何面板历史读数），定最低独立事件段数与判定门槛。
// 判定代码与到期判定相同：scripts/lib/ah-radar-forward.mjs（buildUnits / statistic / permutationP）。
// 确定性：固定种子。用法：node docs/research/ah-radar-2026-12-02/simulate.mjs [每格模拟次数，默认 2000]
// 结果写到同目录 simulation-results.json，并打印 SPEC §6 的表。
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addMonth, buildUnits, maxDrawdown, MMD, permutationP, rng32, statistic } from '../../../scripts/lib/ah-radar-forward.mjs'

const SIMS = Number(process.argv[2]) || 2000
const SEED = 20261202
const DAYS = 21 // 每月交易日（合成）
const WINDOW = 6 * DAYS
const PERMS = 999
const ALPHA_FIRST = 0.025 // Holm 第一步
const HORIZONS = { first: 60, extended: 96 }

// ---- 合成收益：两状态（平静 / 压力）按月马尔可夫切换的波动 + 学生 t（df 4）日收益。
// 数量级取「A 股 / 港股宽基」常识：平静年化 17%、压力 38%，压力月约占 2 成，年化漂移 +6%。不用任何真实数据校准。
const VOL = { calm: 0.17 / Math.sqrt(252), stress: 0.38 / Math.sqrt(252) }
const P_CALM_TO_STRESS = 0.06
const P_STRESS_TO_CALM = 0.25
const DRIFT = 0.06 / 252

function normal(rand) {
  let u = 0
  while (u === 0) u = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
}
/** 学生 t(4)，缩放到单位方差 */
function t4(rand) {
  const z = normal(rand)
  let chi = 0
  for (let i = 0; i < 4; i += 1) chi += normal(rand) ** 2
  return (z / Math.sqrt(chi / 4)) / Math.sqrt(2)
}
function dailyReturns(rand, months) {
  const out = new Float64Array(months * DAYS)
  let stress = rand() < 0.2
  for (let m = 0; m < months; m += 1) {
    if (m > 0) stress = stress ? rand() >= P_STRESS_TO_CALM : rand() < P_CALM_TO_STRESS
    const vol = stress ? VOL.stress : VOL.calm
    for (let d = 0; d < DAYS; d += 1) out[m * DAYS + d] = DRIFT - 0.5 * vol * vol + vol * t4(rand)
  }
  return out
}

// ---- 合成面板读数：「可比」（技术未报风险且有效 ≥ 4）按月马尔可夫；触发只在可比月里出现、带持续性；分层随机。
const P_E_TO_R = 0.15
const P_R_TO_E = 0.25 // 可比月平稳占比 0.625
const P_TRIGGER_STAY = 0.6
const TECH = [['neutral', 0.5], ['positive', 0.4], ['bottom', 0.1]]
const VALID = [[4, 0.2], [5, 0.3], [6, 0.5]]
const pick = (rand, table) => {
  let u = rand()
  for (const [v, p] of table) { if ((u -= p) < 0) return v }
  return table.at(-1)[0]
}
function signals(rand, months, triggerShare) {
  const eligibleShare = P_R_TO_E / (P_E_TO_R + P_R_TO_E)
  const x = Math.min(0.95, triggerShare / eligibleShare)
  const enter = ((1 - P_TRIGGER_STAY) * x) / (1 - x)
  const out = []
  let eligible = rand() < eligibleShare
  let trigger = false
  let month = '2026-12'
  for (let m = 0; m < months; m += 1) {
    if (m > 0) eligible = eligible ? rand() >= P_E_TO_R : rand() < P_R_TO_E
    trigger = eligible && rand() < (trigger ? P_TRIGGER_STAY : enter)
    out.push({ month, eligible, trigger, stratum: { technical: pick(rand, TECH), valid: pick(rand, VALID) } })
    month = addMonth(month, 1)
  }
  return out
}

function levels(rets) {
  const px = new Float64Array(rets.length + 1)
  px[0] = 1
  for (let i = 0; i < rets.length; i += 1) px[i + 1] = px[i] * Math.exp(rets[i])
  return px
}
const windowMdd = (px, m) => maxDrawdown(px.subarray(m * DAYS, m * DAYS + WINDOW + 1))

// ---- 备择假设：事件段窗口内每日额外漂移 −μ；μ 校准到「平均 6 个月最大回撤多 δ」
function calibrate(delta, rand) {
  const paths = Array.from({ length: 3000 }, () => dailyReturns(rand, 6))
  const meanMdd = mu => paths.reduce((s, r) => s + maxDrawdown(levels(r.map(x => x - mu))), 0) / paths.length
  const base = meanMdd(0)
  let lo = 0
  let hi = 0.01
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2
    if (meanMdd(mid) - base < delta) lo = mid
    else hi = mid
  }
  return { mu: (lo + hi) / 2, baseMdd: base }
}

function runCell({ triggerShare, mu, rand }) {
  const res = []
  const total = HORIZONS.extended + 6
  for (let s = 0; s < SIMS; s += 1) {
    const sig = signals(rand, HORIZONS.extended, triggerShare)
    const rets = dailyReturns(rand, total)
    const fullUnits = buildUnits(sig)
    if (mu > 0) {
      for (const e of fullUnits.episodes) {
        const m = sig.findIndex(x => x.month === e.month)
        for (let d = m * DAYS; d < m * DAYS + WINDOW; d += 1) rets[d] -= mu
      }
    }
    const px = levels(rets)
    const months = sig.map((x, m) => ({ ...x, mdd: windowMdd(px, m) }))
    const row = {}
    for (const [name, h] of Object.entries(HORIZONS)) {
      const { episodes, controls } = buildUnits(months.slice(0, h))
      const units = [...episodes, ...controls]
      const lab = units.map(u => u.kind === 'episode')
      const D = episodes.length && controls.length ? statistic(units, lab) : null
      // p 只在 D ≥ MMD 时才影响结论（通过要求 D ≥ MMD），其余不算以省时间
      const p = D != null && D >= MMD ? permutationP(units, lab, D, { permutations: PERMS, seed: (SEED + s * 7919) >>> 0 }) : null
      row[name] = { e: episodes.length, c: controls.length, D, p }
    }
    res.push(row)
  }
  return res
}

/** 两段式设计：60 个月够 N 段就判，否则记到 96 个月再判；只判一次 */
function verdict(row, { minEpisodes, minControls, failBelow, alpha = ALPHA_FIRST }) {
  const ok = r => r.e >= minEpisodes && r.c >= minControls
  const r = ok(row.first) ? row.first : row.extended
  if (!ok(r)) return '证据不足'
  if (r.D >= MMD && r.p <= alpha) return '通过'
  if (r.D <= failBelow) return '不通过'
  return '证据不足'
}

const pct = v => `${(100 * v).toFixed(1)}%`
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null
}

const rand = rng32(SEED)
const cal = Object.fromEntries([0.05, 0.10, 0.15].map(d => [d, calibrate(d, rand)]))
const SHARES = [0.05, 0.10, 0.20]
const DELTAS = [0, 0.05, 0.10, 0.15]
const cells = []
for (const triggerShare of SHARES) {
  for (const delta of DELTAS) {
    const mu = delta ? cal[delta].mu : 0
    cells.push({ triggerShare, delta, rows: runCell({ triggerShare, mu, rand }) })
  }
}

// ---- 设计网格：最低事件段 N、最低对照块、不通过门槛
const DESIGNS = []
for (const minEpisodes of [2, 3, 4]) {
  for (const minControls of [3, 5]) {
    for (const failBelow of [0, -0.03, -0.05]) DESIGNS.push({ minEpisodes, minControls, failBelow })
  }
}
const summary = cells.map(({ triggerShare, delta, rows }) => {
  const first = rows.map(r => r.first)
  const ext = rows.map(r => r.extended)
  return {
    triggerShare, delta,
    episodes60: { median: quantile(first.map(r => r.e), 0.5), p10: quantile(first.map(r => r.e), 0.1), p90: quantile(first.map(r => r.e), 0.9) },
    episodes96: { median: quantile(ext.map(r => r.e), 0.5), p10: quantile(ext.map(r => r.e), 0.1), p90: quantile(ext.map(r => r.e), 0.9) },
    controls60: { median: quantile(first.map(r => r.c), 0.5) },
    controls96: { median: quantile(ext.map(r => r.c), 0.5) },
    designs: DESIGNS.map(d => {
      const v = rows.map(r => verdict(r, d))
      return { ...d, pass: v.filter(x => x === '通过').length / v.length, fail: v.filter(x => x === '不通过').length / v.length, insufficient: v.filter(x => x === '证据不足').length / v.length }
    }),
    // 有足够段数时 D 的分布（定「不通过」门槛用）：60 个月 ≥ 3 段
    dGiven3: (() => { const ds = first.filter(r => r.e >= 3 && r.c >= 3).map(r => r.D); return { n: ds.length, p10: quantile(ds, 0.1), median: quantile(ds, 0.5) } })(),
  }
})

const out = {
  generatedBy: 'docs/research/ah-radar-2026-12-02/simulate.mjs',
  seed: SEED, sims: SIMS, permutations: PERMS, alphaFirst: ALPHA_FIRST, mmd: MMD,
  model: { daysPerMonth: DAYS, vol: { calm: 0.17, stress: 0.38 }, pCalmToStress: P_CALM_TO_STRESS, pStressToCalm: P_STRESS_TO_CALM, driftAnnual: 0.06, innovations: 't(4)' },
  signalModel: { pEligibleToRisk: P_E_TO_R, pRiskToEligible: P_R_TO_E, pTriggerStay: P_TRIGGER_STAY, tech: TECH, valid: VALID },
  calibration: Object.fromEntries(Object.entries(cal).map(([d, c]) => [d, { muDaily: c.mu, baseMeanMdd6m: c.baseMdd }])),
  summary,
}
writeFileSync(fileURLToPath(new URL('simulation-results.json', import.meta.url)), `${JSON.stringify(out, null, 2)}\n`)

console.log(`合成 6 个月最大回撤均值（无效应）：${pct(cal[0.05].baseMdd)}；δ=5/10/15 个百分点对应日漂移 −${cal[0.05].mu.toExponential(2)} / −${cal[0.1].mu.toExponential(2)} / −${cal[0.15].mu.toExponential(2)}`)
for (const s of summary) {
  console.log(`\n触发月占比 ${pct(s.triggerShare)}，真实差 δ=${(s.delta * 100).toFixed(0)}pp：60 个月事件段中位 ${s.episodes60.median}（10%–90% ${s.episodes60.p10}–${s.episodes60.p90}），对照块中位 ${s.controls60.median}；96 个月事件段中位 ${s.episodes96.median}；60 个月 ≥3 段时 D 10% 分位 ${s.dGiven3.p10?.toFixed(3)}、中位 ${s.dGiven3.median?.toFixed(3)}（n=${s.dGiven3.n}）`)
  for (const d of s.designs) console.log(`  N≥${d.minEpisodes} 对照≥${d.minControls} 不通过门槛 D≤${d.failBelow}：通过 ${pct(d.pass)}  不通过 ${pct(d.fail)}  证据不足 ${pct(d.insufficient)}`)
}
