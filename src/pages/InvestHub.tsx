import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, BookOpen, Building2, Calculator, ChartLine, ChevronRight, Compass, FlaskConical, Layers, ListChecks, PieChart, Search, X, type LucideIcon } from 'lucide-react'
import SmartLink from '../components/SmartLink'
import { InkHero, Page } from '../components/ui'
import { INVEST_DESKS, SEARCHABLE_PAGES, searchPages } from '../data/siteMap'
import { OWNER_LINES, OWNER_SLOTS } from '../features/investment-plan/ownerPortfolio'
import { loadLocal } from '../features/candidates/store'
import '../styles/hub-pages.css'
import '../styles/invest-hub.css'

const icons: Record<string, LucideIcon> = {
  plan: PieChart, market: ChartLine, company: Building2, tools: Calculator,
  follow: ListChecks, funds: Layers, lab: FlaskConical, library: BookOpen,
}

const pages = new Map(SEARCHABLE_PAGES.map(page => [page.path, page]))
const searchable = INVEST_DESKS.flatMap(desk => desk.groups.flatMap(group => group.links.map(link => {
  const page = pages.get(link.path)
  return {
    ...page, path: link.path, label: link.label, group: desk.title + ' · ' + group.title,
    desc: [link.short, link.desc, page?.label].join(' '),
  }
}))).concat([{ ...pages.get('/invest/start')!, desc: '入门自测 新手 定投 从这里开始' }])

function Entry({ path, title, detail }: { path: string; title: string; detail?: string }) {
  return (
    <SmartLink to={path} className="inv-entry">
      <span><strong>{title}</strong><small>{detail}</small></span>
      <ArrowUpRight size={16} aria-hidden="true" />
    </SmartLink>
  )
}

export default function InvestHub(): JSX.Element {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  const query = params.get('q') ?? ''
  const [mine] = useState(() => { try { return loadLocal().length } catch { return 0 } })
  const groupId = hash === '#invest-annex-title' ? 'verify' : hash.replace(/^#invest-/, '')
  const desk = INVEST_DESKS.find(d => d.groups.some(g => g.id === groupId))
    ?? INVEST_DESKS.find(d => d.id === params.get('section')) ?? INVEST_DESKS[0]
  const results = query.trim() ? searchPages(query, searchable) : null
  const navigate = useNavigate()
  function filter(q: string) {
    const next = new URLSearchParams({ section: desk.id })
    if (q) next.set('q', q)
    navigate({ search: next.toString() }, { replace: true, preventScrollReset: true })
  }

  return (
    <Page className="hub-page invest-hub">
      <InkHero variant="sub" artwork="invest" title="投资"
        line="从我的持仓开始复盘。"
        hand="看看今天的盈亏来自哪里，再对照持仓理由和仓位规则。"
        acts={<>
          <Link to="/invest/my-plan" className="ss-btn ss-btn--primary">我的持仓 <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link to="/invest/strategy" className="ss-btn ss-btn--ghost">综合策略</Link>
        </>}
      />
      <nav className="hub-shortcuts ui-tones" aria-label="投资快捷入口">
        <Link to="/invest/start"><Compass aria-hidden="true" />入门自测<ChevronRight aria-hidden="true" /></Link>
        <Link to="/research-notes"><Building2 aria-hidden="true" />公司查询<ChevronRight aria-hidden="true" /></Link>
        <Link to="/candidates"><ListChecks aria-hidden="true" />候选池{mine > 0 && ' · ' + mine}<ChevronRight aria-hidden="true" /></Link>
        <Link to="/earnings"><ChartLine aria-hidden="true" />财报日历<ChevronRight aria-hidden="true" /></Link>
      </nav>
      <div className="inv-desk">
        <nav className="inv-rail" aria-label="投资分类">
          {INVEST_DESKS.map(d => {
            const Icon = icons[d.id]
            return <Link key={d.id} to={'?section=' + d.id} preventScrollReset aria-label={d.title} aria-current={!results && desk === d ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" /><span>{d.title}</span><b>{d.compact}</b><ChevronRight size={15} aria-hidden="true" />
            </Link>
          })}
        </nav>
        <div className="inv-body">
          <div className="inv-head">
            <h2>{results ? '搜索结果' : desk.title}</h2>
            <div className="inv-search">
              <Search size={17} aria-hidden="true" />
              <input type="search" placeholder="搜索全部投资页面" aria-label="搜索全部投资页面" value={query} onChange={e => filter(e.target.value)} />
              {query && <button type="button" aria-label="清空搜索" onClick={() => filter('')}><X size={16} /></button>}
            </div>
          </div>
          {results ? <>
            <p role="status">{results.length ? '找到 ' + results.length + ' 个入口' : '没有找到匹配的页面，试试公司、估值或 ETF。'}</p>
            <div className="inv-list">
              {results.map(r => <Entry key={r.path} path={r.path} title={r.label} detail={r.group} />)}
            </div>
          </> : <>
            <p>{desk.question}</p>
            {desk.groups.map(group => {
              const body = <>
                {group.hint && <p>{group.hint}</p>}
                <div className="inv-list">
                  {group.links.map(l => l.path === '/invest/my-plan' ? (
                    <Link key={l.path} to={l.path} className="inv-entry inv-holdings">
                      <PieChart size={24} aria-hidden="true" />
                      <span><strong>{l.label}</strong><small>{l.short}</small></span>
                      <span className="inv-holdings__count">模拟组合 · {OWNER_SLOTS.length} 个已配置仓位 · {OWNER_LINES.length} 只证券</span>
                      <ArrowRight size={19} aria-hidden="true" />
                    </Link>
                  ) : <Entry key={l.path} path={l.path} title={l.label} detail={l.short} />)}
                </div>
              </>
              return <section key={group.id} id={'invest-' + group.id} className="inv-group">
                {group.collapsed
                  ? <details open={group.id === groupId}><summary>{group.title} · {group.links.length} 项</summary>{body}</details>
                  : <><h3>{group.title}</h3>{body}</>}
              </section>
            })}
          </>}
        </div>
      </div>
    </Page>
  )
}
