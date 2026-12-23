// L-125 A 股 / 港股雷达前推记录（牛熊周期面板多维投票，月末冻结）：纯函数。
// 口径见 docs/research/ah-radar-2026-12-02/SPEC.md。
//
// 规则版本：面板引擎 src/features/market-cycle/{engine,automation}.ts 在首个月末（2026-12）冻结前原样复制到
// scripts/lib/ah-radar-frozen/。首个冻结行写入后，记录器永远用这份冻结副本计算（面板以后怎么改都不影响本记录），
// 现行面板的版本与指纹只作旁注写进每行。首个冻结行之前，冻结副本必须与现行面板逐字相同（否则不冻结，见 SPEC §2）。
//
// 前推台账：rows / missing 以「月份 + 市场」为键，只追加、不改；未就绪等待，过截止日写 missing，绝不补记。
// 判定函数（事件段、对照块、统计量、置换检验）也在这里，模拟（docs/research/ah-radar-2026-12-02/simulate.mjs）
// 与到期判定用同一份代码。

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { addDays, hasHolidayCalendar, isHkHalfDay, isTradingDay, marketDate, latestReadySession } from './trading-calendar.mjs'

export const LEDGER = 'L-125'
export const SINCE = '2026-12'
export const MARKETS = ['csi300', 'hsi', 'hstech']
/** 确认假设只针对这两个市场（Holm）；恒生科技只报告 */
export const CONFIRM_MARKETS = ['csi300', 'hsi']
export const REPORT_ONLY_MARKETS = ['hstech']
export const CALENDAR = { csi300: 'cn', hsi: 'hk', hstech: 'hk' }
export const TOP_STATE = '顶部风险候选'
export const BOTTOM_STATE = '底部候选'
/** 月末过后超过该日历天数仍未冻结 → missing（不补记） */
export const LATE_DAYS = 10
export const WINDOW_MONTHS = 6
/** 判定参数（模拟定出，见 SPEC §6） */
export const MMD = 0.05
export const MIN_EPISODES = 3
export const MIN_CONTROL_BLOCKS = 5
export const FAIL_BELOW = -0.05
export const FAMILY_ALPHA = 0.05
export const PERMUTATIONS = 9999
export const PERMUTATION_SEED = 20261231
/** 时间表（名义：无 missing） */
export const COVERAGE_CHECK = '2029-12'
export const FIRST_LOOK_MONTHS = 60
export const NOMINAL_FIRST_SIGNAL_THROUGH = '2031-11'
export const NOMINAL_FIRST_JUDGE = '2032-07'
export const LATEST_FIRST_SIGNAL_THROUGH = '2032-11'
export const EXTENDED_SIGNAL_THROUGH = '2034-11'
export const LATEST_JUDGE = '2035-07'

export const RULE = [
  'L-125：每月末冻结牛熊周期面板（冻结副本 scripts/lib/ah-radar-frozen/）对沪深 300、恒生指数、恒生科技的多维投票、有效维数与状态。',
  '读数 = 第一份「月末最后交易日所在周的周线已收完、当月月线已收完」的面板计算；月末后 10 个日历天内未冻结即记 missing，不补记。',
  `确认事件：状态为「${TOP_STATE}」（冻结版 summarize()）；主指标：冻结后第一个本地交易日收盘起 6 个月内本地含息指数最大回撤`,
  '（沪深 300 全收益 H00300；恒指价格 + 盈富 2800 分红）。对照：同市场、未触发、技术票与有效维数相同的月份；相邻报警并成一段，',
  '窗口不重叠的块计数，置换检验，两市场 Holm（α = 0.05）。',
  `「${BOTTOM_STATE}」与恒生科技只报告、不判定。`,
  `满 ${FIRST_LOOK_MONTHS} 个成功冻结信号月且末窗成熟后第一次揭盲（名义 ${NOMINAL_FIRST_JUDGE}）；`,
  `事件段 < ${MIN_EPISODES} 则不揭盲、记到 ${EXTENDED_SIGNAL_THROUGH}，${LATEST_JUDGE} 判定，仍不足判「证据不足」。`,
  '通过也只说明「前推验证」，不改变任何仓位规则。',
].join('')

