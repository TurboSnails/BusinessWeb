import { useEffect, useState, type ReactNode } from 'react'
import { TableWrap } from '../../components/ui/TableWrap'

/**
 * 复刻 Train 网格详情页（train/notes-site/src/pages/lab/grid-trading/detail.astro）的「方案卡片」：
 * 全期四项主指标 + 六项次要指标 + 可展开的年度表现表（收益、最大回撤、一直持有、完成交易、胜率、盈亏比、单笔平均、单笔最好 / 最差）。
 * 数据来自长历史回测的冻结结果：当前窗口的全期统计在 results.json，逐年明细在 yearly.json（按需加载）。
 */

export type PlanKey = 'hs' | 'cyb' | 'macd'

export interface PlanWindowStats {
  from: string
  to: string
  years: number
  total: number
  cagr: number | null
  mdd: number
  trades: number
  hold: number
  calmar?: number | null
  wins?: number
  winRate?: number | null
  payoff?: number | null
  avgRet?: number | null
  best?: number | null
  worst?: number | null
}

export interface PlanYearStats {
  total: number
  hold: number
  mdd: number
  from?: string
  to?: string
  sessions?: number
  trades?: number
  wins?: number
  winRate?: number | null
  payoff?: number | null
  avgRet?: number | null
  best?: number | null
  worst?: number | null
}

export type YearlyRow = { year: number; plans: Partial<Record<PlanKey, PlanYearStats | null>> }
type YearlyFile = { end: string; yearly: Record<string, YearlyRow[]> }

type Value = number | null | undefined
const has = (v: Value): v is number => v !== null && v !== undefined && Number.isFinite(v)
const pct = (v: Value, signed = true): string => (has(v) ? `${signed && v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%` : '—')
const num = (v: Value): string => (has(v) ? v.toFixed(2) : '—')
const tone = (v: Value): string | undefined => (has(v) ? (v > 0 ? 'up' : v < 0 ? 'down' : undefined) : undefined)

let yearlyCache: Promise<YearlyFile> | null = null
function loadYearly(): Promise<YearlyFile> {
  yearlyCache ??= import('../../../docs/research/train-long-backtests/yearly.json').then(m => (m.default ?? m) as YearlyFile)
  return yearlyCache
}

function useYearly(code: string): YearlyRow[] | 'loading' | 'error' {
  const [state, setState] = useState<{ code: string; rows: YearlyRow[] } | 'loading' | 'error'>('loading')
  useEffect(() => {
    let live = true
    setState('loading')
    loadYearly()
      .then(file => { if (live) setState({ code, rows: file.yearly[code] ?? [] }) })
      .catch(() => { if (live) setState('error') })
    return () => { live = false }
  }, [code])
  if (state === 'loading' || state === 'error') return state
  return state.code === code ? state.rows : 'loading'
}

function Metric({ label, value, className, tip }: { label: string; value: ReactNode; className?: string; tip?: string }) {
  return (
    <div className="train-plan__metric" title={tip}>
      <dt>{label}</dt>
      <dd className={className}>{value}</dd>
    </div>
  )
}

function YearCells({ r }: { r: PlanYearStats }) {
  const trades = r.trades ?? 0
  const wins = r.wins ?? 0
  return (
    <>
      <td className={tone(r.total)}><b>{pct(r.total)}</b></td>
      <td className={tone(r.mdd)}>{pct(r.mdd)}</td>
      <td className={tone(r.hold)}>{pct(r.hold)}</td>
      <td>{trades ? `${trades}（${wins} / ${trades - wins}）` : '0'}</td>
      <td>{pct(r.winRate, false)}</td>
      <td>{num(r.payoff)}</td>
      <td className={tone(r.avgRet)}>{pct(r.avgRet)}</td>
      <td><span className={tone(r.best)}>{pct(r.best)}</span> / <span className={tone(r.worst)}>{pct(r.worst)}</span></td>
    </>
  )
}

