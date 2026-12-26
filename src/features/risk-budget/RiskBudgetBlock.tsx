import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import type { MacroSnapshot } from '../macro/indicators'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { useCombinedStrategy } from '../combined-strategy/load'
import { formatPct1, formatSharePct, resolveExecutable } from '../combined-strategy/labels'
import { nyClock } from '../combined-strategy/qqqRisk'
import { beijingToday, confirmedOfficialMonth, monthText, officialFreshness } from '../combined-strategy/freshness'
import { localToday } from '../invest-start/checks'
import { usePlan } from '../investment-plan/usePlan'
import type { PlanRepository } from '../investment-plan/repository'
import { crisisDrawdownText, equityShareLine, selectEquityShare, type EquityShareView } from '../investment-plan/equityShare'
import {
  DROP,
  RATIOS,
  cashReading,
  lossReading,
  macroReading,
  ratioReading,
  type CashReading,
  type Freshness,
  type LossReading,
  type MacroReading,
  type RatioReading,
  type SlicesFile,
} from './readings'
import { loadDataJson } from '../../utils/dataJson'
import './risk-budget.css'

const BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? '/'
export const SLICES_URL = `${BASE.endsWith('/') ? BASE : `${BASE}/`}data/cn-market-slices.json`

export type LossMeta = { date: string | null; freshness: Freshness; officialMonth: string | null }

export interface RiskBudgetViewProps {
  loss: LossReading | null
  lossMeta: LossMeta | null
  cash: CashReading
  /** null = 正在读取 */
  ratios: RatioReading[] | null
  macro: MacroReading[]
  /** 三地股票合计占投资资产的比例（我的计划）；不传则不显示 */
  equityShare?: EquityShareView | null
  /** 比值区是否展开；展开才去取日线文件（约 1.2 MB，gzip 约 350 KB） */
  ratiosOpen?: boolean
  onRatiosToggle?: (open: boolean) => void
}

const pct = (x: number): string => `${(x * 100).toFixed(1).replace(/\.0$/, '')}%`
const months = (n: number): string => n.toFixed(1).replace(/\.0$/, '')

function Stale({ f }: { f: Freshness }): JSX.Element | null {
  if (!f.stale || !f.label) return null
  return <span className="rb-stale" data-testid="rb-stale">{f.label}</span>
}

function Meta({ date, f, prefix = '数据' }: { date: string | null; f: Freshness; prefix?: string }): JSX.Element {
  return (
    <p className="rb-meta">
      {date ? <span>{prefix} {date}</span> : null}
      <Stale f={f} />
    </p>
  )
}

function LossCard({ loss, meta }: { loss: LossReading | null; meta: LossMeta | null }): JSX.Element {
  return (
    <div className="rb-card" data-testid="rb-loss">
      <h3>标普再跌 30%，按月调整那份会亏多少</h3>
      {loss == null ? (
        <p className="rb-muted" role="status">正在读取当前档位…</p>
      ) : loss.kind === 'na' ? (
        <p className="rb-muted">{loss.reason}<Link to="/invest/strategy">去综合策略看</Link></p>
      ) : (
        <>
          <p className="rb-big"><span>这一份约亏</span><strong>{pct(loss.loss)}</strong></p>
          <p className="rb-formula" data-testid="rb-loss-formula">
            上限 {loss.cap}% × {loss.shareLabel} {formatSharePct(loss.share)} = 股票约占 {pct(loss.exposure)}；
            {pct(loss.exposure)} × {pct(DROP)} ≈ {pct(loss.loss)}
          </p>
          <p className="rb-note">
            只算按月调整的那一份。一直拿着的那份标普是放满的，会亏满 30%。
            这里假设买的股票和标普一样跌，现金不亏，跌的路上也没有减仓。上限在
            <Link to="/invest/strategy">综合策略</Link>改。
          </p>
        </>
      )}
      {meta ? (
        <Meta
          date={`${meta.date ?? '—'}${meta.officialMonth ? ` · 定档 ${monthText(meta.officialMonth)}底` : ''}`}
          f={meta.freshness}
        />
      ) : null}
    </div>
  )
}

