// 策略监控面板：全站影子 / 前推 / 月度冻结记录的登记表与读数解析。
// 复核日期、门槛与撤下条件只抄预注册（或登记簿、待办里事先写明的）原话，没写的标「未事先写定」，不在这里补门槛。
// 原先没有判定规则的 7 张卡片（宏观、波动率目标、防守倾斜、板块、风格、牛市后期、A 股 ETF 含红利低波并行）
// 按 docs/research/forward-review-2026-11-30/SPEC.md（L-107，2026-11-30 冻结）补写。
// 逐条出处（含文件与行号）见 docs/research/MONITOR-INVENTORY-2026-11-28.md。
import { withDecisionReview, type DecisionReview } from '../../strategy-health/decisions'
import { factorForward } from './factorForward'
import { threeMarketIssue } from '../../../../scripts/lib/three-market-votes.mjs'
import { marketDate } from '../../../../scripts/lib/trading-calendar.mjs'
import forwardCn from '../../../../docs/research/factorlab-confirm-2026Q4/forward.json'
import forwardHk from '../../../../docs/research/factorlab-confirm-2026Q4/forward-hk.json'
import { parseDatasetMeta } from '../../../utils/datasetEnvelope'
import { summarizeL057 } from '../../erp-forward/l057Ledger'
import { CRYPTO_END, CRYPTO_START, isCryptoArchiveDay, timelyK1Signal } from '../../../../scripts/lib/crypto-forward-evidence.mjs'
import {
  FRESHNESS, frozenStatus, monthEnd, monthsBetween, readingStatus, todayOf, worstStatus,
  type MonitorStatus,
} from './freshness'
import { arr, lastMonthOf, num, obj, observedForMonth, shadowChecks, str, type Check } from './shadowChecks'

export type SourceKey = 'macro' | 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf' | 'crypto' | 'erp' | 'gsrSilver' | 'refill' | 'limitdown' | 'cbond' | 'lvTiming' | 'threeMarket' | 'turbMf' | 'erpRsrs' | 'cbondBsdl' | 'l077k2'

/** 前端读取的现有数据文件（相对站点根目录）；jsonl 为逐行追加的前推留档 */
export const SOURCES: Record<SourceKey, { path: string; kind: 'json' | 'jsonl' }> = {
  macro: { path: 'data/macro-posture.json', kind: 'json' },
  vt3: { path: 'data/vol-target-shadow.json', kind: 'json' },
  defensive: { path: 'data/defensive-tilt-shadow.json', kind: 'json' },
  sector: { path: 'data/sector-rotation-shadow.json', kind: 'json' },
  style: { path: 'data/style-rotation-shadow.json', kind: 'json' },
  late: { path: 'data/late-cycle-shadow.json', kind: 'json' },
  etf: { path: 'data/etf-timing.json', kind: 'json' },
  crypto: { path: 'data/crypto-forward/l039.jsonl', kind: 'jsonl' },
  erp: { path: 'data/erp-forward/l057.jsonl', kind: 'jsonl' },
  gsrSilver: { path: 'data/gsr-silver-forward/l069.json', kind: 'json' },
  refill: { path: 'data/refill-shadow/l086.json', kind: 'json' },
  limitdown: { path: 'data/limitdown-forward/l087.json', kind: 'json' },
  cbond: { path: 'data/cbond-forward/l093.json', kind: 'json' },
  lvTiming: { path: 'data/lv-timing-forward/l110.json', kind: 'json' },
  turbMf: { path: 'data/turbulence-mf-forward/l138.json', kind: 'json' },
  l077k2: { path: 'data/l077k2-forward/l141.json', kind: 'json' },
  erpRsrs: { path: 'data/erp-rsrs-forward/l140.json', kind: 'json' },
  cbondBsdl: { path: 'data/cbond-bsdl-forward/l139.json', kind: 'json' },
  threeMarket: { path: 'data/three-market-votes.json', kind: 'json' },
}

/** 每个来源的读取结果：json 解析后的对象，或 jsonl 原文（文件还不存在时为空串）；error 为读取失败 */
export type Loaded = { data?: unknown; text?: string; error?: string }
export type LoadedMap = Partial<Record<SourceKey, Loaded>>

export type Quote = { text: string; source: string }
/** done：判定已经做完，只留作记录，不再当成「下一个要看的日子」 */
export type Review = { date: string; label: string; done?: true; phase?: 'final' | 'refill' }
export type Gauge = { label: string; value: string; target: string; distance: string; progress?: number }
export type { Check }
export { factorGauges } from './factorForward'

export interface Evaluation {
  decisions?: DecisionReview
  status: MonitorStatus
  checks: Check[]
  accumulated: string
  latest: string
  gauges: Gauge[]
  /** 解析时发现、需要读者知道的情况（如某条数据缺项） */
  notes?: string[]
}

/**
 * 检验结论：监控只看记录是否按时更新，不代表检验通过。这里把每条记录对应研究的结论写明，
 * 口径以研究登记簿 docs/research/LEDGER.md 与「研究中 / 通过检验」页为准。
 */
export type VerdictKind = 'live' | 'passed' | 'pending' | 'failed'
export const VERDICT_TEXT: Record<VerdictKind, string> = {
  live: '现行规则',
  passed: '通过检验',
  pending: '待判定',
  failed: '未通过 · 仅记录',
}
/** 页面上的排序：现行规则 → 通过检验 → 待判定 → 未通过仅记录 */
export const VERDICT_ORDER: VerdictKind[] = ['live', 'passed', 'pending', 'failed']

export interface Verdict {
  kind: VerdictKind
  /** 一句话说明结论与出处 */
  text: string
  noteLabel?: string
}

export interface MonitorRecord {
  id: string
  name: string
  ledger: string
  verdict: Verdict
  market: string
  /** 起始日（白话） */
  start: string
  cadence: string
  sources: SourceKey[]
  /** 事先写定的复核日期；空数组 = 未事先写定 */
  reviews: Review[]
  /** 复核 / 判定 / 撤下条件原话；空数组 = 未事先写定 */
  rules: Quote[]
  /** 预注册写明的预期区间；null = 未事先写定 */
  expected: Quote | null
  /** 补充说明（例如为什么没有门槛、哪些事先写明不做） */
  remark?: string
  evaluate(loaded: LoadedMap, now: Date): Evaluation
}

// ---------------------------------------------------------------- helpers

type Obj = Record<string, unknown>
const pct = (v: number | null, digits = 0): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`)
const signedPct = (v: number | null, digits = 1): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`)

const TIER_LABEL: Record<string, string> = {
  offense: '进攻', 'lean-offense': '偏进攻', neutral: '中性', 'lean-defense': '偏防守', defense: '防守',
}

function failed(loaded: LoadedMap, keys: SourceKey[]): Evaluation | null {
  const bad = keys.filter(k => loaded[k]?.error)
  if (!bad.length) return null
  return {
    status: 'broken',
    checks: [{ label: '读取', status: 'broken', lag: null, detail: '数据文件读取失败' }],
    accumulated: '—',
    latest: '数据暂时取不到',
    gauges: [],
  }
}

function combine(checks: Check[], rest: Omit<Evaluation, 'status' | 'checks'>): Evaluation {
  return { status: worstStatus(checks.map(c => c.status)), checks, ...rest }
}

const monthsCount = (n: number): string => `${n} 个月`

/** 月中影子读数只作参考，不能代替月末收盘和熊市事件记录。 */
function lateDrawdownGauge(source: Loaded | undefined, now: Date): Gauge {
  const label = '放弃条件的前提：标普下跌 25% 以上'
  const target = '−25%'
  const unknown = { label, target, value: '—', distance: '月中参考读数缺失或待更新' }
  const meta = parseDatasetMeta(source?.data)
  if (source?.error || !meta.success || meta.data.status !== 'complete' || Date.parse(meta.data.generatedAt) > now.getTime()) return unknown
  const current = obj(obj(source?.data)?.current)
  const month = str(current?.month)
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > todayOf(now).slice(0, 7)) return unknown
  const observed = observedForMonth(month)
  if (meta.data.asOf !== observed || readingStatus({ observed, threshold: FRESHNESS.monthly, now }).status !== 'ok') return unknown
  const nearHigh = num(obj(current?.values)?.nearHigh)
  if (nearHigh === null || nearHigh <= 0 || nearHigh > 1) return unknown
  const dd = 1 - nearHigh
  return {
    label, target, value: `${month} 月中，距近 12 个月高点 −${(dd * 100).toFixed(1)}%`,
    distance: dd >= 0.25 ? '参考跌幅达到 25%，需用月末收盘复核' : `参考跌幅还差 ${((0.25 - dd) * 100).toFixed(1)} 个百分点`,
    progress: Math.min(1, dd / 0.25),
  }
}

/** jsonl：逐行解析 JSON 对象；非 JSON 行（例如站点回退的网页）忽略 */
export function parseJsonl(text: string | undefined): Obj[] {
  const out: Obj[] = []
  for (const line of (text ?? '').split('\n')) {
    const t = line.trim()
    if (!t.startsWith('{')) continue
    try {
      const row = obj(JSON.parse(t))
      if (row) out.push(row)
    } catch {
      // 忽略坏行；哈希链与格式校验在写入脚本里做
    }
  }
  return out
}

// ---------------------------------------------------------------- records

const macro: MonitorRecord = {
  id: 'macro-posture',
  name: '宏观攻守 v2.2 月末正式定档',
  ledger: 'L-007（相关 L-010、L-015，审计 L-028）',
  verdict: { kind: 'live', text: '正式仓位规则，但整体没有通过过确认检验：L-007 只是在上一版基础上采用了一个指标；相对恒定七成仓位未达显著（L-010）；规则没见过的 1959–1972 年反而更差（L-015）；算上试过的 86 种写法，不能排除优势来自挑选（L-028）。规则不变、预期打折。' },
  market: '美股',
  start: '2026-11-23 起前推，每月月末正式定档冻结一行',
  cadence: '每个交易日更新当月预估；次月第一次完整运行时冻结上月',
  sources: ['macro', 'late'],
  reviews: [
    { date: '2031-11', label: '满 60 个月：第一次检查保险费是否过高（之后每年 11 月一次）' },
    { date: '2036-11', label: '满 120 个月：不论有没有遇到熊市，完整描述一次' },
  ],
  rules: [
    {
      text: '每次熊市（标普月末收盘比此前最高月末收盘跌 20% 以上）结束时判一次：从高点到低点，现行规则比一直持有标普少亏 10 个百分点以上算防守有效，少亏不到 5 个百分点算防守失败。',
      source: 'L-107 SPEC 第 3.3 节',
    },
    {
      text: '放弃条件（写清起算点）：熊市跌幅达到 25%（同样按月末收盘算），而从高点到低点前一个月末的各次正式定档里没有一次降到 50% 或以下 → 退回「只保留上限」。连续两次熊市都不算防守有效，同样退回。',
      source: 'L-107 SPEC 第 3.4 节（用户 2026-11-26 放弃条件）',
    },
    {
      text: '任一次熊市防守失败，或从满 60 个月起，同样平均仓位下按宏观定档比恒定持有每年少赚超过 1 个百分点、最大回撤又没有浅 3 个百分点以上 → 降级审查，交用户决定。',
      source: 'L-107 SPEC 第 3.4 节',
    },
    {
      text: '靠前推记录在统计上确认 v2.2 需要约 33–124 年；所以只按熊市事件看保险是否兑现，第一次熊市防守有效只记「与预期一致」，不算统计确认。',
      source: 'L-107 SPEC 第 3.1、3.5 节（依据 L-028 审计）',
    },
  ],
  expected: { text: '按参数中位数预期同波动夏普约 0.56（过拟合审计给出，不是预注册门槛）。历史 6 次熊市里防守有效 4 次；即使历史原样重演，满 5 年时也有约三成可能触发降级审查。', source: 'L-028 审计结论；L-107 SPEC 第 3.7 节' },
  remark: '用月末收盘算跌幅：规则按月定档，对一个月内完成的急跌来不及；若按日收盘算，2020 年就会触发放弃条件。降级后股票固定在多少由用户决定。按 2026-11-28 的目标（年化高于大盘、回撤更小）单独看不合格：1973–2026 年回撤约减半，年化比一直持有少约 1 个百分点，两个半段都如此。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['macro'])
    if (fail) return fail
    const d = obj(loaded.macro?.data)
    const current = obj(d?.current)
    const rows = arr(obj(obj(d?.backtest)?.live)?.rows)
    const official = rows.filter(r => obj(r)?.status === 'official')
    const lastFrozen = lastMonthOf(official, 'd')
    const asOf = str(current?.asOf)
    const final = obj(current?.final)
    const tier = str(final?.tier)
    const share = num(final?.equityShare)
    const checks: Check[] = [
      { label: '当月预估', ...readingStatus({ observed: asOf, threshold: FRESHNESS.dailyQuote, now, market: 'us' }) },
      { label: '月末冻结', ...frozenStatus({ lastFrozen, since: '2026-11', now }) },
    ]
    const gauges: Gauge[] = [
      lateDrawdownGauge(loaded.late, now),
      {
        label: '谷底前仓位应降到 50% 或以下',
        value: share == null ? '—' : `当前为上限的 ${pct(share)}`,
        target: '≤ 50%',
        distance: share == null ? '读数缺失' : share <= 0.5 ? '已在 50% 或以下' : `高于条件 ${((share - 0.5) * 100).toFixed(0)} 个百分点（只在大跌发生时才用来判断）`,
      },
    ]
    return combine(checks, {
      accumulated: `已正式冻结 ${monthsCount(official.length)}`,
      latest: asOf ? `${asOf}：${TIER_LABEL[tier ?? ''] ?? '—'}，股票仓位为上限的 ${pct(share)}（当月为预估，月末正式定档后冻结）` : '—',
      gauges,
    })
  },
}

