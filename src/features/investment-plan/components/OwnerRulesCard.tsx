// 作者「我的策略」（2026-12-07 作者改定）：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、谷底回补 + 管理期货补位（L-078 R2）、
// A 股宽基 ETF「择时 + 只认金叉」（L-003 / L-004 / L-056，信号读 etf-timing-broad.json）。
// 底部加仓只用③里不借钱的谷底回补（补满到 100%）；借钱加到 1.3 倍的三次检验（L-049 K2、L-060 C1、L-074）都没通过。
// v2.2 档位读 macro-posture.json，转债位置读 cbond-guide/market.json，③读 L-086 前推记录 refill-shadow/l086.json；股票占比按 ownerPortfolio.ts 的建仓目标算。
import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUp, ChevronRight, RefreshCw } from 'lucide-react'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../../utils/datasetEnvelope'
import { tierDef, useCompositePosture, invalidateCompositeCache } from '../../macro-posture/composite/load'
import { loadDataJson } from '../../../utils/dataJson'
import { loadCombinedStrategyDataset } from '../../combined-strategy/load'
import { MID_MONTH_NOTE, monthEndHeadline, monthEndOutlook, OFFSET_TITLE, officialTier, PENDING_TEXT, type LoadedStrategy, type MonthEnd } from '../../invest-desk/decisionMonthEnd'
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

/** v2.2 建议股票比例 vs 实际：差 5 个百分点以内算一致 */
export function postureAdvice(stocksPct: number, suggestedPct: number): string {
  const gap = Number((stocksPct - suggestedPct).toFixed(2))
  if (Math.abs(gap) <= 5) return `你的股票约 ${stocksPct}%，和建议基本一致，不用动。`
  if (gap > 0) return `你的股票约 ${stocksPct}%，比建议多 ${gap} 个百分点；按规则该把股票降到约 ${suggestedPct}%，多出来的放管理期货和现金（见③）。`
  return `你的股票约 ${stocksPct}%，比建议少 ${-gap} 个百分点；按规则可以加回到约 ${suggestedPct}%。`
}

type CbondMarket = { latest?: { date?: string; medPremium?: number; pctPremium?: number } }