function CashCard({ cash }: { cash: CashReading }): JSX.Element {
  return (
    <div className="rb-card" data-testid="rb-cash">
      <h3>可用现金</h3>
      {cash.kind === 'empty' ? (
        <>
          <p className="rb-muted">{cash.reason}</p>
          <p className="rb-action"><Link to="/invest/my-plan?view=local">去填写「我的计划与持仓」<ArrowRight size={14} aria-hidden="true" /></Link></p>
        </>
      ) : (
        <>
          <p className="rb-big"><span>备用金约可撑</span><strong>{months(cash.months)}</strong><span>个月必要开支</span></p>
          <p className="rb-formula">
            备用金实际余额 ÷ 每月必要开支{cash.targetMonths != null ? `；计划目标 ${cash.targetMonths} 个月` : ''}
          </p>
          <Meta date={cash.asOf} f={cash.freshness} prefix="余额核对于" />
        </>
      )}
      <p className="rb-note">只在本机读取，不上传，也不显示金额。</p>
    </div>
  )
}

function EquityShareCard({ view }: { view: EquityShareView | null }): JSX.Element {
  return (
    <div className="rb-card" data-testid="rb-equity-share">
      <h3>三地股票合计</h3>
      {view == null || view.state === 'unknown' ? (
        <>
          <p className="rb-muted">{view?.state === 'unknown' ? `暂时算不出：${view.reason}。` : '本机还没有计划。'}</p>
          <p className="rb-action"><Link to="/invest/my-plan?view=local">去记录各类持仓金额<ArrowRight size={14} aria-hidden="true" /></Link></p>
        </>
      ) : (
        <>
          <p className="rb-big"><span>约占投资资产</span><strong>{Math.round(view.shareBps / 100)}%</strong><span>2008 级别危机回撤{crisisDrawdownText(view.crisis)}</span></p>
          <p className="rb-formula">{equityShareLine(view)}</p>
        </>
      )}
      <p className="rb-note">只报告，不设红线。综合策略只管按月调整的那份美股；A 股、港股没有仓位规则，合起来会跌多少看这里。跌幅按 2005 年以来的历史估算（股票按美股 43 / A 股 36 / 港股 21，其余放国债）。2008 年那样的事只有一次，不是保证。</p>
    </div>
  )
}

function RatioRow({ r }: { r: RatioReading }): JSX.Element {
  if (r.kind === 'na') {
    return (
      <li className="rb-ratio is-na">
        <span className="rb-ratio__name">{r.def.label}</span>
        <span className="rb-ratio__na">暂无数据：{r.reason}</span>
      </li>
    )
  }
  const vs = (ma: number) => formatPct1(r.value / ma - 1, { signed: true })
  return (
    <li className="rb-ratio">
      <span className="rb-ratio__name">{r.def.label}</span>
      <dl className="rb-ratio__nums">
        <div><dt>最新</dt><dd>{r.value.toFixed(3)}</dd></div>
        <div><dt>较 20 日均值</dt><dd>{vs(r.ma20)}</dd></div>
        <div><dt>较 200 日均值</dt><dd>{vs(r.ma200)}</dd></div>
      </dl>
      <Meta date={r.date} f={r.freshness} prefix="收盘" />
    </li>
  )
}

export function RiskBudgetView({ loss, lossMeta, cash, ratios, macro, equityShare, ratiosOpen = true, onRatiosToggle }: RiskBudgetViewProps): JSX.Element {
  return (
    <section className="watch-block rb" aria-label="风险预算读数">
      <header className="rb-head">
        <div>
          <h2>风险预算读数</h2>
          <p>当前仓位扛多大的跌、现金够几个月、市场风险偏好在哪。</p>
        </div>
        <span className="rb-badge">描述，不是买卖建议</span>
      </header>
      <div className="rb-cards">
        <LossCard loss={loss} meta={lossMeta} />
        <CashCard cash={cash} />
        {equityShare !== undefined && <EquityShareCard view={equityShare} />}
      </div>

      <details
        className="rb-ratios-box"
        open={ratiosOpen}
        onToggle={e => onRatiosToggle?.((e.currentTarget as HTMLDetailsElement).open)}
      >
        <summary className="rb-sub" data-testid="rb-ratios-summary">
          风险偏好比值（只展示）<span className="rb-summary-hint">展开后读取 A 股指数日线</span>
        </summary>
        {!ratiosOpen ? null : ratios == null ? (
          <p className="rb-muted" role="status">正在读取 A 股指数日线…</p>
        ) : (
          <ul className="rb-ratios" aria-label="风险偏好比值">{ratios.map(r => <RatioRow key={r.def.id} r={r} />)}</ul>
        )}
      </details>
      <p className="rb-evidence">
        这三个比值不是交易信号：创业板 ÷ 红利低波作滤网与不加「无实质差别」（L-005），沪深300 ÷ 中证红利的 20 日线滤网自身增量弱（L-056，p≈0.08），美股纳指与半导体的过热读数没有预测力（L-032）。<Link to="/invest/strategy-lab">研究中</Link>
      </p>

      <h3 className="rb-sub">背景：信用与波动</h3>
      <dl className="rb-macro">
        {macro.map(m => (
          <div key={m.key}>
            <dt>{m.label}</dt>
            {m.kind === 'na' ? (
              <dd className="rb-muted">暂无数据：{m.reason}</dd>
            ) : (
              <>
                <dd className="rb-macro__value">
                  {m.value.toLocaleString('zh-CN', { minimumFractionDigits: m.digits, maximumFractionDigits: m.digits })}
                  <small>{m.unit}</small>
                </dd>
                <dd><Meta date={m.date} f={m.freshness} /></dd>
              </>
            )}
          </div>
        ))}
      </dl>
      <p className="rb-foot">以上读数不改变综合策略的仓位，也不改变风险预算阶段的规则。</p>
    </section>
  )
}

