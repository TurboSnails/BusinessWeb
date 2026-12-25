// 市场叙事引擎的七个页签
import React, { useMemo, useState } from 'react'
import PlainCard from '../../components/PlainCard'
import PlainFold from '../../components/PlainFold'
import { Segmented, TableWrap, type TabItem } from '../../components/ui'
import { latestReadySession, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { monthDay } from '../../utils/monthDay'
import { EquityChart, IntensityLine, ScoreBar, Sparkline } from './Charts'
import {
  HORIZON_TERM, SCORE_LABEL, SCORE_MAX, STATE_LABEL, STATE_ORDER, WORRY_TREND, kindLabel, oosHit, outcomeText, pct, prob, tone,
  type Forecast, type GapKind, type NarrativeData, type StatRow, type Theme, type ThemeState,
} from './model'

function StateBadge({ state }: { state: ThemeState | string }): JSX.Element {
  return <span className={`ne-state ne-state--${state}`}>{STATE_LABEL[state as ThemeState] ?? state}</span>
}
function Pct({ value }: { value: number | null | undefined }): JSX.Element {
  return <span className={`ne-num ne-tone-${tone(value)}`}>{pct(value)}</span>
}

function ThemeCard({ t, nameOf }: { t: Theme; nameOf: Map<string, string> }): JSX.Element {
  return (
    <li className="ne-card">
      <div className="ne-card__top">
        <div>
          <h3 className="ne-card__title">{t.name} <StateBadge state={t.state} /></h3>
          <p className="ne-card__sub">
            {t.horizon ? `${HORIZON_TERM[t.horizon]}主题 · ` : ''}热度排名分 {t.opportunity}（满分 {SCORE_MAX}，分高不代表会涨）
            {t.parent ? ` · 归属「${nameOf.get(t.parent) ?? t.parent}」` : ''}
          </p>
        </div>
        {t.spark && <Sparkline values={t.spark} label={`${t.name} 近 26 周相对中证全指`} />}
      </div>
      <p className="ne-card__nums">4 周 <Pct value={t.ex4} /> · 13 周 <Pct value={t.ex13} /> · 26 周 <Pct value={t.ex26} /> · 量能 {t.vr?.toFixed(2) ?? '—'} 倍</p>
    </li>
  )
}

// ------------------------------------------------------------------ 市场总览

/** 数据日之后已经过了几个交易日；只差一天算正常（当晚才更新） */
export const missedSessions = (week: string, now = new Date()): number => {
  const n = tradingDaysBetween('cn', week, latestReadySession('cn', now))
  return n > 1 ? n : 0
}
const leadersOf = (data: NarrativeData): Theme[] => data.themes.filter(t => t.state === 'expanding' || t.state === 'overheated').slice(0, 6)
const namesOf = (list: { name: string }[]): string => list.slice(0, 3).map(t => t.name).join('、')

/** 总览最上面的大白话卡片：只换说法，数字全部来自数据文件 */
export function OverviewCard({ data, now = new Date() }: { data: NarrativeData; now?: Date }): JSX.Element {
  const count = (s: ThemeState): number => data.overview.stateCounts[s] ?? 0
  const worry = [...data.worries].sort((a, b) => (b.intensity ?? 0) - (a.intensity ?? 0))[0]
  const week = data.benchWeek
  const late = missedSessions(data.week, now)
  const partial = data.weekComplete ? '' : late ? `（只算到 ${monthDay(data.week)}）` : '（这周还没走完）'
  return (
    <PlainCard testId="ne-card" title={`${late ? `${monthDay(data.week)}时` : '现在'} ${count('expanding') + count('overheated')} 个题材在涨势里，过热的 ${count('overheated')} 个`}
      action="这里看哪些话题正在升温。也看市场在担心什么。今天不用据此买卖。"
      rows={[
        { id: 'top', label: '排在前面的', word: namesOf(leadersOf(data)) || '暂时没有', tone: 'mid' },
        { id: 'worry', label: '市场最担心的', word: worry?.intensity != null ? `${worry.label.replace('与全球流动性', '和全球资金是否紧张')}。本站给这项担忧打了 ${worry.intensity} 分，满分 ${SCORE_MAX}。分数越高，表示担忧越强。` : '数据不足', tone: 'mid' },
        { id: 'week', label: late ? `${monthDay(data.week)}那周大盘` : '这周大盘', word: Number.isFinite(week) ? `${week >= 0 ? '涨' : '跌'} ${Math.abs(week * 100).toFixed(1)}%${partial}` : '数据不足', tone: 'mid' },
        { id: 'lead', label: '能不能提早发现新题材', word: data.backtest.lead.lift < 1.1 ? '不能，和瞎猜差不多' : `是瞎猜的 ${data.backtest.lead.lift} 倍`, tone: 'mid' },
      ]}
      note={late ? `数据停在 ${monthDay(data.week)}，之后 ${late} 个交易日没拿到新的。下面说的都是那天的情况，不是今天的。` : undefined} />
  )
}

export function OverviewPanel({ data, nameOf, goTab }: { data: NarrativeData; nameOf: Map<string, string>; goTab(id: string): void }): JSX.Element {
  const leaders = leadersOf(data)
  const emerging = data.themes.filter(t => t.state === 'emerging' || t.state === 'validating').slice(0, 6)
  const worries = data.worries.filter(w => (w.intensity ?? 0) >= 50).slice(0, 4)
  const { changes, events } = data.overview
  return (
    <div className="ne-panel">
      <PlainFold id="ne-stages" title="各阶段有多少题材" plain={STATE_ORDER.filter(s => s !== 'dormant').map(s => `${STATE_LABEL[s]} ${data.overview.stateCounts[s] ?? 0}`).join('、') + '。'}>
        <ul className="ne-headline">{data.overview.headline.map(l => <li key={l}>{l}</li>)}</ul>
        <div className="ne-states" role="list" aria-label="主题生命周期分布">
          {STATE_ORDER.filter(s => s !== 'dormant').map(s => (
            <div key={s} role="listitem" className={`ne-states__item ne-state-bg--${s}`}><b>{data.overview.stateCounts[s] ?? 0}</b><span>{STATE_LABEL[s]}</span></div>
          ))}
        </div>
      </PlainFold>

      <PlainFold id="ne-core" title="当前核心主题" plain={leaders.length ? `涨势里排在最前的是 ${namesOf(leaders)}。` : '现在没有处在涨势里的题材。'}>
        <p className="ne-hint">扩张或过热、按热度排名分排序。过热不等于马上结束，看「担忧中心」与「未来预测」里的退潮概率。</p>
        <ul className="ne-cards">{leaders.map(t => <ThemeCard key={t.code} t={t} nameOf={nameOf} />)}</ul>
      </PlainFold>
      <PlainFold id="ne-emerging" title="正在冒头的主题" plain={emerging.length ? `刚起步的有 ${namesOf(emerging)} 等，多数走不远。` : '现在没有刚起步的题材。'}>
        <p className="ne-hint">萌芽 / 验证期：市场刚开始给它定价。历史上多数萌芽会夭折，置信度见「未来预测」。</p>
        <ul className="ne-cards">{emerging.map(t => <ThemeCard key={t.code} t={t} nameOf={nameOf} />)}</ul>
      </PlainFold>
      <PlainFold id="ne-worries" title="当前市场担忧" plain={worries.length ? `最担心的是 ${worries.slice(0, 3).map(w => w.label).join('、')}。` : '没有特别突出的大担心。'}>
        {worries.length === 0 ? <p className="ne-empty">没有强度过 50 的宏观担忧。</p> : (
          <ul className="ne-list">
            {worries.map(w => (
              <li key={w.id}><b>{w.label}</b> · 强度 {w.intensity}（{w.statusLabel}）· 历史上同档位 3 个月内{w.target}跌超 {Math.round(-w.threshold * 100)}% 的概率 {prob(w.actualRisk.probability)}（平时 {prob(w.actualRisk.baseRate)}）</li>
            ))}
          </ul>
        )}
        {data.sectorWorries.length > 0 && <p className="ne-hint">板块担忧（放量下跌、排名垫底）：{data.sectorWorries.slice(0, 6).map(s => s.name).join('、')}</p>}
        <button type="button" className="ne-link" onClick={() => goTab('worries')}>去担忧中心 →</button>
      </PlainFold>

      <PlainFold id="ne-changes" title="本周最新变化" plain={changes.length ? `这周有 ${changes.length} 个题材换了阶段。` : '这周没有题材换阶段。'}>
        {changes.length === 0 ? <p className="ne-empty">本周没有主题换阶段。</p> : (
          <TableWrap label="本周换阶段的主题">
            <table className="ne-table">
              <thead><tr><th>主题</th><th>上周</th><th>本周</th><th>热度排名分</th></tr></thead>
              <tbody>{changes.map(c => (
                <tr key={c.code}><td>{c.name}</td><td><StateBadge state={c.from} /></td><td><StateBadge state={c.to} /></td><td className="ne-num">{c.opportunity}</td></tr>
              ))}</tbody>
            </table>
          </TableWrap>
        )}
      </PlainFold>
      <PlainFold id="ne-events" title="事件触发重估" plain={events.length ? `这周有 ${events.length} 个题材突然大涨或大跌。` : '这周没有题材突然大涨大跌。'}>
        <p className="ne-hint">单周超额超过自身周波动 3 倍的主题（多半有政策、新闻或财报驱动），本周已按新数据重新判定阶段。</p>
        {events.length === 0 ? <p className="ne-empty">本周没有异动主题。</p> : (
          <ul className="ne-chips">{events.map(e => <li key={e.code} className={`ne-chip ne-tone-${tone(e.ex1)}`}>{e.name} {pct(e.ex1)}（{e.sigma}σ，{STATE_LABEL[e.state]}）</li>)}</ul>
        )}
      </PlainFold>
    </div>
  )
}

// ------------------------------------------------------------------ 主题中心

type ThemeFilter = 'active' | ThemeState
export function ThemesPanel({ data, nameOf }: { data: NarrativeData; nameOf: Map<string, string> }): JSX.Element {
  const [filter, setFilter] = useState<ThemeFilter>('active')
  const [open, setOpen] = useState<string | null>(null)
  const items: TabItem<ThemeFilter>[] = [{ id: 'active', label: '全部活跃' }, ...STATE_ORDER.map(s => ({ id: s, label: `${STATE_LABEL[s]} ${data.overview.stateCounts[s] ?? 0}` }))]
  const rows = data.themes.filter(t => (filter === 'active' ? t.state !== 'dormant' : t.state === filter)).slice(0, 120)
  return (
    <div className="ne-panel">
      <p className="ne-hint">全部 {data.universe} 个同花顺概念按周判定阶段与评分；点一行看定义、成分与父主题。评分口径见「回测中心 → 规则」。</p>
      <Segmented items={items} value={filter} onChange={setFilter} label="按阶段筛选" />
      <TableWrap label="主题评分表">
        <table className="ne-table ne-table--themes">
          <thead><tr><th>主题</th><th>阶段</th><th>机会</th>{SCORE_LABEL.map(s => <th key={s.key} title={s.hint}>{s.label}</th>)}<th>13 周</th><th>26 周</th><th>26 周走势</th></tr></thead>
          <tbody>
            {rows.map(t => (
              <React.Fragment key={t.code}>
                <tr className="ne-row" onClick={() => setOpen(open === t.code ? null : t.code)}>
                  <td><button type="button" className="ne-row__name" aria-expanded={open === t.code}>{t.name}</button>{t.horizon && <small className="ne-term">{HORIZON_TERM[t.horizon]}</small>}</td>
                  <td><StateBadge state={t.state} /></td>
                  <td className="ne-num"><b>{t.opportunity}</b></td>
                  {SCORE_LABEL.map(s => <td key={s.key} className="ne-score"><span>{t.scores[s.key]}</span><ScoreBar value={t.scores[s.key]} signed={s.key === 'gap'} label={s.label} /></td>)}
                  <td><Pct value={t.ex13} /></td><td><Pct value={t.ex26} /></td>
                  <td>{t.spark && <Sparkline values={t.spark} label={`${t.name} 相对走势`} />}</td>
                </tr>
                {open === t.code && (
                  <tr className="ne-detail"><td colSpan={SCORE_LABEL.length + 6}>
                    <p><b>形成原因（同花顺定义，供应商观点）：</b>{t.definition ?? '—'}</p>
                    <p><b>父主题：</b>{t.parent ? nameOf.get(t.parent) ?? t.parent : '无（自成一组）'} · <b>指数起点：</b>{t.since} · <b>4 / 52 周：</b><Pct value={t.ex4} /> / <Pct value={t.ex52} /> · <b>距相对高点：</b><Pct value={t.dd} /> · <b>26 周跑赢周数：</b>{t.persist26 != null ? Math.round(t.persist26 * 26) : '—'}</p>
                    {t.members.length > 0 && <p><b>相关公司（详情页首屏成分，按当日涨幅排，仅是样本）：</b>{t.members.map(m => `${m.name}${m.pe != null ? `（PE ${m.pe}）` : ''}`).join('、')}</p>}
                  </td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {data.clusters.length > 0 && (
        <section className="ne-section">
          <h2>父子主题</h2>
          <p className="ne-hint">活跃主题按近 52 周周度超额收益的相关性自动归组（相关 ≥ 0.7），组内热度排名分最高的当父主题。</p>
          <ul className="ne-list">{data.clusters.map(c => <li key={c.leader}><b>{nameOf.get(c.leader) ?? c.leader}</b>：{c.members.filter(m => m !== c.leader).map(m => nameOf.get(m) ?? m).join('、')}</li>)}</ul>
        </section>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ 担忧中心

export function WorriesPanel({ data }: { data: NarrativeData }): JSX.Element {
  return (
    <div className="ne-panel">
      <p className="ne-hint">强度 = 指标在过去 5 年的百分位（市场有多担心）；「历史同档概率」= 过去在同一强度档位时，3 个月内坏结果真的发生的频率（实际风险）。两者常常不一致——这就是担忧层面的预期差。</p>
      <ul className="ne-worries">
        {data.worries.map(w => (
          <li key={w.id} className="ne-worry">
            <div className="ne-worry__head">
              <h3>{w.label}</h3>
              <span className={`ne-worry__status ne-worry__status--${w.status ?? 'steady'}`}>{w.statusLabel ?? '数据不足'}</span>
            </div>
            <p className="ne-worry__big"><b>{w.intensity ?? '—'}</b><small> / 100 · 4 周 {w.change4w != null ? `${w.change4w >= 0 ? '+' : ''}${w.change4w}` : '—'}</small></p>
            <IntensityLine values={w.history} label={`${w.label} 近 52 周强度`} />
            <dl className="ne-dl">
              <dt>指标</dt><dd>{w.indicator}（数据截至 {w.dataAsOf ?? '—'}）</dd>
              <dt>影响范围</dt><dd>{w.scope}</dd>
              <dt>实际风险</dt><dd>历史同档 {prob(w.actualRisk.probability)}（{w.actualRisk.sample} 周样本）vs 平时 {prob(w.actualRisk.baseRate)}</dd>
              <dt>证实条件</dt><dd>{w.confirm}</dd>
              <dt>证伪条件</dt><dd>{w.falsify}</dd>
              <dt>预计解除</dt><dd>{w.actualRisk.ongoingWeeks ? `高位已持续 ${w.actualRisk.ongoingWeeks} 周；历史高位持续中位数 ${w.actualRisk.episodeMedianWeeks ?? '—'} 周，约还剩 ${w.actualRisk.expectedWeeksLeft ?? '—'} 周` : '当前不在高位（< 70）'}</dd>
              <dt>受损主题</dt><dd>{w.exposure.hurt.map(x => `${x.name}（${x.corr}）`).join('、') || '—'}</dd>
              <dt>受益主题</dt><dd>{w.exposure.benefit.map(x => `${x.name}（${x.corr}）`).join('、') || '—'}</dd>
              {w.polymarket.length > 0 && <><dt>预测市场</dt><dd>{w.polymarket.map(p => <a key={p.url + p.label} href={p.url} target="_blank" rel="noopener noreferrer" className="ne-poly">{p.title} · {p.label} {prob(p.price)}</a>)}</dd></>}
            </dl>
          </li>
        ))}
      </ul>
      <section className="ne-section">
        <h2>板块担忧（自动发现）</h2>
        <p className="ne-hint">13 周排名后 10%、相对高点回撤超 15%、量能放大的概念：市场在用脚投票，原因要自己去查新闻与公告。</p>
        {data.sectorWorries.length === 0 ? <p className="ne-empty">本周没有放量下跌的板块。</p> : (
          <TableWrap label="板块担忧">
            <table className="ne-table">
              <thead><tr><th>板块</th><th>担忧</th><th>风险</th><th>13 周</th><th>距高点</th><th>量能</th><th>趋势</th></tr></thead>
              <tbody>{data.sectorWorries.map(s => (
                <tr key={s.code}><td>{s.name}</td><td className="ne-num">{s.worry}</td><td className="ne-num">{s.risk}</td><td><Pct value={s.ex13} /></td><td><Pct value={s.dd} /></td><td className="ne-num">{s.vr.toFixed(2)}</td><td>{WORRY_TREND[s.trend]}</td></tr>
              ))}</tbody>
            </table>
          </TableWrap>
        )}
      </section>
    </div>
  )
}

// ------------------------------------------------------------------ 预期差中心

const GAP_ORDER: GapKind[] = ['underGrowth', 'overRisk', 'overGrowth', 'underRisk']
export function GapsPanel({ data }: { data: NarrativeData }): JSX.Element {
  const byCode = useMemo(() => new Map(data.themes.map(t => [t.code, t])), [data.themes])
  return (
    <div className="ne-panel">
      <p className="ne-hint">这里没看公司财报。「证据」只是看涨得稳不稳。每个象限历史上判断对了几次，见卡片底部的样本外命中率。</p>
      <div className="ne-quadrants">
        {GAP_ORDER.map(k => {
          const rule = data.rules.gap[k]
          const st = oosHit(data.backtest.oos, `gap.${k}`, rule.horizon)
          return (
            <section key={k} className={`ne-quad ne-quad--${rule.direction > 0 ? 'opp' : 'risk'}`}>
              <h2>{rule.label} → {rule.outcome}</h2>
              <p className="ne-hint">{rule.desc}</p>
              {data.gaps[k].length === 0 ? <p className="ne-empty">本周没有。</p> : (
                <ol className="ne-quad__list">{data.gaps[k].map(c => { const t = byCode.get(c); return t ? <li key={c}>{t.name} <StateBadge state={t.state} /> <small>定价 {t.scores.pricing} · 持续性 {t.scores.support} · 13 周 {pct(t.ex13)}</small></li> : null })}</ol>
              )}
              <p className="ne-quad__stat">{st ? `样本外：${st.n} 次判断，${HORIZON_TEXT(rule.horizon)}${rule.direction > 0 ? '跑赢' : '跑输'}的比例 ${prob(st.hitRate)}，平均${rule.direction > 0 ? '超额' : '少赚'} ${pct(st.avgSignedExcess)}` : '样本外暂无足够判断'}</p>
            </section>
          )
        })}
      </div>
    </div>
  )
}
const HORIZON_TEXT = (h: number): string => ({ 1: '1 周', 4: '1 个月', 13: '3 个月', 26: '6 个月', 52: '1 年' } as Record<number, string>)[h] ?? `${h} 周`

// ------------------------------------------------------------------ 未来预测

function ForecastRow({ f, today }: { f: Forecast; today: string }): JSX.Element {
  return (
    <li className="ne-forecast">
      <div className="ne-forecast__head">
        <span className="ne-kind">{kindLabel(f.kind, f.direction)}</span>
        <b>{f.subject}</b>
        <span className="ne-conf" title={`此前 ${f.calibN} 次同类判断的收缩命中率`}>置信度 {prob(f.confidence)}<small>（{f.calibN} 次）</small></span>
      </div>
      <p className="ne-forecast__claim">{f.claim}</p>
      <p className="ne-forecast__meta"><b>依据：</b>{f.basis}</p>
      <p className="ne-forecast__meta"><b>验证时间：</b>{f.verifyDate} · <b>失效条件：</b>{f.invalidation}{f.outcome || f.verifyDate <= today ? ` · ${outcomeText(f.outcome, f.verifyDate, today)}` : ''}</p>
    </li>
  )
}

export function ForecastPanel({ data, today }: { data: NarrativeData; today: string }): JSX.Element {
  const [h, setH] = useState<string>('4')
  const items: TabItem<string>[] = data.rules.horizons.map(x => ({ id: String(x), label: `${HORIZON_TEXT(x)} ${data.forecasts.filter(f => f.horizon === x).length}` }))
  const rows = data.forecasts.filter(f => String(f.horizon) === h)
  return (
    <div className="ne-panel">
      <p className="ne-hint">本周（{data.week}{data.weekComplete ? '' : '，未收完'}）按规则生成的预测。置信度只用「此前已到期」的同类预测校准，从 50% 起步；周末收盘后冻结进台账，不再改动，到期在「回测中心 → 实时验证」结算。</p>
      <Segmented items={items} value={h} onChange={setH} label="预测周期" />
      {rows.length === 0 ? <p className="ne-empty">这个周期本周没有预测。</p> : <ul className="ne-forecasts">{rows.map(f => <ForecastRow key={f.id} f={f} today={today} />)}</ul>}
    </div>
  )
}

// ------------------------------------------------------------------ 历史时间轴

export function TimelinePanel({ data }: { data: NarrativeData }): JSX.Element {
  const years = [...new Set(data.timeline.map(t => t.month.slice(0, 4)))].reverse()
  const [year, setYear] = useState(years[0] ?? '')
  const labelOf = useMemo(() => new Map(data.worries.map(w => [w.id, w.label])), [data.worries])
  const rows = data.timeline.filter(t => t.month.startsWith(year)).reverse()
  return (
    <div className="ne-panel">
      <p className="ne-hint">每月最后一周的回放快照：当时最强的主题、刚冒头的主题、强度过 70 的担忧。全部只用当时之前的数据算出。</p>
      <Segmented items={years.map(y => ({ id: y, label: y }))} value={year} onChange={setYear} label="年份" />
      <ol className="ne-timeline">
        {rows.map(t => (
          <li key={t.month}>
            <h3>{t.month}</h3>
            <p><span className="ne-tl-tag">核心</span>{t.top.join('、') || '—'}</p>
            <p><span className="ne-tl-tag ne-tl-tag--new">萌芽</span>{t.emerging.join('、') || '—'}</p>
            <p><span className="ne-tl-tag ne-tl-tag--worry">担忧</span>{t.worries.map(w => `${labelOf.get(w.id) ?? w.id} ${w.intensity}`).join('、') || '无高位担忧'}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ------------------------------------------------------------------ 回测中心

function StatsTable({ rows, caption }: { rows: StatRow[]; caption: string }): JSX.Element {
  return (
    <TableWrap label={caption}>
      <table className="ne-table">
        <caption>{caption}</caption>
        <thead><tr><th>类型</th><th>周期</th><th>次数</th><th title="同一主题在同一个预测周期窗口内的重复判断只算一次">独立次数</th><th>命中率</th><th>Brier</th><th>平均方向超额</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={`${r.kind}|${r.horizon}|${r.direction}`}><td>{kindLabel(r.kind, r.direction)}</td><td>{HORIZON_TEXT(r.horizon)}</td><td className="ne-num">{r.n}</td><td className="ne-num">{r.distinct}</td><td className={`ne-num ne-hit-${r.hitRate >= 0.55 ? 'good' : r.hitRate < 0.45 ? 'bad' : 'mid'}`}>{prob(r.hitRate)}</td><td className="ne-num">{r.brier}</td><td><Pct value={r.avgSignedExcess} /></td></tr>
        ))}</tbody>
      </table>
    </TableWrap>
  )
}

export function BacktestPanel({ data, today }: { data: NarrativeData; today: string }): JSX.Element {
  const b = data.backtest
  const p = b.portfolio
  return (
    <div className="ne-panel">
      <p className="ne-hint">按周回放 {b.from} → {b.to}（{b.weeks} 周），{b.predictions} 条预测已到期结算。{data.rules.splitDate.slice(0, 4)} 年以前是规则设计期，之后是样本外——看样本外那张表。回放不调用任何语言模型，所有读数只用当周及以前的数据。</p>
      <div className="ne-stats">
        <div><b>{prob(b.lead.coverage)} <small>vs 随机 {prob(b.lead.baseline)}</small></b><span>大行情起点附近被标出（{b.lead.flagged}/{b.lead.episodes}）</span></div>
        <div><b>{b.lead.lift} 倍</b><span>发现能力相对随机{b.lead.lift < 1.1 ? '：没有好于随机' : ''}</span></div>
        {p.oos && <div><b className={`ne-tone-${tone(p.oos.excessCagr)}`}>{pct(p.oos.excessCagr)}</b><span>机会组合样本外年化超额</span></div>}
        {p.oos && <div><b>{pct(p.oos.maxDd)}</b><span>样本外最大回撤（基准 {pct(p.oos.benchMaxDd)}）</span></div>}
      </div>
      <section className="ne-section">
        <h2>机会组合</h2>
        <p className="ne-hint">每周持有热度排名分最高的 10 个主题（剔除过热与结束），等权、周调仓、单边成本 0.1%。概念指数不能直接买，这是检验评分的工具，不是可执行策略。全程：年化 {pct(p.all?.cagr)} vs 基准 {pct(p.all?.benchCagr)}，最大回撤 {pct(p.all?.maxDd)} vs {pct(p.all?.benchMaxDd)}。</p>
        <EquityChart curve={b.curve} splitDate={data.rules.splitDate} />
        <p className="ne-hint">热度排名分的权重每 13 周按此前 52 次已实现的 13 周超额重选（只用已到期数据）：{b.variantLog.map(v => `${v.from} 起 ${v.variant}`).join('，')}。当前 {data.rules.currentVariant}（{data.rules.variants[data.rules.currentVariant]?.note}）。</p>
      </section>
      <section className="ne-section">
        <h2>预测准确率</h2>
        <StatsTable rows={b.oos} caption={`样本外（${data.rules.splitDate} 起）`} />
        <details className="ne-details"><summary>规则设计期（{data.rules.splitDate} 以前）</summary><StatsTable rows={b.design} caption="设计期" /></details>
      </section>
      <section className="ne-section">
        <h2>置信度校准（样本外）</h2>
        <p className="ne-hint">说 60% 的预测，实际应该大约 60% 命中；偏离越大，置信度越不可信。只统计此前已有 ≥ 20 次同类结算的预测。</p>
        <TableWrap label="置信度校准">
          <table className="ne-table"><thead><tr><th>置信度档</th><th>次数</th><th>平均置信度</th><th>实际命中</th></tr></thead>
            <tbody>{b.calibration.map(c => <tr key={c.bucket}><td>{Math.round(c.bucket * 100)}–{Math.round(c.bucket * 100) + 10}%</td><td className="ne-num">{c.n}</td><td className="ne-num">{prob(c.avgConfidence)}</td><td className="ne-num">{prob(c.hitRate)}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </section>
      <section className="ne-section">
        <h2>失败原因</h2>
        <ul className="ne-chips">{b.reasons.map(r => <li key={r.reason} className="ne-chip">{r.label} {r.n}</li>)}</ul>
        <details className="ne-details"><summary>最近 12 条未中的主题预测</summary><ul className="ne-forecasts">{b.recentMisses.map(f => <ForecastRow key={f.id} f={f} today={today} />)}</ul></details>
      </section>
      <section className="ne-section">
        <h2>发现提前量</h2>
        <p className="ne-hint">「大行情」事后定义为：从某周起未来 26 周相对中证全指的超额排进当周前 {Math.round(b.lead.window.top * 100)}%，且之前 26 周没进过。在行情开始前 {b.lead.window.before} 周到开始后 {b.lead.window.after} 周之间，引擎把它标成萌芽或验证就算发现。随机基线 = 同样窗口里任挑一个概念恰好被标出的概率。</p>
        <p>{b.lead.episodes} 段大行情里标出 {b.lead.flagged} 段（{prob(b.lead.coverage)}），随机基线 {prob(b.lead.baseline)}，{b.lead.lift < 1.1 ? '价格与成交量做的「萌芽」判断目前没有好于随机——提前发现新主题还要靠文本、产业与财报信息，这是目前最大的短板。' : `是随机的 ${b.lead.lift} 倍。`}在行情开始前就标出的占 {prob(b.lead.beforeStart)}；标出时间相对起点的中位数 {b.lead.medianLeadWeeks ?? '—'} 周（正数 = 提前）。</p>
        <ul className="ne-list">{b.lead.recent.slice().reverse().map(e => <li key={e.code + e.date}>{e.date} {e.name}（随后 26 周超额 {pct(e.fwd)}）：{e.lead != null ? (e.lead > 0 ? `提前 ${e.lead} 周标出` : e.lead === 0 ? '当周标出' : `晚 ${-e.lead} 周标出`) : '没有标出'}</li>)}</ul>
      </section>
      <section className="ne-section">
        <h2>实时验证</h2>
        <p className="ne-hint">每个完整周的预测冻结在 data-raw/narrative/ledger/，只写一次。这里结算的是冻结时的条款，与回放无关。</p>
        <p>台账 {data.live.files} 周、{data.live.predictions} 条，已结算 {data.live.resolved} 条{data.live.hitRate != null ? `，命中率 ${prob(data.live.hitRate)}` : '（还没有到期的）'}。</p>
        {data.live.stats.length > 0 && <StatsTable rows={data.live.stats} caption="实时台账" />}
        {data.live.recent.length > 0 && <details className="ne-details"><summary>最近冻结的 40 条</summary><ul className="ne-forecasts">{data.live.recent.map(f => <ForecastRow key={f.id} f={f} today={today} />)}</ul></details>}
      </section>
      <section className="ne-section">
        <h2>规则与口径</h2>
        <TableWrap label="生命周期判定规则">
          <table className="ne-table"><thead><tr><th>阶段</th><th>判定（按顺序取第一个满足的）</th></tr></thead>
            <tbody>{data.rules.lifecycle.map(r => <tr key={r.state}><td><StateBadge state={r.state} /></td><td>{r.desc}</td></tr>)}<tr><td><StateBadge state="dormant" /></td><td>以上都不满足</td></tr></tbody>
          </table>
        </TableWrap>
        <ul className="ne-list">
          <li>主题全集：同花顺概念指数（{data.catalogSize} 个，目录 {data.catalogUpdated ?? '—'} 更新）；新指数上线即视为新题材被市场命名，满 26 周才参与排名。</li>
          <li>幸存者偏差：同花顺列表只给现存概念，已撤销的概念拿不到，回放的命中率可能偏乐观；本站从现在起保留消失的概念。</li>
          <li>概念指数是否回填过上线前的历史无法逐一核实；起点以同花顺给出的首根周线为准。</li>
          <li>AI 历史知识污染：回放全程是写死的规则，不调用语言模型；规则由作者在 2026-12 写定，难免带着对 A 股历史的印象——所以单独报告 {data.rules.splitDate.slice(0, 4)} 年以后的表现，并以冻结台账的实时结果为准。</li>
          <li>评分权重：生命周期阈值、八项评分固定；只有「投资机会」在 4 组预先登记的权重里 walk-forward 挑选。改规则要升版本号（当前 {data.engine}），旧台账不重算。</li>
        </ul>
        <ul className="ne-sources">{data.sources.map(s => <li key={s.id}><span className={`ne-src ne-src--${s.kind}`}>{s.kind === 'fact' ? '事实' : s.kind === 'opinion' ? '观点' : '推断'}</span>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a> : s.label} · 可信度 {s.reliability}{s.asOf ? ` · ${s.asOf}` : ''}</li>)}</ul>
      </section>
    </div>
  )
}
