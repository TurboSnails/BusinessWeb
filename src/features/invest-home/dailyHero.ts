// 每日页的取舍：深色块放今天最重要的一件事，其余进「另外留意」；正式档位与月底读数无论如何都要能看到：
// 每日页直接列出，首页今天不用动时收进「为什么这么说」。
// 只整理已经算好的结论，不判断档位、不算仓位。
import { tierReadyText } from '../combined-strategy/freshness'
import type { officialPlan } from '../invest-desk/decision'
import { MID_MONTH_NOTE, OFFSET_TITLE, PENDING_TEXT, type MonthEnd, type TriggerLine } from '../invest-desk/decisionMonthEnd'

export const TASK_LABEL = { risk: '超限', watch: '待复核', info: '关注', ok: '已核对', unknown: '待补充' }
export type Task = {
  title: string; note: string; to: string; tone: keyof typeof TASK_LABEL
  details?: string[]
  source?: 'simulation' | 'local'
  /** 单独展示或优先处理的事项 */
  kind?: 'reduce' | 'tier-change' | 'month-end' | 'offset' | 'no-plan' | 'month-gap' | 'calendar' | 'cheap' | 'start' | 'start-now'
}

// 本机超限置顶，其次是已触发的减仓。其余同级事项先看自己的记录。
const order = { risk: 0, watch: 2, unknown: 3, info: 4, ok: 5 }
const priority = (t: Task) => t.kind === 'reduce' ? 1 : order[t.tone]
export function compareTasks(a: Task, b: Task) {
  return priority(a) - priority(b) || Number(a.source === 'simulation') - Number(b.source === 'simulation')
}

export function taskSummary(tasks: Task[]) {
  const top = tasks.slice(0, 2).map(t => t.title).join('；')
  return tasks.length > 2 ? `${top}；另有 ${tasks.length - 2} 项` : top
}

export type DailyRules = {
  loading: boolean
  plan: ReturnType<typeof officialPlan>
  planIssue?: string | null
  /** null 表示读数还没到齐 */
  monthEnd: MonthEnd | null
  /** 月底收盘了、定档结果还没出来：在等哪个月的、哪天能看到 */
  awaiting?: { month: string; ready: string } | null
  monthlyBought?: boolean
  cap: number
  /** 模拟组合的股票目标（%） */
  /** 市场红色提醒的名称；null 表示还没读到，不能说没有 */
  signals: string[] | null
}

/**
 * 每日中心的一句结论：有事说几件；资料不全不说「无事」；真没事就明说，并给下次检查日。
 * 市场有红色提醒或还没读到时，不说「不用盯盘」。
 */
export function dailyVerdict(tasks: Task[], { checking, nextReview, signals = [] }: {
  checking: boolean; nextReview: string | null; signals?: string[] | null
}): { tone: Task['tone']; text: string } {
  const act = tasks.filter(t => t.tone === 'risk' || t.tone === 'watch').length
  const unknown = tasks.filter(t => t.tone === 'unknown').length
  const next = nextReview ? '下次计划检查日 ' + nextReview + '。' : ''
  if (act) return { tone: tasks.some(t => t.tone === 'risk') ? 'risk' : 'watch', text: '今天有 ' + act + ' 件事要先处理，按下面顺序逐项核对。' }
  if (checking) return { tone: 'unknown', text: '正在核对本机记录与持仓资料…' }
  if (unknown) return { tone: 'unknown', text: `有 ${unknown} 项数据还没更新。更新以前，先不按它们买卖。` }
  return { tone: 'ok', text: '今天没有需要处理的事' + (signals && !signals.length ? '，不用盯盘。' : '。') + next }
}

export type DailyHero = {
  /** wait：今天不用动，但已知哪天要再看 */
  state: 'task' | 'checking' | 'gap' | 'clear' | 'wait'
  /** 标题上方的小字 */
  lead: string
  title: string
  body: string[]
  /** 结论的依据（均线、点位这类说法）；页面收进「为什么这么说」 */
  why: string[]
  line: TriggerLine | null
  link: { to: string; label: string } | null
  /** 正式档位一行；没有规则数据的场合为 null */
  official: string | null
  notes: string[]
  /** 正在说今天先买什么，「接下来几件事」不用再说 */
  starting: boolean
  rest: Task[]
}