/** 只在用户展开比值区后才取指数日线文件（约 1.2 MB）；观察盘首屏不加载 */
function useSlices(fetcher: typeof fetch | undefined, enabled: boolean): SlicesFile | null | 'error' | 'loading' {
  const [state, setState] = useState<SlicesFile | null | 'error' | 'loading'>('loading')
  useEffect(() => {
    if (!enabled || state !== 'loading') return
    let alive = true
    // 与 A 股市场页共享 cn-market-slices.json 的请求与会话缓存（只读）
    loadDataJson<SlicesFile>('cn-market-slices.json', { fetcher })
      .then(body => { if (alive) setState(body && Array.isArray(body.slices) ? body : null) })
      .catch(() => { if (alive) setState('error') })
    return () => { alive = false }
  }, [enabled, fetcher, state])
  return state
}

/**
 * 观察盘「风险预算」读数块。只读：综合策略当前档位、本地上限、本机计划（不触发云同步）、
 * A 股指数日线（cn-market-slices.json，展开比值区才取）与宏观快照。不写任何存储，不影响仓位逻辑。
 */
export default function RiskBudgetBlock({ macro, now, fetcher, planRepo }: {
  macro: MacroSnapshot | null
  /** 测试注入：当前时间 */
  now?: Date
  /** 测试注入 */
  fetcher?: typeof fetch
  /** 测试注入：本机计划仓库 */
  planRepo?: PlanRepository
}): JSX.Element {
  const today = now ?? new Date()
  const strategy = useCombinedStrategy(fetcher)
  const [cap] = useState(readEquityCap)
  const { snapshot } = usePlan(planRepo)
  const [ratiosOpen, setRatiosOpen] = useState(false)
  const slices = useSlices(fetcher, ratiosOpen)

  let loss: LossReading | null = null
  let lossMeta: LossMeta | null = null
  if (strategy.status === 'error') loss = { kind: 'na', reason: '综合策略的当前档位暂时读不到。' }
  if (strategy.status === 'ready') {
    const cur = strategy.data.current
    const pos = resolveExecutable({
      instruction: cur.instruction,
      macroTier: cur.macroTier,
      equityShare: cur.equityShare,
      official: confirmedOfficialMonth(cur.official, nyClock(today).date) ? cur.official : null,
      cap,
    })
    loss = lossReading(cap, pos.holdShare, pos.holdShareLabel)
    const officialMonth = cur.official?.tier ? cur.official.month : null
    const fresh = officialFreshness(officialMonth, beijingToday(today))
    lossMeta = {
      date: beijingToday(new Date(strategy.data.generatedAt)),
      officialMonth,
      freshness: fresh.stale
        ? { stale: true, label: `过期 · ${monthText(fresh.expected)}底定档未生成` }
        : { stale: false, label: null },
    }
  }

  const doc = snapshot.mode === 'ready' ? snapshot.document : null
  const cash = cashReading(doc, localToday(today))
  const equityShare = doc ? selectEquityShare(doc) : null
  const ratios = slices === 'loading' ? null : RATIOS.map(def => ratioReading(def, slices === 'error' ? null : slices, today))
  const macroReadings = (['hy', 'vix'] as const).map(k => macroReading(k, macro, today))

  return (
    <div className="rb-wrap">
      <RiskBudgetView
        loss={loss}
        lossMeta={lossMeta}
        cash={cash}
        ratios={ratios}
        macro={macroReadings}
        equityShare={equityShare}
        ratiosOpen={ratiosOpen}
        onRatiosToggle={setRatiosOpen}
      />
    </div>
  )
}
