// 作者「我的策略」（2026-12-07 作者改定）：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、谷底回补 + 管理期货补位（L-078 R2）、
// A 股宽基 ETF「择时 + 只认金叉」（L-003 / L-004 / L-056，信号读 etf-timing-broad.json）。
// 底部加仓只用③里不借钱的谷底回补（补满到 100%）；借钱加到 1.3 倍的三次检验（L-049 K2、L-060 C1、L-074）都没通过。
// v2.2 档位读 macro-posture.json，转债位置读 cbond-guide/market.json，③读 L-086 前推记录 refill-shadow/l086.json；股票占比按 ownerPortfolio.ts 的建仓目标算。
import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUp, ChevronRight, RefreshCw } from 'lucide-react'
import PlainFold from '../../../components/PlainFold'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../../utils/datasetEnvelope'
import { tierDef, useCompositePosture, invalidateCompositeCache } from '../../macro-posture/composite/load'
import { loadDataJson } from '../../../utils/dataJson'
import { loadCombinedStrategyDataset } from '../../combined-strategy/load'
import { awaitingOfficial, beijingToday, monthText } from '../../combined-strategy/freshness'
import { nyClock } from '../../combined-strategy/qqqRisk'
import type { CompositeFile } from '../../macro-posture/composite/types'
import { addDays, isTradingDay } from '../../../../scripts/lib/trading-calendar.mjs'
import { MID_MONTH_NOTE, monthEndHeadline, monthEndOutlook, OFFSET_TITLE, officialTier, PENDING_TEXT, type LoadedStrategy, type MonthEnd } from '../../invest-desk/decisionMonthEnd'
import { SINGLE_RULE_NOTE, TIER_EQUITY_SHARE, tierLabel } from '../../combined-strategy/labels'
import { POSTURE_SCOPE } from '../../plan/decisionLines'
import { CHINA_RESERVE, OWNER_CAPITAL_USD, OWNER_CASH_USD, OWNER_LINES } from '../ownerPortfolio'

/** 建仓目标里股票（不含比特币）和比特币各占多少（%） */
export function ownerTargetShares(lines = OWNER_LINES): { stocks: number; crypto: number } {
  let stocks = 0, crypto = 0
  for (const line of lines) {
    if (line.kind === 'crypto') crypto += line.target
    else if (!line.kind) stocks += line.target
  }
  return { stocks: Number(stocks.toFixed(2)), crypto }
}

type CbondMarket = { latest?: { date?: string; medPremium?: number; pctPremium?: number } }

// undefined 表示请求仍在进行，null 表示读取失败或关键字段不完整。
function useRuleFile<T>(path: string | null, fetcher?: typeof fetch, attempt = 0) {
  const [file, setFile] = useState<T | null>()
  useEffect(() => {
    let alive = true
    setFile(undefined)
    if (!path) return
    loadDataJson<T>(path, { fetcher, fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setFile(body ?? null) })
      .catch(() => { if (alive) setFile(null) })
    return () => { alive = false }
  }, [path, fetcher, attempt])
  return file
}

function quality(file: unknown) {
  const result = parseDatasetMeta(file)
  if (!result.success) return ''
  const freshness = datasetFreshness(result.data)
  return freshness.stale ? '待更新' : freshness.partial ? '部分缺失' : ''
}

type RefillWeights = { eq: number; mf: number; cash: number }
type RefillReading = { m: string; P: 0 | 1; D: 0 | 1; F: 0 | 1; T: 0 | 1; S: 0 | 1; next?: { t: string; refill: 0 | 1; windowOpen?: 0 | 1; R2: RefillWeights } }
type RefillFile = { readings?: RefillReading[] }

function lastReading(file?: RefillFile | null) {
  const r = Array.isArray(file?.readings) ? file.readings.at(-1) : undefined
  const w = r?.next?.R2
  if (!r || !w || !r.next || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.next.t) ||
    ![r.P,r.D,r.F,r.T,r.next.refill].every(flag => flag === 0 || flag === 1) ||
    ![w.eq, w.mf, w.cash].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
    Math.abs(w.eq + w.mf + w.cash - 1) > 1e-6) return null
  return r
}

/** 正式换档的前后两个月，均以规则③实际给出的股票比例为准。 */
export function refillShares(file: RefillFile | null | undefined, officialDay: string) {
  if (!file || quality(file) || !Array.isArray(file.readings)) return null
  const current = lastReading(file)
  const month = officialDay.slice(0, 7)
  const nextMonth = new Date(officialDay + 'T00:00:00Z')
  nextMonth.setUTCDate(1)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  const prior = lastReading({ readings: file.readings.filter(r => r?.next?.t === month) })
  if (!prior?.next || current?.m !== month || current.next?.t !== nextMonth.toISOString().slice(0, 7)) return null
  return { previous: prior.next.R2.eq, current: current.next.R2.eq }
}