// ---------------------------------------------------------------- 月份与日期小工具

export function addMonth(m, k) {
  const [y, mo] = m.split('-').map(Number)
  const i = y * 12 + (mo - 1) + k
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
export const monthsBetween = (a, b) => {
  const [ya, ma] = a.split('-').map(Number)
  const [yb, mb] = b.split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}
export function monthEndDay(month) {
  const [y, mo] = month.split('-').map(Number)
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
}
export function daysPastMonthEnd(month, today) {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${monthEndDay(month)}T00:00:00Z`)) / 86400000)
}
/** 与 engine.ts 的 weekEnd 相同：所在周的周六 */
export function weekEnd(d) {
  const t = new Date(`${d}T00:00:00Z`)
  return new Date(t.getTime() + ((6 - t.getUTCDay() + 7) % 7) * 86400000).toISOString().slice(0, 10)
}
export function lastTradingDayOfMonth(month, calendar) {
  let d = monthEndDay(month)
  while (!isTradingDay(calendar, d)) d = addDays(d, -1)
  return d
}
/** 北京日期（面板 asOf 用北京日期：A 股 / 港股的「当天」） */
export function beijingDate(iso) {
  return new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10)
}
/**
 * 主指标窗口起点：冻结时刻之后第一个收盘的本地交易日（冻结时刻已收盘落地的最后一个交易日的下一交易日）。
 * 读数里的任何信息（含美股收盘后的 VIX）都早于这个收盘；判定时取不早于该日的第一个实际收盘。
 */
export function outcomeFrom(decidedAt, calendar, latestInputDate = null) {
  const now = new Date(decidedAt)
  const today = marketDate(calendar, now)
  const close = calendar === 'cn' ? '15:00' : isHkHalfDay(today) ? '12:10' : '16:10'
  let d = addDays(latestReadySession(calendar, now, close), 1)
  // 再保险：起点必须晚于读数里任何一项观测日
  while (!isTradingDay(calendar, d) || (latestInputDate && d <= latestInputDate)) d = addDays(d, 1)
  return d
}

// ---------------------------------------------------------------- 规则版本

export const FROZEN_FILES = ['engine.ts', 'automation.ts']

/** 两份引擎文件的指纹（文件名 + 内容逐字），冻结副本与现行面板用同一算法 */
export function engineHash(texts) {
  const h = createHash('sha256')
  for (const name of FROZEN_FILES) {
    if (typeof texts[name] !== 'string') throw new Error(`缺 ${name}`)
    h.update(`${name}\n${texts[name]}\n`)
  }
  return h.digest('hex')
}
export function readEngineTexts(dirUrl) {
  return Object.fromEntries(FROZEN_FILES.map(name => [name, readFileSync(new URL(name, dirUrl), 'utf8')]))
}

// ---------------------------------------------------------------- 冻结一行

const signalOf = r => (r?.available && r.signal !== 'missing' ? r.signal : 'missing')

/**
 * 某市场某月是否可以冻结：技术维度必须可用，月线是该月、周线收完了月末最后交易日所在周。
 * 其他维度缺失照常冻结（缺失维度不计票，是面板读数的一部分）。
 */
export function readiness(month, market, evaluation) {
  const reasons = []
  if (!evaluation?.rows?.length || !evaluation.summary) return { ready: false, reasons: ['面板未算出该市场'] }
  const tech = evaluation.rows.find(r => r.id === 'technical')
  if (!tech?.available || typeof tech.date !== 'string') return { ready: false, reasons: ['技术维度缺失（价格未更新或不足）'] }
  const [weekly, monthly] = tech.date.split(' / ')
  const calendar = CALENDAR[market]
  const lastDay = lastTradingDayOfMonth(month, calendar)
  const knownCalendar = hasHolidayCalendar(calendar, month)
  if (!monthly || (knownCalendar ? monthly !== lastDay : monthly.slice(0, 7) !== month)) {
    reasons.push(`月线停在 ${monthly ?? '无'}，等待 ${month} 月末收盘`)
  }
  let lastWeeklyClose = weekEnd(lastDay)
  while (!isTradingDay(calendar, lastWeeklyClose)) lastWeeklyClose = addDays(lastWeeklyClose, -1)
  if (!weekly || (knownCalendar ? weekly < lastWeeklyClose : weekEnd(weekly) < weekEnd(lastDay))) {
    reasons.push(`周线停在 ${weekly ?? '无'}，月末最后交易日 ${lastDay} 所在周尚未收完`)
  }
  return { ready: reasons.length === 0, reasons }
}

export function freezeRow({ month, market, evaluation, asOf, decidedAt, rule, live, inputs }) {
  const s = evaluation.summary
  const votes = evaluation.rows.map(r => {
    const vote = { id: r.id, signal: signalOf(r), date: r.available && typeof r.date === 'string' ? r.date : null }
    if (r.available && r.values && typeof r.values === 'object') vote.values = r.values
    return vote
  })
  const technical = votes.find(v => v.id === 'technical')?.signal ?? 'missing'
  const latestInputDate = votes.flatMap(v => String(v.date ?? '').match(/\d{4}-\d{2}-\d{2}/g) ?? []).sort().at(-1) ?? null
  return {
    month,
    market,
    decidedAt,
    asOf,
    outcomeFrom: outcomeFrom(decidedAt, CALENDAR[market], latestInputDate),
    rule: { version: rule.version, hash: rule.hash },
    live: { version: live?.version ?? null, hash: live?.hash ?? null },
    state: s.state,
    valid: s.valid,
    risk: s.risk,
    positive: s.positive,
    bottom: s.bottom,
    technical,
    events: { topRisk: s.state === TOP_STATE, bottom: s.state === BOTTOM_STATE },
    votes,
    inputs,
  }
}

const keyOf = r => `${r.month}/${r.market}`

/**
 * 主流程（纯函数）。evaluations：{ market → { rows, summary } }（冻结副本按 asOf 算出），或 evaluationError（输入读不了）。
 * rule：冻结副本 { version, hash, states }；live：现行面板 { version, hash }。
 * 返回 { record（不含外壳）, frozenNow, newlyMissing, blocked }。
 */
export function buildRecord({
  previous, today, decidedAt, evaluations = null, evaluationError = null, rule, live, inputs = {}, generatedAt, lateDays = LATE_DAYS,
}) {
  const rows = [...(previous?.rows ?? [])]
  const missing = [...(previous?.missing ?? [])]
  const have = new Set([...rows, ...missing].map(keyOf))
  const frozenNow = []
  const newlyMissing = []
  const blocked = []
  const currentMonth = today.slice(0, 7)
  const firstFreeze = rows.length === 0

  const ruleProblems = []
  for (const state of [TOP_STATE, BOTTOM_STATE]) if (!rule?.states?.includes(state)) ruleProblems.push(`冻结副本的状态规则里没有「${state}」`)
  if (firstFreeze && live?.hash && rule?.hash !== live.hash) ruleProblems.push('冻结副本与现行面板引擎不一致：首个冻结行之前须运行 --sync-frozen-engine 并提交')

  for (let month = SINCE; month < currentMonth; month = addMonth(month, 1)) {
    if (month > EXTENDED_SIGNAL_THROUGH) break
    for (const market of MARKETS) {
      const key = `${month}/${market}`
      if (have.has(key)) continue
      const check = evaluationError
        ? { ready: false, reasons: [`面板输入不可用：${evaluationError}`] }
        : ruleProblems.length ? { ready: false, reasons: ruleProblems }
          : readiness(month, market, evaluations?.[market])
      if (daysPastMonthEnd(month, today) > lateDays) {
        const entry = { month, market, reasons: [`月末后 ${lateDays} 天内未冻结`, ...(month === addMonth(currentMonth, -1) ? check.reasons : [])], markedAt: today }
        missing.push(entry)
        newlyMissing.push(entry)
        have.add(key)
        continue
      }
      if (!check.ready) {
        blocked.push({ month, market, reasons: check.reasons })
        continue
      }
      const row = freezeRow({ month, market, evaluation: evaluations[market], asOf: today, decidedAt, rule, live, inputs })
      rows.push(row)
      frozenNow.push(row)
      have.add(key)
    }
  }

  const order = (a, b) => a.month.localeCompare(b.month) || MARKETS.indexOf(a.market) - MARKETS.indexOf(b.market)
  rows.sort(order)
  missing.sort(order)

  const record = {
    generatedAt,
    ledger: LEDGER,
    rule: RULE,
    since: SINCE,
    markets: MARKETS,
    confirmMarkets: CONFIRM_MARKETS,
    reportOnlyMarkets: REPORT_ONLY_MARKETS,
    windowMonths: WINDOW_MONTHS,
    lateDays,
    judgment: {
      coverageCheck: COVERAGE_CHECK,
      firstLookMonths: FIRST_LOOK_MONTHS,
      nominalFirstSignalThrough: NOMINAL_FIRST_SIGNAL_THROUGH,
      nominalFirstJudge: NOMINAL_FIRST_JUDGE,
      latestFirstSignalThrough: LATEST_FIRST_SIGNAL_THROUGH,
      extendedSignalThrough: EXTENDED_SIGNAL_THROUGH,
      latestJudge: LATEST_JUDGE,
      minEpisodes: MIN_EPISODES,
      minControlBlocks: MIN_CONTROL_BLOCKS,
      mmd: MMD,
      failBelow: FAIL_BELOW,
      familyAlpha: FAMILY_ALPHA,
    },
    frozenEngine: { dir: 'scripts/lib/ah-radar-frozen/', files: FROZEN_FILES, version: rule?.version ?? null, hash: rule?.hash ?? null },
    rows,
    missing,
  }
  return { record, frozenNow, newlyMissing, blocked }
}

/** 已冻结的 rows / missing 不能改、不能删；首个冻结行之后冻结副本指纹不能变 */
export function frozenViolations(previous, next) {
  const issues = []
  const after = new Map((next?.rows ?? []).map(r => [keyOf(r), JSON.stringify(r)]))
  for (const r of previous?.rows ?? []) if (after.get(keyOf(r)) !== JSON.stringify(r)) issues.push(keyOf(r))
  const afterMiss = new Map((next?.missing ?? []).map(r => [keyOf(r), JSON.stringify(r)]))
  for (const r of previous?.missing ?? []) if (afterMiss.get(keyOf(r)) !== JSON.stringify(r)) issues.push(`missing ${keyOf(r)}`)
  const pinned = previous?.rows?.[0]?.rule?.hash
  if (pinned) {
    if (next?.frozenEngine?.hash !== pinned) issues.push('冻结副本指纹')
    for (const r of next?.rows ?? []) if (r.rule?.hash !== pinned) issues.push(`${keyOf(r)} 规则指纹`)
  }
  return issues
}

// ---------------------------------------------------------------- 判定（到期时用；模拟用同一份代码）

/** 确定性随机数（mulberry32） */
export function rng32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 收盘序列（起点收盘在第 0 位）的最大回撤（正数，0.12 = 12%） */
export function maxDrawdown(closes) {
  let peak = -Infinity
  let worst = 0
  for (const c of closes) {
    if (!(c > 0)) continue
    if (c > peak) peak = c
    const dd = 1 - c / peak
    if (dd > worst) worst = dd
  }
  return worst
}

/** 冻结行 → 判定用的月份记录：可比 = 技术未报风险且有效 ≥ 4（「顶部风险候选」必然满足） */
export function judgeMonth(row, mdd) {
  return {
    month: row.month,
    eligible: row.technical !== 'risk' && row.technical !== 'missing' && row.valid >= 4,
    trigger: row.state === TOP_STATE,
    stratum: { technical: row.technical, valid: row.valid },
    mdd,
  }
}

/**
 * 事件段与对照块。months：按月份升序、只含成功冻结的月份（missing 不在内，但时间照算）。
 * 事件段：触发月起 6 个月内的再次触发并入同段；段的结果取段首月的窗口。
 * 对照：可比、未触发、窗口与任何事件段窗口不重叠（|c − s| ≥ 6）；按时间贪心取块，块首相距 ≥ 6 个月，一块一个观测。
 */
export function buildUnits(months, windowMonths = WINDOW_MONTHS) {
  const episodes = []
  let start = null
  for (const m of months) {
    if (!m.trigger) continue
    if (start == null || monthsBetween(start, m.month) >= windowMonths) {
      start = m.month
      episodes.push({ ...m, kind: 'episode' })
    }
  }
  const starts = episodes.map(e => e.month)
  const controls = []
  let last = null
  for (const m of months) {
    if (!m.eligible || m.trigger) continue
    if (starts.some(s => Math.abs(monthsBetween(s, m.month)) < windowMonths)) continue
    if (last != null && monthsBetween(last, m.month) < windowMonths) continue
    controls.push({ ...m, kind: 'control' })
    last = m.month
  }
  return { episodes, controls }
}

const sameTech = (a, b) => a.stratum.technical === b.stratum.technical
const sameStratum = (a, b) => sameTech(a, b) && a.stratum.valid === b.stratum.valid

/** 统计量 D：每个事件段减去匹配对照块的平均回撤（先技术票 + 有效维数，没有退到技术票，再没有退到全部），再取平均 */
export function statistic(units, isEpisode) {
  let sum = 0
  let n = 0
  const controls = units.filter((_, i) => !isEpisode[i])
  if (!controls.length) return null
  units.forEach((u, i) => {
    if (!isEpisode[i]) return
    let pool = controls.filter(c => sameStratum(c, u))
    if (!pool.length) pool = controls.filter(c => sameTech(c, u))
    if (!pool.length) pool = controls
    sum += u.mdd - pool.reduce((s, c) => s + c.mdd, 0) / pool.length
    n += 1
  })
  return n ? sum / n : null
}

/** 单侧置换检验：在全部单位（事件段 + 对照块）里随机重排「事件段」标签 */
export function permutationP(units, isEpisode, observed, { permutations = PERMUTATIONS, seed = PERMUTATION_SEED } = {}) {
  const rand = rng32(seed)
  const k = isEpisode.filter(Boolean).length
  const n = units.length
  let hits = 0
  const idx = units.map((_, i) => i)
  for (let b = 0; b < permutations; b += 1) {
    for (let i = 0; i < k; i += 1) {
      const j = i + Math.floor(rand() * (n - i))
      ;[idx[i], idx[j]] = [idx[j], idx[i]]
    }
    const lab = new Array(n).fill(false)
    for (let i = 0; i < k; i += 1) lab[idx[i]] = true
    const d = statistic(units, lab)
    if (d != null && d >= observed - 1e-12) hits += 1
  }
  return (1 + hits) / (1 + permutations)
}

/**
 * 单个市场的判定。alpha：Holm 给这个市场的水平（先判的市场 0.025；见 SPEC §7）。
 * computeP = false 时只在 D ≥ MMD 才算 p（模拟加速；结论相同）。
 */
export function judgeMarket(months, {
  alpha = FAMILY_ALPHA / 2, minEpisodes = MIN_EPISODES, minControls = MIN_CONTROL_BLOCKS, mmd = MMD, failBelow = FAIL_BELOW,
  permutations = PERMUTATIONS, seed = PERMUTATION_SEED, computeP = true,
} = {}) {
  const { episodes, controls } = buildUnits(months)
  const out = { episodes: episodes.length, controls: controls.length, D: null, p: null }
  if (episodes.length < minEpisodes || controls.length < minControls) return { ...out, verdict: '证据不足', reason: '事件段或对照块不足' }
  const units = [...episodes, ...controls]
  const isEpisode = units.map(u => u.kind === 'episode')
  const D = statistic(units, isEpisode)
  out.D = D
  if (computeP || D >= mmd) out.p = permutationP(units, isEpisode, D, { permutations, seed })
  if (D >= mmd && out.p <= alpha) return { ...out, verdict: '通过' }
  if (D <= failBelow) return { ...out, verdict: '不通过' }
  return { ...out, verdict: '证据不足', reason: D >= mmd ? '差值够大但置换检验不显著' : '差值未达门槛' }
}
