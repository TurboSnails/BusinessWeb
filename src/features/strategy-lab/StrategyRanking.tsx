import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { BET_INFO, PLAN, RANKING, RANKING_AS_OF, REVIEW_NOTES, TIER_INFO, TIER_RULE, WEIGHTS, placeText, type RankEntry, type Tier } from './data/strategy-ranking'
import type { IssueFor } from './useRankingReview'
import { gapText, gradeLabel, gradeRank, hasMinus } from './data/grade'
import { KlineEntry, chartFromUrl, useKlineIndex, writeChartParam } from '../strategy-kline/KlineEntry'
import { useInRouterContext, useLocation } from 'react-router-dom'
import type { KlineIndex } from '../strategy-kline/types'

const TIER_SHORT: Record<Tier, string> = { base: '基准', A: 'A', B: 'B', C: 'C', D: 'D' }
const moved = (r: RankEntry): string | null => {
  if (r.prevGrade22 != null) return `2026-12-22 从头重测后由 ${r.prevGrade22} 档调到 ${gradeLabel(r)} 档`
  if (r.prevTier16 != null) return `2026-12-16 改为「字母看回测、减号看证据」后由 ${TIER_SHORT[r.prevTier16]} 档调到 ${gradeLabel(r)} 档`
  if (r.prevTier == null) return null
  return r.prevTier === 'new' ? '2026-12-06 新加' : `2026-12-06 由 ${TIER_SHORT[r.prevTier]} 档调到 ${TIER_SHORT[r.tier]} 档`
}

const TIERS: Tier[] = ['base', 'A', 'B', 'C', 'D']

const SCORES = [['回测', 'backtest'], ['逻辑', 'logic'], ['稳健', 'robust'], ['可执行', 'exec']] as const
const scoreLevel = (v: string): string => (v.startsWith('强') || v === '中强' ? 'hi' : v === '中' ? 'mid' : v === '—' ? 'na' : 'lo')

function RankCard({ r, issue, kline, open, onToggle }: { r: RankEntry; issue: string | null; kline?: KlineIndex['ranks'][string]; open: boolean; onToggle: () => void }): JSX.Element {
  const isBase = r.tier === 'base'
  const note = moved(r)
  return (
    <li id={`lab-rank-${r.id}`} className={`lab-rank-row lab-card${isBase ? ' is-base' : ''}`} data-testid={`lab-ranking-row-${r.id}`}>
      <div className="lab-card__head">
        <div className="lab-card__name">
          <strong>{r.name}</strong>
          <span className="lab-th-sub">{r.ledger}{r.bet ? ` · ${BET_INFO[r.bet].label}` : ''}</span>
        </div>
        <span className="lab-card__status">
          {isBase || issue ? null : <span className="lab-grade" data-minus={hasMinus(r) ? 'true' : undefined} data-testid={`lab-ranking-grade-${r.id}`}>{gradeLabel(r)}</span>}
          {issue ? '历史排名 · 待核对' : r.status}
        </span>
      </div>
      {issue && <p className="lab-grade__gap" data-testid={`lab-ranking-paused-${r.id}`}>{issue}。暂停结论与用途说明，保留历史数字。</p>}
      {!issue && gapText(r) ? <p className="lab-grade__gap" data-testid={`lab-ranking-gap-${r.id}`}>证据不足：{gapText(r)}</p> : null}
      {!issue && r.hardD ? <p className="lab-grade__gap" data-testid={`lab-ranking-hardd-${r.id}`}>直接进 D：{r.hardD}</p> : null}
      {!issue && <div className="lab-card__meta">
        <span className="lab-card__place" data-testid={`lab-ranking-place-${r.id}`}>
          <b>{placeText(r)}</b>
          <span>{r.use}</span>
        </span>
        <span className="lab-scores" aria-label="四个维度打分">
          {SCORES.map(([label, key]) => (
            <span key={key} className="lab-score" data-level={scoreLevel(r[key])}>{label}<b>{r[key]}</b></span>
          ))}
        </span>
      </div>}
      <dl className="lab-card__body">
        <div className="lab-card__cell is-obj" data-testid={`lab-ranking-obj-${r.id}`}>
          <dt>{isBase ? '新目标怎么和它比' : '按新目标'}</dt>
          <dd>{issue ? '仅保留原研究记录' : r.objective}{!issue && note ? <span className="lab-card__moved">{note}</span> : null}</dd>
        </div>
        <div className="lab-card__cell is-num">
          <dt>关键数字</dt>
          <dd>{r.numbers}<span className="lab-th-sub">出处：{r.source}</span></dd>
        </div>
        {!issue && <div className="lab-card__cell is-verdict">
          <dt>一句话</dt>
          <dd>{r.verdict}</dd>
        </div>}
      </dl>
      <KlineEntry rankId={r.id} data={kline} open={open} onToggle={onToggle} card={{ name: r.name, ledger: r.ledger, numbers: r.numbers, source: r.source }} />
    </li>
  )
}

