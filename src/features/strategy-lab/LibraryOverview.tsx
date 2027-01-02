import { Details } from '../../components/ui/Details'
import threshold from '../../../docs/research/semiannual-2026-12-16/overview.json'
import balance from '../../../docs/research/annual-rebalance-2026-12-16/overview.json'
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { BASKET_PLAIN, basketEntries, type Basket, type BasketEntry } from './data/library-baskets'
import { MARKET_LABEL, SLOT_LABEL, SLOT_ORDER, type Slot } from './data/strategy-ranking'
import { worst2008Text } from './data/objective-rescore'
import { MARKET_PICKS, comboText } from './data/market-picks'
import { additionalBacktest } from './data/overview-backtests'
import type { IssueFor } from './useRankingReview'
import { evaluation } from './data/evaluation'
import { gapText, gradeLabel } from './data/grade'
import { overviewCopy } from './data/overview-copy'
import { IN_PLAN, planUse, planUseText } from './data/plan-use'
import LowvolBroadCard from './LowvolBroadCard'

const labels = { use: '历史证据较足', weak: '回测过线，证据不足', drop: '靠不住，不要用', verify: '还在看' }
const groups: Basket[] = ['use', 'weak', 'drop', 'verify']
const pct = (v: number): string => v.toFixed(2).replace('-', '−') + '%'

// 按原研究的基准名称缩写，保留全收益、ETF 和组合等口径差异。
const benchmarks: Record<string, string> = {
  '盈富2800(H2)': '恒指 ETF 2800',
  '持有中证转债指数': '中证转债指数',
  'S&P 500 持有 (H)': '标普500',
  '一直持有沪深 300 全收益': '沪深300全收益',
  '被动三地组合 (B)': '被动三地组合',
  '持有四宽基': '四宽基持有',
  '持有 BTC（M）': '持有 BTC',
  '沪深300持有(H)': '沪深300',
  '市场大盘 (mkt)': '美股大盘',
  '三指数等权（B）': '三指数等权',
}