const vt3: MonitorRecord = {
  id: 'vol-target',
  name: '波动率目标 VT3 影子读数',
  ledger: 'L-019 / L-020',
  verdict: { kind: 'failed', text: 'L-019 不通过：最好的按月写法训练期夏普只高 0.018（门槛 0.02），而且显著性一关也没过（校正后 p 1.00）；L-020 确认检验部分成立（美国留出期没过，海外 9 个里 6 个支持），不纳入规则；这里只记影子读数。' },
  market: '美股',
  start: '2026-11 起，每月最后一个交易日冻结一行',
  cadence: '每个交易日更新当月读数；月末冻结',
  sources: ['vt3'],
  reviews: [
    { date: '2027-11', label: '满 12 个月，报告实际表现，不做采用判定' },
    { date: '2029-12', label: '满 36 个月第一次判定' },
    { date: '2031-12', label: '第一次不确定时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '2027-11：影子读数满 12 个月，报告实际表现，不做采用判定。', source: '投资工具待办（暂停新研究后的到期复核）' },
    { text: '和「同样定档、不按波动缩放、平均仓位相同」的写法比：年化波动低 10% 以上、按日最大回撤浅 3 个百分点以上、扣费夏普不低于对方 0.05 以上，三条都过 → 前推确认。', source: 'L-107 SPEC 第 4 节（沿用 L-020 的判定条件）' },
    { text: '波动低不到 5% 且回撤浅不到 1 个百分点 → 前推不成立；最后一次仍未确认也算不成立，停止记录。', source: 'L-107 SPEC 第 4 节' },
  ],
  expected: { text: '按 1973–2026 年近似回放，36 个月窗口里约 8% 确认、约 56% 不成立；它的降波动集中在少数高波动段，要遇到一次持续的高波动下跌才可能确认。', source: 'L-107 SPEC 第 4 节' },
  remark: '确认检验结论为「部分成立，不纳入」。判定从 2026-12 收益月起算；前推确认后也只是可以考虑另写预注册，写入仓位规则属于主版本升级。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['vt3'])
    if (fail) return fail
    const d = obj(loaded.vt3?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const checks = shadowChecks('vt3', d, now)
    const k = num(c?.k)
    return combine(checks, {
      accumulated: `已冻结 ${monthsCount(rows.length)}`,
      latest: c ? `${str(c.date)}：缩放系数 ${k == null ? '—' : k.toFixed(2)}，假想仓位为上限的 ${pct(num(c.equityShare))}` : '—',
      gauges: [],
    })
  },
}

const defensive: MonitorRecord = {
  id: 'defensive-tilt',
  name: '防守倾斜 ETF 影子运行',
  ledger: 'L-026（按日复核 L-040）',
  verdict: {
    kind: 'passed',
    text: 'L-026 通过（取低波十行业那一种）：好处是效率而非少跌；只进影子跟踪，未写入正式规则。',
    noteLabel: '很弱 嫑',
  },
  market: '美股',
  start: '2026-12 至 2027-11，每月一行',
  cadence: 'ETF 行情与研究口径数据齐全后冻结（研究数据约晚 1–2 个月，超过 3 个月仍缺则带缺项冻结）',
  sources: ['defensive'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只核对 ETF 写法与研究口径是否一致，决定是否续记' },
    { date: '2029-12', label: '满 36 个月第一次判定' },
    { date: '2031-12', label: '第一次不确定时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '用可交易 ETF（……）放进前推影子运行 12 个月，只验执行一致，期满由用户决定是否采用。', source: 'L-026 预注册「通过或不通过之后」' },
    { text: '2027-12 执行核对：带缺项冻结不超过 2 个月，且低波 ETF 部分 12 个月的累计超额与研究口径同号或相差不超过 2 个百分点 → 续记；否则只能描述、停止。', source: 'L-107 SPEC 第 5 节' },
    { text: '判的是「70% 标普 + 30% 低波 ETF」：夏普不低于标普 0.02 以上、最大回撤不比同波动对照深 1 个百分点以上，并且夏普高 0.03 以上或大跌段合并跌幅比不超过 0.90 → 前推确认；夏普低于标普 0.05 以上 → 前推不成立；最后一次仍不确定按不采用处理。', source: 'L-107 SPEC 第 5 节（沿用 L-026 门槛）' },
  ],
  expected: { text: '效果很小：按 1934–2026 年历史，36 个月里真有效时达标概率约 48%、无效时约 36%，几乎分不清；前推主要能排除「明显变差」。', source: 'L-107 SPEC 第 5 节' },
  remark: '要判到 36 / 60 个月，影子记录需从原定的 2027-11 续记到 2031-11（需用户同意；不续记则 2027-12 只能描述）。另两种防守写法只报告。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['defensive'])
    if (fail) return fail
    const d = obj(loaded.defensive?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const period = arr(c?.period)
    const checks = shadowChecks('defensive', d, now)
    const etf = obj(c?.etf)
    const latest = c && !period[1] ? checks[0].detail : c
      ? `${str(c.month)}（截至 ${str(period[1]) ?? '—'}，月中预估）：防守三行业倾斜 ${signedPct(num(c.S1))}，低波倾斜 ${signedPct(num(c.S2))}，标普 500 ${signedPct(num(etf?.SPY))}`
      : '—'
    const missing = arr(c?.missing).map(String)
    return combine(checks, {
      accumulated: `已冻结 ${monthsCount(rows.length)}（记录期 12 个月）`,
      latest,
      gauges: [],
      notes: missing.length ? [`当月研究口径数据未到（${missing.length} 项），跟踪差要等研究数据发布后才算得出。`] : undefined,
    })
  },
}

const SECTOR_NAMES: Record<string, string> = {
  XLB: '原材料', XLE: '能源', XLF: '金融', XLI: '工业', XLK: '科技', XLP: '日常消费', XLU: '公用事业', XLV: '医疗', XLY: '可选消费',
}
const sectorList = (v: unknown): string => {
  const list = arr(v).map(x => SECTOR_NAMES[String(x)] ?? String(x))
  return list.length ? list.join('、') : '尚未算出'
}

const sector: MonitorRecord = {
  id: 'sector-rotation',
  name: '美股板块轮动 ETF 影子记录',
  ledger: 'L-037（按日复核 L-040）',
  verdict: { kind: 'passed', text: 'L-037 两种写法六道门槛全过，按日复核维持；但 2011 年以后按夏普不如大盘，交易成本 0.3% 时 2000 年以后的超额归零。只进影子跟踪，未写入正式规则。' },
  market: '美股',
  start: '2026-12 至 2027-11，每月一行',
  cadence: '每月初按上月底数据定入选；10 只 ETF 行情齐全后冻结上月',
  sources: ['sector'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述执行是否顺畅，不判定' },
    { date: '2029-12', label: '满 36 个月第一次判定' },
    { date: '2031-12', label: '第一次不确定时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '不直接改仓位，按月写入影子记录 12 个月，2027-12 复盘后由用户决定。', source: 'L-037 预注册「落地规则」' },
    { text: '判的是动量写法一（跳过最近一个月的 12 个月动量）：扣费后夏普同时高于 9 只板块等权和标普 → 前推确认；两个都不高 → 前推不成立；只高一个 → 不确定。写法二只报告。', source: 'L-107 SPEC 第 6 节（沿用 L-037 门槛）' },
    { text: '最后一次只赢等权、不赢标普 → 「相对等权有效，但不能替代宽基」，按不采用处理。', source: 'L-107 SPEC 第 6 节' },
  ],
  expected: { text: '按 1927–2026 年历史，36 个月窗口里两个都赢约 52%、两个都输约 29%；真有效时赢标普的概率约 73%，无效时 50%。', source: 'L-107 SPEC 第 6 节' },
  remark: '要判到 36 / 60 个月，影子记录需从原定的 2027-11 续记到 2031-11（需用户同意）。结果说明写明「12 个月在统计上说明不了什么」。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['sector'])
    if (fail) return fail
    const d = obj(loaded.sector?.data)
    const c = obj(d?.current)
    const up = obj(d?.upcoming)
    const rows = arr(d?.rows)
    const checks = shadowChecks('sector', d, now)
    const picks = obj(c?.picks) ?? obj(up?.picks)
    const month = str(c?.month) ?? str(up?.month)
    const latest = month
      ? `${month}${c ? '' : '（首月）'}入选：动量写法一 ${sectorList(picks?.S1)}；写法二 ${sectorList(picks?.S2)}`
      : '—'
    return combine(checks, {
      accumulated: `已冻结 ${monthsCount(rows.length)}（记录期 12 个月）`,
      latest,
      gauges: [],
    })
  },
}

const style: MonitorRecord = {
  id: 'style-rotation',
  name: '风格轮动 ETF 影子记录',
  ledger: 'L-042（含锁箱确认）',
  verdict: { kind: 'passed', text: 'L-042 历史判定两种写法都通过。锁箱新数据（2023-11 至 2026-09）：按多空差选边的写法「锁箱确认」，取最强 3 条的写法「方向一致，幅度不足」；海外支持，美国两种写法都不如等权。事后对照：一直持有五条正向腿与取最强 3 条的写法打平，好处主要来自风格溢价而不是轮动。只进影子跟踪。' },
  market: '美股 / 海外发达市场',
  start: '2026-12 至 2027-11，每月一行',
  cadence: '每月初按上月底为止 12 个月收益选风格；ETF 行情齐全后冻结上月',
  sources: ['style'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述执行是否顺畅，不判定' },
    { date: '2029-12', label: '满 36 个月第一次判定' },
    { date: '2031-12', label: '满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '用可交易 ETF 做 12 个月影子记录（2026-12 至 2027-11）……期满由用户决定。', source: 'L-042 预注册「落地规则」' },
    { text: '判的是按多空差选边的写法，美国、海外两组的夏普差取平均：对 6 只等权和对「一直持有正向腿」都为正 → 前推确认；对等权不为正 → 前推不成立。', source: 'L-107 SPEC 第 7 节（沿用 L-042 门槛与事后对照）' },
    { text: '只赢等权、不赢一直持有正向腿 → 最后一次记「好处来自风格溢价，不是轮动」，不采用轮动。', source: 'L-107 SPEC 第 7 节' },
  ],
  expected: { text: '最可能的结局是「好处来自风格溢价」：历史上一直持有正向腿本来就略好，36 个月里轮动胜过它的概率约四成。', source: 'L-107 SPEC 第 7 节' },
  remark: '影子里的 ETF 写法和检验的写法不同：检验是 10 条腿选 3，影子是 6 只 ETF 选 2；动量、盈利、规模的反向一侧用大盘代替，投资因子固定放大盘；没有新兴市场。ETF 写法本身没有检验过。要判到 36 / 60 个月，影子记录需续记到 2031-11（需用户同意）。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['style'])
    if (fail) return fail
    const d = obj(loaded.style?.data)
    const radar = obj(d?.radar)
    const names = obj(d?.legNames) ?? {}
    const rows = arr(d?.rows)
    const radarMonth = str(radar?.month)
    const checks = shadowChecks('style', d, now)
    const top = (g: string): string => arr(obj(radar?.[g])?.r1).map(l => str(names[String(l)]) ?? String(l)).join('、') || '—'
    return combine(checks, {
      accumulated: `已冻结 ${monthsCount(rows.length)}（记录期 12 个月）`,
      latest: radarMonth ? `${radarMonth} 读数：近 12 个月最强两种风格，美国 ${top('us')}；海外发达市场 ${top('intl')}` : '—',
      gauges: [],
    })
  },
}

const late: MonitorRecord = {
  id: 'late-cycle',
  name: '牛市后期预警影子读数（含破位封顶记录）',
  ledger: 'L-023～L-025（另记 L-027 破位封顶）',
  verdict: { kind: 'failed', text: 'L-023～L-025 都不通过；另记的 L-027 破位封顶为「部分成立」，同一规则的 14 国确认检验 L-031 不通过（作用真实但很小）。只记影子读数、不操作。' },
  market: '美股',
  start: '2026-11 起，每月一行',
  cadence: '每个交易日更新当月预估；数据齐全后冻结（超过 3 个月仍缺则带缺项冻结）',
  sources: ['late'],
  reviews: [{ date: '2036-11-30', label: '裂缝预警不足 3 次回调、或破位封顶没遇到熊市时，最迟描述一次并停止' }],
  rules: [
    { text: '裂缝预警：只计高点在 2027-06-01 以后、标普从历史高点跌 10% 以上的回调；高点前最近 6 个月末里预警亮过算命中。第 3 次回调时判：命中 2 次以上 → 前推确认；一次都没命中 → 前推不成立、停止；命中 1 次等到第 5 次再判。', source: 'L-107 SPEC 第 8.1 节' },
    { text: '破位封顶：每次熊市（标普月末收盘跌 20% 以上）结束时，和现行规则比——少亏 3 个百分点以上、年化不低于现行 0.5 个百分点以上、少亏也胜过同平均仓位 → 前推确认；少亏不到 1 个百分点或年化低 1 个百分点以上 → 前推不成立、停止。', source: 'L-107 SPEC 第 8.2 节' },
  ],
  expected: { text: '历史 17 次回调里只有 1 次在高点前亮过预警；破位封顶叠加到现行规则上，1973–2026 年最大回撤完全没变，只有宏观没降仓的慢熊才可能确认。', source: 'L-107 SPEC 第 8 节' },
  remark: 'L-023～L-025 的历史检验都没通过，裂缝读数只为在真实行情里看它亮在高点之前还是之后；破位封顶按 L-027 预注册「部分成立只进影子记录」记录。两者都按事件判定，没有固定的到期月。事先写明「这组裂缝 2027-02-24 前不再调整」。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['late'])
    if (fail) return fail
    const d = obj(loaded.late?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const month = str(c?.month)
    const checks = shadowChecks('late', d, now)
    const n = num(obj(c?.counts)?.n)
    const missing = arr(c?.missing).length
    return combine(checks, {
      accumulated: `已冻结 ${monthsCount(rows.length)}`,
      latest: c
        ? `${month}（月中预估）：宏观${c.G ? '非防守' : '防守'}，雷达${c.H ? '偏热' : '不热'}，五道裂缝亮 ${n ?? '—'} 道${missing ? `（${missing} 项数据未到）` : ''}`
        : '—',
      gauges: [],
    })
  },
}

const etf: MonitorRecord = {
  id: 'etf-timing',
  name: 'A 股 ETF「择时 + 只认金叉」影子运行',
  ledger: 'L-003 / L-004（确认 L-056）',
  verdict: { kind: 'failed', text: 'L-004（2011–2026）部分通过：大跌回撤 14/15、年化 9/15。L-056（2005–2010）预注册等级「部分确认」：同仓位下 2008 年回撤改善成立，但收益与回撤都过关的只有 5/15（确认需 9 个）。都没有明确通过，按页面规则归「不通过」；影子运行照常对照。' },
  market: 'A 股',
  start: '2026-11-13 首份快照，每个交易日一份',
  cadence: '每个工作日收盘后记录冻结名单 76 只的状态',
  sources: ['etf'],
  reviews: [
    { date: '2027-05', label: '中期复核：只核对快照完整、复算与记录一致，不判收益' },
    { date: '2027-11', label: '满 12 个月：只有遇到沪深 300 大跌 20% 以上时才判定' },
    { date: '2029-12', label: '满 36 个月第一次完整判定（含红利低波并行记录）' },
    { date: '2031-12', label: '第一次不确定时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: 'A 股 ETF 择时 v0.1：2027-05 中期复核、2027-11 决定是否采用；按「执行一致、回撤在预期区间」验收，不按收益。', source: '投资工具待办（依据降波动路线图评审）' },
    { text: '通过标准：连续 6～12 个月，实际记录的回撤控制与收益和回测预期大致一致（事后按快照复算，与一直持有、20 日线基准比较）。', source: '投资工具待办「影子运行」' },
    { text: '影子运行照常，复核以同仓位静态组合为对照。', source: 'L-056 结果说明（看过确认检验结果后加的对照要求，不在预注册内）' },
    { text: '2026-12-01 起并行记录「空仓时改持红利低波 ETF 512890」：同一批 ETF、同一套信号，只记录、不判定；2027-05 与 2027-11 复核原版时一并列出两条记录的回撤与收益。是否采用需在 2027-02-26 之后另写预注册，并且只用前推数据判定。', source: 'L-062 规格第六节' },
    { text: '判定窗口从 2026-12-01 起。2027-11 若沪深 300 全收益跌过 20%：八成以上 ETF 的回撤不超过一直持有的七成、过半胜过同平均仓位的静态组合 → 前推确认；不到一半做到七成 → 前推不成立；没遇到大跌则不判。', source: 'L-107 SPEC 第 9 节（沿用 L-056 大跌写法）' },
    { text: '满 36 个月：回撤比一直持有浅的中位数 10 个百分点以上、年化少的中位数不超过 1 个百分点、过半 ETF 胜过同平均仓位静态组合 → 前推确认；回撤浅不到 5 个百分点或年化少 4 个百分点以上 → 前推不成立、停止。', source: 'L-107 SPEC 第 9 节' },
    { text: '红利低波并行记录对原版：年化多 2 个百分点以上、回撤深不超过 3 个百分点、夏普不更低（都取中位数）→ 前推确认；年化不多或回撤深 6 个百分点以上 → 前推不成立。', source: 'L-107 SPEC 第 10 节' },
  ],
  expected: { text: '历史上 36 个月窗口约六成同时满足回撤与年化两条，约四分之一明显失败；所有 ETF 同属一个市场、同一信号，实际上只是一个观测，期间遇不遇到大跌基本决定结论。红利低波版只要遇到一次大跌，回撤这一条几乎必然不过。', source: 'L-107 SPEC 第 9、10 节' },
  remark: '「回撤在预期区间」已按 L-107 写成具体数字；2027-11「决定是否采用」改为只有大跌分支确认时才考虑。2026-12-01 之前的快照只用于执行核对，不计入判定。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['etf'])
    if (fail) return fail
    const d = obj(loaded.etf?.data)
    const l = obj(d?.latest)
    const history = arr(d?.history)
    const asOf = str(l?.asOf)
    const checks = shadowChecks('etf', d, now)
    const timing = obj(l?.timing)
    const summary = obj(l?.summary)
    const incomplete = history.filter(h => obj(h)?.complete === false).length
    const first = str(obj(history[0])?.asOf)
    const months = first ? Math.max(0, monthsBetween(first.slice(0, 7), todayOf(now).slice(0, 7))) : 0
    return combine(checks, {
      accumulated: `${history.length} 份交易日快照（约 ${months} 个月）`,
      latest: asOf
        ? `${asOf}：沪深 300 择时${timing?.hs300Bull ? '为牛' : '为熊'}，创业板择时${timing?.cybBull ? '为牛' : '为熊'}；名单 ${num(summary?.n) ?? '—'} 只中 ${num(summary?.hsHolding) ?? '—'} 只处于持有${l?.complete === false ? '（当天快照不完整）' : ''}`
        : '—',
      gauges: [],
      notes: incomplete ? [`已有 ${incomplete} 份快照不完整（部分 ETF 行情没取到），复核时按完整快照复算。`] : undefined,
    })
  },
}

const crypto: MonitorRecord = {
  id: 'crypto-l039',
  name: 'BTC 单币择时三年前推',
  ledger: 'L-039',
  verdict: { kind: 'failed', text: 'L-039 旧史不通过：波动只比持有低 7.8%（门槛 15%），成本翻倍时回撤只浅 9.4 个百分点（门槛 10）；择时后绝对年化波动仍约 83%、最大回撤约 73%。三年前推照常留档，最终最高为「部分成立」。' },
  market: '加密',
  start: '2026-12-01 至 2029-12-01（UTC），每天一行',
  cadence: '每天 UTC 01:30 追加一行，逐行哈希链接',
  sources: ['crypto'],
  reviews: [{ date: CRYPTO_END, label: '满三年一次揭盲判定' }],
  rules: [
    { text: '前推统计：均线择时相对「同波动、每月调回的固定仓位」的确定性等价收益之差，95% 单侧下界大于 0。', source: 'L-039 预注册判定表（白话转述）' },
    { text: '前推覆盖：具有完整的三年留档区间、至少 5 次可执行的 200 日均线下穿，以及满足估值缺失规则。', source: 'L-039 预注册判定表' },
    { text: '旧史不通过……既定前推照常留档，最终最高为「部分成立」。', source: 'L-039 预注册判定（旧史已判不通过）' },
    { text: '前推部分成立：覆盖足够且前推主门槛和相对 B0 风险约束达标，统计、稳健性或旧史条件未齐。', source: 'L-039 预注册判定' },
    { text: '只在注册按时冻结、从首日开始留档时启用。否则在看前推绩效前重登记起点，已观察段降为报告。', source: 'L-039 预注册数据表' },
  ],
  expected: { text: '三年前推最可能给「部分成立」或「证据不足」。', source: 'L-039 预注册事前估算' },
  remark: '预注册规定揭盲前只显示信号状态与留档完整度，不显示前推收益或回撤；所以这里不算统计门槛离多远。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['crypto'])
    if (fail) return fail
    const today = todayOf(now)
    const rows = parseJsonl(loaded.crypto?.text)
    let previous = ''
    for (const row of rows) {
      if (!isCryptoArchiveDay(row.date, today, previous)) return combine([
        { label: '逐日留档', status: 'broken', lag: null, detail: '留档日期无效、重复、倒序或尚未到达。' },
      ], { accumulated: '无法核对留档天数', latest: '留档日期异常，无法核对信号', gauges: [] })
      previous = row.date
    }
    const last = rows.at(-1)
    const lastDate = str(last?.date)
    const timely = rows.flatMap(row => {
      const signal = timelyK1Signal(row)
      return signal ? [{ row, signal }] : []
    })
    const latestTimely = timely.at(-1)
    const checks: Check[] = [
      { label: '逐日留档', ...readingStatus({ observed: lastDate, threshold: { unit: 'days', max: FRESHNESS.dailyQuote.max }, now, notBefore: '2026-12-02' }) },
    ]
    if (last && latestTimely?.row !== last) {
      const observed = str(latestTimely?.row.date)
      const result = readingStatus({ observed, threshold: { unit: 'days', max: FRESHNESS.dailyQuote.max }, now })
      checks.push({ label: '按时取得的均线信号', observed, ...result, status: result.status === 'ok' ? 'lagging' : result.status,
        detail: `最近一行缺少可用的按时读数。${result.detail}` })
    }
    const totalDays = Math.round((Date.parse(CRYPTO_END) - Date.parse(CRYPTO_START)) / 86_400_000) + 1
    const elapsed = lastDate ? Math.round((Date.parse(lastDate) - Date.parse(CRYPTO_START)) / 86_400_000) + 1 : 0
    const gaps = Math.max(0, elapsed - rows.length)
    const unavailable = rows.length - timely.length
    let downs = 0
    timely.forEach(({ signal }, i) => { if (i > 0 && timely[i - 1].signal === 'btc' && signal === 'cash') downs++ })
    const signal = latestTimely?.signal === 'btc' ? '趋势开（持有 BTC）' : '趋势关（现金）'
    const latest = latestTimely?.row === last && latestTimely ? signal
      : `缺少可用的按时读数${latestTimely ? `，沿用 ${str(latestTimely.row.date)} ${signal}` : ''}`
    return combine(checks, {
      accumulated: rows.length ? `${rows.length} 天留档${gaps ? `，缺 ${gaps} 天` : ''}${unavailable ? `，其中 ${unavailable} 天没有可用的按时读数` : ''}` : '尚无记录',
      latest: lastDate ? `${lastDate}：${latest}` : `尚无记录（${CRYPTO_START} 起每天一行）`,
      notes: gaps ? [`日历留档漏记 ${gaps} 天，原样保留断点。`] : undefined,
      gauges: [
        {
          label: '均线信号覆盖：按时取得的天数',
          value: `${timely.length} 天`,
          target: `${totalDays} 天`,
          distance: `${Math.max(0, totalDays - timely.length)} 天没有按时读数（含尚未到期）`,
          progress: timely.length / totalDays,
        },
        {
          label: '200 日线下穿：按时取得的信号估算',
          value: `${downs} 次`,
          target: '≥ 5 次',
          distance: downs >= 5 ? '已记录至少 5 次信号切换，判定时按真实减仓核对' : `按信号切换还差 ${5 - downs} 次，判定时按真实减仓核对`,
          progress: Math.min(1, downs / 5),
        },
      ],
    })
  },
}

const GSR_SILVER_START = '2026-12-01'
const GSR_SILVER_TARGET = 5
const gsrSilver: MonitorRecord = {
  id: 'gsr-silver-l069',
  name: '金银比 + VIX 双高全仓白银两个月前推',
  ledger: 'L-069',
  verdict: { kind: 'pending', text: 'L-066 历史 12 笔中白银固定两个月平均 +7.08%、标普 +3.21%，跑赢 7/12；这个写法是用户看过结果后选定的，历史只作参考，是否成立看 2026-12 起的前推。不改综合策略仓位规则。' },
  market: '美股 / 白银',
  start: '2026-12-01 起，每个美股交易日一行',
  cadence: '纽约收盘后读金银比与 VIX；信号首次成立次日收盘买 SLV，固定两个月后收盘卖出；只追加',
  sources: ['gsrSilver'],
  reviews: [{ date: '2036-11-30', label: '不满 5 笔时最迟描述一次（不判定）' }],
  rules: [
    { text: '前推结算满 5 笔时判定：白银相对 SPY 的平均超额与中位超额都 > 0，且跑赢过半 → 前推确认；否则前推不成立。', source: 'L-069 SPEC「判定」' },
    { text: '前推期内不改信号、门槛、持有期与资产；已写入的读数与已结算交易只追加。', source: 'L-069 SPEC「规则」「记录」' },
  ],
  expected: { text: '按 2005–2026 年约每 1.8 年一笔估算，满 5 笔大约要 8–10 年。', source: 'L-069 SPEC「判定」' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['gsrSilver'])
    if (fail) return fail
    const d = obj(loaded.gsrSilver?.data)
    const readings = arr(d?.readings).filter(Array.isArray) as unknown[][]
    const trades = arr(d?.trades).map(obj).filter((t): t is Obj => !!t)
    const last = readings.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日读数', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, notBefore: '2026-12-03' }) },
    ]
    const closed = trades.filter(t => t.status === 'closed')
    const open = trades.find(t => t.status !== 'closed')
    const excess = closed.map(t => (num(t.slvReturn) ?? 0) - (num(t.spyReturn) ?? 0))
    const wins = excess.filter(v => v > 0).length
    const rank = typeof last?.[3] === 'number' ? last[3] : null
    const signal = last ? `VIX ${last[1]}、金银比 ${last[2]}（分位 ${pct(rank, 1)}）、信号${last[4] ? '成立' : '未成立'}` : ''
    return combine(checks, {
      accumulated: readings.length ? `${readings.length} 个交易日读数，${trades.length} 笔交易（已结算 ${closed.length}）` : '尚无记录',
      latest: lastDate
        ? `${lastDate}：${signal}${open ? `；持仓中，${str(open.buy) ?? '待买入'} 买入、${str(open.expiry) ?? '—'} 到期` : ''}`
        : `尚无记录（${GSR_SILVER_START} 起每个交易日一行）`,
      gauges: [{
        label: '判定条件：前推结算满 5 笔',
        value: `${closed.length} 笔${closed.length ? `（白银跑赢 ${wins} 笔）` : ''}`,
        target: `≥ ${GSR_SILVER_TARGET} 笔`,
        distance: closed.length >= GSR_SILVER_TARGET ? '已满足，可以判定' : `还差 ${GSR_SILVER_TARGET - closed.length} 笔`,
        progress: Math.min(1, closed.length / GSR_SILVER_TARGET),
      }],
    })
  },
}