export function useTierShares(officialDay: string | null, attempt: number) {
  const file = useRuleFile<RefillFile>(officialDay ? 'refill-shadow/l086.json' : null, undefined, attempt)
  return officialDay ? refillShares(file, officialDay) : null
}

const pct0 = (n: number) => `${Math.round(n * 100)}%`

/** ③的配置按美股当前月份（纽约时间）核对；过月还没出新配置时返回提示，否则 null */
export function refillGap(r: RefillReading, now = new Date()): string | null {
  const month = nyClock(now).date.slice(0, 7)
  return r.next!.t < month ? `${monthText(month)}配置还没公布，上次是 ${monthText(r.next!.t)}的` : null
}

/** ③本月该怎么配：股票 / 管理期货 / 现金，加回补信号四个条件亮了几个 */
export function refillSentence(r: RefillReading): string {
  const w = r.next!.R2
  const lit = r.P + r.D + r.F + r.T
  const parts = [`股票 ${pct0(w.eq)}`, w.mf > 0 ? `管理期货 ${pct0(w.mf)}（DBMF、KMLM 各一半）` : null, w.cash > 0 ? `现金 ${pct0(w.cash)}` : null].filter(Boolean)
  const signal = r.next!.refill
    ? '大跌后的补仓正在生效：股票补满到 100%。'
    : `还不用补仓：要四个条件都满足，现在满足 ${lit} 个。`
  return `${r.next!.t.slice(0, 4)} 年 ${Number(r.next!.t.slice(5, 7))} 月按这条：${parts.join('、')}。${signal}`
}

type BroadSignal = { date: string; side: 'buy' | 'sell' }
export type BroadItem = { code: string; name: string; index: string; date: string; holding: boolean; pending: 'buy' | 'sell' | null; lastSignal: BroadSignal | null }
export type BroadFile = { asOf: string; hs300Bull: boolean | null; items: BroadItem[] }

function broadReading(file?: BroadFile | null) {
  if (!file || !isCalendarDate(file.asOf) || !Array.isArray(file.items) || !file.items.length ||
    !file.items.every(i => i?.code && i.index && typeof i.holding === 'boolean' && isCalendarDate(i.date)
      && (i.pending === null || i.pending === 'buy' || i.pending === 'sell')
      && (!i.lastSignal || isCalendarDate(i.lastSignal.date)))) return null
  return file
}

const md = (date: string, reference = date) => `${date.slice(0, 4) === reference.slice(0, 4) ? '' : date.slice(0, 4) + ' 年 '}${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`

/** ④信号只在指定的一个开盘执行：信号日后第一个 A 股交易日 09:30（北京时间）。过了就只等下一份收盘记录，不推断是否成交 */
export function broadExecution(item: BroadItem, now = new Date()): { day: string; passed: boolean } | null {
  if (!item.pending) return null
  let day = addDays(item.date, 1)
  while (!isTradingDay('cn', day)) day = addDays(day, 1)
  return { day, passed: now.getTime() >= Date.parse(`${day}T09:30:00+08:00`) }
}

const missedText = (day: string, signalDay: string) => `原定 ${md(day, signalDay)}开盘，等下一份收盘记录`

const NOT_BOUGHT_SELL = '信号转弱（没买过，不用卖）'
/** 按最新信号该拿着的：已持有且没有卖出信号，或刚出现买入信号 */
export const shouldHold = (i: BroadItem): boolean => (i.holding && i.pending !== 'sell') || i.pending === 'buy'
/** 没建仓时的卖出信号：过没过那个开盘都一样，没有东西可卖 */
const nothingToSell = (item: BroadItem, built: boolean) => !built && item.pending === 'sell'

/** ④每只宽基 ETF 一句话：明天要买 / 明天要卖 / 持有中 / 空着等买入信号（信号就是 MACD 金叉、死叉） */
export function broadLine(item: BroadItem, asOf: string, built = true, now = new Date()): string {
  const run = broadExecution(item, now)
  if (nothingToSell(item, built)) return `${item.index}（${item.code}）：${NOT_BOUGHT_SELL}`
  if (run?.passed) return `${item.index}（${item.code}）：${missedText(run.day, item.date)}`
  if (item.pending === 'buy') return `${item.index}（${item.code}）：${md(asOf)}出现买入信号，${md(run!.day, item.date)}开盘买入`
  if (item.pending === 'sell') return `${item.index}（${item.code}）：出现卖出信号，${md(run!.day, item.date)}开盘卖出`
  if (!item.holding && item.lastSignal?.side === 'sell' && item.lastSignal.date === asOf) return `${item.index}（${item.code}）：${md(asOf)}出现卖出信号（旧记录按当天收盘卖出）`
  if (item.holding) return `${item.index}（${item.code}）：持有中（${item.lastSignal ? `${md(item.lastSignal.date, asOf)}按信号买入` : '已持有'}）`
  return `${item.index}（${item.code}）：没拿着，等牛市里下一次买入信号${item.lastSignal?.side === 'sell' ? `（${md(item.lastSignal.date, asOf)}按信号卖出）` : ''}`
}

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1 })

