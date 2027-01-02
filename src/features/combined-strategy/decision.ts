// 决定页（2026-12-06 重排）用到的读数：全部从数据文件读，或写明出处并由测试和出处核对。
// 设计稿：docs/superpowers/specs/2026-12-06-strategy-module-redesign-design.md「A. 决定页」。
import reliability from '../../../docs/research/reliability-audit-2026-12-05/results.json'
import daily from '../strategy-lab/data/verified-daily.json'
import { MONITOR_RECORDS, type MonitorRecord } from '../strategy-lab/monitor/records'

// ---------------------------------------------------------------- 写在研究文字里的数字（测试与出处逐字核对）

/** L-142 RESULTS.md 的月均价或月末成交口径，仅作敏感性对照。 */
export const MONTHLY_GAP_PP = 1.2
/** 历史熊市里 v2.2 起作用的次数（strategy-ranking.ts v22：「历史 6 次熊市有效 4 次」；L-107） */
export const BEAR_RECORD = { events: 6, effective: 4 } as const
/** L-157 按日净值重测。四档上限实验另用原表。 */
export const V22_DAILY = daily['L-007/v2.2']
/** 卫星合计上限（strategy-ranking.ts PLAN「卫星 0%–5%」） */
export const SATELLITE_MAX_PCT = 5

// ---------------------------------------------------------------- 可信度（L-128 可靠度复核）

type Reliability = {
  annotations: Record<string, { rating: string; keyNumber: string }>
  multipleTesting: { id: string; DSR_A: number | null }[]
}
const REL = reliability as unknown as Reliability

export const V22_RELIABILITY = {
  rating: REL.annotations['L-007']?.rating ?? '—',
  dsr: REL.multipleTesting.find(row => row.id === 'L-007')?.DSR_A ?? null,
}

// ---------------------------------------------------------------- 什么时候会变：前推 / 锁箱到期

export interface ChangeItem {
  /** 到期日：YYYY-MM 或 YYYY-MM-DD */
  date: string
  ledger: string
  name: string
  /** 到时会决定什么（一句人话） */
  decides: string
  /** 出处：监控面板记录里事先写定的复核原话 */
  source: string
}

/** 从监控记录里挑出的到期项；日期读记录，「决定什么」是人话转述 */
const PICKS: { recordId: string; ledger: string; name: string; decides: string }[] = [
  { recordId: 'factorlab-cn', ledger: 'L-038 / L-043', name: 'A 股选股规则再判一次', decides: '2026 年 12 月确认过一次：三条方向对、证据不够，一条不通过。攒满 48 个月再判，过了也只是可以考虑，不自动进组合。' },
  { recordId: 'refill-l086', ledger: 'L-086', name: '谷底回补 + 管理期货补位', decides: '判管理期货那一半是不是真有用。' },
  { recordId: 'crypto-l039', ledger: 'L-039', name: '比特币 200 日均线', decides: '三年揭盲。原研究已判不通过，最好也只算部分成立。' },
  { recordId: 'cbond-l093', ledger: 'L-093', name: '可转债双低轮动', decides: '看它还能不能比转债指数多赚、又不多跌。过了才考虑放进卫星。' },
  { recordId: 'l077k2-l141', ledger: 'L-141', name: '板块轮动 + 管理期货', decides: '按新目标和一直持有标普比。这三年有熊市它多半胜出，一路牛市多半输。' },
  { recordId: 'turb-mf-l138', ledger: 'L-138', name: '现行 + 湍流时一半股票换管理期货', decides: '看它能不能让现行规则少跌、又不少赚。' },
  { recordId: 'macro-posture', ledger: 'L-007 / L-107', name: '现行规则满 5 年', decides: '第一次算保险费：同样的平均仓位下，择时是不是既少赚又没少跌。是的话交你决定要不要降级。' },
]

/** L-044 没有前推记录，日期抄研究登记簿（「计划 2027-01 预注册」） */
const L044: ChangeItem = {
  date: '2027-01',
  ledger: 'L-044',
  name: '复核美股选股规则的检验条件',
  decides: '先核对短样本误报风险和已知信息。2027 年 1 月是预注册计划，完成预注册与冻结前不解封。',
  source: '研究登记簿 L-044：计划 2027-01 预注册',
}

/** 记录里第一个真正要「判」的复核（只描述、不判定的跳过） */
export function firstDecision(record: MonitorRecord): MonitorRecord['reviews'][number] | null {
  return record.reviews.find(r => /判定|揭盲|检查|解封/.test(r.label) && !/不判定|只描述|已解封/.test(r.label)) ?? null
}

export function changeTimeline(records: MonitorRecord[] = MONITOR_RECORDS): ChangeItem[] {
  const items: ChangeItem[] = [L044]
  for (const pick of PICKS) {
    const record = records.find(r => r.id === pick.recordId)
    const review = record ? firstDecision(record) : null
    if (!record || !review) continue
    items.push({ date: review.date, ledger: pick.ledger, name: pick.name, decides: pick.decides, source: review.label })
  }
  return items.sort((a, b) => a.date.localeCompare(b.date))
}

/** 「2029-12-03」「2029-12」→「2029 年 12 月」 */
export function monthText(date: string): string {
  const [y, m] = date.split('-')
  return `${y} 年 ${Number(m)} 月`
}

// ---------------------------------------------------------------- 什么情况下会建议改现行规则（L-107 §3.4，人话版）

export const DOWNGRADE_RULES: string[] = [
  '一次大熊市（月末比高点跌 25% 以上）里，见底前规则一次都没把股票降到 50% 或以下：建议退回「股票固定、不再按宏观定档」。',
  '一次熊市（月末跌 20% 以上）里防守没起作用、少亏不到 5 个百分点：把这次的逐月档位交你审查。连续两次没起作用，同样建议退回。',
  '2031 年 11 月满 5 年起，每年 11 月算一次：同样的平均仓位下年化少赚超过 1 个百分点、回撤又没浅 3 个百分点以上，就交你审查要不要降级。',
]
export const DOWNGRADE_NOTE =
  '这些只是建议，改不改由你定。第一条历史上从没触发；就算历史原样重演，满 5 年时也有约三成可能触发第三条的审查——这是保险费，审查时要看这几年有没有熊市。'