function StrategyCard({ entry, onOpen, cn, issue, planIssue }: {
  entry: BasketEntry; cn: boolean; onOpen(id: string): void
  issue: string | null; planIssue: string | null
}): JSX.Element {
  const { rank, basket } = entry
  const extra = entry.obj ? undefined : additionalBacktest(rank.id, cn)
  const obj = entry.obj ?? extra
  const other = rank.id === 'factors' ? additionalBacktest(rank.id, !cn) : undefined
  const [title, rule, reason] = overviewCopy[rank.id] ?? [rank.name, rank.use, entry.plain]
  const benchmark = obj && (benchmarks[obj.hold.label] ?? obj.hold.label)
  const { decision, metrics } = evaluation(entry, cn)
  return (
    <li className="lab-choice" data-basket={issue ? 'paused' : basket} data-testid={`lab-bcard-${rank.id}`}>
      <div className="lab-choice__head">
        <strong>{issue ? '登记待核对' : labels[basket]}</strong>
        <span>{other ? (cn ? 'A 股 · 未扣费' : '港股 · 已扣费') : rank.market.map(m => MARKET_LABEL[m]).join(' / ')}</span>
      </div>
      <h3>{title}</h3>
      {issue ? <p role="status">{issue}。暂停建议，以下仅为历史数据。</p> : <p>{rule}</p>}
      {obj ? (
        <div className="lab-choice__results">
          {rank.id === 'l152' && <p>L-152 原方案回测从各半开始，此后不再平衡，空仓资金不计息。</p>}
          <dl data-wide={Math.max(Math.abs(obj.cagr), Math.abs(obj.hold.cagr)) >= 100 || undefined}>
            <div><dt>平均每年赚</dt><dd>{pct(obj.cagr)}<small aria-label={`${benchmark} ${pct(obj.hold.cagr)}`}>({pct(obj.hold.cagr)})</small></dd></div>
            <div><dt>最深跌过</dt><dd>{pct(obj.mdd)}<small aria-label={`${benchmark} ${pct(obj.hold.mdd)}`}>({pct(obj.hold.mdd)})</small></dd></div>
          </dl>
          <small>{obj.window.map(d => d.slice(0, 7)).join(' 至 ')} · 括号里是一直拿着{benchmark}</small>
          {!issue && !planIssue && rank.id === 'l152' && (
            <table className="lab-rebalance" aria-label="多久调一次，同一段时间对比" data-testid="lab-rebalance">
              <caption>另测再平衡频率（L-155、L-156，2020-01 至 2026-11，按收盘估值模拟调仓）</caption>
              <thead><tr><th scope="col">调仓写法</th><th scope="col">平均每年赚</th><th scope="col">最深跌过</th></tr></thead>
              <tbody>
                <tr data-testid="lab-l155-semi"><th scope="row">固定半年（探索对照）</th><td>{pct(balance.semi.ann)}</td><td>{pct(balance.semi.dd)}</td></tr>
                <tr data-testid="lab-l156-band3"><th scope="row">半年检查，超出 47%–53% 才调（仅降频观察）</th><td>{pct(threshold.close.ann)}</td><td>{pct(threshold.close.dd)}</td></tr>
                <tr><th scope="row">每年一月（模拟方案频率）</th><td>{pct(balance.jan.ann)}</td><td>{pct(balance.jan.dd)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
      ) : <p className="lab-choice__results">还没有能直接比的成绩</p>}
      {!issue && <p className="lab-choice__reason">{reason}</p>}
      {!issue && <p className="lab-overview__hint" data-testid={`lab-assessment-${rank.id}`}>研究判断 · {decision}</p>}
      {!issue && !planIssue && <p className="lab-choice__plan" data-in={planUse(rank.id).inPlan} data-testid={`lab-plan-${rank.id}`}>{planUseText(rank.id)}</p>}
      <details className="lab-evaluation" data-testid={`evaluation-${rank.id}`} onToggle={event => {
        const panel = event.currentTarget
        // 展开后卡片独占一行，原来的按钮可能移出视口。
        const summary = panel.querySelector('summary')
        if (summary && (summary.getBoundingClientRect().bottom > window.innerHeight - 120 || summary.getBoundingClientRect().top < 120)) {
          summary.scrollIntoView?.({ block: 'start' })
        }
      }}>
        <summary>详细数字</summary>
        {obj && <p>对照 · {obj.hold.label}　年化 {pct(obj.hold.cagr)}，最大回撤 {pct(obj.hold.mdd)}。{entry.obj && worst2008Text(entry.obj)}</p>}
        {extra && <p>{extra.source} · {extra.note}</p>}
        {other && (
          <p>{other.source} · {other.window.map(d => d.slice(0, 7)).join(' 至 ')}，基准为{other.hold.label}。
            年化 {pct(other.cagr)}（{pct(other.hold.cagr)}），最大回撤 {pct(other.mdd)}（{pct(other.hold.mdd)}）。{other.note}</p>
        )}
        {!issue && !planIssue && rank.id === 'l152' && <LowvolBroadCard onOpen={onOpen} />}
        <p>{issue ? '历史记录' : gradeLabel(rank) + ' 档'} · {rank.ledger} · {rank.name}</p>
        <dl>{(issue ? metrics.slice(0, 3) : metrics).map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
        <button type="button" className="lab-textbtn" onClick={() => onOpen(rank.id)}>查看综合排名 →</button>
      </details>
    </li>
  )
}

export default function LibraryOverview({ onOpen, onAll, onForward, issueFor, planIssue, loading }: {
  loading: boolean
  issueFor: IssueFor
  planIssue: string | null
  onOpen(rankId: string): void
  onAll(): void
  onForward(): void
}): JSX.Element {
  const [filter, setFilter] = useState<Basket | 'plan' | 'all' | 'paused'>('plan')
  const [slot, setSlot] = useState<Slot | 'any'>('any')
  if (loading) return <p role="status">正在核对研究登记，完成后显示筛选结果。</p>
  const entries = groups.flatMap(basketEntries).filter(e => slot === 'any' || e.rank.slot.includes(slot))
  const bucket = (e: BasketEntry) => issueFor(e.rank.id) ? 'paused' : e.basket
  const paused = entries.filter(e => bucket(e) === 'paused').length
  const current = (filter === 'plan' && planIssue) || (filter === 'paused' && !paused) ? 'all' : filter
  const shown = current === 'plan'
    ? IN_PLAN.flatMap(id => entries.filter(e => e.rank.id === id))
    : entries.filter(e => current === 'all' || bucket(e) === current)
  return (
    <section className="lab-decisions" aria-label="策略精选" data-testid="lab-intro">
      <div className="lab-decisions__bar">
        <div className="lab-chips" role="group" aria-label="按结论筛选">
          {!planIssue && <button type="button" className="lab-chip" aria-pressed={current === 'plan'} onClick={() => { setFilter('plan'); setSlot('any') }}>在作者的模拟方案里 {IN_PLAN.length}</button>}
          {groups.map(b => (
            <button key={b} type="button" className="lab-chip" aria-pressed={current === b} data-testid={`lab-basket-${b}`} onClick={() => setFilter(b)}>
              {labels[b]} <span className="lab-chip__count">{entries.filter(e => bucket(e) === b).length}</span>
            </button>
          ))}
          {paused > 0 && <button type="button" className="lab-chip" aria-pressed={current === 'paused'} onClick={() => setFilter('paused')}>待核对 {paused}</button>}
          <button type="button" className="lab-chip" aria-pressed={current === 'all'} onClick={() => setFilter('all')}>全部 {entries.length}</button>
        </div>
        <select aria-label="按市场筛选" value={slot} onChange={e => {
          setSlot(e.target.value as Slot | 'any')
          if (filter === 'plan') setFilter('all')
        }}>
          <option value="any">全部市场</option>
          {SLOT_ORDER.map(s => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}
        </select>
      </div>
      <ul className="lab-choices" aria-live="polite">
        {shown.map(entry => <StrategyCard key={entry.rank.id} entry={entry} issue={issueFor(entry.rank.id)} planIssue={planIssue} cn={slot === 'cn'} onOpen={onOpen} />)}
      </ul>
      {shown.length === 0 && <p role="status">这里没有符合的策略。 <button type="button" className="lab-textbtn" onClick={() => setFilter('all')}>看这个市场的全部策略</button></p>}
      <Details foldId="market-best" className="lab-decisions__extra">
        <summary>查看各组合部分的历史排名首项</summary>
        <section className="lab-overview lab-picks" aria-labelledby="lab-picks-title" data-testid="lab-picks">
          <h2 id="lab-picks-title" className="lab-basket__title">历史档位与模拟配置</h2>
          <p className="lab-overview__hint">每个部分从 A、B 档取第一项。先比字母，同字母不带「−」的在前，再按综合排名表原顺序。带「−」的条目证据不足，仅供历史参考。{!planIssue && <>作者的<Link to="/invest/my-rules">模拟方案</Link>配置单独列在每项下方。</>}</p>
          <ol className="lab-rcards lab-picks__list">
            {MARKET_PICKS.map(p => (
              <li key={p.slot} className="lab-rcard lab-pick" data-testid={`lab-pick-${p.slot}`}>
                <div className="lab-pick__body">
                  <span className="lab-pick__slot">{SLOT_LABEL[p.slot]}</span>
                  {p.top && issueFor(p.top.id) ? <span className="lab-pick__name">原排名首项待核对。{issueFor(p.top.id)}</span> : p.top ? (
                    <button type="button" className="lab-textbtn lab-pick__name" onClick={() => onOpen(p.top!.id)} data-testid={`lab-pick-top-${p.slot}`}>
                      {gradeLabel(p.top)} 档 · {p.top.name}
                    </button>
                  ) : <span className="lab-pick__name">暂无 A / B 档研究</span>}
                  {p.top && !issueFor(p.top.id) ? <span className="lab-bcard__plain">{BASKET_PLAIN[p.top.id]}</span> : null}
                  {p.top && !issueFor(p.top.id) && gapText(p.top) ? <span className="lab-grade__gap" data-testid={`lab-pick-gap-${p.slot}`}>仅供历史参考。证据不足：{gapText(p.top)}</span> : null}
                  {!planIssue && <span className="lab-pick__mine" data-testid={`lab-pick-mine-${p.slot}`}>作者的模拟方案：{p.mine}</span>}
                  {p.combo && !issueFor(p.combo.ledger === 'L-146' ? 'l146' : 'l147') ? <span className="lab-bcard__nums" data-testid={`lab-pick-combo-${p.slot}`}>{comboText(p.combo)}</span> : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </Details>
      <footer>
        <button type="button" className="lab-textbtn" onClick={onAll}>全部研究 →</button>
        <button type="button" className="lab-textbtn" onClick={onForward}>哪天出结果 →</button>
      </footer>
    </section>
  )
}