const usd0 = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

// verifying：规则详情里写明「仍在验证」（前推 / 影子运行未到判定期）。行动入口照常给出读数，但要标出来，避免当成已验证的规则。
// observing：模拟组合还没按这条建仓，只看信号。
const RULES = {
  posture: { id: 'rule-posture', rule: '① 美股股票比例' },
  cbond: { id: 'rule-cbond', rule: '② 便宜的可转债', observing: true },
  refill: { id: 'rule-refill', rule: '③ 大跌见底时补仓', verifying: true, observing: true },
  broad: { id: 'rule-broad', rule: '④ A 股 ETF 买卖信号', verifying: true, observing: true },
} as const

const OBSERVING = '还没买，只看着'

/** 每条规则用一句大白话说它在做什么 */
const PLAIN: Record<typeof RULES[keyof typeof RULES]['id'], string> = {
  'rule-posture': '看美国经济好不好、钱松不松，每月底定一次美股放多少。情况好就多放，转坏就少放。',
  'rule-cbond': '可转债是能换成股票的债券。每月挑最便宜的 20 只，换掉变贵的。',
  'rule-refill': '股市大跌又开始回稳时，把股票补满。平时股票没放满的部分，最多拿 15% 买管理期货：一种在慢慢跌的熊市里常能赚钱的基金。',
  'rule-broad': '四只跟着 A 股指数走的基金。牛市里出现买入信号才买，出现卖出信号就卖，其余时间放货币基金。',
}

type Rule = { id: typeof RULES[keyof typeof RULES]['id']; rule: string; verifying?: boolean; observing?: boolean }
export type TodoRow = Rule & { reading: string; mine: string; todo: string }

/** 这个月要做什么：每条规则一张卡片（读数没到时写「读取中」） */
export function monthTodo(input: {
  suggested: number | null; tierLabel: string | null
  refill: RefillReading | null; broad?: BroadFile | null; capital?: number; cashUsd?: number; broadBuilt?: boolean; now?: Date
  /** 读数已取到但没有本月可用的正式档位 */
  unconfirmed?: boolean
}): TodoRow[] {
  const { suggested, tierLabel, refill, broad = null, broadBuilt = !RULES.broad.observing, now = new Date(), unconfirmed = false, capital = OWNER_CAPITAL_USD, cashUsd = Number(OWNER_CASH_USD) } = input
  const cashPct = Math.round((cashUsd / capital) * 100)
  const rows: TodoRow[] = []
  rows.push(suggested === null
    ? { ...RULES.posture, reading: unconfirmed ? '正式档位待确认' : '读取中', mine: POSTURE_SCOPE, todo: unconfirmed ? '等正式定档再看' : '等档位读出来再看' }
    : {
      ...RULES.posture, reading: `${tierLabel ?? ''}：股票 ${suggested}%`, mine: POSTURE_SCOPE,
      todo: `按月调整的那 40% 里，股票放 ${suggested}%，个股不跟着动`,
    })
  rows.push({ ...RULES.cbond, reading: '每月最便宜的 20 只', mine: '还没买', todo: '想开始就占策略资金的 10%；月末次日开始换仓，最多 3 天换完' })
  const mf = refill?.next?.R2.mf ?? null
  rows.push(mf === null
    ? { ...RULES.refill, reading: '读取中', mine: '管理期货 0%', todo: '等本月配置读出来再看' }
    : refillGap(refill!, now)
      ? { ...RULES.refill, reading: refillGap(refill!, now)!, mine: `管理期货 0%，现金约 ${cashPct}%`, todo: '等新配置' }
      : {
      ...RULES.refill, reading: refill?.next?.refill ? '补仓生效：股票补满 100%' : `管理期货 ${pct0(mf)}，还不用补仓`,
      mine: `管理期货 0%，现金约 ${cashPct}%`,
      todo: refill?.next?.refill ? '股票补到 100%（不借钱）' : mf > 0 ? `买管理期货约 ${usd0(mf * capital)}：DBMF、KMLM 各一半（现金不够，钱从哪来要你定）` : '不用动',
    })
  if (!broad) rows.push({ ...RULES.broad, reading: '读取中', mine: '还没买', todo: '等信号读出来再看' })
  else if (typeof broad.hs300Bull !== 'boolean') {
    rows.push({ ...RULES.broad, reading: '市场状态待核实', mine: '还没买', todo: '等待市场状态更新' })
  } else {
    const held = broad.items.filter(shouldHold)
    const live = broad.items.filter(i => broadExecution(i, now)?.passed === false || nothingToSell(i, broadBuilt))
    const buys = live.filter(i => i.pending === 'buy')
    const sells = live.filter(i => i.pending === 'sell')
    const missed = broad.items.filter(i => !live.includes(i) && broadExecution(i, now)?.passed).map(i => `${i.index}：${missedText(broadExecution(i, now)!.day, i.date)}`)
    const when = (list: BroadItem[]) => md(broadExecution(list[0], now)!.day, list[0].date)
    const action = [buys.length ? `${when(buys)}开盘买 ${buys.map(i => i.index).join('、')}` : '', sells.length ? broadBuilt ? `${when(sells)}开盘卖出 ${sells.map(i => i.index).join('、')}` : `${sells.map(i => i.index).join('、')}：${NOT_BOUGHT_SELL}` : '', ...missed].filter(Boolean).join('；')
    rows.push({
      ...RULES.broad,
      reading: `${broad.hs300Bull === false ? '熊市（先不买新的）' : '牛市'}；${broad.items.length} 只里该拿着 ${held.length} 只${held.length ? `（${held.map(i => i.index).join('、')}）` : ''}`,
      mine: '还没买',
      todo: action || (broad.hs300Bull === false
        ? `现在算熊市，先不买新的：想开始就等牛市里下一次买入信号；已经拿着的 ${held.length} 只，出现卖出信号再卖`
        : `想开始：规则④的钱分 4 份，先放货币基金，等每只下一次买入信号再买，出现卖出信号就卖`),
    })
  }
  return rows
}

