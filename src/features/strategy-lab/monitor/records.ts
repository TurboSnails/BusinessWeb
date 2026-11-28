// 策略监控面板：全站影子 / 前推 / 月度冻结记录的登记表与读数解析。
// 复核日期、门槛与撤下条件只抄预注册（或登记簿、待办里事先写明的）原话，没写的标「未事先写定」，不在这里补门槛。
// 逐条出处（含文件与行号）见 docs/research/MONITOR-INVENTORY-2026-11-28.md。
import forwardCn from '../../../../docs/research/factorlab-confirm-2026Q4/forward.json'
import { summarizeL057 } from '../../erp-forward/l057Ledger'
import {
  FRESHNESS, frozenStatus, monthAfter, monthEnd, monthsBetween, readingStatus, todayOf, worstStatus,
  type MonitorStatus, type StatusResult,
} from './freshness'

export type SourceKey = 'macro' | 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf' | 'crypto' | 'erp'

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
}

/** 每个来源的读取结果：json 解析后的对象，或 jsonl 原文（文件还不存在时为空串）；error 为读取失败 */
export type Loaded = { data?: unknown; text?: string; error?: string }
export type LoadedMap = Partial<Record<SourceKey, Loaded>>

export type Quote = { text: string; source: string }
export type Review = { date: string; label: string }
export type Gauge = { label: string; value: string; target: string; distance: string; progress?: number }
export type Check = StatusResult & { label: string }

export interface Evaluation {
  status: MonitorStatus
  checks: Check[]
  accumulated: string
  latest: string
  gauges: Gauge[]
  /** 解析时发现、需要读者知道的情况（如某条数据缺项） */
  notes?: string[]
}

export interface MonitorRecord {
  id: string
  name: string
  ledger: string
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
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const pct = (v: number | null, digits = 0): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`)
const signedPct = (v: number | null, digits = 1): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`)