const ERP_RETURN_START = '2027-01'
const erp: MonitorRecord = {
  id: 'erp-l057',
  name: 'A 股股债性价比（ERP）三档前推',
  ledger: 'L-057',
  verdict: { kind: 'failed', text: 'L-057 预注册等级「不稳定」：六道门槛全部没过，但波动比 0.992 小于 1，没有被正式证伪；按页面规则归「不通过」。历史只能证伪，是否成立只看 2026-12 起的前推。' },
  market: 'A 股',
  start: '2026-12-31 收盘后写第一行，每月一行',
  cadence: '每月最后一个交易日收盘后计算，下一交易日开盘前写入；只追加',
  sources: ['erp'],
  reviews: [
    { date: '2029-12', label: '满 36 个月中期报告：只做描述，不判定、不调整规则' },
    { date: '2031-12', label: '最早判定：贵档新进入 ≥ 3 次与收益期满 60 个月两者中较晚者' },
    { date: '2036-11', label: '最迟必须判定一次' },
  ],
  rules: [
    { text: '判定时点 = 贵档累计新进入 ≥ 3 次的那个月末与前推收益期满 60 个月（收益期从 2027-01 的首个生效日起算，即 2031-12 月末）两者中较晚者；最迟 2036-11 月末必须判定一次。', source: 'L-057 预注册第九节 (c)' },
    { text: '前推期波动 ÷ 同平均仓位恒定持有的波动 ≤ 0.99，且最大回撤不深于后者 → 前推通过；否则前推不通过。', source: 'L-057 预注册第九节 (c)（白话转述；门槛 0.99 由冻结前模拟确定）' },
    { text: '前推期内不改规则、不改阈值、不换窗口；记录文件只追加。', source: 'L-057 预注册第九节 (e)' },
  ],
  expected: { text: '按历史频率（贵档约每年 0.3 次新进入），预计需要约 10 年。', source: 'L-057 预注册第九节 (c)' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['erp'])
    if (fail) return fail
    const text = loaded.erp?.text ?? ''
    const s = summarizeL057(text)
    const checks: Check[] = [
      { label: '月度写入', ...readingStatus({ observed: s.last?.decision_date ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-08' }) },
    ]
    const tierText = (t: number | null | undefined): string => (t === 1 ? '满仓' : t === 0.75 ? '75%' : t === 0.5 ? '半仓（贵档）' : '—')
    const months = Math.max(0, monthsBetween(ERP_RETURN_START, todayOf(now).slice(0, 7)))
    return combine(checks, {
      accumulated: s.rows ? `${s.rows} 行${s.missing ? `（其中 ${s.missing} 行漏写）` : ''}` : '尚无记录',
      latest: s.last ? `${s.last.decision_date}：${tierText(s.last.tier)}` : '尚无记录（2026-12-31 收盘后写第一行）',
      gauges: [
        {
          label: '判定前提一：贵档新进入次数',
          value: `${s.expensiveNewEntries} 次`,
          target: '≥ 3 次',
          distance: s.expensiveNewEntries >= 3 ? '已满足' : `还差 ${3 - s.expensiveNewEntries} 次`,
          progress: Math.min(1, s.expensiveNewEntries / 3),
        },
        {
          label: '判定前提二：前推收益期（自 2027-01 起）',
          value: `${Math.min(months, 60)} 个月`,
          target: '60 个月',
          distance: months >= 60 ? '已满足' : `还差 ${60 - months} 个月`,
          progress: Math.min(1, months / 60),
        },
        {
          label: '判定门槛：波动比 ≤ 0.99 且回撤不更深',
          value: '记录里没有收益',
          target: '≤ 0.99',
          distance: '只在判定时点用前推期日收益计算，这里不提前估算',
        },
      ],
    })
  },
}

const factorCn: MonitorRecord = {
  id: 'factorlab-cn',
  name: 'A 股因子锁箱候选前推记账',
  ledger: 'L-038（L-043 同批）',
  verdict: { kind: 'pending', text: '2026-12-24 打开锁箱各确认一次（2023-11 至 2026-11，37 期）：盈余惊喜 +0.450% / 月、营收惊喜 +0.504%、四合一组合 +0.606%，都超过门槛，Holm 校正后 p 分别为 0.375、0.375、0.306，判「方向一致、证据不足」；换手稳定 +0.101%（门槛 0.226%），判「不通过」并撤下。四项均不进组合，按原约定保留前推记账。' },
  market: 'A 股',
  start: '2026-12 起，每月一行（锁箱 2026-11-30 结束后）',
  cadence: '每月补行情后手动运行前推记账；已写月份冻结',
  sources: [],
  reviews: [
    { date: '2026-12', label: '已解封锁箱并确认：三个方向一致、证据不足，一个不通过（2026-12-24）', done: true },
    { date: '2027-12', label: '「方向一致、证据不足」的三个候选用锁箱 + 前推合计 48 期重新判定一次' },
  ],
  rules: [
    { text: '「方向一致、证据不足」的放「研究中」并继续前推，2027-12 用锁箱 + 前推合计 48 期按同一门槛重判一次；「不通过」的撤下。不论结论，三个候选都从 2026-12 起按月前推记账，前推累计满 24 期后每月复核，累计 t 值 < −1 时撤下。', source: 'L-038 预注册「去向」' },
    { text: '不论结论，都从 2026-12 起按月前推记账，前推累计满 24 期后每月复核，累计 t 值 < −1 时撤下。', source: 'L-043 预注册（K4 四因子组合）' },
  ],
  expected: { text: '功效：真实有效时「通过」概率仅 11%–17%（指锁箱确认，不是前推）。', source: 'L-038 登记' },
  remark: '换手稳定已在锁箱确认时撤下。下方进度只统计前推期的撤下条件，按 CLARIFY-1 执行。',
  evaluate(_loaded, now) {
    return factorForward(forwardCn, 'cn', now)
  },
}

const factorHk: MonitorRecord = {
  id: 'factorlab-hk',
  name: '港股因子候选前推记账',
  ledger: 'L-045',
  verdict: { kind: 'pending', text: 'L-045 锁箱确认通过（2026-12-06），前推记账待判：等权月超额 +0.641%（门槛 0.268%），NW t 2.05、单边 p 0.020。港股数据缺退市股（等级 B），按预注册只放「研究中」；要进「通过检验」还需 A 股对照另行检验成立。' },
  market: '港股',
  start: '2026-12 起，每月一行（锁箱 2026-11-30 结束后）',
  cadence: '每月全量补行情后手动运行前推记账；已写月份冻结',
  sources: [],
  reviews: [
    { date: '2026-12', label: '已解封锁箱并确认：通过（2026-12-06）', done: true },
  ],
  rules: [
    { text: '不论结论，都从 2026-12 起按月前推记账，前推累计满 24 期后每月复核，累计 t 值 < −1 时撤下。', source: 'L-045 预注册' },
    { text: '本项锁箱确认通过，仍只列为研究中（等级 B）。须另行预注册并通过 A 股对照检验，才可列入「通过检验」。', source: 'L-045 预注册' },
  ],
  expected: null,
  remark: '港股没有增量行情，每月全量重下日线后手动运行前推记账（forward run --market hk）；撤下口径同 A 股（CLARIFY-1）。港股数据只含当前上市股，等级 B。',
  evaluate(_loaded, now) {
    return factorForward(forwardHk, 'hk', now)
  },
}

const factorUs: MonitorRecord = {
  id: 'factorlab-us',
  name: '美股因子候选前推',
  ledger: 'L-044（预留）',
  verdict: { kind: 'pending', text: 'L-044 预留，计划 2027-01 预注册，尚未检验。' },
  market: '美股',
  start: '未定',
  cadence: '没有前推记录',
  sources: [],
  reviews: [],
  rules: [],
  expected: null,
  remark: '美股文献因子计划 2027-01 预注册，目前没有冻结候选，也没有前推记录；风格轮动的锁箱确认不另记前推。',
  evaluate() {
    return { status: 'none', checks: [], accumulated: '—', latest: '没有前推记录', gauges: [] }
  },
}

const REFILL_START = '2026-12'
const REFILL_MF_MONTHS = 36
const REFILL_SEGMENTS = 3
const REFILL_VERDICT: Record<string, string> = { accumulating: '积累中', confirmed: '前推确认', rejected: '前推不成立' }
const refill: MonitorRecord = {
  id: 'refill-l086',
  name: '谷底回补 + 管理期货补位前推影子记录',
  ledger: 'L-086',
  verdict: { kind: 'pending', text: 'L-078「谷底回补 + 管理期货补位」判「历史未证伪」（原研究月末口径：1987–2026 年化 12.40%、回撤 −20.55%；按日净值 12.28% / −32.8%，现行 10.18% / −32.9%）；美国历史都已看过，是否成立看 2026-12 起的前推。不改综合策略仓位规则。' },
  market: '美股',
  start: '2026-12 起，每月一行（2026-11 月末为起点读数，不计收益）',
  cadence: '每月初读上月末回补信号与实际公布的 v2.2 档位，结算上月 R2、现行、现行 + 管理期货与持有 SPY 的月收益；只追加',
  sources: ['refill'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2029-12', label: '管理期货部分满 36 个月（2026-12 至 2029-11）判定' },
    { phase: 'refill', date: '2036-11-30', label: '回补不满 3 段时最迟描述一次（不判定）' },
  ],
  rules: [
    { text: '管理期货部分：2026-12 至 2029-11 共 36 个月，「现行 + 管理期货（不回补）」年化 > 现行、最大回撤不比现行深超过 1 个百分点、夏普 ≥ 现行 → 前推确认；任何一条不满足 → 前推不成立。', source: 'L-086 SPEC 第 4.1 节' },
    { text: '回补部分：前推结束满 3 段回补时判定，3 段里「回补 + 管理期货」对「现行 + 管理期货」的财富比乘积 > 1、至少 2 段 > 1，且「回补 + 管理期货」回撤不比现行深超过 3 个百分点 → 前推确认；否则不成立。任何一段结束时财富比 < 0.95 立即判不成立。', source: 'L-086 SPEC 第 4.2 节' },
    { text: '前推期内不改信号、门槛、窗口、资产与成本；已写入的读数与月度收益只追加。', source: 'L-086 SPEC 第 3、4.3 节' },
  ],
  expected: { text: 'L-078 的 16 段回补分布在 1975–2026 年（约每 3.2 年一段），满 3 段大约要 10 年；36 个月内很可能一次回补都不触发，那时只能检验管理期货部分。', source: 'L-086 SPEC 第 4.2 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['refill'])
    if (fail) return fail
    const d = obj(loaded.refill?.data)
    const readings = arr(d?.readings).map(obj).filter((r): r is Obj => !!r && r.phase !== 'pre')
    const months = arr(d?.months).map(obj).filter((r): r is Obj => !!r)
    const summary = obj(d?.summary)
    const mf = obj(summary?.mf)
    const refillPart = obj(summary?.refill)
    const last = readings.at(-1)
    const next = obj(last?.next)
    const r2 = obj(next?.R2)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: str(last?.lastDay) ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2026-12-10' }) },
    ]
    const mfMonths = num(mf?.months) ?? 0
    const segments = num(refillPart?.complete) ?? 0
    const stats = obj(summary?.stats)
    const cum = (id: string): number | null => num(obj(stats?.[id])?.cum)
    return combine(checks, {
      accumulated: months.length
        ? `${months.length} 个前推收益月；累计 回补 + 管理期货 ${signedPct(cum('R2'))}、现行 ${signedPct(cum('B'))}、现行 + 管理期货 ${signedPct(cum('E1'))}、SPY ${signedPct(cum('H'))}`
        : '尚无前推收益月',
      latest: last
        ? `${str(last.m)} 月末：档位 ${TIER_LABEL[str(last.tier) ?? ''] ?? '—'}，回补信号${last.S ? '成立' : '未成立'}，${last.T ? '站在' : '低于'}十个月均线；${str(next?.t) ?? '—'} ${next?.refill ? '回补' : '不回补'}，股票 ${pct(num(r2?.eq))}、管理期货 ${pct(num(r2?.mf))}`
        : `尚无起点读数（2026-11 月末读数在 2026-12 初写入，${REFILL_START} 起每月一行）`,
      gauges: [
        {
          label: '管理期货部分：满 36 个月判定',
          value: `${mfMonths} 个月（${REFILL_VERDICT[str(mf?.verdict) ?? 'accumulating'] ?? '—'}）`,
          target: `${REFILL_MF_MONTHS} 个月（2029-11）`,
          distance: mfMonths >= REFILL_MF_MONTHS ? '已满足，可以判定' : `还差 ${REFILL_MF_MONTHS - mfMonths} 个月`,
          progress: Math.min(1, mfMonths / REFILL_MF_MONTHS),
        },
        {
          label: '回补部分：满 3 段判定',
          value: `${segments} 段（${REFILL_VERDICT[str(refillPart?.verdict) ?? 'accumulating'] ?? '—'}）`,
          target: `≥ ${REFILL_SEGMENTS} 段`,
          distance: segments >= REFILL_SEGMENTS ? '已满足，可以判定' : `还差 ${REFILL_SEGMENTS - segments} 段`,
          progress: Math.min(1, segments / REFILL_SEGMENTS),
        },
      ],
    })
  },
}

const LIMITDOWN_START = '2026-12-01'
const LIMITDOWN_EVENTS = 10
const limitdown: MonitorRecord = {
  id: 'limitdown-l087',
  name: 'A 股跌停潮半仓前推',
  ledger: 'L-087（规则即 L-047 C1）',
  verdict: { kind: 'pending', text: 'L-047 C1「部分成立」：2006–2023 年最大回撤 −71.6% → −58.9%、两半都有效，但时机检验 Holm p 0.141 未过。L-084 按攻守二选一口径挑为 A 股防守型线索，2026-12 起前推确认。不改仓位规则。' },
  market: 'A 股',
  start: '2026-12-01 起，每个 A 股交易日一行',
  cadence: '收盘后用东财全市场快照算跌停占比；≥ 5% 次日收盘降到半仓，持续 20 个交易日；标的沪深 300 全收益；只追加',
  sources: ['limitdown'],
  reviews: [{ phase: 'final', date: '2036-11-30', label: '第一次判定未确认也未否定、或不满 10 个窗口时，最迟判定 / 描述一次' }],
  rules: [
    { text: '第 10 个半仓窗口结束时判定：遇到 20% 以上大跌，窗口合计相对满仓为正，最大回撤浅 ≥ 3 个百分点，年化比持有少不超过 1 个百分点，胜过同平均仓位 → 前推确认。', source: 'L-087 SPEC 第 5 节' },
    { text: '窗口合计为负且不胜过同平均仓位；或遇到大跌但回撤没浅 3 个百分点、窗口合计也为负 → 前推不成立。漏记交易日按未触发处理，不补录；已写入内容只追加。', source: 'L-087 SPEC 第 4、5 节' },
  ],
  expected: { text: '2006–2023 年按同一口径约每年 2 个半仓窗口（共 34 个），等到第 10 个窗口大约 3–7 年、中位约 5 年。', source: 'L-087 SPEC 第 5.2、6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['limitdown'])
    if (fail) return fail
    const d = obj(loaded.limitdown?.data)
    const readings = arr(d?.readings).filter(Array.isArray) as unknown[][]
    const missing = arr(d?.missing)
    const events = arr(d?.events).map(obj).filter((e): e is Obj => !!e)
    const state = obj(d?.state)
    const last = readings.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日读数', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-03' }) },
    ]
    const closed = events.filter(e => e.status === 'closed').length
    const half = (num(state?.exposureNext) ?? 1) < 1 || (num(state?.exposureAfter) ?? 1) < 1
    return combine(checks, {
      accumulated: readings.length ? `${readings.length} 个交易日读数，${events.length} 个半仓窗口（已结束 ${closed}）${missing.length ? `，漏记 ${missing.length} 天` : ''}` : '尚无记录',
      latest: lastDate
        ? `${lastDate}：跌停占比 ${pct(num(last?.[1]), 2)}${last?.[4] ? '，触发' : ''}；${half ? `半仓窗口中（最后触发 ${str(state?.lastTrigger) ?? '—'}）` : '满仓'}`
        : `尚无记录（${LIMITDOWN_START} 起每个交易日一行）`,
      gauges: [{
        label: '判定条件：第 10 个半仓窗口结束',
        value: `${closed} 个`,
        target: `≥ ${LIMITDOWN_EVENTS} 个`,
        distance: closed >= LIMITDOWN_EVENTS ? '已满足，按 SPEC 判定' : `还差 ${LIMITDOWN_EVENTS - closed} 个`,
        progress: Math.min(1, closed / LIMITDOWN_EVENTS),
      }],
      ...(missing.length ? { notes: [`漏记交易日：${missing.join('、')}（按未触发处理）`] } : {}),
    })
  },
}