/** 四条规则这个月的事（首页「这个月，规则这样说」与我的策略页共用） */
export function useMonthTodo(fetcher?: typeof fetch): TodoRow[] {
  const posture = useCompositePosture(fetcher)
  const refill = lastReading(useRuleFile<RefillFile>('refill-shadow/l086.json', fetcher))
  const broad = broadReading(useRuleFile<BroadFile>('etf-timing-broad.json', fetcher))
  const strategy = useOfficialStrategy(fetcher, 0)
  const ready = posture.status === 'ready' ? posture.data : null
  const official = officialPosture(strategy, ready)
  const rows = monthTodo({ suggested: official?.percent ?? null, tierLabel: official?.label ?? null, refill, broad,
    unconfirmed: strategy !== undefined && posture.status !== 'loading' && !official })
  // 策略信号和模拟持仓采用不同的配置方法，不据此推算实际交易金额。
  const freePct = (Number(OWNER_CASH_USD) - CHINA_RESERVE.budgetUsd) / OWNER_CAPITAL_USD * 100
  rows[2].mine = `管理期货 0%，中概股预留 ${CHINA_RESERVE.target}%，可用现金 ${freePct.toFixed(2)}%`
  rows[2].todo = '单独核对策略配置，模拟组合保留现金'
  return rows
}

type Tone = 'risk' | 'watch' | 'support' | 'info' | 'muted' | 'mild'
type Signal = Rule & {
  tone: Tone; state: string; date: string; value: string; label: string; note: string; warning?: string
}

function unavailable(rule: Rule, loading: boolean): Signal {
  return { ...rule, date: '', tone: 'muted', state: loading ? '读取中' : '暂无数据',
    value: '—', label: '等待读数', note: loading ? '正在读取规则数据…' : '暂时无法判断，可重新读取或打开原始专题。' }
}

function withQuality(signal: Signal, flag: string): Signal {
  if (!flag) return signal
  if (flag === '待更新') return { ...signal, tone: 'muted', state: flag, note: '仅供回看，更新数据后再核对。' }
  return { ...signal, warning: signal.warning || flag }
}

/** 月底定档前的一句提示；没有变化迹象时也说清楚，数据不够就不下结论 */
export function monthEndText(outlook: MonthEnd): string {
  if (outlook.status === 'unknown') return `${outlook.reason}，暂不判断月底是否换档。`
  if (outlook.status === 'pending') return PENDING_TEXT
  if (outlook.status === 'closed') return '本月交易日已结束，等待正式定档。'
  if (outlook.status === 'steady' && outlook.offset) return `${OFFSET_TITLE}。${outlook.offset}数据截至 ${outlook.asOf} 收盘。`
  if (outlook.status === 'steady') return `截至 ${outlook.asOf} 收盘，暂无月底换档迹象，剩余 ${outlook.remaining} 个交易日。`
  return `${outlook.condition}数据截至 ${outlook.asOf} 收盘。`
}

function useOfficialStrategy(fetcher: typeof fetch | undefined, attempt: number) {
  const [strategy, setStrategy] = useState<LoadedStrategy | null>()
  useEffect(() => {
    let alive = true
    setStrategy(undefined)
    loadCombinedStrategyDataset(fetcher, attempt > 0).then(
      data => { if (alive) setStrategy(data) },
      () => { if (alive) setStrategy(null) },
    )
    return () => { alive = false }
  }, [fetcher, attempt])
  return strategy
}

