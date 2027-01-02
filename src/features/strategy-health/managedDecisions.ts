import { lastUsSession } from '../../../scripts/lib/macro-posture/calendar.mjs'
import * as refill from '../../../scripts/lib/refill-shadow.mjs'
import * as turbMf from '../../../scripts/lib/turbulence-mf-forward.mjs'
import * as l077k2 from '../../../scripts/lib/l077k2-forward.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { sameEvidence } from './decisionEvidence'

type Key = 'refill' | 'turbMf' | 'l077k2'
type Obj = Record<string, unknown>
type Finding = { label: string; failed: boolean; date: string }
type Decision = { results: Finding[]; issue: string | null }
type Month = Obj & { t: string; date: string }

const rules = { refill, turbMf, l077k2 }
const portfolios = {
  refill: ['R2', 'B', 'E1'],
  turbMf: ['X4', 'B', 'C2'],
  l077k2: ['K2', 'B', 'K1'],
}
const legs = ['eq', 'mf', 'cash']
const labels = { confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立', uncertain: '不确定' }
const obj = (value: unknown): Obj | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Obj : null
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const isReturn = (value: unknown): value is number => finite(value) && value > -1
const flag = (value: unknown) => value === 0 || value === 1
const bad = (issue: string): Decision => ({ results: [], issue })
const finding = (verdict: keyof typeof labels, date: string, prefix = ''): Finding =>
  ({ label: prefix + labels[verdict], failed: verdict === 'rejected', date })

function validReturns(key: Key, row: Obj, first: boolean): boolean {
  const net = obj(row.net), sleeve = obj(row.sleeve), weights = obj(row.weights), turnover = obj(row.turnover)
  if (!net || !sleeve || !weights || !turnover || !isReturn(net.H) || net.H !== sleeve.eq) return false
  const names = key === 'l077k2' ? [...legs, 'sec'] : legs
  for (const name of names) if (!isReturn(sleeve[name])) return false
  for (const id of portfolios[key]) {
    const w = obj(weights[id]), costBasis = turnover[id], ret = net[id]
    if (!w || !finite(costBasis) || costBasis < 0 || costBasis > 2 || (first && costBasis !== 0) || !isReturn(ret)) return false
    let totalWeight = 0, gross = 0
    for (const name of names) {
      const portion = w[name]
      if (!finite(portion) || portion < 0 || portion > 1) return false
      totalWeight += portion
      gross += portion * (sleeve[name] as number)
    }
    if (Math.abs(totalWeight - 1) > 1e-6 || Math.abs(gross - rules[key].COST * costBasis - ret) > 2e-6) return false
  }
  // D3 的恒定缩仓对照由冻结档位和实际股票权重计算。
  if (key === 'turbMf') {
    const w = row.w
    if (!finite(w) || w <= 0 || w !== obj(weights.B)?.eq || !flag(row.turbulent)) return false
    if (obj(weights.X4)?.eq !== w * (row.turbulent ? 0.5 : 1)) return false
  }
  return true
}

function refillDecision(summary: Obj, readings: Obj[], months: Month[]): Decision {
  const expected = refill.summarize(readings, months)
  if (!sameEvidence(summary.mf, expected.mf)) return bad('管理期货判词与首 36 个月证据不符')
  if (!sameEvidence(summary.refill, expected.refill)) return bad('谷底回补段或判词与冻结记录不符')

  const results: Finding[] = []
  const mf = expected.mf.verdict
  if (mf !== 'accumulating') results.push(finding(mf, months[refill.MF_MONTHS - 1].date, '管理期货 · '))

  const verdict = expected.refill.verdict
  if (verdict !== 'accumulating') {
    const complete = expected.refill.segments.filter(s => s.complete)
    const third = complete[refill.REFILL_SEGMENTS - 1]
    const floorBreach = complete.find(s => s.ratio < refill.REFILL_FLOOR)
    let settled = floorBreach ?? third
    // 第三段已经判不成立时，后续再跌破下限仍沿用首次判定月份。
    if (third && floorBreach && third.end < floorBreach.end) {
      const initial = refill.summarize(readings, months.filter(m => m.t <= third.end))
      if (initial.refill.verdict === 'rejected') settled = third
    }
    results.push(finding(verdict, lastUsSession(settled.end)!, '谷底回补 · '))
  }
  return { results, issue: null }
}

function windowDecision(key: 'turbMf' | 'l077k2', summary: Obj, months: Month[]): Decision {
  const expected = rules[key].summarize(months)
  if (!sameEvidence(summary.progress, expected.progress)) return bad('前推判定进度与结算月份不符')
  if (!sameEvidence(summary.judgement, expected.judgement)) return bad('前推判词或门槛与冻结窗口不符')
  const { verdict, final } = expected.judgement
  if (verdict === 'accumulating') return { results: [], issue: null }
  const index = (final ? rules[key].FINAL_JUDGE : rules[key].FIRST_JUDGE) - 1
  return { results: [finding(verdict, months[index].date)], issue: null }
}

export function managedDecisions(key: Key, data: Obj, through: string): Decision {
  const rule = rules[key]
  if (data.ledger !== rule.LEDGER || data.since !== rule.SINCE || data.startReading !== rule.START_READING) {
    return bad('前推账本身份或起点不符')
  }
  const { asOf } = data
  const generatedDay = typeof data.generatedAt === 'string' ? data.generatedAt.slice(0, 10) : null
  if (!isCalendarDate(asOf) || asOf > through || !isCalendarDate(generatedDay) || generatedDay < asOf || generatedDay > through) {
    return bad('前推账本时间异常')
  }

  const summary = obj(data.summary)
  const rawReadings = data.readings, rawMonths = data.months
  if (!summary || !Array.isArray(rawReadings) || !Array.isArray(rawMonths)) return bad('前推账本缺少月度记录或判定摘要')
  if (summary.months !== rawMonths.length) return bad('判定摘要与收益月数不符')

  const readings: Obj[] = []
  const byMonth = new Map<string, Obj>()
  const signals = new Set<string>()
  const firstReading = key === 'refill' ? refill.PRE_FROM : rule.START_READING
  for (const raw of rawReadings) {
    const m = refill.addMonth(firstReading, readings.length)
    const reading = obj(raw)
    if (reading?.m !== m) return bad(`月末读数缺行或错序（${m}）`)
    const lastDay = lastUsSession(m)
    if (!lastDay || reading.lastDay !== lastDay || m >= generatedDay.slice(0, 7) || lastDay > asOf) {
      return bad(`月末读数时间异常（${m}）`)
    }
    const phase = m < rule.START_READING ? 'pre' : m === rule.START_READING ? 'start' : 'forward'
    if (reading.phase !== phase) return bad(`月末读数阶段有误（${m}）`)
    const targetMonth = refill.addMonth(m, 1)
    const next = obj(reading.next)
    if (phase === 'pre' ? reading.next !== undefined : next?.t !== targetMonth) {
      return bad(`月末读数未对应下个收益月（${m}）`)
    }
    if (key === 'refill') {
      if (![reading.P, reading.D, reading.F, reading.T, reading.S].every(flag) ||
          reading.S !== Number(!!(reading.P && reading.D && reading.F && reading.T))) {
        return bad(`回补信号字段互相矛盾（${m}）`)
      }
      if (reading.S) signals.add(m)
      if (next) {
        let trigger: string | null = null
        for (let i = refill.REFILL_LO; i <= refill.REFILL_HI; i++) {
          const candidate = refill.addMonth(targetMonth, -i)
          if (signals.has(candidate)) {
            trigger = candidate
            break
          }
        }
        const active = !!trigger && reading.T === 1
        // 最新一行还没有下月结算记录，仍须按冻结档位核对目标，不能只看三腿相加为 1。
        // 生产器只允许在下个收益月也已结算后，用当时的预估档补记。
        if (reading.tierStatus !== 'official' && !(reading.tierStatus === 'estimate' && targetMonth < generatedDay.slice(0, 7))) {
          return bad(`回补档位尚未正式冻结（${m}）`)
        }
        const w = reading.w
        if (!finite(w) || typeof reading.tier !== 'string' || w !== refill.SHARE[reading.tier] ||
            !sameEvidence(next, refill.targets(w, active ? 1 : w))) {
          return bad(`回补目标与冻结档位不符（${m}）`)
        }
        if (next.refill !== Number(active) || next.refillFrom !== (active ? trigger : null) || next.windowOpen !== Number(!!trigger)) {
          return bad(`回补续持与月末信号不符（${m}）`)
        }
      }
    }
    if (key === 'turbMf' && !flag(reading.turbulent)) return bad(`月末湍流标记异常（${m}）`)
    if (key === 'l077k2') {
      // 读数月 m 的排序只用 m−12 至 m−1 的月末价格，跳过 m。
      if (reading.momFrom !== refill.addMonth(m, -12) || reading.momTo !== refill.addMonth(m, -1)) {
        return bad(`板块动量区间与冻结规则不符（${m}）`)
      }
      const picks = reading.picks
      if (!Array.isArray(picks) || picks.length !== l077k2.TOP || new Set(picks).size !== picks.length ||
          !picks.every(p => l077k2.SECTORS.includes(p)) || !sameEvidence(next?.picks, picks)) {
        return bad(`月末入选板块与下月配置不符（${m}）`)
      }
    }
    readings.push(reading)
    byMonth.set(m, reading)
  }
  if (readings.length && readings.at(-1)!.lastDay !== asOf) return bad('账本数据日与最新月末读数不符')

  const months: Month[] = []
  for (const raw of rawMonths) {
    const t = refill.addMonth(rule.SINCE, months.length)
    const from = refill.addMonth(t, -1)
    const row = obj(raw), prior = byMonth.get(from)
    const date = lastUsSession(t)
    if (row?.t !== t) return bad(`收益月缺行或错序（${t}）`)
    // 生成器需要次月行情确认收盘。asOf 只指最近读数，缺本月档位时它可以早于收益的收盘日。
    if (!date || t >= generatedDay.slice(0, 7) || !sameEvidence(row.days, [lastUsSession(from), date])) {
      return bad(`收益月尚未结算或月末交易日异常（${t}）`)
    }
    if (!prior || row.from !== from) return bad(`收益月缺少前月冻结读数（${t}）`)
    const target = obj(prior.next), weights = obj(row.weights)
    if (!target || !weights || !finite(prior.w) || !sameEvidence(row.w, prior.w) ||
        portfolios[key].some(id => !obj(weights[id]) || !sameEvidence(target[id], weights[id]))) {
      return bad(`收益月仓位与前月冻结目标不符（${t}）`)
    }
    if (key === 'refill' && (row.tier !== prior.tier || row.tierStatus !== prior.tierStatus)) return bad(`回补档位与前月记录不符（${t}）`)
    if (key === 'refill' && row.refill !== target.refill) return bad(`回补收益月与前月读数不符（${t}）`)
    if (key === 'turbMf' && row.turbulent !== prior.turbulent) return bad(`湍流收益月与前月读数不符（${t}）`)
    if (key === 'l077k2' && !sameEvidence(row.picks, prior.picks)) return bad(`收益月入选板块与前月读数不符（${t}）`)
    if (!validReturns(key, row, months.length === 0)) return bad(`月度收益与判定证据不符（${t}）`)
    months.push({ ...row, t, date })
  }
  if (key === 'refill') {
    // 冻结月末读数时该月已收完。起点读数不计收益，次月档位未到也可以先记该月收益。
    const missing = refill.addMonth(rule.SINCE, months.length)
    if (byMonth.has(missing)) return bad(`已冻结月份缺少收益记录（${missing}）`)
    return refillDecision(summary, readings, months)
  }
  return windowDecision(key, summary, months)
}
