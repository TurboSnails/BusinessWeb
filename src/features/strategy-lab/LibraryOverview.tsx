import threshold from '../../../docs/research/semiannual-2026-12-16/overview.json'
import balance from '../../../docs/research/annual-rebalance-2026-12-16/overview.json'
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { BASKET_PLAIN, basketEntries, type Basket, type BasketEntry } from './data/library-baskets'
import { MARKET_LABEL, SLOT_LABEL, SLOT_ORDER, type Slot } from './data/strategy-ranking'
import { worst2008Text } from './data/objective-rescore'
import { MARKET_PICKS, comboText } from './data/market-picks'
import { additionalBacktest } from './data/overview-backtests'
import { evaluation } from './data/evaluation'
import { gapText, gradeLabel } from './data/grade'
import { overviewCopy } from './data/overview-copy'
import { planUse, planUseText } from './data/plan-use'
import LowvolBroadCard from './LowvolBroadCard'

const labels = { use: '成绩最好', weak: '成绩好，还没证实', drop: '靠不住，不要用', verify: '还在看' }
const groups: Basket[] = ['use', 'weak', 'drop', 'verify']
/** 默认先看自己方案里在用的，按占比从大到小 */
const IN_PLAN = ['l078', 'v22', 'l093', 'l152', 'l004']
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