/** 现在该配的只认本月有效的正式档位；月中预估只出现在月底展望那句 */
function officialPosture(strategy: LoadedStrategy | null | undefined, file: CompositeFile | null) {
  const id = officialTier(strategy)
  if (!id) return null
  const def = file ? tierDef(file, id) : undefined
  return { id, label: def?.label ?? tierLabel(id), percent: Math.round((def?.equityShare ?? TIER_EQUITY_SHARE[id]) * 100), month: strategy!.data.current.official!.month }
}

export function useRuleReadings(fetcher?: typeof fetch) {
  const [attempt, setAttempt] = useState(0)
  const posture = useCompositePosture(fetcher, attempt)
  const market = useRuleFile<CbondMarket>('cbond-guide/market.json', fetcher, attempt)
  const record = useRuleFile<RefillFile>('refill-shadow/l086.json', fetcher, attempt)
  const file = useRuleFile<BroadFile>('etf-timing-broad.json', fetcher, attempt)
  const strategy = useOfficialStrategy(fetcher, attempt)
  const ready = posture.status === 'ready' ? posture.data : null
  // 两份读数都有结果（成功或失败）之后再判断，避免加载中先报缺失
  const outlook = posture.status === 'loading' || strategy === undefined ? null : monthEndOutlook(ready, officialTier(strategy))
  const monthEnd = outlook?.status === 'change' ? monthEndHeadline(outlook) : ''
  const official = officialPosture(strategy, ready)
  const suggested = official?.percent ?? null
  const awaiting = strategy && !official ? awaitingOfficial(strategy.data.current.official, nyClock(new Date()).date, beijingToday()) : null
  const premium = market?.latest
  const refill = lastReading(record)
  const broad = broadReading(file)
  const { crypto } = ownerTargetShares()
  const confidence = ready?.current.confidence?.level
  const confidenceText = confidence === 'low' ? '宏观打分把握低' : ''
  const missing = ready?.failedSources?.join('、')
  const signals: Signal[] = []
  const postureWarning = [outlook?.status === 'change' && (outlook.direction === 'down' ? '月底可能降档' : '月底可能升档'), confidenceText].filter(Boolean).join(' · ') || undefined
  const postureNote = [monthEnd, missing && missing + '缺失', POSTURE_SCOPE].filter(Boolean).join(' · ')
  if (official) signals.push(withQuality({
    ...RULES.posture, date:official.month + ' 月底定档', value:official.percent + '%', label:'按月调整的钱里，股票占',
    state:official.label, tone:official.id === 'defense' ? 'risk' :
      official.id === 'lean-defense' ? 'watch' : official.id === 'neutral' ? 'info' : official.id === 'lean-offense' ? 'mild' : 'support',
    warning:postureWarning, note:postureNote,
  }, ready ? quality(ready) : ''))
  else if (strategy === undefined) signals.push(unavailable(RULES.posture, true))
  else signals.push({ ...RULES.posture, date:'', tone:'muted', state:awaiting ? '等结果' : '待确认', value:awaiting ? '等结果' : '待确认', label:'按月调整的钱里，股票占',
    note:awaiting ? `月底的结果还没出来，先不用调，${awaiting.ready}再看。` : '本月的正式档位还没确认，先不按任何比例调。' })
  if (premium && isCalendarDate(premium.date) && premium.medPremium != null && Number.isFinite(premium.medPremium)
    && premium.pctPremium != null && Number.isFinite(premium.pctPremium)) {
    const high = premium.pctPremium >= 90
    signals.push(withQuality({
      ...RULES.cbond, date:premium.date, value:fmt1(premium.medPremium) + '%', label:'比换成的股票贵',
      state:high ? '现在偏贵' : '价格还行', tone:high ? 'watch' : 'info',
      note:'比 2018 年以来 ' + fmt1(premium.pctPremium) + '% 的日子都贵 · 每月看一次名单',
    }, quality(market)))
  } else signals.push(unavailable(RULES.cbond, market === undefined))
  const gap = refill ? refillGap(refill) : null
  signals.push(refill?.next ? withQuality({
    ...RULES.refill, date:refill.next.t + ' 配置', value:(refill.P + refill.D + refill.F + refill.T) + ' / 4', label:'补仓条件满足几个',
    state:gap ? '等新配置' : refill.next.refill ? '补仓生效' : '不用补仓', tone:gap ? 'muted' : refill.next.refill ? 'support' : 'info',
    note:gap ? gap + '：管理期货 ' + pct0(refill.next.R2.mf) : '规则这个月放管理期货 ' + pct0(refill.next.R2.mf) + ' · 模拟组合没买，留着现金',
  }, quality(record)) : unavailable(RULES.refill, record === undefined))
  if (broad) {
    const sameDay = broad.items.filter(i => i.date === broad.asOf && i.pending)
    const pending = sameDay.filter(i => !broadExecution(i)!.passed)
    const count = broad.items.filter(shouldHold).length
    const known = typeof broad.hs300Bull === 'boolean'
    const mixedDates = broad.items.some(item => item.date !== broad.asOf)
    const built = !RULES.broad.observing
    const missed = sameDay.filter(i => !pending.includes(i) && !nothingToSell(i, built)).length
    const selling = pending.some(i => i.pending === 'sell')
    signals.push(withQuality({
      ...RULES.broad, date:broad.asOf, value:count + ' / ' + broad.items.length, label:'按规则该拿着几只',
      state:!known || mixedDates ? '状态待核实' : selling ? (built ? '有卖出信号' : '有信号转弱') : pending.length ? (broad.hs300Bull ? '有买入信号' : '先不买新的') : missed ? '等新记录' : !broad.hs300Bull ? '先不买新的' : '等待信号',
      tone:!known || mixedDates ? 'muted' : selling && built ? 'risk' : !broad.hs300Bull ? 'risk' : pending.length ? 'support' : 'info',
      note:mixedDates ? 'ETF 快照日期不一致，核对各项日期后再判断' : !known ? '牛熊状态缺失，等待更新' : (broad.hs300Bull ? '现在算牛市' : '现在算熊市') +
        (built ? (pending.length ? ' · ' + pending.length + ' 只待执行，查看明细' : ' · 无待执行信号')
          : (pending.length ? ' · ' + pending.length + ' 只有新信号，查看明细' : missed ? ' · ' + missed + ' 只原定开盘已过' : ' · 没有新信号')),
    }, quality(file) || (mixedDates ? '部分缺失' : '')))
  } else signals.push(unavailable(RULES.broad, file === undefined))
  return { signals, ready, official, suggested, crypto, premium, refill, broad, outlook, retry: () => { invalidateCompositeCache(); setAttempt(n => n + 1) } }
}