/** 站内跳转（路由改了 ?chart=）时同步展开态；没有路由（单测）时不挂 */
function ChartSync({ onChange }: { onChange: (id: string | null) => void }): null {
  const { search } = useLocation()
  useEffect(() => { onChange(new URLSearchParams(search).get('chart')) }, [search, onChange])
  return null
}

export default function StrategyRanking({ issueFor }: { issueFor: IssueFor }): JSX.Element {
  const exampleIssue = issueFor('example-plan')
  const paused = RANKING.some(r => issueFor(r.id))
  const inRouter = useInRouterContext()
  const kline = useKlineIndex()
  // 同页一次只展开一张；?chart=<rankId> 可直达
  const [openId, setOpenId] = useState<string | null>(chartFromUrl)
  const toggle = (id: string): void => { const next = openId === id ? null : id; setOpenId(next); writeChartParam(next) }
  const linked = kline && openId ? kline.ranks[openId] : undefined
  useEffect(() => {
    if (linked?.entries.length && openId && chartFromUrl() === openId) document.getElementById(`lab-rank-${openId}`)?.scrollIntoView?.({ block: 'start' })
    // 只在 index 到达后对直达链接滚一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!linked])
  return (
    <section id="lab-ranking" className="ss-section lab-ranking" aria-labelledby="lab-ranking-title" data-testid="lab-ranking">
      {inRouter ? <ChartSync onChange={setOpenId} /> : null}
      <p className="lab-status">{RANKING_AS_OF} · 综合排名（字母看回测、减号看证据）· 不改任何研究的原判定</p>
      <h2 id="lab-ranking-title">全部策略综合排名：先看新目标，再看证据</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-ranking-answer">
          {paused ? '以下按历史档位列示。登记待核对的条目只保留研究数据，暂不提供采用建议。' : <>
          2026-12-16 起分档改成<strong>字母看回测、减号看证据</strong>：A 是回测跑赢一直持有，B 是少赚但少跌得多，C 是没法这样打分，D 是不过线或已知有毛病；带「−」的回测好看但证据不足，卡片上写着缺什么、什么时候能补上。按当时的证据，港股高股息为 A，可转债双低和五月卖出半仓因风险检验或后续反证为 A−；作者模拟方案里的谷底回补 + 管理期货是 A−（跑赢持有在统计上还不成立），现行宏观攻守 v2.2 是 B−。2026-12-22 把 A、B、C 级策略从头重测了一遍：比特币均线因对照用错由 A− 降到 D，三地四票因成交时点改正由 A− 降到 B−，几条策略的最大回撤由月末改成按日，比原来深。回测年化越高的往往越不可靠，带减号的仍需验证。
          </>}
        </p>
      </div>

      <h3 className="ss-h3">怎么分档</h3>
      <p className="ss-p" data-testid="lab-ranking-rule">{TIER_RULE}</p>
      <p className="ss-p">四个维度仍按下表打分，用来在同一档里比证据强弱：</p>
      <TableWrap label="四个维度与权重" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-ranking-weights">
          <thead><tr><th scope="col" className="lab-sticky">维度</th><th scope="col" className="num">权重</th><th scope="col">看什么</th></tr></thead>
          <tbody>
            {WEIGHTS.map(w => <tr key={w.label}><th scope="row" className="lab-sticky">{w.label}</th><td className="num">{w.weight}%</td><td>{w.text}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>

      {TIERS.map(tier => {
        const rows = RANKING.filter(r => r.tier === tier).sort((a, b) => gradeRank(a) - gradeRank(b))
        return (
          <div key={tier} className="lab-tier" data-tier={tier} data-testid={`lab-ranking-tier-${tier}`}>
            <h3 className="ss-h3 lab-tier__title">
              <span className="lab-tier__badge">{TIER_SHORT[tier]}</span>
              {tier === 'base' ? '一直持有：所有策略的对照' : TIER_INFO[tier].label.replace(/^[A-D] · /, '')}
              {tier !== 'base' ? <span className="lab-tier__count">{rows.length} 项</span> : null}
            </h3>
            <p className="ss-p lab-tier__text">{TIER_INFO[tier].text}</p>
            <ol className="lab-rank-list" aria-label={`${TIER_INFO[tier].label}的策略`}>
              {rows.map(r => <RankCard key={r.id} r={r} issue={issueFor(r.id)} kline={kline?.ranks[r.id]} open={openId === r.id} onToggle={() => toggle(r.id)} />)}
            </ol>
          </div>
        )
      })}

      <h3 className="ss-h3">不要叠加的「同一个赌注」</h3>
      <ul className="ss-list" data-testid="lab-ranking-bets">
        {Object.values(BET_INFO).map(b => <li key={b.label}><strong>{b.label}：</strong>{b.text}</li>)}
      </ul>

      {exampleIssue ? (
        <p role="status" data-testid="lab-example-paused">{exampleIssue}。示例组合待核对，暂停展示比例和操作条件。</p>
      ) : (
        <>
          <h3 className="ss-h3">如果拿来投资：一个示例（不是个人建议）</h3>
          <p className="ss-p" data-testid="lab-ranking-profile"><strong>{PLAN.profile}</strong></p>
          <ol className="ss-list">
            {PLAN.principles.map(p => <li key={p}>{p}</li>)}
          </ol>
          <TableWrap label="示例组合" className="lab-wrap">
            <table className="cs-table lab-table" data-testid="lab-ranking-plan">
              <thead><tr><th scope="col" className="lab-sticky">部分</th><th scope="col" className="num">比例</th><th scope="col">怎么做</th></tr></thead>
              <tbody>
                {PLAN.rows.map(r => <tr key={r.part}><th scope="row" className="lab-sticky">{r.part}</th><td className="num">{r.share}</td><td>{r.how}</td></tr>)}
              </tbody>
            </table>
          </TableWrap>
          <p className="ss-p lab-th-sub" data-testid="lab-ranking-plan-source">数字出处：{PLAN.source}</p>
          <p className="ss-p"><strong>风险提示</strong></p>
          <ul className="ss-list" data-testid="lab-ranking-risks">
            {PLAN.risks.map(r => <li key={r}>{r}</li>)}
          </ul>
          <p className="ss-p">比例要按资金能用多久、最多能接受亏多少和已有持仓调整；本页仅供研究参考，不构成个人投资建议。</p>
        </>
      )}

      <h3 className="ss-h3">这份排名怎么来的</h3>
      <ul className="ss-list" data-testid="lab-ranking-review">
        {REVIEW_NOTES.map(n => <li key={n}>{n}</li>)}
      </ul>
    </section>
  )
}