const NO_PLAN = '股票比例的最新结果还没拿到。拿到以前先不变，不用操作。'
const STRATEGY = '/invest/strategy'
export const NOT_STARTED = '按方案买还没开始。'
/** 换档只影响按月调整的那部分标普（规则③）；还没买入时连这部分也不用动 */
export const TIER_SCOPE = '方案里每月调一次的那份标普，你还没买，没有东西要卖。'

/** 自己设过上限才说怎么乘；没设就是档位本身的比例 */
const capText = (cap: number, share: number) => `你设的美股上限 ${cap}% × 档位 ${share}%`

function officialText({ loading, plan, cap, awaiting, planIssue }: DailyRules): string {
  if (loading) return '核对正式档位中…'
  if (planIssue) return `${planIssue}。暂停提供股票比例。`
  if (!plan && awaiting) return `正式档位：${Number(awaiting.month.slice(5))} 月底的还没出来。`
  if (!plan) return NO_PLAN
  return `正式档位：${plan.tier}，目标 ${plan.target}%${cap === 100 ? '' : `（${capText(cap, plan.share)}）`} · ${plan.date} 正式定档${plan.review ? ` · 下次看 ${tierReadyText(plan.review.slice(0, 7))}` : ''}`
}

/** 没有换档迹象时的月底状态；换档、抵消、读数缺失都另有事项承载 */
function quietMonth(monthEnd: MonthEnd | null): string | null {
  if (monthEnd?.status === 'pending') return PENDING_TEXT
  if (monthEnd?.status === 'closed') return `截至 ${monthEnd.asOf} 收盘，本月交易日已结束，等待正式定档。`
  if (monthEnd?.status === 'steady' && !monthEnd.offset) return `截至 ${monthEnd.asOf} 收盘，暂无月底换档迹象，剩余 ${monthEnd.remaining} 个交易日。`
  return null
}