type Readings = ReturnType<typeof useRuleReadings>

export function OwnerRulesTodo({ readings }: { readings: Readings }) {
  const [market, setMarket] = useState('全部')
  const loading = readings.signals.some(s => s.state === '读取中')
  return <section className="ip-rules-todo" aria-labelledby="ip-rules-todo-title" data-testid="ip-rules-todo">
    <div className="rules-head">
      <h2 id="ip-rules-todo-title" className="ip-h2">这个月要做什么</h2>
      <div className="rules-tools">
        <div className="rules-market" role="group" aria-label="按市场筛选规则">
          {['全部','美股','A 股'].map(name =>
            <button type="button" key={name} aria-pressed={market === name} onClick={() => setMarket(name)}>{name}</button>)}
        </div>
        <button type="button" className="rules-refresh" disabled={loading} onClick={readings.retry}>
          <RefreshCw size={15} aria-hidden="true" />{loading ? '读取中' : '刷新读数'}
        </button>
      </div>
    </div>
    <ol className="rules-list" aria-label="四条规则这个月的事" aria-busy={loading}>
      {readings.signals.map(s => {
        const us = s.id === 'rule-posture' || s.id === 'rule-refill'
        if (market !== '全部' && us !== (market === '美股')) return null
        return <li key={s.id} data-signal={s.tone}>
          <Link to={'#' + s.id} className="rules-line">
            <span className="rules-name"><strong>{s.rule}</strong><small>{s.date || '数据日期待确认'}</small></span>
            <span className="rules-number"><b>{s.value}</b><small>{s.label}</small></span>
            <span className="rules-action">
              <span className="rules-tags"><b className="rules-tag">{s.state}</b>
                {s.observing && <b className="rules-tag" data-signal="muted">{OBSERVING}</b>}
                {s.warning && <b className="rules-tag" data-signal="watch">{s.warning}</b>}
              </span>
              <span>{s.note}</span>
            </span>
            <ChevronRight aria-hidden="true" size={18} />
          </Link>
        </li>
      })}
    </ol>
    <p className="ip-muted">模拟本金 {usd0(OWNER_CAPITAL_USD)}。模拟目标按建仓时的总本金计算；规则①的比例只用在按月调整的那 40% 上，不用来对比模拟持仓。</p>
  </section>
}

