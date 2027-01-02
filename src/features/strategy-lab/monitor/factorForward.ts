import { inspectFactorLedger } from '../../strategy-health/factors'
import { frozenStatus, todayOf, worstStatus } from './freshness'
import type { Check, Evaluation, Gauge } from './records'

type ForwardCandidate = {
  withdrawn?: boolean
  rows: { month?: string; n_periods: number; nw_t: number | null }[]
}
const FACTOR_NAMES: Record<string, string> = {
  cn_sue: '盈余惊喜', cn_sur: '营收惊喜', turnover_vol_20d: '换手稳定（20 日）', cn_multi4: '四因子组合',
  hk_vqs52: '港股四因子组合',
}

// CLARIFY-1 规定累计满 24 期后按月判断。锁箱原判另列，不从本月进度推断采用资格。
export function factorGauges(candidates: Record<string, ForwardCandidate>): Gauge[] {
  return Object.entries(candidates).map(([factor, c]) => {
    const last = c.rows.at(-1)
    const n = last?.n_periods ?? 0
    const t = last?.nw_t ?? null
    const name = FACTOR_NAMES[factor] ?? factor
    // 避免 −1.0001 舍入为 −1.00 后看起来与严格边界矛盾。
    const value = t == null ? '累计 t 值尚无' : '累计 t 值 ' + (Math.abs(t + 1) < 0.005 ? String(t) : t.toFixed(2))
    let distance: string
    if (c.withdrawn) distance = '已撤下'
    else if (n < 24) distance = `还差 ${24 - n} 期才进入撤下判断`
    else if (t == null) distance = '已满 24 期，缺少累计 t 值，无法判定'
    else if (t < -1) distance = '已满 24 期且 t 值低于 −1，应撤下'
    else distance = `累计 t 值${t === -1 ? '等于' : '高于'} −1，未触发`
    return { label: `${name} · 前推撤下条件`, value: `${n} 期 · ${value}`, target: '满 24 期且累计 t 值 < −1', distance, progress: Math.min(1, n / 24) }
  })
}

export function factorForward(doc: unknown, market: 'cn' | 'hk', now: Date): Evaluation {
  const ledger = inspectFactorLedger(market, doc, todayOf(now))
  if ('error' in ledger) {
    const detail = '前推文件与市场、预注册或冻结清单不符，请核查原件。'
    return { status: 'broken', checks: [{ label: '月度记账', status: 'broken', lag: null, detail }],
      accumulated: '无法核对记账月份', latest: detail, gauges: [] }
  }

  const valid: Record<string, ForwardCandidate> = {}
  const months: string[] = []
  let triggered = 0
  let undecided = 0
  const checks = ledger.candidates.map((c): Check => {
    const label = FACTOR_NAMES[c.name]
    if ('error' in c) {
      return { label, status: 'broken', lag: null, detail: '记账失败或记录与冻结约定不符，请核查该候选。' }
    }
    valid[c.name] = c
    const last = c.rows.at(-1)
    const observed = last?.month ?? null
    if (observed) months.push(observed)
    if (c.withdrawn) triggered++
    if (last && last.n_periods >= 24 && last.nw_t == null) {
      undecided++
      return { label, observed, status: 'broken', lag: null, detail: `${observed} 缺少累计 t 值，无法判定是否撤下。` }
    }
    const result = frozenStatus({ lastFrozen: observed, since: ledger.firstDue, now })
    if (!observed && result.status === 'ok') {
      return { label, observed, status: 'pending', lag: result.lag, detail: `等待首月 ${ledger.firstDue} 的记账，仍在宽限期内。` }
    }
    return { label, observed, ...result }
  })

  months.sort()
  const newest = months.at(-1)
  for (const check of checks) {
    if (newest && check.observed !== newest && (check.status === 'ok' || check.status === 'pending')) {
      check.status = 'lagging'
      check.detail = `同批已有候选记至 ${newest}，本项尚未同步。${check.detail}`
    }
  }
  const missing = checks.length - Object.keys(valid).length
  const accumulated = missing ? '部分候选记账异常，无法核对共同月份'
    : months.length === checks.length ? `全部候选均已记至 ${months[0]}`
      : newest ? '仍有候选尚无记账月份' : '尚无记账月份'
  const latest = !newest && !missing ? `等待 ${ledger.firstDue} 月末后的首期记账（${checks.length} 个候选）`
    : [`${checks.length} 个候选`, `${triggered} 个触发前推撤下条件`, missing && `${missing} 个记账异常`,
      undecided && `${undecided} 个无法判定`].filter(Boolean).join('，')
  return { status: worstStatus(checks.map(c => c.status)), checks, accumulated, latest, gauges: factorGauges(valid) }
}
