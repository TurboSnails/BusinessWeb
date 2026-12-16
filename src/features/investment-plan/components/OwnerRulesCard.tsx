// 作者「我的策略」（2026-12-07 作者改定）：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、谷底回补 + 管理期货补位（L-078 R2）、
// A 股宽基 ETF「择时 + 只认金叉」（L-003 / L-004 / L-056，信号读 etf-timing-broad.json）。
// 底部加仓只用③里不借钱的谷底回补（补满到 100%）；借钱加到 1.3 倍的三次检验（L-049 K2、L-060 C1、L-074）都没通过。
// v2.2 档位读 macro-posture.json，转债位置读 cbond-guide/market.json，③读 L-086 前推记录 refill-shadow/l086.json；股票占比按 ownerPortfolio.ts 的建仓目标算。
import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { tierDef, useCompositePosture } from '../../macro-posture/composite/load'
import { loadDataJson } from '../../../utils/dataJson'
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

function useCbondPremium(fetcher?: typeof fetch): CbondMarket['latest'] | null {
  const [latest, setLatest] = useState<CbondMarket['latest'] | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson<CbondMarket>('cbond-guide/market.json', { fetcher, timeoutMs: 15_000 })
      .then(body => { if (alive && body?.latest) setLatest(body.latest) })
      .catch(() => { /* 读不到就不显示这一句 */ })
    return () => { alive = false }
  }, [fetcher])
  return latest
}

type RefillWeights = { eq: number; mf: number; cash: number }
type RefillReading = { m: string; P: 0 | 1; D: 0 | 1; F: 0 | 1; T: 0 | 1; S: 0 | 1; next?: { t: string; refill: 0 | 1; windowOpen?: 0 | 1; R2: RefillWeights } }
type RefillFile = { readings?: RefillReading[] }

function useRefillReading(fetcher?: typeof fetch): RefillReading | null {
  const [reading, setReading] = useState<RefillReading | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson<RefillFile>('refill-shadow/l086.json', { fetcher, timeoutMs: 15_000 })
      .then(body => { const last = body?.readings?.at(-1); if (alive && last?.next) setReading(last) })
      .catch(() => { /* 读不到就不显示本月配置 */ })
    return () => { alive = false }
  }, [fetcher])
  return reading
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

function useBroadTiming(fetcher?: typeof fetch): BroadFile | null {
  const [file, setFile] = useState<BroadFile | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson<BroadFile>('etf-timing-broad.json', { fetcher, timeoutMs: 15_000 })
      .then(body => { if (alive && Array.isArray(body?.items) && body.items.length) setFile(body) })
      .catch(() => { /* 读不到就不显示信号 */ })
    return () => { alive = false }
  }, [fetcher])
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

const RULES = {
  posture: { id: 'rule-posture', rule: '① 美股股票比例' },
  cbond: { id: 'rule-cbond', rule: '② 可转债双低' },
  refill: { id: 'rule-refill', rule: '③ 管理期货 / 谷底回补' },
  broad: { id: 'rule-broad', rule: '④ A 股 ETF 择时' },
} as const

type Rule = typeof RULES[keyof typeof RULES]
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
  rows.push({ ...RULES.cbond, reading: '每月最便宜的 20 只', mine: '还没建仓', todo: '想开始就分两三个月买进，总额不超过总资金 5%–10%；每月按操作指南换仓' })
  const mf = refill?.next?.R2.mf ?? null
  rows.push(mf === null
    ? { ...RULES.refill, reading: '读取中', mine: '管理期货 0%', todo: '等本月配置读出来再看' }
    : {
      ...RULES.refill, reading: refill?.next?.refill ? '谷底回补生效：股票补满 100%' : `管理期货 ${pct0(mf)}，回补没触发`,
      mine: `管理期货 0%，现金约 ${cashPct}%`,
      todo: refill?.next?.refill ? '股票补到 100%（不借钱）' : mf > 0 ? `买管理期货约 ${usd0(mf * capital)}：DBMF、KMLM 各一半（现金不够，钱从哪来要你定）` : '不用动',
    })
  if (!broad) rows.push({ ...RULES.broad, reading: '读取中', mine: '还没建仓', todo: '等信号读出来再看' })
  else {
    const held = broad.items.filter(i => (i.holding && i.pending !== 'sell') || i.pending === 'buy')
    const buys = broad.items.filter(i => i.pending === 'buy')
    const sells = broad.items.filter(i => i.pending === 'sell' || (!i.holding && i.lastSignal?.side === 'sell' && i.lastSignal.date === broad.asOf))
    const action = [buys.length ? `下一个交易日开盘买 ${buys.map(i => i.index).join('、')}` : '', sells.length ? `下一个交易日开盘卖出 ${sells.map(i => i.index).join('、')}` : ''].filter(Boolean).join('；')
    rows.push({
      ...RULES.broad,
      reading: `${broad.hs300Bull === false ? '熊市（不开新仓）' : '牛市'}；4 只里该持有 ${held.length} 只${held.length ? `（${held.map(i => i.index).join('、')}）` : ''}`,
      mine: '还没建仓',
      todo: action || (broad.hs300Bull === false
        ? `现在是熊市，规则不开新仓：想开始就等牛市里的下一个金叉再买；已经在持有的 ${held.length} 只拿到死叉再卖`
        : `想开始：A 股这块的钱分 4 份，照规则现在的持仓买这 ${held.length} 只，其余放货币基金；之后金叉买、死叉卖`),
    })
  }
  return rows
}