export function BroadTable({ file, stale, built = !RULES.broad.observing }: { file: BroadFile; stale: boolean; built?: boolean }) {
  const [pendingOnly, setPendingOnly] = useState(false)
  const pending = file.items.filter(i => i.date === file.asOf && !stale && typeof file.hs300Bull === 'boolean' && broadExecution(i)?.passed === false)
  const known = typeof file.hs300Bull === 'boolean'
  return <div data-testid="ip-rule-broad">
    <div className="rules-head">
      <b>{file.asOf} 收盘 · {!known ? '牛熊状态待核实' : file.hs300Bull ? '现在算牛市' : '现在算熊市，先不买新的'}</b>
      <button type="button" className="rules-pending" aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
        {pendingOnly ? '显示全部' : (built ? '只看待执行（' : '只看新信号（') + pending.length + '）'}
      </button>
    </div>
    <ul className="rules-etfs">{(pendingOnly ? pending : file.items).map(item => {
      const unknown = !known || stale || item.date !== file.asOf
      const missed = !unknown && !nothingToSell(item, built) && broadExecution(item)?.passed
      const tone = unknown || missed ? 'muted' : item.pending === 'sell' ? (built ? 'risk' : 'muted') : item.pending === 'buy' ? 'support' : item.holding ? 'info' : 'muted'
      const status = unknown ? '待核实' : missed ? '等新记录' : item.pending === 'sell' ? (built ? '待卖出' : '信号转弱') : item.pending === 'buy' ? (built ? '待买入' : '出现买入信号') : item.holding ? '该拿着' : '没拿着'
      const detail = unknown ? '快照 ' + item.date + '，需核实后再看信号。' : broadLine(item, file.asOf, built).split('：').slice(1).join('：')
      return <li key={item.code} data-signal={tone}>
        <span>{item.index} <small>{item.code}</small></span>
        <b className="rules-tag">{status}</b><span>{detail}</span>
      </li>
    })}</ul>
    {pendingOnly && !pending.length && <p role="status">暂无可确认的{built ? '待执行' : '新'}信号。</p>}
  </div>
}

export function OwnerRulesCard({ fetcher, title = '我的策略' }: { fetcher?: typeof fetch; title?: string }) {
  const readings = useRuleReadings(fetcher)
  return <RuleDetails title={title} readings={readings} />
}

