import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '../components/ui'
import { midTermTheme, type MidTermTheme as Theme, type ThemeLink } from '../data/midTermThemes'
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
        <Table
          label={`${theme.title}相关公司`}
          head={['公司', '评级', '要点', '研究页']}
          rows={theme.companies.map((c) => [
            <span key="n">
              <strong>{c.name}</strong> <span className="mt-code">{c.code}</span>
            </span>,
            c.rating,
            c.note,
            c.to ? (
              <Link key="l" to={c.to} aria-label={`${c.name}的公司分析`}>
                公司分析 →
              </Link>
            ) : (
              '—'
            ),
          ])}
        />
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
