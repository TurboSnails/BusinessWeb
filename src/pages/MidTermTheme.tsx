import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '../components/ui'
import { midTermTheme, type MidTermTheme as Theme, type ThemeCompany, type ThemeLink } from '../data/midTermThemes'
import { RATING_GROUP_ORDER, ratingGroup, type RatingGroup } from '../features/research/rating'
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

function Table({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }): JSX.Element {
  return (
    <div className="mt-table ui-table-wrap" role="region" aria-label={label} tabIndex={0}>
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
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="mt-section" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** 每组的颜色、记号和大白话：颜色只是辅助，记号与文字也能区分（色弱、黑白打印都能读） */
const GROUP_INFO: Record<RatingGroup, { name: string; mark: string; hint: string }> = {
  priority: { name: '优先关注', mark: '★', hint: '研究认为现在就值得重点看。' },
  hold: { name: '可以拿着', mark: '✓', hint: '已经有的可以继续拿，但不急着加仓。' },
  conditional: { name: '到条件再考虑', mark: '◎', hint: '价格或经营数据到了研究写的门槛，才考虑动手；没到就等。' },
  pricey: { name: '好公司，现在太贵', mark: '◐', hint: '生意不错，但现价已经把好消息算进去了，等回调。' },
  watch: { name: '先看着', mark: '○', hint: '还缺证据或估值不划算，放进观察清单跟踪就好。' },
  risky: { name: '风险大，只当彩票', mark: '△', hint: '可能大涨也可能归零，要买就小到亏光也不心疼。' },
  avoid: { name: '回避', mark: '✕', hint: '研究不建议碰，原因写在每家的要点里。' },
  unrated: { name: '未估值', mark: '·', hint: '还没有估值结论。' },
}

function CompanyBoard({ theme }: { theme: Theme }): JSX.Element {
  const groups = RATING_GROUP_ORDER.map((g) => ({ g, items: theme.companies.filter((c) => ratingGroup(c.rating) === g) })).filter((x) => x.items.length > 0)
  const card = (c: ThemeCompany, g: RatingGroup) => (
    <li key={`${c.name}-${c.code}`} className="mt-co" data-group={g}>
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
      <p className="mt-board__lead">
        这 {theme.companies.length} 家里，
        {groups.map(({ g, items }, i) => (
          <span key={g}>
            {i > 0 && '，'}
            <a href={`#mt-group-${theme.id}-${g}`} className="mt-board__count" data-group={g}>
              <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {GROUP_INFO[g].name} {items.length} 家
            </a>
          </span>
        ))}
        。颜色和记号只帮你快速扫一眼，具体结论以每家的要点和公司分析为准。
      </p>
      {groups.map(({ g, items }) => (
        <section key={g} className="mt-group" id={`mt-group-${theme.id}-${g}`} aria-label={`${GROUP_INFO[g].name}（${items.length} 家）`}>
          <h3 className="mt-group__title" data-group={g}>
            <span className="mt-group__mark" aria-hidden="true">{GROUP_INFO[g].mark}</span>
            {GROUP_INFO[g].name}
            <small>{items.length} 家 · {GROUP_INFO[g].hint}</small>
          </h3>
          <ul className="mt-cos">{items.map((c) => card(c, g))}</ul>
        </section>
      ))}
    </div>
  )
}

export function MidTermThemeView({ theme }: { theme: Theme }): JSX.Element {
  return (
    <Page className="mt-page" variant="reading">
      <header className="mt-head">
        <span className="mt-kicker">中线题材</span>
        <h1>{theme.title}</h1>
        <p className="mt-subtitle">{theme.subtitle}</p>
        <p className="mt-meta">
          持有窗口 {theme.window} · 截至 {theme.asOf}
        </p>
      </header>
      <p className="mt-note" role="note">
        中线题材是跟踪清单和入口：看催化剂何时出现、指标是否兑现、价格是否到研究门槛。不是买入清单；评级与情景价以各公司研究页为准，主题仓位只放主动额度。
      </p>

      <Section title="核心逻辑">
        <p className="mt-thesis">{theme.thesis}</p>
      </Section>

      <Section title="细分方向">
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

      <Section title="催化剂时间表">
        <Table
          label={`${theme.title}催化剂时间表`}
          head={['时间', '事件', '看什么']}
          rows={theme.catalysts.map((c) => [c.when, c.what, c.watch])}
        />
      </Section>

      <div className="mt-two">
        <Section title="跟踪指标">
          <ul className="mt-list">
            {theme.indicators.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Section>
        <Section title="失效条件">
          <ul className="mt-list">
            {theme.invalidation.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title="相关公司">
        <CompanyBoard theme={theme} />
        <p className="mt-valuation">
          <strong>估值现状：</strong>
          {theme.valuation}
        </p>
      </Section>

      <Section title="其它入口">
        <LinkGrid items={theme.entries} label={`${theme.title}其它入口`} />
      </Section>

      <p className="mt-source">来源：{theme.source}</p>
    </Page>
  )
}

export default function MidTermTheme({ id }: { id: Theme['id'] }): JSX.Element {
  return <MidTermThemeView theme={midTermTheme(id)} />
}
