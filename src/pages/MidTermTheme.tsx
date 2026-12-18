import InvestmentOutline from '../components/InvestmentOutline'
import { useState, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Page } from '../components/ui'
import { midTermTheme, type MidTermTheme as Theme, type ThemeCompany, type ThemeLink } from '../data/midTermThemes'
import { RATING_GROUP_ORDER, ratingGroup, type RatingGroup } from '../features/research/rating'
import { briefs, companyAnchor, eventDay, matchesCompany } from '../features/mid-term/briefs'
import { localDay } from '../utils/date'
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

function Table({ label, head, rows, events }: { events?: boolean; label: string; head: string[]; rows: ReactNode[][] }): JSX.Element {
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
            <tr key={i} id={events ? `mt-event-${i}` : undefined} data-target={events && hash === `#mt-event-${i}` || undefined}>
              {row.map((cell, j) => (
                <td key={j} data-label={head[j]}>{cell}</td>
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
  unrated: { name: '暂无评级', mark: '—', hint: '仅列出产业关联，尚无独立研究评级。' },
}

function CompanyBoard({ theme }: { theme: Theme }): JSX.Element {
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RatingGroup | ''>('')
  const groups = RATING_GROUP_ORDER.map((g) => ({ g, items: theme.companies.filter((c) => ratingGroup(c.rating) === g) })).filter((x) => x.items.length > 0)
  const visible = groups.filter(({ g }) => !filter || filter === g)
    .map(({ g, items }) => ({ g, items: items.filter(c => matchesCompany(c, query)) }))
    .filter(({ items }) => items.length)
  const count = visible.reduce((total, { items }) => total + items.length, 0)
  const card = (c: ThemeCompany, g: RatingGroup) => (
    <li key={`${c.name}-${c.code}`} id={companyAnchor(c.code)} data-target={hash === '#' + companyAnchor(c.code) || undefined} className="mt-co" data-group={g}>
      <div className="mt-co__head">
        <strong className="mt-co__name">{c.name}</strong>
        <span className="mt-code">{c.code}</span>
      </div>
      <span className="mt-co__rating" data-group={g}>
        <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {c.rating}
      </span>
      <p className="mt-co__note">{c.note}</p>
      {c.to && (
        <Link to={c.to} className="mt-co__link" aria-label={`${c.name}的公司分析`}>
          公司分析 →
        </Link>
      )}
    </li>
  )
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
  return (
    <Page className="mt-page" variant="reading">
      <header className="mt-head">
        <h1>{theme.title}</h1>
        <p className="mt-meta">研究截至 {theme.asOf} <span>观察期 {theme.window}</span></p>
      </header>
      <InvestmentOutline label="题材研究目录" items={[
        { id: 'mt-thesis', label: '判断' },
        { id: 'mt-check', label: '指标与风险' },
        { id: 'mt-calendar', label: '事件' },
        { id: 'mt-companies', label: '公司' },
        { id: 'mt-sectors', label: '产业' },
        { id: 'mt-more', label: '资料' },
      ]} />
      <section id="mt-thesis" className="mt-brief" aria-label="核心逻辑">
        <h2>{brief.focus}</h2>
        <p><strong>重点跟踪</strong>{brief.watch}</p>
        <p className="mt-risk"><strong>风险条件</strong>{brief.risk}</p>
        <details>
          <summary>查看完整研究判断</summary>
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
        <p className="mt-meta">原研究列出 {theme.catalysts.length} 项计划，时间与结果以正式公告为准。</p>
        <Table
          events
          label={`${theme.title}催化剂时间表`}
          head={['时间', '事件', '看什么']}
          rows={theme.catalysts.map(c => {
            const day = eventDay(c.when, theme.asOf)
            return [
              <strong key="date">{day ?? c.when}{day && day < today && <small className="mt-past">日期已过，待核对</small>}</strong>,
              c.what, c.watch,
            ]
          })}
        />
      </Section>

      <Section id="mt-companies" title="相关公司">
        <p className="mt-meta">评级和估值截至 {theme.asOf}。最新价格与假设请查公司分析。</p>
        <CompanyBoard key={theme.id} theme={theme} />
        <p className="mt-valuation">
          <strong>研究时点估值　</strong>
          {theme.valuation}
        </p>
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