const TIER_LABEL: Record<string, string> = {
  offense: '进攻', 'lean-offense': '偏进攻', neutral: '中性', 'lean-defense': '偏防守', defense: '防守',
}
/** 月度读数（只有年月）按「数据截至上月末」当作观测日 */
const observedForMonth = (ym: string | null): string | null => (ym && /^\d{4}-\d{2}$/.test(ym) ? monthEnd(monthAfter(ym, -1)) : null)
const lastMonthOf = (rows: unknown[], key = 'month'): string | null =>
  rows.map(r => str(obj(r)?.[key])).filter((m): m is string => !!m).sort().at(-1) ?? null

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
  ledger: 'L-007（审计 L-028）',
  market: '美股',
  start: '2026-11-23 起前推，每月月末正式定档冻结一行',
  cadence: '每个交易日更新当月预估；次月第一次完整运行时冻结上月',
  sources: ['macro', 'late'],
  reviews: [],
  rules: [
    {
      text: '放弃条件：下次标普跌 25% 以上而规则在谷底前没降到 50% 或以下，退回「只保留上限」。',
      source: '2026-11-26「低频量化最终方案」（投资工具待办）',
    },
    {
      text: '靠前推记录在统计上确认 v2.2 需要约 33–124 年；复核看下一次大熊市里是否按预期降仓、少亏。',
      source: '投资工具待办「规则可信度」读法提醒（依据 L-028 审计）',
    },
  ],
  expected: { text: '按参数中位数预期同波动夏普约 0.56（过拟合审计给出，不是预注册门槛）。', source: 'L-028 审计结论' },
  remark: '没有写定的复核日期：前推确认要几十年，复核按事件触发（下一次大熊市）。每月初只核对是否多冻结一行。',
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
    const nearHigh = num(obj(obj(obj(loaded.late?.data)?.current)?.values)?.nearHigh)
    const dd = nearHigh == null ? null : 1 - nearHigh
    const gauges: Gauge[] = [
      {
        label: '放弃条件的前提：标普下跌 25% 以上',
        value: dd == null ? '—' : `距近 12 个月高点 −${(dd * 100).toFixed(1)}%`,
        target: '−25%',
        distance: dd == null ? '读数缺失' : dd >= 0.25 ? '已达到，需看谷底前仓位' : `还差 ${((0.25 - dd) * 100).toFixed(1)} 个百分点（条件原文没写从哪个高点算，这里用近 12 个月高点作参考）`,
        progress: dd == null ? undefined : Math.min(1, dd / 0.25),
      },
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
  market: '美股',
  start: '2026-11 起，每月最后一个交易日冻结一行',
  cadence: '每个交易日更新当月读数；月末冻结',
  sources: ['vt3'],
  reviews: [{ date: '2027-11', label: '满 12 个月，报告实际表现，不做采用判定' }],
  rules: [{ text: '2027-11：VT3 影子读数满 12 个月，报告实际表现，不做采用判定。', source: '投资工具待办（暂停新研究后的到期复核）' }],
  expected: null,
  remark: '确认检验结论为「部分成立，不纳入」；预注册只写了「可靠」时进入前推跟踪的做法，没有写前推期的判定门槛。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['vt3'])
    if (fail) return fail
    const d = obj(loaded.vt3?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const checks: Check[] = [
      { label: '当月读数', ...readingStatus({ observed: str(c?.date), threshold: FRESHNESS.dailyQuote, now, market: 'us' }) },
      { label: '月末冻结', ...frozenStatus({ lastFrozen: lastMonthOf(rows), since: str(d?.since) ?? '2026-11', now }) },
    ]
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
  market: '美股',
  start: '2026-12 至 2027-11，每月一行',
  cadence: 'ETF 行情与研究口径数据齐全后冻结（研究数据约晚 1–2 个月，超过 3 个月仍缺则带缺项冻结）',
  sources: ['defensive'],
  reviews: [{ date: '2027-12', label: '期满，报告跟踪差，由用户决定是否采用' }],
  rules: [
    { text: '用可交易 ETF 放进前推影子运行 12 个月，只验执行一致，期满由用户决定是否采用。', source: 'L-026 预注册「通过或不通过之后」' },
    { text: '期满（2027-12）由用户决定是否采用。', source: 'L-026 结果说明' },
  ],
  expected: null,
  remark: '只看 ETF 与研究口径的跟踪差，不对收益做判定；跟踪差没有写数值门槛。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['defensive'])
    if (fail) return fail
    const d = obj(loaded.defensive?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const period = arr(c?.period)
    const checks: Check[] = [
      { label: '当月预估', ...readingStatus({ observed: str(period[1]), threshold: FRESHNESS.dailyQuote, now, market: 'us', notBefore: '2026-12-07' }) },
      { label: '月度冻结', ...frozenStatus({ lastFrozen: lastMonthOf(rows), since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now, graceDays: 93 }) },
    ]
    const etf = obj(c?.etf)
    const latest = c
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
  market: '美股',
  start: '2026-12 至 2027-11，每月一行',
  cadence: '每月初按上月底数据定入选；10 只 ETF 行情齐全后冻结上月',
  sources: ['sector'],
  reviews: [{ date: '2027-12', label: '与其他影子记录一起复盘，由用户决定' }],
  rules: [{ text: '不直接改仓位，按月写入影子记录 12 个月，2027-12 复盘后由用户决定。', source: 'L-037 预注册「落地规则」' }],
  expected: null,
  remark: '预注册写明「12 个月在统计上说明不了什么，主要看执行是否顺畅、和研究口径是否一致」，没有写数值门槛。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['sector'])
    if (fail) return fail
    const d = obj(loaded.sector?.data)
    const c = obj(d?.current)
    const up = obj(d?.upcoming)
    const rows = arr(d?.rows)
    const period = arr(c?.period)
    const checks: Check[] = [
      { label: '当月预估', ...readingStatus({ observed: str(period[1]), threshold: FRESHNESS.dailyQuote, now, market: 'us', notBefore: '2026-12-07' }) },
      { label: '月度冻结', ...frozenStatus({ lastFrozen: lastMonthOf(rows), since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now }) },
    ]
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
  ledger: 'L-042',
  market: '美股 / 海外发达市场',
  start: '2026-12 至 2027-11，每月一行',
  cadence: '每月初按上月底为止 12 个月收益选风格；ETF 行情齐全后冻结上月',
  sources: ['style'],
  reviews: [{ date: '2027-11', label: '记录期满，由用户决定（预注册没写具体复盘日）' }],
  rules: [{ text: '用可交易 ETF 做 12 个月影子记录（2026-12 至 2027-11）……期满由用户决定。', source: 'L-042 预注册「落地规则」' }],
  expected: null,
  remark: '口径澄清写明只看两件事：执行是否顺畅；两种轮动写法和「一直持有正向腿」的差别是否与历史一致。没有写数值门槛。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['style'])
    if (fail) return fail
    const d = obj(loaded.style?.data)
    const radar = obj(d?.radar)
    const names = obj(d?.legNames) ?? {}
    const rows = arr(d?.rows)
    const radarMonth = str(radar?.month)
    const checks: Check[] = [
      { label: '风格读数', ...readingStatus({ observed: observedForMonth(radarMonth), threshold: FRESHNESS.monthly, now }) },
      { label: '月度冻结', ...frozenStatus({ lastFrozen: lastMonthOf(rows), since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now }) },
    ]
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
  market: '美股',
  start: '2026-11 起，每月一行',
  cadence: '每个交易日更新当月预估；数据齐全后冻结（超过 3 个月仍缺则带缺项冻结）',
  sources: ['late'],
  reviews: [],
  rules: [],
  expected: null,
  remark: '历史检验都没通过，这里只为在真实行情里看裂缝亮在高点之前还是之后；没有写复核日期与门槛。事先写明「这组裂缝 2027-02-24 前不再调整」。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['late'])
    if (fail) return fail
    const d = obj(loaded.late?.data)
    const c = obj(d?.current)
    const rows = arr(d?.rows)
    const month = str(c?.month)
    const checks: Check[] = [
      { label: '当月预估', ...readingStatus({ observed: observedForMonth(month), threshold: FRESHNESS.monthly, now }) },
      { label: '月度冻结', ...frozenStatus({ lastFrozen: lastMonthOf(rows), since: str(d?.since) ?? '2026-11', now, graceDays: 93 }) },
    ]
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
  market: 'A 股',
  start: '2026-11-13 首份快照，每个交易日一份',
  cadence: '每个工作日收盘后记录冻结名单 76 只的状态',
  sources: ['etf'],
  reviews: [
    { date: '2027-05', label: '中期复核（按执行一致、回撤在预期区间验收，不按收益）' },
    { date: '2027-11', label: '决定是否正式采用' },
  ],
  rules: [
    { text: 'A 股 ETF 择时 v0.1：2027-05 中期复核、2027-11 决定是否采用；按「执行一致、回撤在预期区间」验收，不按收益。', source: '投资工具待办（依据降波动路线图评审）' },
    { text: '通过标准：连续 6～12 个月，实际记录的回撤控制与收益和回测预期大致一致（事后按快照复算，与一直持有、20 日线基准比较）。', source: '投资工具待办「影子运行」' },
    { text: '影子运行照常，复核以同仓位静态组合为对照。', source: 'L-056 结论' },
  ],
  expected: null,
  remark: '「回撤在预期区间」没有写具体数值区间，复核时需先按事先的回测把区间写出来再看。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['etf'])
    if (fail) return fail
    const d = obj(loaded.etf?.data)
    const l = obj(d?.latest)
    const history = arr(d?.history)
    const asOf = str(l?.asOf)
    const checks: Check[] = [
      { label: '每日快照', ...readingStatus({ observed: asOf, threshold: FRESHNESS.dailyQuote, now, market: 'cn' }) },
    ]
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

const CRYPTO_START = '2026-12-01'
const CRYPTO_END = '2029-12-01'
const crypto: MonitorRecord = {
  id: 'crypto-l039',
  name: 'BTC 单币择时三年前推',
  ledger: 'L-039',
  market: '加密',
  start: '2026-12-01 至 2029-12-01（UTC），每天一行',
  cadence: '每天 UTC 01:30 追加一行，逐行哈希链接',
  sources: ['crypto'],
  reviews: [{ date: CRYPTO_END, label: '满三年一次揭盲判定' }],
  rules: [
    { text: '前推统计：均线择时相对「同波动、每月调回的固定仓位」的确定性等价收益之差，95% 单侧下界大于 0。', source: 'L-039 预注册判定表（白话转述）' },
    { text: '前推覆盖：具有完整的三年留档区间、至少 5 次可执行的 200 日均线下穿，以及满足估值缺失规则。', source: 'L-039 预注册判定表' },
    { text: '旧史不通过……既定前推照常留档，最终最高为「部分成立」。', source: 'L-039 预注册判定（旧史已判不通过）' },
  ],
  expected: { text: '三年前推最可能给「部分成立」或「证据不足」。', source: 'L-039 预注册事前估算' },
  remark: '预注册规定揭盲前只显示信号状态与留档完整度，不显示前推收益或回撤；所以这里不算统计门槛离多远。',
  evaluate(loaded, now) {
    const fail = failed(loaded, ['crypto'])
    if (fail) return fail
    const rows = parseJsonl(loaded.crypto?.text).filter(r => {
      const date = str(r.date)
      return !!date && date >= CRYPTO_START && date <= CRYPTO_END
    })
    const last = rows.at(-1)
    const lastDate = str(last?.date)
    const checks: Check[] = [
      { label: '逐日留档', ...readingStatus({ observed: lastDate, threshold: { unit: 'days', max: FRESHNESS.dailyQuote.max }, now, notBefore: '2026-12-02' }) },
    ]
    const totalDays = Math.round((Date.parse(CRYPTO_END) - Date.parse(CRYPTO_START)) / 86_400_000) + 1
    const elapsed = lastDate ? Math.round((Date.parse(lastDate) - Date.parse(CRYPTO_START)) / 86_400_000) + 1 : 0
    const gaps = Math.max(0, elapsed - rows.length)
    let downs = 0
    rows.forEach((r, i) => { if (i > 0 && rows[i - 1].k1Signal === 'btc' && r.k1Signal === 'cash') downs++ })
    const signal = last?.k1Signal === 'btc' ? '趋势开（持有 BTC）' : last?.k1Signal === 'cash' ? '趋势关（现金）' : '信号缺失'
    return combine(checks, {
      accumulated: rows.length ? `${rows.length} 天留档${gaps ? `，缺 ${gaps} 天` : ''}` : '尚无记录',
      latest: lastDate ? `${lastDate}：${signal}` : `尚无记录（${CRYPTO_START} 起每天一行）`,
      gauges: [
        {
          label: '留档覆盖：完整三年',
          value: `${rows.length} 天`,
          target: `${totalDays} 天`,
          distance: `还差 ${Math.max(0, totalDays - rows.length)} 天`,
          progress: rows.length / totalDays,
        },
        {
          label: '覆盖条件：至少 5 次可执行的 200 日线下穿',
          value: `${downs} 次`,
          target: '≥ 5 次',
          distance: downs >= 5 ? '已满足（判定时按真实减仓核对）' : `还差 ${5 - downs} 次（按信号由持有转现金的次数估算，判定时按真实减仓核对）`,
          progress: Math.min(1, downs / 5),
        },
      ],
    })
  },
}

const ERP_RETURN_START = '2027-01'
const erp: MonitorRecord = {
  id: 'erp-l057',
  name: 'A 股股债性价比（ERP）三档前推',
  ledger: 'L-057',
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

type ForwardRow = { month?: string; n_periods?: number; nw_t?: number | null; withdraw_trigger?: boolean }
type ForwardCandidate = { id?: string; withdrawn?: boolean; rows?: ForwardRow[] }
const FACTOR_NAMES: Record<string, string> = {
  cn_sue: '盈余惊喜', cn_sur: '营收惊喜', turnover_vol_20d: '换手波动（20 日）',
}

/** 因子前推的撤下进度：已记期数 / 24，累计 t 对 −1 */
export function factorGauges(candidates: Record<string, ForwardCandidate>): Gauge[] {
  return Object.entries(candidates).map(([factor, c]) => {
    const rows = c.rows ?? []
    const last = rows.at(-1)
    const n = last?.n_periods ?? rows.length
    const t = last?.nw_t ?? null
    const name = FACTOR_NAMES[factor] ?? factor
    const tText = t == null ? '累计 t 值尚无' : `累计 t 值 ${t.toFixed(2)}`
    const distance = c.withdrawn
      ? '已撤下'
      : n < 24
        ? `还差 ${24 - n} 期才进入撤下判断${t == null ? '' : t < -1 ? '；当前 t 值已低于 −1' : `；当前 t 值高于 −1 线 ${(t + 1).toFixed(2)}`}`
        : t != null && t < -1 ? '已满 24 期且 t 值低于 −1，应撤下' : `已满 24 期，t 值高于 −1 线${t == null ? '' : ` ${(t + 1).toFixed(2)}`}`
    return { label: `${name}：撤下条件`, value: `${n} 期 · ${tText}`, target: '满 24 期且 t 值 < −1', distance, progress: Math.min(1, n / 24) }
  })
}

const factorCn: MonitorRecord = {
  id: 'factorlab-cn',
  name: 'A 股因子锁箱候选前推记账',
  ledger: 'L-038（L-043 同批）',
  market: 'A 股',
  start: '2026-12 起，每月一行（锁箱 2026-11-30 结束后）',
  cadence: '每月补行情后手动运行前推记账；已写月份冻结',
  sources: [],
  reviews: [
    { date: '2026-12', label: '补齐 11 月行情后解封锁箱，做确认判定' },
    { date: '2027-12', label: '「方向一致、证据不足」的候选用锁箱 + 前推合计 48 期按同一门槛重判一次' },
  ],
  rules: [
    { text: '「方向一致、证据不足」的放「研究中」并继续前推，2027-12 用锁箱 + 前推合计 48 期按同一门槛重判一次；「不通过」的撤下。不论结论，三个候选都从 2026-12 起按月前推记账，连续 24 个月 t < −1 撤下。', source: 'L-038 预注册「去向」' },
  ],
  expected: { text: '功效：真实有效时「通过」概率仅 11%–17%（指锁箱确认，不是前推）。', source: 'L-038 登记' },
  remark: '记账程序按「累计满 24 期且累计 t 值 < −1」执行；预注册原话是「连续 24 个月 t < −1」，两种读法在复核时需先确认。L-043 预注册同样写了按月前推，但当前记账文件只含 L-038 的三个候选。',
  evaluate(_loaded, now) {
    const candidates = (forwardCn as { candidates?: Record<string, ForwardCandidate> }).candidates ?? {}
    const allRows = Object.values(candidates).flatMap(c => c.rows ?? [])
    const lastFrozen = lastMonthOf(allRows)
    const checks: Check[] = [
      { label: '月度记账', ...frozenStatus({ lastFrozen, since: '2026-12', now }) },
    ]
    const withdrawn = Object.values(candidates).filter(c => c.withdrawn).length
    return combine(checks, {
      accumulated: lastFrozen ? `最近记账 ${lastFrozen}` : '尚无记账月份',
      latest: lastFrozen
        ? `${Object.keys(candidates).length} 个候选，已撤下 ${withdrawn} 个`
        : `尚无记账月份：锁箱 2026-11-30 结束，约 2026-12 月末起记第一期（${Object.keys(candidates).length} 个候选）`,
      gauges: factorGauges(candidates),
    })
  },
}

const factorHk: MonitorRecord = {
  id: 'factorlab-hk',
  name: '港股因子候选前推记账',
  ledger: 'L-045',
  market: '港股',
  start: '2026-12 起，每月一行',
  cadence: '记账文件尚未建立',
  sources: [],
  reviews: [{ date: '2027-12', label: '「方向一致、证据不足」时用锁箱加前推合计 48 期重判一次' }],
  rules: [
    { text: '不论结论，都从 2026-12 起按月前推记账，连续 24 个月 t < −1 撤下。', source: 'L-045 预注册' },
    { text: '方向一致、证据不足：放进「研究中」继续前推，2027-12 用锁箱加前推合计 48 期重判一次。', source: 'L-045 预注册' },
  ],
  expected: null,
  remark: '前推程序目前只能为 A 股写记账文件，港股只有状态核对；2026-12 月末前需要补上写入，否则会显示滞后。',
  evaluate(_loaded, now) {
    const checks: Check[] = [{ label: '月度记账', ...frozenStatus({ lastFrozen: null, since: '2026-12', now }) }]
    return combine(checks, { accumulated: '尚无记账月份', latest: '记账文件尚未建立', gauges: [] })
  },
}

const factorUs: MonitorRecord = {
  id: 'factorlab-us',
  name: '美股因子候选前推',
  ledger: 'L-044（预留）',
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

export const MONITOR_RECORDS: MonitorRecord[] = [
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, factorCn, factorHk, factorUs,
]

/** 下一个复核日：今天及以后最早的一个（年月按当月计） */
export function nextReview(reviews: Review[], now: Date): Review | null {
  const today = todayOf(now)
  const key = (d: string): string => (d.length === 7 ? monthEnd(d) : d)
  return [...reviews].sort((a, b) => key(a.date).localeCompare(key(b.date))).find(r => key(r.date) >= today) ?? null
}