/** tasks 须已按优先级排好 */
export function dailyHero({ tasks, checking, nextReview, rules }: {
  tasks: Task[]; checking: boolean; nextReview: string | null; rules?: DailyRules
}): DailyHero {
  const plan = rules?.plan ?? null
  const monthEnd = plan ? rules!.monthEnd : null
  const scope = rules?.monthlyBought ? '等月底正式定档后，再核对按月那份标普的模拟配置。' : TIER_SCOPE
  const month = quietMonth(monthEnd)
  // 复核日与正式档位那行相同时不再说一遍
  const verdict = dailyVerdict(tasks, { checking, nextReview: nextReview === plan?.review ? null : nextReview, signals: rules?.signals })
  const top = tasks[0]
  const acting = top?.tone === 'risk' || top?.tone === 'watch'
  // 规则读数没到齐前，除超限外不先占深色块，免得标题跳动
  const urgent = top?.tone === 'risk' || top?.kind === 'reduce'
  const waiting = !!rules && (rules.loading || (!rules.monthEnd && !rules.planIssue)) && !urgent

  const capNote = plan && rules!.cap !== 100 ? capText(rules!.cap, plan.share) + '。' : null
  const build = (hero: Omit<DailyHero, 'official' | 'notes' | 'starting' | 'rest' | 'why'> & { why?: string[] }, shown: Task | null, notes: (string | null)[] = []): DailyHero => ({
    why: [], ...hero,
    official: !rules ? null : shown?.kind === 'no-plan' && !rules.awaiting ? '正式档位：待核对。' : officialText(rules),
    notes: [...notes, capNote].filter((n): n is string => !!n),
    starting: shown?.kind === 'start-now',
    // 哪天能开始买，「接下来几件事」里有
    rest: tasks.filter(t => t !== shown && t.kind !== 'calendar' && t.kind !== 'start' && t.kind !== 'start-now' && !(t.kind === 'no-plan' && rules))
      .map(t => t.kind === 'month-end' ? { ...t, note: t.note + scope } : t),
  })

  if (waiting || (checking && !urgent)) return build({
    state: 'checking', lead: '先核对，再下结论', title: '正在核对今天的事项…', body: ['正在核对本机记录与持仓资料…'], line: null, link: null,
  }, null, [month])

  if (acting) {
    const count = tasks.filter(t => t.tone === 'risk' || t.tone === 'watch').length
    const lead = `今天有 ${count} 件事要先处理${count > 1 ? '，先看这一件，其余见下方' : ''}`
    return build({
      state: 'task', lead, title: top.title, body: top.note.split('\n'), why: top.details ?? [], line: null, link: { to: top.to, label: '去核对' },
    }, top, [month])
  }

  // 月底收盘到结果上线之间：缺的只是还没算出来，不是出了问题
  const gap = tasks.find(t => t.kind === 'no-plan' || t.kind === 'month-gap')
  if (gap && rules?.awaiting) return build({
    state: 'wait', lead: `股票比例 ${rules.awaiting.ready}再看`, title: `${Number(rules.awaiting.month.slice(5))} 月底的结果还没出来`,
    body: ['出来之前股票比例先不变，不用操作。'], why: gap.kind === 'month-gap' ? [gap.note] : [], line: null, link: null,
  }, gap)

  if (top?.tone === 'unknown') return build({
    state: 'gap', lead: verdict.text, title: top.title, body: [top.kind === 'no-plan' && !rules?.planIssue ? NO_PLAN : top.note], line: null,
    link: top.to === STRATEGY ? null : { to: top.to, label: '去补充' },
  }, top, [month])

  const confirmed = tasks.find(t => t.kind === 'tier-change')
  if (confirmed) return build({
    state: 'wait', lead: '月底已正式定档', title: confirmed.title, body: [confirmed.note], line: null,
    link: { to: confirmed.to, label: '查看本月配置' },
  }, confirmed, [month])

  // 今天就能买的那两样还没买：先说这件，不然大标题写「不用操作」、下面又说「今天可以先买」
  const start = tasks.find(t => t.kind === 'start-now')
  if (start) return build({
    state: 'wait', lead: start.title.startsWith(NOT_STARTED) ? '按方案买还没开始' : '还差这一样没买', title: start.title.replace(NOT_STARTED, ''),
    body: [start.note + '其余几样在等什么，表里也写了。', '买完在表里勾上「买好了」，这里就不再提。不想买就不用管。'],
    line: null, link: { to: start.to, label: '看买多少' },
  }, start, [month])

  // 月底可能换档：月中什么都不用做，先说这句，再说哪天看、会怎样
  const change = tasks.find(t => t.kind === 'month-end')
  if (change && monthEnd?.status === 'change') return build({
    state: 'wait', lead: plan?.review ? `股票比例 ${tierReadyText(plan.review.slice(0, 7))}再看` : '股票比例等月底美股收盘后再看', title: '今天不用操作',
    body: [change.title + '。', scope], why: [monthEnd.condition], line: monthEnd.line ?? null, link: null,
  }, change, [`截至 ${monthEnd.asOf} 收盘。${MID_MONTH_NOTE}`])

  const cut = verdict.text.indexOf('。') + 1
  const title = verdict.text.slice(0, cut)
  const next = verdict.text.slice(cut)
  const alerts = rules?.signals?.length
    ? `市场有红色提醒：${rules.signals.join('、')}。只是提醒，不用做什么，也不用改股票比例。想看就看下面「各市场先看什么」。` : ''
  const offset = tasks.find(t => t.kind === 'offset')
  if (offset && monthEnd?.status === 'steady' && monthEnd.offset) return build({
    state: 'clear', lead: title + next, title: OFFSET_TITLE, body: ['比例不用改，今天什么都不用做。', alerts].filter(Boolean), why: [monthEnd.offset], line: monthEnd.line ?? null, link: null,
  }, offset, [`截至 ${monthEnd.asOf} 收盘，剩余 ${monthEnd.remaining} 个交易日。${MID_MONTH_NOTE}`])
  return build({
    state: 'clear', lead: next, title, body: [month ?? '', alerts].filter(Boolean), line: null, link: null,
  }, null)
}

/** 位置图的横坐标（%）：触发线固定在一侧，收盘按相对距离摆放，差距小时不夸大 */
export function triggerPosition({ close, threshold }: TriggerLine): { close: number; threshold: number } {
  const gap = close / threshold - 1
  const at = gap < 0 ? 72 : 28
  return { threshold: at, close: Number((at + 50 * gap / Math.max(0.08, Math.abs(gap))).toFixed(1)) }
}
