import { ArrowRight, Bot, CalendarDays, Car, Columns3, Cpu, Dna, Microscope, Search, Sparkles } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { MID_TERM_THEMES as themes } from '../../data/midTermThemes'
import { localDay } from '../../utils/date'
import { ratingGroup } from '../research/rating'
import { briefs, companyAnchor, eventDay, matchesCompany } from './briefs'
import './topic-desk.css'

const views = [
  { id: '', text: '题材对照', icon: Columns3 },
  { id: 'events', text: '事件日历', icon: CalendarDays },
  { id: 'companies', text: '公司速查', icon: Search },
]
const icons = { ai: Sparkles, oncology: Dna, adas: Car, robotics: Bot, 'cn-semis': Cpu, 'biotech-global': Microscope }
const sectors = [...new Set(themes.map(t => briefs[t.id].sector))]
const events = themes.flatMap(theme => theme.catalysts.map((event, index) => ({
  theme, event, index, day: eventDay(event.when, theme.asOf),
})))
const companies = themes.flatMap(theme => theme.companies.map(company => ({ theme, company })))

export default function TopicDesk() {
  const [params, setParams] = useSearchParams()
  const view = views.find(v => v.id === params.get('view')) ?? views[0]
  const sector = sectors.find(s => s === params.get('sector')) ?? ''
  const topic = themes.find(t => t.id === params.get('topic'))
  const term = params.get('find') ?? ''
  function change(values: Record<string, string>) {
    const next = new URLSearchParams(params)
    next.set('section', 'midterm')
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const selected = themes.filter(t => !sector || briefs[t.id].sector === sector)
  const matches = companies.filter(({ theme, company }) => (!topic || theme === topic) && matchesCompany(company, term))
  const today = localDay()
  const hits = events.filter(({ theme, event, day }) => (!topic || theme === topic) &&
    [event.what, event.watch, day ?? event.when].some(v => v.toLowerCase().includes(term.trim().toLowerCase())))
  const dated = hits.filter((e): e is typeof e & { day: string } => e.day !== null).sort((a, b) => a.day.localeCompare(b.day))
  const periods = [
    { id: 'upcoming', short: '今天起', label: '今天及以后', items: dated.filter(e => e.day >= today) },
    { id: 'range', short: '区间或待定', label: '时间范围或待公告', items: hits.filter(e => !e.day) },
    { id: 'past', short: '待回查', label: '计划日期已过，需核对结果', items: dated.filter(e => e.day < today).reverse() },
  ]
  const calendar = view.id === 'events'
  const period = periods.find(p => p.id === params.get('period'))
  const count = calendar ? (period?.items.length ?? hits.length) : matches.length
  return <div className="topic-desk">
    <div className="topic-tabs" role="group" aria-label="查看题材">
      {views.map(({ id, text, icon: Icon }) => <button key={id} type="button" aria-pressed={view.id === id}
        onClick={() => { if (id !== view.id) change({ view: id, find: '' }) }}>
        <Icon size={17} aria-hidden="true" />{text}
      </button>)}
    </div>
    {!view.id ? <>
      <div className="topic-sectors" role="group" aria-label="按产业筛选">
        {['', ...sectors].map(s => <button type="button" key={s} aria-pressed={sector === s} onClick={() => change({ sector: s })}>
          {s || '全部'}<small>{themes.filter(t => !s || briefs[t.id].sector === s).length}</small>
        </button>)}
      </div>
      <div className="topic-ledger">
        <div className="topic-row topic-row--head" aria-hidden="true"><span>题材与研究日期</span><span>重点跟踪</span><span>风险条件</span></div>
        {selected.map(t => {
          const brief = briefs[t.id]
          const Icon = icons[t.id]
          return <Link key={t.id} to={t.path} className="topic-row">
            <span className="topic-name"><Icon size={20} aria-hidden="true" /><strong>{t.title}</strong>
              <small>{t.asOf.slice(0, 10)} · {t.catalysts.length} 项事件</small></span>
            <span><b>跟踪</b>{brief.watch}</span>
            <span className="topic-risk"><b>风险</b>{brief.risk}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        })}
      </div>
      <p className="topic-note">研究窗口为 {selected[0].window}。风险栏列出需要重新评估的条件，是否触发需核实。</p>
    </> : <>
      <div className="topic-filters">
        <select aria-label="筛选题材" value={topic?.id ?? ''} onChange={e => change({ topic: e.target.value })}>
          <option value="">全部题材</option>
          {themes.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <input type="search" aria-label={calendar ? '查找事件' : '查找公司'} value={term} onChange={e => change({ find: e.target.value })}
          placeholder={calendar ? '搜事件、时间或指标' : '搜公司名或代码'} />
      </div>
      {calendar && <div className="topic-sectors" role="group" aria-label="按计划日期筛选">
        <button type="button" aria-pressed={!period} onClick={() => change({ period: '' })}>全部<small>{hits.length}</small></button>
        {periods.map(p => <button key={p.id} type="button" aria-pressed={period === p} onClick={() => change({ period: p.id })}>
          {p.short}<small>{p.items.length}</small>
        </button>)}
      </div>}
      <p className="topic-note" role="status">{calendar ? `${count} 项事件 · 按研究计划列出，具体时间和结果以公告为准。` : `${count} 条研究记录 · 含基金及跨题材记录，评级仅代表研究当日观点。`}</p>
      {!count && <div className="topic-empty">没有匹配的{calendar ? '事件' : '公司'}。<button type="button" onClick={() => change({ topic: '', find: '', period: '' })}>清空筛选</button></div>}
      {calendar ? (period ? [period] : periods).map(({ label, items }) => items.length > 0 && <section className="topic-period" key={label}>
        <h3>{label} · {items.length}</h3>
        {items.map(({ theme, index, event, day }) => <Link className="topic-result" key={theme.id + index} to={theme.path + '#mt-event-' + index}>
          <span><strong>{day ?? event.when}</strong><small>{theme.title}</small></span>
          <span>{event.what}<small>{event.watch}</small></span><ArrowRight size={16} aria-hidden="true" />
        </Link>)}
      </section>) : matches.map(({ theme, company: c }) => <Link className="topic-result" key={theme.id + c.code} to={theme.path + '#' + companyAnchor(c.code)}>
        <span><strong>{c.name}</strong><small>{c.code}</small></span>
        <span data-rating={ratingGroup(c.rating)}>{c.rating}<small>{theme.title} · {theme.asOf.slice(0, 10)}</small></span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>)}
    </>}
  </div>
}
