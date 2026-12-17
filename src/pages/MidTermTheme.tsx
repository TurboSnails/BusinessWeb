import InvestmentOutline from '../components/InvestmentOutline'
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
        <h1 className="visually-hidden">{theme.title}</h1>
        <p className="mt-subtitle">{theme.subtitle}</p>
        <p className="mt-meta">
          研究窗口 {theme.window} · 研究截至 {theme.asOf}
        </p>
      </header>
      <p className="mt-note" role="note">
        先看哪些事实会推翻主题判断，再查催化剂和相关公司。名单与评级反映研究时点的观点，最新假设和情景价请核对各公司研究页。
      </p>

      <InvestmentOutline label="题材研究目录" items={[
        { id: 'mt-thesis', label: '核心逻辑', group: '判断' },
        { id: 'mt-check', label: '跟踪与反证', group: '判断' },
        { id: 'mt-sectors', label: '产业细分', group: '产业与催化' },
        { id: 'mt-calendar', label: '催化日历', group: '产业与催化' },
        { id: 'mt-companies', label: '公司研究', group: '公司与资料' },
        { id: 'mt-more', label: '资料来源', group: '公司与资料' },
      ]} />
      <Section id="mt-thesis" title="核心逻辑">
        <p className="mt-thesis">{theme.thesis}</p>
      </Section>

      <div id="mt-check" className="mt-two">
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

      <Section id="mt-calendar" title="催化剂时间表">
        <Table
          label={`${theme.title}催化剂时间表`}
          head={['时间', '事件', '看什么']}
          rows={theme.catalysts.map((c) => [c.when, c.what, c.watch])}
        />
      </Section>

      <Section id="mt-companies" title="相关公司">
        <CompanyBoard theme={theme} />
        <p className="mt-valuation">
          <strong>研究时点估值　</strong>
          {theme.valuation}
        </p>
      </Section>

      <Section id="mt-more" title="其它入口">
        <LinkGrid items={theme.entries} label={`${theme.title}其它入口`} />
      </Section>

      <p className="mt-source">来源：{theme.source}</p>
    </Page>
  )
}

export default function MidTermTheme({ id }: { id: Theme['id'] }): JSX.Element {
  return <MidTermThemeView theme={midTermTheme(id)} />
}