// undefined 表示请求仍在进行，null 表示读取失败或关键字段不完整。
function useRuleFile<T>(path: string, fetcher?: typeof fetch, attempt = 0) {
  const [file, setFile] = useState<T | null>()
  useEffect(() => {
    let alive = true
    setFile(undefined)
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
    ![w.eq, w.mf, w.cash].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return null
  return r
}

const pct0 = (n: number) => `${Math.round(n * 100)}%`

/** ③本月该怎么配：股票 / 管理期货 / 现金，加回补信号四个条件亮了几个 */
export function refillSentence(r: RefillReading): string {
  const w = r.next!.R2
  const lit = r.P + r.D + r.F + r.T
  const parts = [`股票 ${pct0(w.eq)}`, w.mf > 0 ? `管理期货 ${pct0(w.mf)}（DBMF、KMLM 各一半）` : null, w.cash > 0 ? `现金 ${pct0(w.cash)}` : null].filter(Boolean)
  const signal = r.next!.refill
    ? '谷底回补正在生效：股票补满到 100%。'
    : `谷底回补没触发（四个条件亮了 ${lit} 个：恐慌、深跌 15% 以上、波动回落四成、站回十个月均线，要全亮）。`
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

const md = (date: string) => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`

/** ④每只宽基 ETF 一句话：明天要买 / 明天要卖 / 持有中 / 空仓等金叉 */
export function broadLine(item: BroadItem, asOf: string): string {
  if (item.pending === 'buy') return `${item.index}（${item.code}）：${md(asOf)}出现金叉，下一个交易日开盘买入`
  if (item.pending === 'sell') return `${item.index}（${item.code}）：收盘确认死叉，下一个交易日开盘卖出`
  if (!item.holding && item.lastSignal?.side === 'sell' && item.lastSignal.date === asOf) return `${item.index}（${item.code}）：${md(asOf)}死叉（旧快照按当天收盘卖出）`
  if (item.holding) return `${item.index}（${item.code}）：持有中（${item.lastSignal ? `${md(item.lastSignal.date)}金叉买入` : '已持有'}）`
  return `${item.index}（${item.code}）：空仓，等牛市里的下一个金叉${item.lastSignal?.side === 'sell' ? `（${md(item.lastSignal.date)}死叉卖出）` : ''}`
}

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1 })

const usd0 = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

// verifying：规则详情里写明「仍在验证」（前推 / 影子运行未到判定期）。行动入口照常给出读数，但要标出来，避免当成已验证的规则。
// observing：模拟组合还没按这条建仓，只看信号。
const RULES = {
  posture: { id: 'rule-posture', rule: '① 美股股票比例' },
  cbond: { id: 'rule-cbond', rule: '② 可转债双低', observing: true },
  refill: { id: 'rule-refill', rule: '③ 管理期货 / 谷底回补', verifying: true, observing: true },
  broad: { id: 'rule-broad', rule: '④ A 股 ETF 择时', verifying: true, observing: true },
} as const

const OBSERVING = '仅观察 · 未建仓'

type Rule = { id: typeof RULES[keyof typeof RULES]['id']; rule: string; verifying?: boolean; observing?: boolean }
export type TodoRow = Rule & { reading: string; mine: string; todo: string }

/** 这个月要做什么：每条规则一张卡片（读数没到时写「读取中」） */
export function monthTodo(input: {
  suggested: number | null; tierLabel: string | null; stocks: number
  refill: RefillReading | null; broad?: BroadFile | null; capital?: number; cashUsd?: number
}): TodoRow[] {
  const { suggested, tierLabel, stocks, refill, broad = null, capital = OWNER_CAPITAL_USD, cashUsd = Number(OWNER_CASH_USD) } = input
  const cashPct = Math.round((cashUsd / capital) * 100)
  const rows: TodoRow[] = []
  rows.push(suggested === null
    ? { ...RULES.posture, reading: '读取中', mine: `股票约 ${stocks}%`, todo: '等档位读出来再看' }
    : {
      ...RULES.posture, reading: `${tierLabel ?? ''}：股票 ${suggested}%`, mine: `股票约 ${stocks}%`,
      todo: Math.abs(stocks - suggested) <= 5 ? '不用动' : stocks > suggested ? `股票减到约 ${suggested}%（约卖 ${usd0(((stocks - suggested) / 100) * capital)}）` : `股票加到约 ${suggested}%`,
    })
  rows.push({ ...RULES.cbond, reading: '每月最便宜的 20 只', mine: '还没建仓', todo: '想开始就占策略资金的 10%；月末次日开始换仓，最多 3 天换完' })
  const mf = refill?.next?.R2.mf ?? null
  rows.push(mf === null
    ? { ...RULES.refill, reading: '读取中', mine: '管理期货 0%', todo: '等本月配置读出来再看' }
    : {
      ...RULES.refill, reading: refill?.next?.refill ? '谷底回补生效：股票补满 100%' : `管理期货 ${pct0(mf)}，回补没触发`,
      mine: `管理期货 0%，现金约 ${cashPct}%`,
      todo: refill?.next?.refill ? '股票补到 100%（不借钱）' : mf > 0 ? `买管理期货约 ${usd0(mf * capital)}：DBMF、KMLM 各一半（现金不够，钱从哪来要你定）` : '不用动',
    })
  if (!broad) rows.push({ ...RULES.broad, reading: '读取中', mine: '还没建仓', todo: '等信号读出来再看' })
  else if (typeof broad.hs300Bull !== 'boolean') {
    rows.push({ ...RULES.broad, reading: '市场状态待核实', mine: '还没建仓', todo: '等待市场状态更新' })
  } else {
    const held = broad.items.filter(i => (i.holding && i.pending !== 'sell') || i.pending === 'buy')
    const buys = broad.items.filter(i => i.pending === 'buy')
    const sells = broad.items.filter(i => i.pending === 'sell')
    const action = [buys.length ? `下一个交易日开盘买 ${buys.map(i => i.index).join('、')}` : '', sells.length ? `下一个交易日开盘卖出 ${sells.map(i => i.index).join('、')}` : ''].filter(Boolean).join('；')
    rows.push({
      ...RULES.broad,
      reading: `${broad.hs300Bull === false ? '熊市（不开新仓）' : '牛市'}；${broad.items.length} 只里该持有 ${held.length} 只${held.length ? `（${held.map(i => i.index).join('、')}）` : ''}`,
      mine: '还没建仓',
      todo: action || (broad.hs300Bull === false
        ? `现在是熊市，规则不开新仓：想开始就等牛市里的下一个金叉再买；已经在持有的 ${held.length} 只拿到死叉再卖`
        : `想开始：规则④的钱分 4 份，照规则现在的持仓买这 ${held.length} 只，其余放货币基金；之后金叉买、死叉卖`),
    })
  }
  return rows
}

/** 四条规则这个月的事（首页「这个月，规则这样说」与我的策略页共用） */
export function useMonthTodo(fetcher?: typeof fetch): TodoRow[] {
  const posture = useCompositePosture(fetcher)
  const refill = lastReading(useRuleFile<RefillFile>('refill-shadow/l086.json', fetcher))
  const broad = broadReading(useRuleFile<BroadFile>('etf-timing-broad.json', fetcher))
  const ready = posture.status === 'ready' ? posture.data : null
  const tier = ready ? tierDef(ready, ready.current.final.tier) : undefined
  const share = ready?.current.final.equityShare
  const rows = monthTodo({ suggested: share == null ? null : Math.round(share * 100), tierLabel: tier?.label ?? null, stocks: ownerTargetShares().stocks, refill, broad })
  // 策略信号和模拟持仓采用不同的配置方法，不据此推算实际交易金额。
  rows[0].todo = '对照宏观档位与模拟股票比例，白银单列'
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
  const tier = ready ? tierDef(ready, ready.current.final?.tier) : undefined
  const share = ready?.current.final?.equityShare
  const suggested = share != null && Number.isFinite(share) ? Math.round(share * 100) : null
  const premium = market?.latest
  const refill = lastReading(record)
  const broad = broadReading(file)
  const { stocks, crypto } = ownerTargetShares()
  const confidence = ready?.current.confidence?.level
  const confidenceText = confidence ? '置信度' + ({ high:'高', medium:'中', low:'低' })[confidence] : ''
  const missing = ready?.failedSources?.join('、')
  const signals: Signal[] = []
  signals.push(ready && tier && suggested !== null && isCalendarDate(ready.current.asOf) ? withQuality({
    ...RULES.posture, date:ready.current.asOf, value:suggested + '%', label:'占自设股票上限',
    state:tier.label, tone:tier.id === 'defense' ? 'risk' :
      tier.id === 'lean-defense' ? 'watch' : tier.id === 'neutral' ? 'info' : tier.id === 'lean-offense' ? 'mild' : 'support',
    warning:[outlook?.status === 'change' && (outlook.direction === 'down' ? '月底可能降档' : '月底可能升档'), confidence === 'low' && confidenceText].filter(Boolean).join(' · ') || undefined,
    note:[monthEnd, missing && missing + '缺失', '核对模拟股票目标 ' + stocks + '%，白银单列'].filter(Boolean).join(' · '),
  }, quality(ready)) : unavailable(RULES.posture, posture.status === 'loading'))
  if (premium && isCalendarDate(premium.date) && premium.medPremium != null && Number.isFinite(premium.medPremium)
    && premium.pctPremium != null && Number.isFinite(premium.pctPremium)) {
    const high = premium.pctPremium >= 90
    signals.push(withQuality({
      ...RULES.cbond, date:premium.date, value:fmt1(premium.medPremium) + '%', label:'转股溢价率中位数',
      state:high ? '溢价偏高' : '观察中', tone:high ? 'watch' : 'info',
      note:'历史分位 ' + fmt1(premium.pctPremium) + '% · 尚未建仓，按月核对双低名单',
    }, quality(market)))
  } else signals.push(unavailable(RULES.cbond, market === undefined))
  signals.push(refill?.next ? withQuality({
    ...RULES.refill, date:refill.next.t + ' 配置', value:(refill.P + refill.D + refill.F + refill.T) + ' / 4', label:'满足回补条件',
    state:refill.next.refill ? '回补生效' : '未回补', tone:refill.next.refill ? 'support' : 'info',
    note:'规则配置管理期货 ' + pct0(refill.next.R2.mf) + ' · 模拟组合保留现金，未配置管理期货',
  }, quality(record)) : unavailable(RULES.refill, record === undefined))
  if (broad) {
    const pending = broad.items.filter(i => i.date === broad.asOf && i.pending)
    const count = broad.items.filter(i => i.holding).length
    const known = typeof broad.hs300Bull === 'boolean'
    const mixedDates = broad.items.some(item => item.date !== broad.asOf)
    const selling = pending.some(i => i.pending === 'sell')
    signals.push(withQuality({
      ...RULES.broad, date:broad.asOf, value:count + ' / ' + broad.items.length, label:'规则持有 ETF',
      state:!known || mixedDates ? '状态待核实' : selling ? '有卖出信号' : !broad.hs300Bull ? '不开新仓' : pending.length ? '有买入信号' : '等待信号',
      tone:!known || mixedDates ? 'muted' : selling ? 'risk' : !broad.hs300Bull ? 'risk' : pending.length ? 'support' : 'info',
      note:mixedDates ? 'ETF 快照日期不一致，核对各项日期后再判断' : !known ? '牛熊状态缺失，等待更新' : (broad.hs300Bull ? '牛市' : '熊市') +
        (pending.length ? ' · ' + pending.length + ' 只待执行，查看明细' : ' · 无待执行信号') + ' · 模拟组合未建仓',
    }, quality(file) || (mixedDates ? '部分缺失' : '')))
  } else signals.push(unavailable(RULES.broad, file === undefined))
  return { signals, ready, tier, suggested, stocks, crypto, premium, refill, broad, outlook, retry: () => { invalidateCompositeCache(); setAttempt(n => n + 1) } }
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
    <p className="ip-muted">模拟本金 {usd0(OWNER_CAPITAL_USD)}。模拟目标按建仓时的总本金计算，与规则采用的股票上限口径不同。</p>
  </section>
}

function BroadTable({ file, stale }: { file: BroadFile; stale: boolean }) {
  const [pendingOnly, setPendingOnly] = useState(false)
  const pending = file.items.filter(i => i.pending && i.date === file.asOf && !stale && typeof file.hs300Bull === 'boolean')
  const known = typeof file.hs300Bull === 'boolean'
  return <div data-testid="ip-rule-broad">
    <div className="rules-head">
      <b>{file.asOf} 收盘 · {!known ? '牛熊状态待核实' : file.hs300Bull ? '牛市' : '熊市，规则不开新仓'}</b>
      <button type="button" className="rules-pending" aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
        {pendingOnly ? '显示全部' : '只看待执行（' + pending.length + '）'}
      </button>
    </div>
    <ul className="rules-etfs">{(pendingOnly ? pending : file.items).map(item => {
      const unknown = !known || stale || item.date !== file.asOf
      const tone = unknown ? 'muted' : item.pending === 'sell' ? 'risk' : item.pending === 'buy' ? 'support' : item.holding ? 'info' : 'muted'
      const status = unknown ? '待核实' : item.pending === 'sell' ? '待卖出' : item.pending === 'buy' ? '待买入' : item.holding ? '持有' : '空仓'
      const detail = unknown ? '快照 ' + item.date + '，需核实后再看信号。' : broadLine(item, file.asOf).split('：').slice(1).join('：')
      return <li key={item.code} data-signal={tone}>
        <span>{item.index} <small>{item.code}</small></span>
        <b className="rules-tag">{status}</b><span>{detail}</span>
      </li>
    })}</ul>
    {pendingOnly && !pending.length && <p role="status">暂无可确认的待执行信号。</p>}
  </div>
}

export function OwnerRulesCard({ fetcher, title = '我的策略' }: { fetcher?: typeof fetch; title?: string }) {
  const readings = useRuleReadings(fetcher)
  return <RuleDetails title={title} readings={readings} />
}

export function RuleDetails({ title, readings }: { title: string; readings: Readings }) {
  const { hash } = useLocation()
  const { signals, ready, tier, suggested, stocks, crypto, premium, refill, broad, outlook } = readings
  const conditions = refill && [
    ['恐慌', refill.P], ['深跌 ≥ 15%', refill.D], ['波动回落四成', refill.F], ['站回十个月均线', refill.T],
  ] as const
  const freePct = (Number(OWNER_CASH_USD) - CHINA_RESERVE.budgetUsd) / OWNER_CAPITAL_USD * 100
  const body = {
    'rule-posture': <>
      {outlook && <p className={outlook.status === 'change' ? 'rules-caution' : undefined} data-testid="ip-rule-month-end">
        {outlook.status === 'change' && <strong>{monthEndHeadline(outlook)}。</strong>}{monthEndText(outlook)}{MID_MONTH_NOTE}
      </p>}
      {tier && suggested !== null && <p data-testid="ip-rule-posture">
        {ready?.current.asOf} 规则中的股票比例为 <strong>{suggested}%</strong>（占自设股票上限）。模拟股票目标为 {stocks}%（占建仓本金），白银单列。两者的差额不能直接换算成交易金额。
      </p>}
      {ready?.current.confidence?.level === 'low' && <p className="rules-caution">宏观信号置信度低，需核对预警与数据来源。</p>}
      {ready?.failedSources?.length ? <p className="rules-caution">缺失来源：{ready.failedSources.join('、')}</p> : null}
      {ready?.current.confidence?.notes?.map(note => <p key={note} className="rules-caution">{note}</p>)}
      <p>用<Link to="/invest/macro-posture">宏观攻守 v2.2</Link>核对美股仓位，选股单独判断。{crypto > 0 && '比特币另计。'}</p>
      <details><summary>回测与局限</summary><p>1973 年以来按日净值，规则年化 10.1%、最大回撤 −33%（2020 年），一直满仓 11.0%、−55%（2008 年）。2008 年那次规则约跌 21%。每年少赚约 0.9 个百分点，刚好压在「最多少 1 个百分点」的线上，所以新分法里不单独用它，只用来定③的股票比例。</p></details>
    </>,
    'rule-cbond': <>
      {premium?.medPremium != null && premium.pctPremium != null && Number.isFinite(premium.medPremium) && Number.isFinite(premium.pctPremium) &&
        <p data-testid="ip-rule-cbond">{premium.date} 转股溢价率中位数 <strong>{fmt1(premium.medPremium)}%</strong>，高于 2018 年以来 {fmt1(premium.pctPremium)}% 的交易日。</p>}
      <p>模拟组合尚未建仓。新分法里它占策略资金的 10%，用人民币闲钱。</p>
      <p>每月按<Link to="/invest/cbond-double-low-guide">可转债双低</Link>名单核对排名靠前的 20 只，月末次日开始换，最多 3 天换完，拖久了超额会明显变少。遇到强赎公告及时处理。</p>
      <details><summary>回测与局限</summary><p>2018 年以来年化 12.2%、最大回撤 −22.6%，中证转债 4.8%、−21.9%。分几天成交后，实际预期约 10.8%–11.2%。2022 年以来每年只有约 3%，前推 2029 年 12 月第一次判。</p></details>
    </>,
    'rule-refill': <>
      {refill && <>
        <p data-testid="ip-rule-refill">{refillSentence(refill)}</p>
        <div className="rules-conditions">{conditions?.map(([label, met]) =>
          <span key={label} data-met={met === 1}>{label} <b>{met ? '满足' : '未满足'}</b></span>)}</div>
      </>}
      <p>模拟组合未配置管理期货，中概股预留 {CHINA_RESERVE.target}%，可用现金占建仓本金 {freePct.toFixed(2)}%。</p>
      <p><Link to="/invest/strategy-lab?tab=forward">谷底回补 + 管理期货补位</Link>仍在验证。按上月末档位配置股票后，管理期货最多占 15%，其余留现金。谷底信号出现后的六个月内，还需核对上月末是否站在十个月均线上。新分法里只用在一半美股上，另一半一直持有标普。</p>
      <details><summary>回测与局限</summary><p>1987 年以来按日净值，组合年化 12.3%、最大回撤 −32.8%（2020 年），持有标普 11.4%、−55.3%，单用规则①年化 10.2%。以前写的 −20.6% 只看月末，写浅了。2010 年以后每年比持有标普少约 2.2 个百分点。均线续持条件在看到 2002 年假底后补入，去掉后年化 11.7%，只比标普多 0.3。管理期货部分计划 2029 年 11 月评估，谷底回补要等三次大跌。</p></details>
    </>,
    'rule-broad': <>
      {broad && <BroadTable file={broad} stale={quality(broad) === '待更新'} />}
      <p>模拟组合尚未建仓。<Link to="/lab/etf-timing">宽基 ETF「择时 + 只认金叉」</Link>按四只等额分配，空仓资金放货币基金。新分法里它占策略资金的 5%，另有 5% 一直持有红利低波 ETF（512890）。</p>
      <details><summary>买卖条件与历史局限</summary>
        <p>沪深 300 ETF 与红利 ETF 的比值高于 20 日均线时判为牛市。牛市出现 MACD 金叉，规则在下一交易日开盘买入。熊市不开新仓。确认死叉后，规则在下一交易日开盘卖出。</p>
        <p>2015 年以来，15 个指数的回撤中位数为 −30.9%，一直持有为 −60.0%，年化分别为 4.7% 和 3.5%；但逐个指数比，年化差的中位数是 −0.15 个百分点，好处是少跌，不是多赚。四只 ETF 合用的成绩随牛熊比值的分母变化很大，2018 年以来年化 4.8% 或 7.9%。同等平均仓位下波动没有降低。510300 自 2012 年起年化 3.0%，一直持有为 5.4%。只选中证 500 和 1000 是事后筛选，影子运行仍在验证，资金规模也会影响表现。</p>
      </details>
    </>,
  }
  return <section className="ip-owner-rules" aria-labelledby="ip-owner-rules-title" data-testid="ip-owner-rules">
    <div className="rules-head">
      <h2 id="ip-owner-rules-title" className="ip-h2">{title}</h2>
      <Link to="#ip-rules-todo-title">回到本月概览 <ArrowUp size={14} aria-hidden="true" /></Link>
    </div>
    <ol className="ip-rules">
      {signals.map(s => <li key={s.id} id={s.id} data-signal={s.tone} aria-current={hash === '#' + s.id ? 'location' : undefined}>
        <div className="rules-head"><h3 className="ip-h3">{s.rule}</h3><span className="rules-tags">
          {s.observing && <b className="rules-tag" data-signal="muted">{OBSERVING}</b>}<b className="rules-tag">{s.state}</b></span></div>
        {(s.value === '—' || s.state === '待更新') && <p className="rules-caution">{s.note}</p>}
        {s.warning === '部分缺失' && <p className="rules-caution">部分数据缺失，需核对来源。</p>}
        {body[s.id]}
      </li>)}
    </ol>
    <p className="rules-limit" data-testid="ip-rule-bottom">
      <strong>底部加仓只用③的谷底回补</strong>，股票最多补至 100%，不借钱。三种加到 1.3 倍的信号都没通过检验，2002 年和 2008 年 10 月假底时回撤更深。
    </p>
  </section>
}
