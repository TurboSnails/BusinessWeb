import React, { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { Callout, Card, EmptyState, Page, PageToolbar, Stat, StatGrid, TableWrap } from '../components/ui'
import { loadPlanBundle } from '../features/etf-signal-plans/load-plans'
import { PlanPriceChart } from '../features/etf-signal-plans/PlanPriceChart'
import {
  backtestPlan, backtestPlanYearly, yearlySummary,
  type PlanBacktest, type PlanBar, type PlanKey, type PlanResult, type PlanYearly,
} from '../features/etf-signal-plans/plan-trades'
import { errorText } from '../utils/errorText'
import '../features/etf-flow/etf-flow.css'

/** 页面默认打开的那只，网址里不带名字 */
const KNOWN_NAMES: Record<string, string> = { '512480': '半导体ETF国联安' }
const pct = (v?: number, signed = false) => {
  if (v == null || !Number.isFinite(v)) return '—'
  const body = `${(v * 100).toFixed(1)}%`
  return signed && v > 0 ? `+${body}` : body
}
const num = (v?: number) => v == null || !Number.isFinite(v) ? '—' : v.toFixed(2)
const tone = (v?: number) => (v == null || !Number.isFinite(v) || v === 0 ? undefined : v > 0 ? 'etf-kpi--up' : 'etf-kpi--down')

/** 和一直拿着比：只换说法，数字来自回测结果 */
function versus(full?: PlanBacktest): string {
  if (!full || full.hold == null || !Number.isFinite(full.total) || !Number.isFinite(full.hold)) return '行情太短，算不出来'
  const earned = (v: number) => v === 0 ? '不赚不亏' : `累计${v > 0 ? '赚' : '亏'} ${pct(Math.abs(v))}`
  return `按规则${earned(full.total)}。一直拿着${earned(full.hold)}。按规则最多跌过 ${pct(Math.abs(full.mdd))}`
}

type Bundle = {
  source: string
  bars: PlanBar[]
  plans: PlanResult[]
  full: Record<PlanKey, PlanBacktest | undefined>
  yearlyRows: Record<PlanKey, PlanYearly>
  yearly: Record<PlanKey, ReturnType<typeof yearlySummary>>
  best: PlanKey | null
}

export default function EtfSignalPlansLab(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const initialCode = params.get('code') ?? '512480'
  const [code, setCode] = useState(initialCode)
  const [name, setName] = useState(params.get('name') ?? KNOWN_NAMES[initialCode] ?? '')
  const [input, setInput] = useState(initialCode)
  const [load, setLoad] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')
  const [error, setError] = useState('')
  const [bundle, setBundle] = useState<Bundle | null>(null)
  const [openYears, setOpenYears] = useState<Partial<Record<PlanKey, boolean>>>({})

  useEffect(() => {
    if (!/^\d{6}$/.test(code)) return
    let live = true
    setLoad('loading'); setError('')
    ;(async () => {
      try {
        const base = await loadPlanBundle(code)
        if (!live) return
        const { bars, plans, bullR2, bullH1 } = base
        const yearlyRows = {
          cyb: backtestPlanYearly('cyb', bars, bullR2),
          hs: backtestPlanYearly('hs', bars, bullH1),
          macd: backtestPlanYearly('macd', bars, () => true),
        }
        const full = {
          cyb: backtestPlan('cyb', bars, bullR2),
          hs: backtestPlan('hs', bars, bullH1),
          macd: backtestPlan('macd', bars, () => true),
        }
        const yearly = {
          cyb: yearlySummary(yearlyRows.cyb),
          hs: yearlySummary(yearlyRows.hs),
          macd: yearlySummary(yearlyRows.macd),
        }
        const cals = (Object.entries(full) as [PlanKey, PlanBacktest | undefined][])
          .map(([k, v]) => [k, v?.calmar ?? -Infinity] as const)
          .sort((a, b) => b[1] - a[1])
        setBundle({
          source: base.source,
          bars,
          plans,
          full,
          yearlyRows,
          yearly,
          best: cals[0] && Number.isFinite(cals[0][1]) ? cals[0][0] : null,
        })
        setLoad('ok')
      } catch (e) {
        if (!live) return
        setLoad('error')
        setError(`${errorText(e, '没有读到行情')}。过一会儿再点「回测」试试。`)
        setBundle(null)
      }
    })()
    return () => { live = false }
  }, [code])

  const recent = useMemo(() => {
    if (!bundle) return []
    return bundle.plans.map(p => ({
      key: p.key, name: p.name, holding: p.holding,
      last: [...p.signals].reverse().find(s => !s.forced),
      pending: p.pendingSell ? `待卖 ${p.pendingSell.signalDate}` : p.pendingBuy ? `待买 ${p.pendingBuy.signalDate}` : null,
      n: p.signals.filter(s => !s.forced).length,
    }))
  }, [bundle])

  // 三种规则共用同一段行情与预热期。
  const period = bundle?.full.cyb

  function run() {
    const next = input.trim()
    if (!/^\d{6}$/.test(next)) { setError('请输入六位 ETF 代码'); return }
    const same = next === code
    setCode(next)
    setName(KNOWN_NAMES[next] ?? '') // 手输代码时清掉旧名称，避免串名
    setParams({ code: next }, { replace: true })
    if (same) {
      // 同代码强制重拉：靠改 load 不够，这里直接触发依赖不变时的提示
      setError('')
    }
  }

  return (
    <Page title="三方案回测（实验）">
      <PageToolbar note="输入基金代码，就能比较过去不同买卖规则的结果。" />
      <form className="lab-hub-links lab-hub-links--center etf-lab-form" onSubmit={e => { e.preventDefault(); run() }}>
        <label>代码 <input value={input} onChange={e => setInput(e.target.value)} maxLength={6} inputMode="numeric" /></label>
        <button type="submit" className="btn-ghost">回测</button>
        {name ? <span>{name}（{code}）</span> : <span className="etf-flow__note">{code}</span>}
      </form>
      {bundle && load === 'ok' && <PlainCard testId="etf-plans-card" title={`这里比较${name ? `${name}（${code}）` : `基金 ${code} `}的 ${bundle.plans.length} 种买卖规则。`}
        action={<>{period && <>测试从 <span className="nowrap-unit">{period.first}</span> 到 <span className="nowrap-unit">{period.last}</span>。</>}你现在不用操作。</>}
        rows={bundle.plans.map(p => ({ id: p.key, label: p.name, word: `${versus(bundle.full[p.key])}。规则最后一天${p.holding ? '持有这只基金' : '没有持有'}。`, tone: 'mid' as const }))}
        note="结果已扣掉买卖成本。" />}
      <Callout tone="warn" title="观察中 · 不是买卖指令">
        过去表现好不代表以后也好。
      </Callout>
      <details className="etf-lab-rule"><summary>怎么算的</summary>
        <p>每次全部买入或全部卖出，买卖各扣 0.1% 成本，上市后前 120 个交易日只用来算指标。日线用腾讯行情按分红比例复权（2026-11-30 起；此前为后复权，即加法复权，2026 年有 6 / 8 天择时读数与比例复权相反，见 L-095）。逐年 = 每个自然年单独回测（不足 120 个交易日不计）；年化要满一年才算。</p>
      </details>
      {load === 'loading' && <p role="status">拉取日线并回测中…</p>}
      {load === 'error' && <EmptyState title="这次没算出来">{error}</EmptyState>}
      {bundle && (
        <>
          <p className="etf-flow__foot">行情：{bundle.source}</p>
          <PlainFold id="etf-plans-chart" title="价格与信号" plain="看价格走势图，图上标了规则什么时候买、什么时候卖。">
            <p className="etf-flow__note">粗线段 = 规则认为适合持有的时段；箭头 = 买卖信号</p>
            <PlanPriceChart bars={bundle.bars} plans={bundle.plans} name={name || code} />
          </PlainFold>
          <div className="lab-stack">
            {bundle.plans.map(plan => {
              const full = bundle.full[plan.key]
              const y = bundle.yearly[plan.key]
              const rows = bundle.yearlyRows[plan.key]
              const isBest = bundle.best === plan.key
              const yearsOpen = !!openYears[plan.key]
              const signals = [...plan.signals].filter(s => !s.forced).slice(-8).reverse()
              return (
                <PlainFold key={plan.key} id={`etf-plan-${plan.key}`} title={plan.name} plain={`${versus(full)}。`}>
                <Card as="section" title={`${plan.name}${isBest ? ' · 历史上最划算（年化÷回撤最高）' : ''}`}
                  description={plan.key === 'macd' ? '不看大盘，只看这只 ETF 自己的短线强弱' : plan.key === 'cyb' ? '创业板比红利强时才买；短线转强或站上 10 日线买入' : '沪深300比红利强时才买；短线转强买入'}>
                  {full && (
                    <p className="etf-flow__note">
                      全历史 {full.first} — {full.last} · {full.years.toFixed(1)} 年 · {full.sessions} 根
                    </p>
                  )}
                  <StatGrid>
                    <Stat label="状态" value={plan.holding ? '规则持有中' : '空仓'} sub={plan.pendingSell ? `待卖 ${plan.pendingSell.signalDate}` : plan.pendingBuy ? `待买 ${plan.pendingBuy.signalDate}` : undefined} />
                    <Stat className={tone(full?.total)} label="累计收益" value={pct(full?.total, true)} />
                    <Stat className={tone(full?.cagr)} label="年化" value={pct(full?.cagr, true)} />
                    <Stat className={tone(full?.mdd)} label="最大回撤" value={pct(full?.mdd)} />
                    <Stat label="年化÷回撤" value={num(full?.calmar)} />
                    <Stat className={tone(full?.hold)} label="一直持有" value={pct(full?.hold, true)} />
                    <Stat
                      label="完成交易"
                      value={String(full?.natural ?? '—')}
                      sub={full && full.natural > 0 ? `${full.wins}赚 / ${full.natural - full.wins}亏` : undefined}
                    />
                    <Stat label="胜率" value={full?.winRate == null ? '—' : pct(full.winRate)} />
                    <Stat label="盈亏比" value={num(full?.payoff)} />
                    <Stat className={tone(full?.avgRet)} label="单笔均盈亏" value={pct(full?.avgRet, true)} />
                    <Stat className={tone(full?.best)} label="单笔最好" value={pct(full?.best, true)} />
                    <Stat className={tone(full?.worst)} label="单笔最差" value={pct(full?.worst, true)} />
                  </StatGrid>
                  <p className="etf-flow__note">
                    逐年汇总：{y.years} 年，赚钱 {y.positive} 年，均 {pct(y.avg, true)}，最差 {pct(y.worst, true)}
                    {' · '}
                    <button type="button" className="lab-text-btn" onClick={() => setOpenYears(o => ({ ...o, [plan.key]: !yearsOpen }))}>
                      {yearsOpen ? '收起年度明细' : '展开年度明细'}
                    </button>
                  </p>
                  {yearsOpen && (
                    <TableWrap label={`${plan.name} 年度回测`}>
                      <table className="ui-table">
                        <thead>
                          <tr>
                            <th scope="col">年份</th>
                            <th scope="col">收益</th>
                            <th scope="col">最大回撤</th>
                            <th scope="col">一直持有</th>
                            <th scope="col">完成交易</th>
                            <th scope="col">胜率</th>
                            <th scope="col">盈亏比</th>
                            <th scope="col">单笔均</th>
                            <th scope="col">最好/最差</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.length === 0 ? (
                            <tr><td colSpan={9} className="etf-flow__note">当年可交易日不足，没有逐年样本。</td></tr>
                          ) : rows.map(({ year, result: r }) => (
                            <tr key={year}>
                              <th scope="row">{year}{r.sessions < 200 ? `（${r.sessions}日）` : ''}</th>
                              <td className={`num ${tone(r.total) ?? ''}`}>{pct(r.total, true)}</td>
                              <td className="num">{pct(r.mdd)}</td>
                              <td className={`num ${tone(r.hold) ?? ''}`}>{pct(r.hold, true)}</td>
                              <td className="num">{r.natural ? `${r.natural}（${r.wins}/${r.natural - r.wins}）` : '0'}</td>
                              <td className="num">{r.winRate == null ? '—' : pct(r.winRate)}</td>
                              <td className="num">{num(r.payoff)}</td>
                              <td className={`num ${tone(r.avgRet) ?? ''}`}>{pct(r.avgRet, true)}</td>
                              <td className="num">{pct(r.best, true)} / {pct(r.worst, true)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                  <TableWrap label={`${plan.name} 最近信号`}>
                    <table className="ui-table">
                      <thead><tr><th>日期</th><th>方向</th><th>价格</th><th>原因</th></tr></thead>
                      <tbody>
                        {signals.length === 0 ? (
                          <tr><td colSpan={4} className="etf-flow__note">暂无已完成信号（可能仍在预热或空仓等待）。</td></tr>
                        ) : signals.map(s => (
                          <tr key={`${s.date}-${s.side}-${s.signalDate}`}>
                            <td>{s.date}</td>
                            <td>{s.side === 'buy' ? '买' : '卖'}</td>
                            <td className="num">{s.price.toFixed(3)}</td>
                            <td>{s.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                </Card>
                </PlainFold>
              )
            })}
          </div>
          <PlainFold id="etf-plans-overview" title="三方案快览" plain={`现在 ${recent.filter(r => r.holding).length} 种规则持有中，${recent.filter(r => !r.holding).length} 种空仓。`}>
            <TableWrap label="快览">
              <table className="ui-table">
                <thead><tr><th>方案</th><th>持仓</th><th>信号数</th><th>最近</th></tr></thead>
                <tbody>
                  {recent.map(r => (
                    <tr key={r.key}>
                      <th scope="row">{r.name}</th>
                      <td>{r.holding ? '持有' : '空仓'}</td>
                      <td className="num">{r.n}</td>
                      <td>{r.pending ?? (r.last ? `${r.last.date} ${r.last.side === 'buy' ? '买' : '卖'}` : '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </PlainFold>
        </>
      )}
    </Page>
  )
}