/** 四条规则这个月的事（首页「这个月，规则这样说」与我的策略页共用） */
export function useMonthTodo(fetcher?: typeof fetch): TodoRow[] {
  const posture = useCompositePosture(fetcher)
  const refill = useRefillReading(fetcher)
  const broad = useBroadTiming(fetcher)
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

export function OwnerRulesTodo({ fetcher }: { fetcher?: typeof fetch }): JSX.Element {
  const rows = useMonthTodo(fetcher)
  return (
    <section className="ip-rules-todo" aria-labelledby="ip-rules-todo-title" data-testid="ip-rules-todo">
      <h2 id="ip-rules-todo-title" className="ip-h2">这个月要做什么</h2>
      <p className="ip-muted">按四条规则的最新读数，对照模拟组合（本金约 {usd0(OWNER_CAPITAL_USD)}，股票占比按建仓目标算，SLV 单列）。</p>
      <ol className="ip-todo-list" aria-label="四条规则这个月的事">
        {rows.map(row => (
          <li key={row.rule} className="ip-todo">
            <h3 className="ip-todo-rule"><Link to={`#${row.id}`}>{row.rule}</Link></h3>
            <p className="ip-todo-do"><strong>{row.todo}</strong></p>
            <p className="ip-muted">规则现在：{row.reading} · 你现在：{row.mine}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function OwnerRulesCard({ fetcher, title = '我的策略' }: { fetcher?: typeof fetch; title?: string }): JSX.Element {
  const posture = useCompositePosture(fetcher)
  const { hash } = useLocation()
  const ruleProps = ({ id }: Rule) => ({ id, 'aria-current': hash === `#${id}` ? 'location' as const : undefined })
  const premium = useCbondPremium(fetcher)
  const refill = useRefillReading(fetcher)
  const broad = useBroadTiming(fetcher)
  const { stocks, crypto } = ownerTargetShares()
  const ready = posture.status === 'ready' ? posture.data : null
  const tier = ready ? tierDef(ready, ready.current.final.tier) : undefined
  const share = ready?.current.final.equityShare
  const suggested = share == null ? null : Math.round(share * 100)

  return (
    <section className="ip-owner-rules" aria-labelledby="ip-owner-rules-title" data-testid="ip-owner-rules">
      <h2 id="ip-owner-rules-title" className="ip-h2">{title}</h2>
      <p className="ip-muted">从「研究中」里挑出的四条（2026-12-07 定）。①和③是一套：①定美股股票放多少，③管不放股票的那部分和大跌后的谷底；②和④用人民币，放 A 股这块。</p>
      <ol className="ip-rules">
        <li {...ruleProps(RULES.posture)}>
          <h3 className="ip-h3">① 美股：用<Link to="/invest/macro-posture">宏观攻守 v2.2</Link>定股票放多少</h3>
          <p data-testid="ip-rule-posture">
            {posture.status === 'loading' && '正在读现在的档位…'}
            {posture.status === 'error' && '现在的档位暂时读不到，去宏观攻守页看。'}
            {tier && suggested !== null && <>
              现在是 <strong>{tier.label}</strong>（{ready?.current.asOf}），规则中的股票比例为 <strong>{suggested}%</strong>。模拟股票目标为 {stocks}%，单列白银，差额不代表实际调仓金额。
            </>}
          </p>
          <p className="ip-muted">只管股票放多少，不管选哪只。{crypto > 0 ? `比特币（${crypto}%）不在这条规则里，算额外的风险。` : ''}这条规则的好处在大熊市：2008 那种跌法里最深 −33%，一直满仓 −55%；代价是每年少赚约 0.8 个百分点。</p>
        </li>
        <li {...ruleProps(RULES.cbond)}>
          <h3 className="ip-h3">② 卫星：<Link to="/invest/cbond-double-low-guide">可转债双低</Link>，每月最便宜的 20 只</h3>
          <p>还没建仓。计划用人民币闲钱，占总资金 5%–10% 以内，分两三个月买进，之后每月按名单换仓、强赎公告出来及时卖。按年化比转债指数多 4–7 个百分点来预期，前几年那种 20% 不要指望。</p>
          {premium?.medPremium != null && premium.pctPremium != null && (
            <p className="ip-muted" data-testid="ip-rule-cbond">
              现在转股溢价率中位数 {fmt1(premium.medPremium)}%，比 2018 年以来 {fmt1(premium.pctPremium)}% 的交易日都高{premium.pctPremium >= 90 ? '：市场偏贵，更要慢慢买' : ''}。
            </p>
          )}
        </li>
        <li {...ruleProps(RULES.refill)}>
          <h3 className="ip-h3">③ 美股：<Link to="/invest/strategy-lab?tab=forward">谷底回补 + 管理期货补位</Link></h3>
          <p>①定下股票比例后，不放股票的部分最多拿 15% 买管理期货（趋势跟踪基金，危机里常常赚钱），其余放现金；大跌后出现谷底信号的 6 个月内，股票补满到 100%（不借钱）。</p>
          <p data-testid="ip-rule-refill">{refill ? refillSentence(refill) : '本月配置暂时读不到，去研究中的前推日历看。'}</p>
          <p className="ip-muted">要知道的代价：这条还在验证。1987 年以来年化 12.4%、回撤 −20.6%，比①单独用（10.3%）多赚、回撤差不多；但 2010 年以后跑输一直持有标普（12.8% 对 14.4%），「站在均线上才续持」这个条件是看过 2002 年假底后加的，去掉它回撤会到 −33%。管理期货那一半 2029 年 11 月判，谷底回补要等攒够三次大跌。</p>
        </li>
        <li {...ruleProps(RULES.broad)}>
          <h3 className="ip-h3">④ A 股：<Link to="/lab/etf-timing">宽基 ETF「择时 + 只认金叉」</Link></h3>
          <p>沪深 300ETF 和红利 ETF 的比值站在 20 日均线上算牛市：牛市里 MACD 金叉，下一个交易日开盘买；熊市不开新仓；死叉确认后下一个交易日开盘卖。用在 4 只宽基 ETF 上，每只等额，空仓的钱放货币基金。还没建仓。</p>
          <div data-testid="ip-rule-broad">
            {broad ? <>
              <p>{broad.asOf} 收盘：{broad.hs300Bull === false ? '熊市：不开新仓，已持有的拿到死叉再卖' : '牛市：金叉就买'}。</p>
              <ul className="ip-broad-list">{broad.items.map(item => <li key={item.code}>{broadLine(item, broad.asOf)}</li>)}</ul>
            </> : <p>信号暂时读不到，去择时实验页看。</p>}
          </div>
          <p className="ip-muted">要知道的代价：好处是回撤约减半（15 个指数 2015 年起中位 −30.9%，一直持有 −60.0%），年化大致打平（4.7% 对 3.5%）；同样的平均仓位下波动没有更低。用在沪深 300 上明显吃亏（510300 实盘 2012 年起 3.0% 对一直持有 5.4%），「只用在中证 500 / 1000」是看过结果后挑的，所以这里 4 只都放。影子运行还没判；资金大了效果会变差。</p>
        </li>
      </ol>
      <p className="ip-stress-line" data-testid="ip-rule-bottom">
        <strong>底部加仓只用③的谷底回补：</strong>补满到 100% 为止，不借钱。借钱加到 1.3 倍站里测过三种信号都没通过，假底时（2002 年、2008 年 10 月）回撤反而更深，不做。
      </p>
    </section>
  )
}