function PlanCard({ planKey, name, rule, stats, best, yearly, windowLabel }: {
  planKey: PlanKey
  name: string
  rule: string
  stats: PlanWindowStats | null
  best: boolean
  yearly: YearlyRow[] | 'loading' | 'error'
  windowLabel: string
}) {
  const [open, setOpen] = useState(false)
  const years = Array.isArray(yearly)
    ? yearly.flatMap(row => { const r = row.plans[planKey]; return r ? [{ year: row.year, r }] : [] })
    : []
  const rets = years.map(y => y.r.total)
  const positive = rets.filter(x => x > 0).length
  const avg = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : null
  const worstYear = rets.length ? Math.min(...rets) : null
  const tableId = `train-plan-years-${planKey}`
  const wins = stats?.wins ?? 0

  return (
    <article className="train-plan" data-testid={`train-plan-${planKey}`} aria-labelledby={`train-plan-title-${planKey}`}>
      <header className="train-plan__head">
        <h3 id={`train-plan-title-${planKey}`}>{name}</h3>
        {best && <span className="train-plan__best" title="按当前窗口的卡玛比率（年化收益 ÷ 最大回撤）比较">卡玛最优</span>}
        <span className="train-plan__rule">{rule}</span>
      </header>
      <div className="train-plan__body">
        {stats ? (
          <>
            <p className="train-plan__period">
              <span>{windowLabel}回测</span>
              <span>{stats.from} — {stats.to}<i>·</i>{stats.years.toFixed(1)} 年</span>
            </p>
            <dl className="train-plan__metrics">
              <Metric label="累计收益" value={pct(stats.total)} className={tone(stats.total)} />
              <Metric label="年化收益" value={pct(stats.cagr)} className={tone(stats.cagr)} />
              <Metric label="最大回撤" value={pct(stats.mdd)} className={tone(stats.mdd)} />
              <Metric label="卡玛比率" value={num(stats.calmar)} tip="年化收益 ÷ 最大回撤的绝对值" />
            </dl>
            <dl className="train-plan__secondary">
              <Metric label="一直持有" value={pct(stats.hold)} className={tone(stats.hold)} />
              <Metric label="完成交易" value={<>{stats.trades}<small>（{wins}赚 / {stats.trades - wins}亏）</small></>} />
              <Metric label="胜率" value={pct(stats.winRate, false)} />
              <Metric label="盈亏比" value={num(stats.payoff)} />
              <Metric label="单笔最好" value={pct(stats.best)} className={tone(stats.best)} />
              <Metric label="单笔最差" value={pct(stats.worst)} className={tone(stats.worst)} />
            </dl>
          </>
        ) : <p className="train-plan__empty">当前窗口内没有可回测区间（预热不足或择时比值尚不可用）。</p>}

        <div className="train-plan__year-head">
          <button type="button" className="train-plan__year-toggle" aria-expanded={open} aria-controls={tableId}
            onClick={() => setOpen(v => !v)} disabled={!years.length}>
            <span className="train-plan__chevron" aria-hidden="true">›</span>年度表现
            <span className="train-plan__hint">{yearly === 'loading' ? '加载中' : yearly === 'error' ? '读取失败' : !years.length ? '无数据' : open ? '收起' : '展开'}</span>
          </button>
          {years.length > 0 && (
            <div className="train-plan__year-summary">
              <span><b>{positive} / {years.length}</b> 年盈利</span>
              <span>平均 <b className={tone(avg)}>{pct(avg)}</b></span>
              <span>最差 <b className={tone(worstYear)}>{pct(worstYear)}</b></span>
            </div>
          )}
        </div>
      </div>
      <div id={tableId} hidden={!open}>
        {open && (
          <TableWrap label={`${name}年度回测明细`}>
            <table className="train-plan__table">
              <thead>
                <tr>
                  <th scope="col">年份</th><th scope="col">收益</th><th scope="col">最大回撤</th><th scope="col">一直持有</th>
                  <th scope="col">完成交易（赚 / 亏）</th><th scope="col">胜率</th><th scope="col">盈亏比</th>
                  <th scope="col">单笔平均</th><th scope="col">单笔最好 / 最差</th>
                </tr>
              </thead>
              <tbody>
                {years.map(({ year, r }) => (
                  <tr key={year}>
                    <th scope="row" title={r.from && r.to ? `${r.from} ~ ${r.to}` : undefined}>
                      {year}{r.sessions !== undefined && r.sessions < 200 && <span className="train-plan__muted">（{r.sessions} 日）</span>}
                    </th>
                    <YearCells r={r} />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </div>
    </article>
  )
}

export default function PlanCards({ code, name, plans, stats, windowLabel, end }: {
  code: string
  name: string
  plans: { key: PlanKey; name: string; rule: string }[]
  stats: Partial<Record<PlanKey, PlanWindowStats | null>>
  windowLabel: string
  end: string
}): JSX.Element {
  const yearly = useYearly(code)
  const calmars = plans.map(p => [p.key, stats[p.key]?.calmar] as const).filter((x): x is readonly [PlanKey, number] => has(x[1]))
  const bestKey = calmars.length ? [...calmars].sort((a, b) => b[1] - a[1])[0][0] : null
  return (
    <section className="train-plans" aria-labelledby="train-plans-title" data-testid="train-plan-cards">
      <h2 id="train-plans-title">{name}（{code}）· 三个方案</h2>
      <p className="train-long__note">
        与 Train 网格详情页的方案卡片同一组指标。上方是所选窗口的全期回测，期末仍持有的一笔按末日收盘计入；年度表现每个自然年独立从空仓起算、年末平仓，{end.slice(0, 4)} 年截至 {end}。
        图例：<span className="up">红色赚</span>、<span className="down">绿色亏</span>。
      </p>
      <div className="train-plans__list">
        {plans.map(p => (
          <PlanCard key={p.key} planKey={p.key} name={p.name} rule={p.rule} stats={stats[p.key] ?? null}
            best={bestKey === p.key} yearly={yearly} windowLabel={windowLabel} />
        ))}
      </div>
    </section>
  )
}