function StrategyCard({ entry, onOpen, cn }: { entry: BasketEntry; cn: boolean; onOpen(id: string): void }): JSX.Element {
  const { rank, basket } = entry
  const extra = entry.obj ? undefined : additionalBacktest(rank.id, cn)
  const obj = entry.obj ?? extra
  const other = rank.id === 'factors' ? additionalBacktest(rank.id, !cn) : undefined
  const [title, rule, reason] = overviewCopy[rank.id] ?? [rank.name, rank.use, entry.plain]
  const benchmark = obj && (benchmarks[obj.hold.label] ?? obj.hold.label)
  const { metrics } = evaluation(entry, cn)
  return (
    <li className="lab-choice" data-basket={basket} data-testid={`lab-bcard-${rank.id}`}>
      <div className="lab-choice__head">
        <strong>{labels[basket]}</strong>
        <span>{other ? (cn ? 'A 股 · 未扣费' : '港股 · 已扣费') : rank.market.map(m => MARKET_LABEL[m]).join(' / ')}</span>
      </div>
      <h3>{title}</h3>
      <p>{rule}</p>
      {obj ? (
        <div className="lab-choice__results">
          <dl data-wide={Math.max(Math.abs(obj.cagr), Math.abs(obj.hold.cagr)) >= 100 || undefined}>
            <div><dt>平均每年赚</dt><dd>{pct(obj.cagr)}<small aria-label={`${benchmark} ${pct(obj.hold.cagr)}`}>({pct(obj.hold.cagr)})</small></dd></div>
            <div><dt>最深跌过</dt><dd>{pct(obj.mdd)}<small aria-label={`${benchmark} ${pct(obj.hold.mdd)}`}>({pct(obj.hold.mdd)})</small></dd></div>
          </dl>
          {rank.id === 'l152' && (
            <table className="lab-rebalance" aria-label="多久调一次，同一段时间对比" data-testid="lab-rebalance">
              <thead><tr><th scope="col">多久调一次</th><th scope="col">平均每年赚</th><th scope="col">最深跌过</th></tr></thead>
              <tbody>
                <tr><th scope="row">每年</th><td>{pct(balance.jan.ann)}</td><td>{pct(balance.jan.dd)}</td></tr>
                <tr data-testid="lab-l155-semi"><th scope="row">每半年</th><td>{pct(balance.semi.ann)}</td><td>{pct(balance.semi.dd)}</td></tr>
                <tr data-testid="lab-l156-band3"><th scope="row">半年，偏了 3 个点才调</th><td>{pct(threshold.close.ann)}</td><td>{pct(threshold.close.dd)}</td></tr>
              </tbody>
            </table>
          )}
          <small>{obj.window.map(d => d.slice(0, 7)).join(' 至 ')} · 括号里是一直拿着{benchmark}</small>
        </div>
      ) : <p className="lab-choice__results">还没有能直接比的成绩</p>}
      <p className="lab-choice__reason">{reason}</p>
      <p className="lab-choice__plan" data-in={planUse(rank.id).inPlan} data-testid={`lab-plan-${rank.id}`}>{planUseText(rank.id)}</p>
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
        {rank.id === 'l152' && <LowvolBroadCard onOpen={onOpen} />}
        <p>{gradeLabel(rank)} 档 · {rank.ledger} · {rank.name}</p>
        <dl>{metrics.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
        <button type="button" className="lab-textbtn" onClick={() => onOpen(rank.id)}>查看综合排名 →</button>
      </details>
    </li>
  )
}

export default function LibraryOverview({ onOpen, onAll, onForward }: {
  onOpen(rankId: string): void
  onAll(): void
  onForward(): void
}): JSX.Element {
  const [filter, setFilter] = useState<Basket | 'plan' | 'all'>('plan')
  const [slot, setSlot] = useState<Slot | 'any'>('any')
  const entries = groups.flatMap(basketEntries).filter(e => slot === 'any' || e.rank.slot.includes(slot))
  const shown = filter === 'plan'
    ? IN_PLAN.flatMap(id => entries.filter(e => e.rank.id === id))
    : entries.filter(e => filter === 'all' || e.basket === filter)
  return (
    <section className="lab-decisions" aria-label="策略精选" data-testid="lab-intro">
      <div className="lab-decisions__bar">
        <div className="lab-chips" role="group" aria-label="按结论筛选">
          <button type="button" className="lab-chip" aria-pressed={filter === 'plan'} onClick={() => { setFilter('plan'); setSlot('any') }}>在我的方案里 {IN_PLAN.length}</button>
          {groups.map(b => (
            <button key={b} type="button" className="lab-chip" aria-pressed={filter === b} data-testid={`lab-basket-${b}`} onClick={() => setFilter(b)}>
              {labels[b]} <span className="lab-chip__count">{entries.filter(e => e.basket === b).length}</span>
            </button>
          ))}
          <button type="button" className="lab-chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部 {entries.length}</button>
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
        {shown.map(entry => <StrategyCard key={entry.rank.id} entry={entry} cn={slot === 'cn'} onOpen={onOpen} />)}
      </ul>
      {shown.length === 0 && <p role="status">这里没有符合的策略。 <button type="button" className="lab-textbtn" onClick={() => setFilter('all')}>看这个市场的全部策略</button></p>}
      <details className="lab-decisions__extra">
        <summary>每个市场成绩最好的是哪个</summary>
        <section className="lab-overview lab-picks" aria-labelledby="lab-picks-title" data-testid="lab-picks">
          <h2 id="lab-picks-title" className="lab-basket__title">各市场历史回测排名第一</h2>
          <p className="lab-overview__hint">每个部分取 A / B 档里排最前的一项：先比字母，同字母不带「−」的在前。排第一只说明历史回测好，不等于要买；最终方案怎么配写在每项下面，比例见<Link to="/invest/my-rules">我的策略</Link>。</p>
          <ol className="lab-rcards lab-picks__list">
            {MARKET_PICKS.map(p => (
              <li key={p.slot} className="lab-rcard lab-pick" data-testid={`lab-pick-${p.slot}`}>
                <div className="lab-pick__body">
                  <span className="lab-pick__slot">{SLOT_LABEL[p.slot]}</span>
                  {p.top ? (
                    <button type="button" className="lab-textbtn lab-pick__name" onClick={() => onOpen(p.top!.id)} data-testid={`lab-pick-top-${p.slot}`}>
                      {gradeLabel(p.top)} 档 · {p.top.name}
                    </button>
                  ) : <span className="lab-pick__name">暂无 A / B 档研究</span>}
                  {p.top ? <span className="lab-bcard__plain">{BASKET_PLAIN[p.top.id]}</span> : null}
                  {p.top && gapText(p.top) ? <span className="lab-grade__gap">证据不足：{gapText(p.top)}</span> : null}
                  <span className="lab-pick__mine" data-testid={`lab-pick-mine-${p.slot}`}>最终方案：{p.mine}</span>
                  {p.combo ? <span className="lab-bcard__nums" data-testid={`lab-pick-combo-${p.slot}`}>{comboText(p.combo)}</span> : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </details>
      <footer>
        <button type="button" className="lab-textbtn" onClick={onAll}>全部研究 →</button>
        <button type="button" className="lab-textbtn" onClick={onForward}>哪天出结果 →</button>
      </footer>
    </section>
  )
}
