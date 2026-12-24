import InvestmentOutline from '../components/InvestmentOutline'
import { useState, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Page } from '../components/ui'
import { midTermTheme, type MidTermTheme as Theme, type ThemeCompany, type ThemeLink } from '../data/midTermThemes'
import { RATING_GROUP_ORDER, type RatingGroup } from '../features/research/rating'
import { briefs, companyAnchor, eventDay, matchesCompany } from '../features/mid-term/briefs'
import { OUTCOME_DAY, outcomeOf, settled } from '../features/mid-term/outcomes'
import { localDay } from '../utils/date'
import { REVIEW_DAY, review, reviewLabel, type Review } from '../features/mid-term/review'
import { useMonitor } from '../features/mid-term/useMonitor'
import ThemeNews from '../features/finance-news/ThemeNews'
import '../styles/mid-term.css'

function LinkGrid({ items, label }: { items: ThemeLink[]; label: string }): JSX.Element {
  return (
    <ul className="mt-links" aria-label={label}>
      {items.map((l) => (
        <li key={l.to}>
          <Link to={l.to} className="mt-link">
            <span className="mt-link__title">
              {l.label} <ArrowRight size={14} aria-hidden="true" />
            </span>
            <span className="mt-link__desc">{l.desc}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Table({ label, head, rows, events }: { /** 每行对应的事件序号，用来定位 */ events?: number[]; label: string; head: string[]; rows: ReactNode[][] }): JSX.Element {
  const { hash } = useLocation()
  return (
    <div className="mt-table" role="region" aria-label={label}>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} id={events ? `mt-event-${events[i]}` : undefined} data-target={events && hash === `#mt-event-${events[i]}` || undefined}>
              {row.map((cell, j) => (
                <td key={j} data-label={events && j === 2 ? '看什么' : head[j]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }): JSX.Element {
  return (
    <section id={id} className="mt-section" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** 每组的颜色、记号和大白话：颜色只是辅助，记号与文字也能区分（色弱、黑白打印都能读） */
const GROUP_INFO: Record<RatingGroup, { name: string; mark: string; hint: string }> = {
  priority: { name: '重点研究', mark: '★', hint: '优先核对增长假设与估值。' },
  hold: { name: '持有逻辑跟踪', mark: '✓', hint: '对照原有判断，检查基本面和风险是否变化。' },
  conditional: { name: '等待条件兑现', mark: '◎', hint: '核对研究设定的价格或经营门槛。' },
  pricey: { name: '估值偏高', mark: '◐', hint: '检查价格中已经计入了多少增长预期。' },
  watch: { name: '继续观察', mark: '○', hint: '关键证据或估值依据仍需补充。' },
  risky: { name: '高不确定性', mark: '△', hint: '结果分布很宽，需评估本金全部损失的可能性。' },
  avoid: { name: '回避', mark: '✕', hint: '原研究列出的风险尚未解除。' },
  unrated: { name: '等待证据', mark: '—', hint: '需补充独立报价或事件证据。' },
}

function ReviewCard({ item, original, asOf }: { item: Review; original: ThemeCompany; asOf: string }) {
  const { primary, others, reason, source, model, anchor } = item
  const pct = (v: number) => (v * 100).toFixed(1) + '%'
  return <>
    {primary && <p className="mt-price">复核时 <b>{primary.currency} {primary.value}</b> · {primary.date}{others.length > 0 && ' · ' + primary.code}</p>}
    <strong className="mt-line" data-met={item.reached}>{reviewLabel(item)}</strong>
    <p className="mt-co__note">{reason}</p>
    <details className="mt-basis">
      <summary>报价、模型与原评级</summary>
      {primary && [primary, ...others].map(q => <p key={q.code}>
        <a href={q.url} target="_blank" rel="noreferrer">{q.source} · {q.code} ↗</a> {q.currency} {q.value}<br/>{q.time.replace('T', ' ')}
      </p>)}
      {model && primary && <>
        <p>{anchor || '原情景 ' + asOf} · {primary.currency}<br/>
          悲观 {model.bear} / 基准 {model.base}{model.bull !== undefined && ' / 乐观 ' + model.bull}</p>
        <p>相对报价，悲观 {pct(model.downside)}，基准 {pct(model.upside)}。2∶1 价格线 {model.threshold.toFixed(2)}。</p>
      </>}
      {source && <a href={source} target="_blank" rel="noreferrer">查阅公司披露 ↗</a>}
      <p>原评级 · {asOf} · {original.rating}</p><p>{original.note}</p>
    </details>
  </>
}

function CompanyBoard({ theme }: { theme: Theme }): JSX.Element {
  const { hash } = useLocation()
  const { pending, data } = useMonitor()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RatingGroup | ''>('')
  const records = theme.companies.map(c => ({ c, item: review(theme.id, c) }))
  const groups = RATING_GROUP_ORDER.map((g) => ({ g, items: records.filter(({ item }) => item.group === g) })).filter((x) => x.items.length > 0)
  const visible = groups.filter(({ g }) => !filter || filter === g)
    .map(({ g, items }) => ({ g, items: items.filter(({ c }) => matchesCompany(c, query)) }))
    .filter(({ items }) => items.length)
  const count = visible.reduce((total, { items }) => total + items.length, 0)
  const card = ({ c, item }: typeof records[number], g: RatingGroup) => {
    const reminder = pending.find(a => a.topic === theme.id && a.code === c.code)
    const quote = item.primary && data?.quotes[item.primary.code]
    return (
    <li key={`${c.name}-${c.code}`} id={companyAnchor(c.code)} data-target={hash === '#' + companyAnchor(c.code) || undefined} className="mt-co" data-group={g}>
      <div className="mt-co__head">
        <strong className="mt-co__name">{c.name}</strong>
        <span className="mt-code">{c.code}</span>
      </div>
      <span className="mt-co__rating" data-group={g}>
        <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {item.changed && c.rating + ' → '}{item.rating}
      </span>
      {reminder && <Link className="mt-reminder" to={'/invest?section=midterm&view=review&topic=' + theme.id + '&find=' + encodeURIComponent(c.code)}>
        待复核 · {reminder.title} →
      </Link>}
      {quote && item.primary && quote.day > item.primary.date && <p className="mt-price">跟踪报价 {item.primary.currency} {quote.value} · {quote.day}</p>}
      <ReviewCard item={item} original={c} asOf={theme.asOf.slice(0,10)}/>
      {c.to && (
        <Link to={c.to} className="mt-co__link" aria-label={`${c.name}的公司分析`}>
          公司分析 →
        </Link>
      )}
    </li>
    )
  }
  return (
    <div className="mt-board" role="region" aria-label={`${theme.title}相关公司`}>
      <div className="mt-search">
        <input type="search" aria-label="筛选相关公司" placeholder="输入公司名或代码" value={query} onChange={e => setQuery(e.target.value)} />
        <span role="status">{count ? `${count} / ${theme.companies.length} 条` : '没有匹配的公司'}</span>
        {(filter || query) && <button type="button" onClick={() => { setFilter(''); setQuery('') }}>清空筛选</button>}
      </div>
      <div className="mt-board__lead" role="group" aria-label="按研究评级筛选">
        <button type="button" className="mt-board__count" aria-pressed={!filter} onClick={() => setFilter('')}>全部</button>
        {groups.map(({ g, items }) => (
          <button key={g} type="button" className="mt-board__count" data-group={g} aria-pressed={filter === g}
            onClick={() => setFilter(filter === g ? '' : g)}>
            <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {GROUP_INFO[g].name} {items.length}
          </button>
        ))}
      </div>
      {visible.map(({ g, items }) => (
        <section key={g} className="mt-group" id={`mt-group-${theme.id}-${g}`} aria-label={`${GROUP_INFO[g].name}（${items.length} 条）`}>
          <h3 className="mt-group__title" data-group={g}>
            <span className="mt-group__mark" aria-hidden="true">{GROUP_INFO[g].mark}</span>
            {GROUP_INFO[g].name}
            <small>{items.length} 条 · {GROUP_INFO[g].hint}</small>
          </h3>
          <ul className="mt-cos">{items.map((c) => card(c, g))}</ul>
        </section>
      ))}
    </div>
  )
}

export function MidTermThemeView({ theme }: { theme: Theme }): JSX.Element {
  const brief = briefs[theme.id]
  const today = localDay()
  const ratings = theme.companies.map(c => review(theme.id, c))
  const done = theme.catalysts.filter(c => settled(theme.id, c.what)).length
  // 有结果的放最前，其次是后来补充的，其余按原顺序
  const rank = (i: number) => outcomeOf(theme.id, theme.catalysts[i].what) ? 0 : theme.catalysts[i].added ? 1 : 2
  const order = theme.catalysts.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b)
  return (
    <Page className="mt-page" variant="reading">
      <header className="mt-head">
        <h1>{theme.title}</h1>
        <p className="mt-meta">原研究 {theme.asOf} <span>观察期 {theme.window}</span></p>
      </header>
      <InvestmentOutline label="题材研究目录" items={[
        { id: 'mt-thesis', label: '判断' },
        { id: 'mt-check', label: '指标与风险' },
        { id: 'mt-calendar', label: '事件' },
        { id: 'mt-news', label: '新闻' },
        { id: 'mt-companies', label: '公司' },
        { id: 'mt-sectors', label: '产业' },
        { id: 'mt-more', label: '资料' },
      ]} />
      <section id="mt-thesis" className="mt-brief" aria-label="核心逻辑">
        <h2>{brief.focus}</h2>
        <p><strong>重点跟踪</strong>{brief.watch}</p>
        <p className="mt-risk"><strong>风险条件</strong>{brief.risk}</p>
        <a className="mt-review-jump" href="#mt-companies">评级复核 {REVIEW_DAY} · {ratings.filter(x => x.changed).length} 条调整 · {ratings.filter(x => x.reached).length} 条价格达线 ↓</a>
        <details>
          <summary>查看原研究判断 · {theme.asOf.slice(0,10)}</summary>
          <p className="mt-thesis">{theme.thesis}</p>
        </details>
      </section>
      <div id="mt-check" className="mt-two">
        {[{ title: '跟踪指标', items: theme.indicators }, { title: '失效条件', items: theme.invalidation }].map(({ title, items }) =>
          <Section key={title} title={title}>
            <ul className="mt-list">{items.slice(0, 2).map(t => <li key={t}>{t}</li>)}</ul>
            {items.length > 2 && <details>
              <summary>其余 {items.length - 2} 条{title}</summary>
              <ul className="mt-list">{items.slice(2).map(t => <li key={t}>{t}</li>)}</ul>
            </details>}
          </Section>)}
      </div>

      <Section id="mt-calendar" title="催化剂时间表">
        <p className="mt-meta">
          原研究列出 {theme.catalysts.filter(c => !c.added).length} 项计划，时间与结果以正式公告为准。
          {done > 0 && <span>已有结果 {done} 项，核对到 {OUTCOME_DAY}。结果只作记录，不改评级。</span>}
        </p>
        <Table
          events={order}
          label={`${theme.title}催化剂时间表`}
          head={['时间', '事件', done ? '结果，或者看什么' : '看什么']}
          rows={order.map(i => {
            const c = theme.catalysts[i]
            const day = eventDay(c.when, theme.asOf)
            const result = outcomeOf(theme.id, c.what)
            return [
              <strong key="date">{day ?? c.when}
                {result ? <small className="mt-past" data-done={settled(theme.id, c.what)}>{result.early ? (day && day < today ? '日期已过，待核对' : '有新进展') : result.waiting ? '过期了，还没公布' : '已有结果'}</small>
                  : c.added ? <small className="mt-past">{Number(c.added.slice(5, 7))}-{c.added.slice(8, 10)} 补充</small>
                    : day && day < today && <small className="mt-past">日期已过，待核对</small>}
              </strong>,
              c.what,
              result ? <div key="result" className="mt-outcome">
                <p>{result.text}</p>
                <p><b>对判断的影响</b>{result.so}</p>
                <p className="mt-outcome__src">出处 {result.sources.map(s => <a key={s.href} href={s.href} target="_blank" rel="noreferrer">{s.label} ↗</a>)}</p>
                <details><summary>原计划看什么</summary>{c.watch}</details>
              </div> : c.watch,
            ]
          })}
        />
      </Section>

      <Section id="mt-news" title="本周相关新闻">
        <ThemeNews theme={theme.id} />
      </Section>

      <Section id="mt-companies" title="相关公司">
        <p className="mt-meta">复核 {REVIEW_DAY} · 供应商最后报价见各条记录。沿用原题材模型，按交易币种复算。仅供研究参考，不构成个人投资建议。</p>
        <details className="mt-rules"><summary>评级与 2∶1 价格线怎么算？</summary>
          <p>基准上涨空间 ÷ 悲观下跌空间。价格线为（基准价 + 2 × 悲观价）÷ 3。股价超出两者之间的区间时不报比例。距悲观价的下行不足或等于 5% 时，分母过小，单列待复核。</p>
          <p>达线仅供筛查，经营、财报和政策条件仍须验证。调整按评级分组变化统计。标有公司披露的记录已补充经营依据，其余沿用原研究假设。情景价为敏感性测算，悲观价不代表保底。</p>
        </details>
        <CompanyBoard key={theme.id} theme={theme} />
        <details className="mt-valuation"><summary>历史估值说明 · {theme.asOf.slice(0,10)}</summary>{theme.valuation}</details>
      </Section>

      <Section id="mt-sectors" title="细分方向">
        <LinkGrid items={theme.directions} label={`${theme.title}细分方向`} />
      </Section>

      {theme.layers && (
        <Section title="分层观点">
          <Table
            label={`${theme.title}分层观点`}
            head={['产业层', '观点', '主要依据', '改判条件']}
            rows={theme.layers.map((l) => [
              <strong key="n">{l.name}</strong>,
              <span key="s" className={`mt-stance mt-stance--${l.stance === '偏多' ? 'up' : l.stance === '偏空' ? 'down' : 'flat'}`}>
                {l.stance}
              </span>,
              l.reason,
              l.flip,
            ])}
          />
        </Section>
      )}

      <Section id="mt-more" title="资料与延伸阅读">
        <LinkGrid items={theme.entries} label={`${theme.title}其它入口`} />
      </Section>

      <p className="mt-source">来源：{theme.source}</p>
    </Page>
  )
}

export default function MidTermTheme({ id }: { id: Theme['id'] }): JSX.Element {
  return <MidTermThemeView theme={midTermTheme(id)} />
}