export function RuleDetails({ title, readings }: { title: string; readings: Readings }) {
  const { hash } = useLocation()
  const { signals, ready, official, suggested, crypto, premium, refill, broad, outlook } = readings
  const conditions = refill && [
    ['近半年有过恐慌', refill.P], ['近半年跌过 15% 以上', refill.D], ['每天的涨跌比最猛时小了四成', refill.F], ['回到十个月平均价以上', refill.T],
  ] as const
  const freePct = (Number(OWNER_CASH_USD) - CHINA_RESERVE.budgetUsd) / OWNER_CAPITAL_USD * 100
  const body = {
    'rule-posture': <>
      {outlook && <p className={outlook.status === 'change' ? 'rules-caution' : undefined} data-testid="ip-rule-month-end">
        {outlook.status === 'change' && <strong>{monthEndHeadline(outlook)}。</strong>}{monthEndText(outlook)}{MID_MONTH_NOTE}
      </p>}
      {official && <p data-testid="ip-rule-posture">
        {monthText(official.month)}底正式定下的股票比例为 <strong>{suggested}%</strong>，{POSTURE_SCOPE}。换档时只调这 40% 里的标普、管理期货和现金，个股不跟着卖。
      </p>}
      {ready?.current.confidence?.level === 'low' && <p className="rules-caution">给股票比例打分的宏观指标把握偏低。这说的是打分准不准，不是月底换不换档，需核对预警与数据来源。</p>}
      {ready?.failedSources?.length ? <p className="rules-caution">缺失来源：{ready.failedSources.join('、')}</p> : null}
      {ready?.current.confidence?.notes?.map(note => <p key={note} className="rules-caution">{note.replace(/置信度/g, '宏观打分的把握')}</p>)}
      <p>用<Link to="/invest/macro-posture">宏观攻守 v2.2</Link>定这 40% 里放多少股票，选股单独判断。{crypto > 0 && '比特币另计。'}</p>
      <details><summary>回测与局限</summary><p><strong>{SINGLE_RULE_NOTE}</strong></p><p>1973 年以来按日净值，规则年化 10.1%、最大回撤 −33%（2020 年），一直满仓 11.0%、−55%（2008 年）。2008 年那次规则约跌 21%。每年少赚约 0.9 个百分点，刚好压在「最多少 1 个百分点」的线上，所以新分法里不单独用它，只用来定③的股票比例。</p></details>
    </>,
    'rule-cbond': <>
      {premium?.medPremium != null && premium.pctPremium != null && Number.isFinite(premium.medPremium) && Number.isFinite(premium.pctPremium) &&
        <p data-testid="ip-rule-cbond">{premium.date} 收盘，可转债一般比它能换成的股票贵 <strong>{fmt1(premium.medPremium)}%</strong>，比 2018 年以来 {fmt1(premium.pctPremium)}% 的日子都贵。</p>}
      <p>还没买。计划里它占 10%，用人民币闲钱。</p>
      <p>每月看<Link to="/invest/cbond-double-low-guide">最便宜的 20 只名单</Link>，月底第二天开始换，最多 3 天换完，拖久了会明显少赚。看到「强制赎回」公告要马上卖掉或换成股票，拖过期限会亏很多。</p>
      <details><summary>回测与局限</summary><p>2018 年以来年化 12.2%、最大回撤 −22.6%，中证转债 4.8%、−21.9%。分几天成交后，实际预期约 10.8%–11.2%。2022 年以来每年只有约 3%，前推 2029 年 12 月第一次判。</p></details>
    </>,
    'rule-refill': <>
      {refill && <>
        <p data-testid="ip-rule-refill">{refillGap(refill) && <strong>{refillGap(refill)}。</strong>}{refillSentence(refill)}</p>
        <div className="rules-conditions">{conditions?.map(([label, met]) =>
          <span key={label} data-met={met === 1}>{label} <b>{met ? '满足' : '未满足'}</b></span>)}</div>
      </>}
      <p>模拟组合没买管理期货，中概股预留 {CHINA_RESERVE.target}%，可用现金占本金 {freePct.toFixed(2)}%。</p>
      <p>这条规则<Link to="/invest/strategy-lab?tab=forward">还在验证</Link>。补仓信号出现后管六个月，中间哪个月底价格又跌回十个月平均价以下，下个月就不补。计划里它只管一半美股，另一半一直拿着标普。</p>
      <details><summary>回测与局限</summary><p>1987 年以来按日净值，组合年化 12.3%、最大回撤 −32.8%（2020 年），持有标普 11.4%、−55.3%，单用规则①年化 10.2%。以前写的 −20.6% 只看月末，写浅了。2010 年以后每年比持有标普少约 2.2 个百分点。均线续持条件在看到 2002 年假底后补入，去掉后年化 11.7%，只比标普多 0.3。管理期货部分计划 2029 年 11 月评估，谷底回补要等三次大跌。</p></details>
    </>,
    'rule-broad': <>
      {broad && <BroadTable file={broad} stale={quality(broad) === '待更新'} />}
      <p>还没买。四只分到一样多的钱，没买的部分放货币基金。计划里它占 5%，另有 5% 一直拿着红利低波 ETF（512890）。<Link to="/lab/etf-timing">看每只的信号记录</Link></p>
      <details><summary>买卖条件与历史局限</summary>
        <p>沪深 300 ETF 与红利 ETF 的比值高于 20 日均线时判为牛市。牛市里出现 MACD 金叉就是买入信号，下一个交易日开盘买；熊市不买新的。出现死叉就是卖出信号，下一个交易日开盘卖。</p>
        <p>2015 年以来，15 个指数的回撤中位数为 −30.9%，一直持有为 −60.0%，年化分别为 4.7% 和 3.5%；但逐个指数比，年化差的中位数是 −0.15 个百分点，好处是少跌，不是多赚。四只 ETF 合用的成绩随牛熊比值的分母变化很大，2018 年以来年化 4.8% 或 7.9%。同等平均仓位下波动没有降低。510300 自 2012 年起年化 3.0%，一直持有为 5.4%。只选中证 500 和 1000 是事后筛选，影子运行仍在验证，资金规模也会影响表现。</p>
      </details>
    </>,
  }
  return <PlainFold id="ip-owner-rules" title={title} plain={`${signals.length} 条规则各看什么、什么时候动、有什么毛病。`} className="ip-owner-rules" testId="ip-owner-rules">
    <div className="rules-head">
      <Link to="#ip-rules-todo-title">回到本月概览 <ArrowUp size={14} aria-hidden="true" /></Link>
    </div>
    <ol className="ip-rules">
      {signals.map(s => <li key={s.id} id={s.id} data-signal={s.tone} aria-current={hash === '#' + s.id ? 'location' : undefined}>
        <div className="rules-head"><h3 className="ip-h3">{s.rule}</h3><span className="rules-tags">
          {s.observing && <b className="rules-tag" data-signal="muted">{OBSERVING}</b>}<b className="rules-tag">{s.state}</b></span></div>
        {(s.value === '—' || s.state === '待更新' || s.state === '待确认' || s.state === '等结果') && <p className="rules-caution">{s.note}</p>}
        {s.warning === '部分缺失' && <p className="rules-caution">部分数据缺失，需核对来源。</p>}
        <p className="rules-plain">{PLAIN[s.id]}</p>
        {body[s.id]}
      </li>)}
    </ol>
    <p className="rules-limit" data-testid="ip-rule-bottom">
      <strong>大跌时想加仓，只看第③条</strong>，股票最多补到 100%，不借钱。个股不归这条管，只看新证据和上限。借钱加到 1.3 倍的三种办法都没通过检验：2002 年和 2008 年 10 月看着像见底、其实没有，会亏得更多。
    </p>
  </PlainFold>
}