const CBOND_FIRST_RANK = '2026-11-30'
const CBOND_DECISION_MONTHS = 36
const cbond: MonitorRecord = {
  id: 'cbond-l093',
  name: '可转债双低轮动前推',
  ledger: 'L-093 前推（规则即 L-093 C1）',
  verdict: { kind: 'pending', text: 'L-093 C1「部分成立（历史）」：2018–2026 年化 12.40%（按当时已公告的日期重测为 12.22%）对中证转债 4.78%，最大回撤 −22.53% 对 −21.85%，夏普 0.74 对 0.28；只差「前后两半都要过」这一条（前半段回撤深 8.4 个百分点）。双低在 2018–2021 年流行，历史不是样本外，2026-11-30 起前推确认。不改仓位规则。' },
  market: 'A 股可转债',
  start: '2026-11-30 起，每月最后一个交易日写一份名单，每个交易日记账',
  cadence: '月末收盘后用东财数据中心当天转债价格与溢价率排序，「价格 + 溢价率」最低 20 只，须在下一交易日 15:00 成交前写入；之后逐日记持仓与中证转债收盘；只追加',
  sources: ['cbond'],
  reviews: [
    { date: '2029-12-03', label: '满 36 个月第一次判定（起点月 + 36 个月之后的第一个交易日）' },
    { phase: 'final', date: '2031-12-01', label: '第一次「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '年化至少比中证转债多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数，三条都过 → 前推确认；没跑赢指数，或多赚不到 2 个百分点且夏普也更低 → 前推不成立；其余第一次判「不确定」，满 60 个月仍不满足的记「前推部分成立」。', source: 'L-093 前推 SPEC 第 5 节' },
    { text: '名单须在成交日北京 15:00 前写入，过时限记漏记、这个月不调仓、不补录；漏记超过月数 1/6 只描述不判定；已写入内容只追加。', source: 'L-093 前推 SPEC 第 4、5 节' },
  ],
  expected: { text: '历史回放（样本内）：从每个月末起算满 36 个月，71 次里「前推确认」8 次、「不确定」62 次（63 个窗口回撤比指数深 3 个百分点以上）、「前推不成立」1 次；最可能的结局是「前推部分成立」。', source: 'L-093 前推 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['cbond'])
    if (fail) return fail
    const d = obj(loaded.cbond?.data)
    const rankings = arr(d?.rankings).map(obj).filter((e): e is Obj => !!e)
    const missed = arr(d?.missedRankings)
    const prices = arr(d?.prices).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const current = obj(d?.current)
    const lastRank = str(rankings.at(-1)?.rankDate) ?? null
    const lastPrice = typeof prices.at(-1)?.[0] === 'string' ? prices.at(-1)![0] as string : null
    const checks: Check[] = [
      { label: '月末名单', ...readingStatus({ observed: lastRank, threshold: FRESHNESS.monthly, now, notBefore: '2026-12-02' }) },
      { label: '逐日记账', ...readingStatus({ observed: lastPrice, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-03' }) },
    ]
    const months = num(summary?.months) ?? 0
    const s = obj(summary?.strategy), h = obj(summary?.hold)
    return combine(checks, {
      accumulated: rankings.length ? `${rankings.length} 份名单、${prices.length} 个交易日记账${missed.length ? `，漏记 ${missed.length} 个月` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：双低 ${pct(num(s?.total), 2)}、中证转债 ${pct(num(h?.total), 2)}；回撤 ${pct(num(s?.maxDrawdown), 2)} 对 ${pct(num(h?.maxDrawdown), 2)}${current ? `；O1 ${current.O1 ? '✓' : '✗'} O2 ${current.O2 ? '✓' : '✗'} O3 ${current.O3 ? '✓' : '✗'}（未到判定时点）` : ''}`
        : lastRank ? `${lastRank} 名单已写入，等成交日收盘开始记账` : `尚无记录（${CBOND_FIRST_RANK} 起每月一份名单）`,
      gauges: [{
        label: '判定条件：满 36 个月',
        value: `${months} 个月`,
        target: `≥ ${CBOND_DECISION_MONTHS} 个月`,
        distance: months >= CBOND_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${CBOND_DECISION_MONTHS - months} 个月`,
        progress: Math.min(1, months / CBOND_DECISION_MONTHS),
      }],
      ...(missed.length ? { notes: [`漏记月份：${missed.join('、')}（这个月不调仓，不补录）`] } : {}),
    })
  },
}

const CBOND_BSDL_FIRST_RANK = '2026-12-31'
const CBOND_BSDL_DECISION_MONTHS = 36
const cbondBsdl: MonitorRecord = {
  id: 'cbond-bsdl-l139',
  name: '可转债「模型价 + 双低」前推',
  ledger: 'L-139 前推（规则来自 L-137 探索格 X4）',
  verdict: { kind: 'pending', text: 'L-137 探索 X4：按 BS 模型偏离与双低两个排名取平均挑 20 只转债，2018–2026 年化 15.90% / 回撤 −22.97%，中证转债 4.78% / −21.85%；看过 C1 与双低之后才组合出来，事后挑出。前推改用正股收盘还原转股价（原字段 2025-11 起空缺），同规则历史近似 20.11% / −26.40%。2026-12-31 起前推确认，另报同期双低。不改仓位规则。' },
  market: 'A 股可转债',
  start: '2026-12-31 起，每月最后一个交易日写一份名单，每个交易日记账',
  cadence: '月末收盘后用东财数据中心当天与过去 120 个交易日转债数据、个股估值表正股收盘、Shibor 3M 算 BS 理论价，「偏离 + 双低」两排名平均最低 20 只，须在下一交易日 15:00 成交前写入；之后逐日记持仓与中证转债收盘；只追加',
  sources: ['cbondBsdl'],
  reviews: [
    { date: '2030-01-02', label: '满 36 个月第一次判定（起点月 + 36 个月之后的第一个交易日）' },
    { phase: 'final', date: '2032-01-02', label: '第一次「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '年化至少比中证转债多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数，三条都过 → 前推确认；没跑赢指数，或多赚不到 2 个百分点且夏普也更低 → 前推不成立；其余第一次判「不确定」，满 60 个月仍不满足的记「前推部分成立」。同期 L-093 双低只报告。', source: 'L-139 SPEC 第 5 节' },
    { text: '名单须在成交日北京 15:00 前写入，过时限记漏记、这个月不调仓、不补录；排序日数据不完整（转债行 < 97%、正股收盘 < 90%、7 天内无 Shibor）不排序；漏记超过月数 1/6 只描述不判定；已写入内容只追加。', source: 'L-139 SPEC 第 4、5 节' },
  ],
  expected: { text: '历史回放（样本内、前推口径）：从每个月末起算满 36 个月，71 次里「前推确认」35 次、「不确定」36 次（都卡在回撤深 3 个百分点以上）、「不成立」0 次；起点 2020-11 以前全部不确定、以后全部确认。事后挑出的组合样本外大概率更弱，最可能「前推部分成立」。', source: 'L-139 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['cbondBsdl'])
    if (fail) return fail
    const d = obj(loaded.cbondBsdl?.data)
    const rankings = arr(d?.rankings).map(obj).filter((e): e is Obj => !!e)
    const missed = arr(d?.missedRankings)
    const prices = arr(d?.prices).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const current = obj(d?.current)
    const vs = obj(d?.versusL093)
    const lastRank = str(rankings.at(-1)?.rankDate) ?? null
    const lastPrice = typeof prices.at(-1)?.[0] === 'string' ? prices.at(-1)![0] as string : null
    const checks: Check[] = [
      { label: '月末名单', ...readingStatus({ observed: lastRank, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-05' }) },
      { label: '逐日记账', ...readingStatus({ observed: lastPrice, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2027-01-06' }) },
    ]
    const months = num(summary?.months) ?? 0
    const s = obj(summary?.strategy), h = obj(summary?.hold), l = obj(vs?.l093)
    return combine(checks, {
      accumulated: rankings.length ? `${rankings.length} 份名单、${prices.length} 个交易日记账${missed.length ? `，漏记 ${missed.length} 个月` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：模型价 + 双低 ${pct(num(s?.total), 2)}、中证转债 ${pct(num(h?.total), 2)}${vs ? `、双低 ${pct(num(l?.total), 2)}` : ''}；回撤 ${pct(num(s?.maxDrawdown), 2)} 对 ${pct(num(h?.maxDrawdown), 2)}${current ? `；O1 ${current.O1 ? '✓' : '✗'} O2 ${current.O2 ? '✓' : '✗'} O3 ${current.O3 ? '✓' : '✗'}（未到判定时点）` : ''}`
        : lastRank ? `${lastRank} 名单已写入，等成交日收盘开始记账` : `尚无记录（${CBOND_BSDL_FIRST_RANK} 起每月一份名单）`,
      gauges: [{
        label: '判定条件：满 36 个月',
        value: `${months} 个月`,
        target: `≥ ${CBOND_BSDL_DECISION_MONTHS} 个月`,
        distance: months >= CBOND_BSDL_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${CBOND_BSDL_DECISION_MONTHS - months} 个月`,
        progress: Math.min(1, months / CBOND_BSDL_DECISION_MONTHS),
      }],
      ...(missed.length ? { notes: [`漏记月份：${missed.join('、')}（这个月不调仓，不补录）`] } : {}),
    })
  },
}

const LV_START = '2026-12-01'
const LV_DECISION_MONTHS = 36
const lvTiming: MonitorRecord = {
  id: 'lv-timing-l110',
  name: '红利低波底仓 + 沪深 300 影子择时前推',
  ledger: 'L-110（规则来自 L-109 附录 3）',
  verdict: { kind: 'pending', text: 'L-154 次日成交复核：2014 年起 LV-F2 年化 9.18%、最大回撤 −22.56%，持有沪深 300 6.62% / −46.1%；但 2014-01～2020-06 前半段年化低 2.3 个百分点，优势来自 2020 年下半年后的红利低波行情，写法在已见数据上多轮挑出。2026-12-01 起仍按冻结的 L-110 规则前推。' },
  market: 'A 股',
  start: '2026-12-01 起，每个 A 股交易日一行（2026-11-30 收盘建仓）',
  cadence: '收盘后取中证官网 H00300 / H20269 / 000300 / 000922 收盘与站内股债息差；C1 红利低波底仓按息差 z 取 30 / 50 / 70%，C2 恒 50%，其余跟沪深 300「择时 + 只认金叉」影子；只追加',
  sources: ['lvTiming'],
  reviews: [
    { date: '2029-12-03', label: '满 36 个月第一次判定（区间 2026-12-01 至 2029-11-30）' },
    { date: '2031-12-01', label: '「暂未证伪」或「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '年化高于持有沪深 300、最大回撤浅 ≥ 10 个百分点、年化不低于同平均暴露静态，且区间内沪深 300 出现过 ≥ 20% 回撤 → 前推确认；年化低 1 个百分点以上、回撤更深或年化低于静态 1 个百分点以上 → 前推不成立；没遇到大跌的记「暂未证伪」，其余「不确定」，满 60 个月再判一次。', source: 'L-110 SPEC 第 5 节' },
    { text: '收盘、息差、z、影子状态与底仓只追加；息差落后超过 5 个交易日沿用上一日底仓；漏记日仓位沿用、不补录，漏记超过 1 / 10 只描述不判定。', source: 'L-110 SPEC 第 4 节' },
  ],
  expected: { text: '已见数据回放：120 个 36 个月窗口里 C1 确认 62 / 不成立 49 / 不确定 9，C2 60 / 52 / 8；2016–2018 年起点全部不成立、2019–2022 年起点几乎全部确认——结果主要由红利低波是否强于沪深 300 决定，约一半机会。', source: 'L-110 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['lvTiming'])
    if (fail) return fail
    const d = obj(loaded.lvTiming?.data)
    const days = (arr(d?.days).filter(Array.isArray) as unknown[][]).filter(r => !(Array.isArray(r[15]) && (r[15] as unknown[]).includes('base')))
    const missing = arr(d?.missing)
    const summary = obj(d?.summary)
    const state = obj(d?.state)
    const last = days.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日记账', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-03' }) },
    ]
    const strategies = obj(summary?.strategies)
    const s1 = obj(strategies?.LVF2), s2 = obj(strategies?.LVMIX50), h = obj(strategies?.HOLD300)
    const months = num(summary?.months) ?? 0
    const next = obj(state?.weightsNext)
    const nextF2 = obj(next?.LVF2)
    const execution = obj(obj(d?.execution)?.summary)
    const corrected = num(obj(obj(execution?.strategies)?.LVF2)?.total)
    const comparison = corrected == null ? '' : `。改成第二天成交来算，累计 ${signedPct(corrected, 2)}`
    let stateText = ''
    if (state && (state.shadow === 0 || state.shadow === 1)) {
      stateText = `影子${state.shadow === 1 ? '持有沪深 300' : '空仓'}，息差 z ${num(state.z)?.toFixed(2) ?? '—'}，C1 下一交易日红利低波 ${pct(num(nextF2?.lv))}、沪深 300 ${pct(num(nextF2?.hs))}（不含当天可能的死叉）`
    } else if (d?.state != null || last || summary) {
      stateText = '影子仓位无法核对'
      checks.push({ label: '影子信号', status: 'broken', lag: null, detail: stateText })
    }
    return combine(checks, {
      accumulated: days.length ? `${days.length} 个交易日记账${missing.length ? `，漏记 ${missing.length} 天` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}（按原来定死的算法）：C1 ${signedPct(num(s1?.total), 2)}、C2 ${signedPct(num(s2?.total), 2)}、沪深 300 ${signedPct(num(h?.total), 2)}；回撤 ${pct(num(s1?.maxDrawdown), 1)} / ${pct(num(s2?.maxDrawdown), 1)} / ${pct(num(h?.maxDrawdown), 1)}。${stateText}${comparison}`
        : `尚无记录（${LV_START} 起每个交易日一行）${stateText ? `；建仓：${stateText}` : ''}`,
      gauges: [
        {
          label: '判定条件一：满 36 个月',
          value: monthsCount(months),
          target: `≥ ${LV_DECISION_MONTHS} 个月`,
          distance: months >= LV_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${LV_DECISION_MONTHS - months} 个月`,
          progress: Math.min(1, months / LV_DECISION_MONTHS),
        },
        {
          label: '判定条件二：区间内沪深 300 回撤 ≥ 20%',
          value: summary ? (summary.hs300Drawdown20 ? '已出现' : `最深 ${pct(num(h?.maxDrawdown), 1)}`) : '—',
          target: '≥ 20%',
          distance: summary?.hs300Drawdown20 ? '已满足' : '未出现时只能判「暂未证伪」',
        },
      ],
      ...(missing.length ? { notes: [`漏记交易日：${missing.join('、')}（仓位沿用，不补录）`] } : {}),
    })
  },
}

const TURB_MF_FIRST = 36
const TURB_MF_FINAL = 60
const TURB_MF_VERDICT: Record<string, string> = {
  accumulating: '积累中', uncertain: '不确定（继续到 60 个月）', confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立',
}
const turbMf: MonitorRecord = {
  id: 'turb-mf-l138',
  name: '现行 + 湍流减半放管理期货前推',
  ledger: 'L-138（规则即 L-132 探索格 X4）',
  verdict: { kind: 'pending', text: 'L-132 探索格 X4（看过 C2 结果后提出，只是线索）：1987-01 至 2026-05 年化 11.21%、回撤 −14.86%，同窗口现行 10.26% / −20.06%；回撤改善一半来自 1987 年 9 月一次亮灯。2027-01 起用板块 ETF 湍流与 DBMF / KMLM 前推。不改综合策略。' },
  market: '美股',
  start: '2027-01 起，每月一行（2026-12 月末为起点读数，不计收益）',
  cadence: '每月初读上月末 9 只 SPDR 板块 ETF 的湍流读数与实际公布的 v2.2 档位，结算上月 X4、现行、减半放现金与持有 SPY 的月收益；只追加',
  sources: ['turbMf'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2030-01', label: '满 36 个月（2027-01 至 2029-12）第一次判定' },
    { phase: 'final', date: '2032-01', label: '第一次「不确定」时满 60 个月（至 2031-12）最后一次判定' },
  ],
  rules: [
    { text: '防守型：最大回撤比现行浅 ≥ 3 个百分点、年化不低于现行 − 0.5 个百分点、年化胜过同平均比例恒定缩小的现行，三条全过 → 前推确认。', source: 'L-138 SPEC 第 5.3、5.4 节' },
    { text: '回撤比现行深，或年化比现行低超过 1 个百分点 → 前推不成立；其余第一次判为不确定，60 个月仍不满足确认或不成立 → 前推部分成立。', source: 'L-138 SPEC 第 5.4 节' },
    { text: '前推期内不改信号、门槛、窗口、资产与成本；已写入的读数与月度收益只追加。', source: 'L-138 SPEC 第 1、4 节' },
  ],
  expected: { text: '历史滚动回放（L-132 原口径）满 36 个月：确认 44.5%、不确定 41.6%、不成立 13.9%（1999 年起 38% / 41% / 21%）；两次判定合起来确认约 57%。不确定几乎都卡在回撤一条：没遇到较深回撤时防守优势显不出来。', source: 'L-138 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['turbMf'])
    if (fail) return fail
    const d = obj(loaded.turbMf?.data)
    const readings = arr(d?.readings).map(obj).filter((r): r is Obj => !!r)
    const months = arr(d?.months).map(obj).filter((r): r is Obj => !!r)
    const summary = obj(d?.summary)
    const judgement = obj(summary?.judgement)
    const last = readings.at(-1)
    const next = obj(last?.next)
    const x4 = obj(next?.X4)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: str(last?.lastDay) ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-10' }) },
    ]
    const stats = obj(summary?.stats)
    const cum = (id: string): number | null => num(obj(stats?.[id])?.cum)
    const n = months.length
    return combine(checks, {
      accumulated: n
        ? `${n} 个前推收益月（湍流 ${num(summary?.turbulentMonths) ?? 0} 个）；累计 X4 ${signedPct(cum('X4'))}、现行 ${signedPct(cum('B'))}、减半放现金 ${signedPct(cum('C2'))}、SPY ${signedPct(cum('H'))}`
        : '尚无前推收益月',
      latest: last
        ? `${str(last.m)} 月末：湍流读数 ${num(last.d)?.toFixed(2) ?? '—'}（门槛 ${num(last.threshold)?.toFixed(2) ?? '—'}）${last.turbulent ? '湍流' : '不湍流'}，档位 ${TIER_LABEL[str(last.tier) ?? ''] ?? '—'}；${str(next?.t) ?? '—'} SPY ${pct(num(x4?.eq))}、管理期货 ${pct(num(x4?.mf))}、现金 ${pct(num(x4?.cash))}`
        : '尚无起点读数（2026-12 月末读数在 2027-01 初写入，2027-01 起每月一行）',
      gauges: [{
        label: '满 36 个月第一次判定（不确定则 60 个月）',
        value: `${n} 个月（${TURB_MF_VERDICT[str(judgement?.verdict) ?? 'accumulating'] ?? '—'}）`,
        target: `${TURB_MF_FIRST} 个月（2029-12；终判 ${TURB_MF_FINAL} 个月 2031-12）`,
        distance: n >= TURB_MF_FIRST ? '已满足，可以判定' : `还差 ${TURB_MF_FIRST - n} 个月`,
        progress: Math.min(1, n / TURB_MF_FIRST),
      }],
    })
  },
}

const L077K2_FIRST = 36
const L077K2_FINAL = 60
const L077K2_VERDICT: Record<string, string> = {
  accumulating: '积累中', uncertain: '不确定（继续到 60 个月）', confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立',
}
const l077k2: MonitorRecord = {
  id: 'l077k2-l141',
  name: '股票换板块轮动 + 现金放管理期货前推',
  ledger: 'L-141（规则即 L-077 第二个候选）',
  verdict: { kind: 'pending', text: 'L-077 第二个候选原判「不通过」（回撤比现行深 2.20 个百分点，超过当时 1 个百分点的容差），原判定不改：1987-01 至 2026-05 月末口径年化 13.30%、回撤 −22.26%，持有 11.41% / −50.31%；按日净值 12.86% / −37.1% 对 11.42% / −55.3%。按用户 2026-12-06 的新目标（年化多出 > 回撤多出）补建前推：2027-01 起用 9 只板块 ETF 与 DBMF / KMLM，主要对照持有 SPY。不改综合策略。' },
  market: '美股',
  start: '2027-01 起，每月一行（2026-12 月末为起点读数，不计收益）',
  cadence: '每月初读上月末 9 只 SPDR 板块 ETF 的 12−1 月动量前 3 与实际公布的 v2.2 档位，结算上月这个组合、持有 SPY、现行与不放管理期货写法的月收益；只追加',
  sources: ['l077k2'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2030-01', label: '满 36 个月（2027-01 至 2029-12）第一次判定' },
    { phase: 'final', date: '2032-01', label: '第一次「不确定」时满 60 个月（至 2031-12）最后一次判定' },
  ],
  rules: [
    { text: '对持有 SPY：年化多出的百分点 − 最大回撤多出的百分点 > 0（回撤按正数量级，比 SPY 浅记负），且年化不比 SPY 少超过 1 个百分点；对现行：年化多出 − 回撤多出 > 0。三条全过 → 前推确认。', source: 'L-141 SPEC 第 5.1、5.2、5.4 节' },
    { text: '年化比 SPY 少 2 个百分点以上，或对 SPY / 对现行的「年化多出 − 回撤多出」< −1 个百分点 → 前推不成立；其余第一次判为不确定，60 个月仍不满足确认或不成立 → 前推部分成立。', source: 'L-141 SPEC 第 5.4 节' },
    { text: '确认只允许另写新的预注册，不自动改综合策略；L-077 原判定不翻改。前推期内不改入选规则、门槛、窗口、资产与成本；已写入的读数与月度收益只追加。', source: 'L-141 SPEC 第 0、5.5、4 节' },
  ],
  expected: { text: '前推口径历史滚动回放满 36 个月：确认 49.8%、不确定 4.5%、不成立 45.6%；2010 年以后起点确认 24%、不成立 70%。结果几乎取决于 3 年里有没有大熊市：有则多半确认，一路上涨多半因年化落后 SPY 2 个百分点以上而不成立。', source: 'L-141 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['l077k2'])
    if (fail) return fail
    const d = obj(loaded.l077k2?.data)
    const readings = arr(d?.readings).map(obj).filter((r): r is Obj => !!r)
    const months = arr(d?.months).map(obj).filter((r): r is Obj => !!r)
    const summary = obj(d?.summary)
    const judgement = obj(summary?.judgement)
    const last = readings.at(-1)
    const next = obj(last?.next)
    const k2 = obj(next?.K2)
    const picks = arr(last?.picks).map(p => str(p)).filter((p): p is string => !!p)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: str(last?.lastDay) ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-10' }) },
    ]
    const stats = obj(summary?.stats)
    const cum = (id: string): number | null => num(obj(stats?.[id])?.cum)
    const n = months.length
    return combine(checks, {
      accumulated: n
        ? `${n} 个前推收益月；累计本组合 ${signedPct(cum('K2'))}、SPY ${signedPct(cum('H'))}、现行 ${signedPct(cum('B'))}、不放管理期货 ${signedPct(cum('K1'))}`
        : '尚无前推收益月',
      latest: last
        ? `${str(last.m)} 月末：入选 ${picks.join('、') || '—'}，档位 ${TIER_LABEL[str(last.tier) ?? ''] ?? '—'}；${str(next?.t) ?? '—'} 板块 ${pct(num(k2?.sec))}、管理期货 ${pct(num(k2?.mf))}、现金 ${pct(num(k2?.cash))}`
        : '尚无起点读数（2026-12 月末读数在 2027-01 初写入，2027-01 起每月一行）',
      gauges: [{
        label: '满 36 个月第一次判定（不确定则 60 个月）',
        value: `${n} 个月（${L077K2_VERDICT[str(judgement?.verdict) ?? 'accumulating'] ?? '—'}）`,
        target: `${L077K2_FIRST} 个月（2029-12；终判 ${L077K2_FINAL} 个月 2031-12）`,
        distance: n >= L077K2_FIRST ? '已满足，可以判定' : `还差 ${L077K2_FIRST - n} 个月`,
        progress: Math.min(1, n / L077K2_FIRST),
      }],
    })
  },
}

const ERP_RSRS_START = '2026-12-07'
const ERP_RSRS_DECISION_MONTHS = 36
const erpRsrs: MonitorRecord = {
  id: 'erp-rsrs-l140',
  name: '沪深 300 股债性价比 + RSRS 前推',
  ledger: 'L-140（规则即 L-135 探索格 E9）',
  verdict: { kind: 'pending', text: 'L-135 探索 E9：2008 年起年化 7.62%、最大回撤 −43.89%，持有沪深 300 全收益 0.52% / −71.33%，同平均仓位 1.85%；2020 年起比持有多 0.56、2023 年起多 2.94 个百分点。这是看过 RSRS 结果后拼的组合、ERP 族在冷却期，历史不是证据；2026-12-07 起前推确认。不改仓位规则。' },
  market: 'A 股',
  start: '2026-12-07 起，每个 A 股交易日一行（2026-12-07 收盘为基点）',
  cadence: '收盘后取中证官网 000300 最高 / 最低 / 收盘与 H00300 算 RSRS；月末读 L-057 前推记录当月行的乐咕 PE 与 10 年国债算股债性价比 z；目标仓位 = max(便宜, RSRS)，次日收盘成交；只追加',
  sources: ['erpRsrs'],
  reviews: [
    { date: '2029-12-07', label: '满 36 个月第一次判定（第一条不早于 2029-12-07 的记录）' },
    { phase: 'final', date: '2031-12-08', label: '「暂未证伪」或「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '持有遇到过 ≥ 20% 回撤，且最大回撤比持有浅 ≥ 10 个百分点、年化不比持有少 1 个百分点以上、年化胜过同平均仓位 → 前推确认；年化落后持有或同平均仓位 1 个百分点以上、或回撤比持有深 → 前推不成立；没遇到大跌的「暂未证伪」，其余「不确定」，满 60 个月再判一次。', source: 'L-140 SPEC 第 5 节' },
    { text: '第 t 日的行须在 t+1 日北京 15:00 前写入，迟写标 late（信号照规则算），超过 1/10 只描述不判定；月末股债性价比用 L-057 按时写下的值，取不到当月只听 RSRS、不补录；已写入内容只追加。', source: 'L-140 SPEC 第 4 节' },
  ],
  expected: { text: '已见数据回放（191 个 36 个月窗口）：2008–2017 年起点 120 个里确认 79、不成立 12；2018 年以后起点 71 个里确认 2、不成立 50、不确定 17——近年回撤只浅约 3 个百分点，最可能的结局是「前推不成立」。', source: 'L-140 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['erpRsrs'])
    if (fail) return fail
    const d = obj(loaded.erpRsrs?.data)
    const days = arr(d?.days).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const state = obj(d?.state)
    const last = days.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日记账', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-09' }) },
    ]
    const strategies = obj(summary?.strategies)
    const e9 = obj(strategies?.E9), rs = obj(strategies?.RSRS), h = obj(strategies?.HOLD)
    const months = num(summary?.months) ?? 0
    const late = arr(d?.days).filter(r => Array.isArray(r) && Array.isArray(r[13]) && (r[13] as unknown[]).includes('late')).length
    let stateText = ''
    if (state && [state.rsrs, state.cheap, state.signal].every(value => value === 0 || value === 1)) {
      stateText = `RSRS ${num(state.score)?.toFixed(2) ?? '—'}（${state.rsrs === 1 ? '持有' : '空仓'}），${str(state.erpMonth) ?? '—'} 股债性价比 z ${num(state.erpZ)?.toFixed(2) ?? '—'}（${state.cheap === 1 ? '便宜' : '不便宜'}），目标仓位 ${state.signal === 1 ? '满仓' : '空仓'}`
    } else if (d?.state != null || last || summary) {
      stateText = '目标仓位无法核对'
      checks.push({ label: '仓位信号', status: 'broken', lag: null, detail: stateText })
    }
    return combine(checks, {
      accumulated: days.length ? `${days.length} 个交易日记账${late ? `，迟写 ${late} 天` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：本规则 ${signedPct(num(e9?.total), 2)}、单独 RSRS ${signedPct(num(rs?.total), 2)}、沪深 300 ${signedPct(num(h?.total), 2)}；回撤 ${pct(num(e9?.maxDrawdown), 1)} 对 ${pct(num(h?.maxDrawdown), 1)}。${stateText}`
        : `尚无记录（${ERP_RSRS_START} 起每个交易日一行）${stateText ? `；冻结起点：${stateText}` : ''}`,
      gauges: [
        {
          label: '判定条件一：满 36 个月',
          value: monthsCount(months),
          target: `≥ ${ERP_RSRS_DECISION_MONTHS} 个月`,
          distance: months >= ERP_RSRS_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${ERP_RSRS_DECISION_MONTHS - months} 个月`,
          progress: Math.min(1, months / ERP_RSRS_DECISION_MONTHS),
        },
        {
          label: '判定条件二：区间内沪深 300 回撤 ≥ 20%',
          value: summary ? (obj(d?.current)?.bigDrop ? '已出现' : `最深 ${pct(num(h?.maxDrawdown), 1)}`) : '—',
          target: '≥ 20%',
          distance: obj(d?.current)?.bigDrop ? '已满足' : '未出现时只能判「暂未证伪」',
        },
      ],
    })
  },
}

const THREE_MARKET_START = '2026-12'
const THREE_MARKET_MONTHS = 36
const THREE_MARKET_FINAL_MONTHS = 60
export const threeMarket: MonitorRecord = {
  id: 'three-market-l117',
  name: '三地分仓位前推（A 股 / 港股四票）',
  ledger: 'L-117',
  verdict: { kind: 'pending', text: 'L-117 C1「历史未证伪」：2007-04 至 2026-10 三地组合月末口径年化 6.81%、回撤 −45.25%，固定 43/36/21 为 6.64% / −58.20%；改为次月成交、按日净值是 6.36% / −47.4% 对 6.74% / −60.9%；余量薄、好处大半来自 2008。数据都已看过，是否成立看 2026-12 起的前推。不改综合策略。' },
  market: '跨市场',
  start: '2026-12 起，每月末一行',
  cadence: '每月末读 A 股 / 港股四张票（乐咕 PE、000300 / 恒指日线月末、Shibor 3M / 1M HIBOR 原生月、v2.2 正式定档），冻结有利票数、仓位与下一收益月目标权重；只追加',
  sources: ['threeMarket'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2030-01', label: '名义：36 个有效信号月（零 missing）收益齐后最早第一次判定' },
    { date: '2032-01', label: '有 missing 顺延时，最晚第一次判定' },
    { date: '2031-12', label: '名义：第一次「不确定」时满 60 个有效月终判' },
    { date: '2033-12', label: '顺延时最晚终判' },
  ],
  rules: [
    { text: '收益按 SPEC 第 2 节人民币全收益（美股/A 股/港股扣年费、现金 = 上月末中国 3M 利率/1200、调仓 κ=0.15%）与 L-106 组合引擎；信号月 m 的 f 用于收益月 t=m+1。returns[] 只冻目标权重，损益在判定时统一计算、不回写。missing 信号月的下一收益月沿用上一成功冻结月权重（尚无则固定 43/36/21），回撤按这条算。', source: 'L-117 SPEC 第 2 节；CLARIFY-2' },
    { text: '凑满 36 个成功冻结信号月才第一次判定（只数 rows，missing 不计、顺延窗口）：名义零 missing 时信号至 2029-11、收益到 2029-12、判定 2030-01；有 missing 继续记到最晚信号 2031-11，最晚第一次判定 2032-01。门槛：三地组合回撤浅于固定 43/36/21，且年化差 ≥ −1 个百分点 → 确认；回撤更深或年化低 1 个百分点以上 → 不成立；其余「不确定」，满 60 个有效月终判（名义 2031-12，顺延最晚 2033-12）。', source: 'L-117 CLARIFY-2；L-107 风格 36/60 与不确定等级' },
    { text: '前推期内不改四张票定义、阈值与合成方式；rows / missing / returns 只追加。港股价用 hsi.daily 月末；HIBOR 用日度 hibor_fixing_1m 单页约 4 个月；各源须已结算（更晚月或月末交易日），月中值不能冻。', source: 'L-117 CLARIFY-2；SPEC 第 3 节' },
  ],
  expected: { text: '历史余量薄（对同平均仓位恒定只多 0.14 个百分点），36 个月内更可能「差不多」或略差；要遇到类似 2008 的三地同步大跌，回撤优势才容易再现。', source: 'L-117 RESULTS' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['threeMarket'])
    if (fail) return fail
    const d = obj(loaded.threeMarket?.data)
    const issue = threeMarketIssue(d, marketDate('cn', now))
    if (issue) return combine([{ label: '冻结账本', status: 'broken', detail: issue, lag: null }], {
      accumulated: '有效月份无法核对', latest: '请核对冻结账本，暂不展示仓位', gauges: [],
    })
    const missing = arr(d?.missing).map(r => str(obj(r)?.month))
    const rows = arr(d?.rows).map(obj).filter((r): r is Obj => !!r)
    const current = obj(d?.current)
    const last = rows.at(-1)
    const lastMonth = str(last?.month)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: lastMonth ? monthEnd(lastMonth) : null, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-10' }) },
    ]
    const a = obj(obj(last?.markets)?.A)
    const h = obj(obj(last?.markets)?.H)
    const curA = obj(obj(current?.markets)?.A)
    const curH = obj(obj(current?.markets)?.H)
    return combine(checks, {
      notes: missing.length ? [`缺失信号月 ${missing.join('、')}，次月沿用既定仓位，不计入有效冻结月。`] : [],
      accumulated: rows.length
        ? `${rows.length} 个有效冻结月（目标 ${THREE_MARKET_MONTHS}；名义至 ${str(d?.decisionThrough) ?? '2029-11'}，顺延最晚 ${str(d?.latestSignalThrough) ?? '2031-11'}；判定 ${str(d?.firstJudge) ?? '2030-01'}～${str(d?.latestFirstJudge) ?? '2032-01'}）`
        : `尚无冻结行（${THREE_MARKET_START} 月末起写入）`,
      latest: last
        ? `${lastMonth}：A 股 ${pct(num(a?.share))}（有利 ${num(a?.favorable) ?? '—'} / 4）、港股 ${pct(num(h?.share))}（有利 ${num(h?.favorable) ?? '—'} / 4）`
        : current
          ? `当月预估 ${str(current.month)}：A ${pct(num(curA?.share))}、港 ${pct(num(curH?.share))}（尚未冻结）`
          : `尚无读数（等 ${THREE_MARKET_START} 月末与 v2.2 正式定档）`,
      gauges: [{
        label: '判定条件：满 36 个有效信号月（missing 不计、可顺延）',
        value: `${rows.length} 个月`,
        target: `≥ ${THREE_MARKET_MONTHS} 个月（终判 ${THREE_MARKET_FINAL_MONTHS} 有效月）`,
        distance: rows.length >= THREE_MARKET_MONTHS ? '已满足有效月，按收益窗与规则判定' : `还差 ${THREE_MARKET_MONTHS - rows.length} 个有效月`,
        progress: Math.min(1, rows.length / THREE_MARKET_MONTHS),
      }],
    })
  },
}

export const MONITOR_RECORDS: MonitorRecord[] = [
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, gsrSilver,
  ...[refill, turbMf, l077k2, limitdown, cbond, cbondBsdl].map(withDecisionReview),
  lvTiming, withDecisionReview(erpRsrs), threeMarket, factorCn, factorHk, factorUs,
]

/** 下一个复核日：今天及以后最早的一个（年月按当月计） */
export function nextReview(reviews: Review[], now: Date): Review | null {
  const today = todayOf(now)
  const key = (d: string): string => (d.length === 7 ? monthEnd(d) : d)
  return [...reviews].sort((a, b) => key(a.date).localeCompare(key(b.date))).find(r => !r.done && key(r.date) >= today) ?? null
}
