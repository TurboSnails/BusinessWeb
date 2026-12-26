import { Bot, Bell, CalendarDays, Car, ChevronRight, Columns3, Cpu, Dna, Microscope, Search, Sparkles } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { CompanyIcon, iconLabel } from '../../components/CompanyIcon'
import { MID_TERM_THEMES as themes } from '../../data/midTermThemes'
import { localDay } from '../../utils/date'
import { atLatest, newerReview, priceText, reachedNow, REVIEW_DAY, review, reviewLabel, shownRating } from './review'
import { useReviewedGates } from '../research/reviewedGates'
import { reviewVerdict } from '../research/ReviewNotes'
import { monthDay } from '../../utils/monthDay'
import { briefs, companyAnchor, eventDay, matchesCompany } from './briefs'
import { outcomeOf } from './outcomes'
import { useMonitor } from './useMonitor'
import { ReviewQueue } from './ReviewQueue'
import './topic-desk.css'

const views = [
  { id: '', text: '题材对照', icon: Columns3 },
  { id: 'events', text: '事件日历', icon: CalendarDays },
  { id: 'companies', text: '公司速查', icon: Search },
  { id: 'review', text: '自动复核', icon: Bell },
]
const icons = { ai: Sparkles, oncology: Dna, adas: Car, robotics: Bot, 'cn-semis': Cpu, 'biotech-global': Microscope }
const sectors = [...new Set(themes.map(t => briefs[t.id].sector))]
const events = themes.flatMap(theme => theme.catalysts.map((event, index) => ({
  theme, event, index, day: eventDay(event.when, theme.asOf),
})))
const allCompanies = themes.flatMap(theme => theme.companies.map(company => ({ theme, company, item: review(theme.id, company) })))

/** 图标所需的市场：有研究页的看地址，没有的按代码格式 */
function marketOf({ to, code }: { to?: string; code: string }) {
  return to?.match(/^\/research-notes\/(\w+)\//)?.[1] ?? (/^\d{6}/.test(code) ? 'cn' : /^\d{4,5}\b/.test(code) ? 'hk' : 'us')
}

export default function TopicDesk() {
  const monitor = useMonitor()
  const gates = useReviewedGates()
  const companies = allCompanies.map(r => {
    const newer = newerReview(gates, r.company, monitor.data?.quotes)
    return { ...r, newer, shown: shownRating(r.item, r.company, newer), reached: reachedNow(r.item, newer, monitor.data?.quotes) }
  })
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
  const scope = params.get('rating') ?? ''
  const candidates = companies.filter(({ theme, company }) => (!topic || theme === topic) && matchesCompany(company, term))
  const matches = candidates.filter(({ shown, reached }) => scope === 'changed' ? shown.changed : scope === 'met' ? reached : true)
  const today = localDay()
  const hits = events.filter(({ theme, event, day }) => (!topic || theme === topic) &&
    [event.what, event.watch, day ?? event.when].some(v => v.toLowerCase().includes(term.trim().toLowerCase())))
  const known = hits.filter(e => { const o = outcomeOf(e.theme.id, e.event.what); return o && !o.early })
  const open = hits.filter(e => !known.includes(e))
  const dated = open.filter((e): e is typeof e & { day: string } => e.day !== null).sort((a, b) => a.day.localeCompare(b.day))
  const periods = [
    { id: 'upcoming', short: '今天起', label: '今天及以后', items: dated.filter(e => e.day >= today) },
    { id: 'range', short: '区间或待定', label: '时间范围或待公告', items: open.filter(e => !e.day) },
    { id: 'done', short: '已有结果', label: '已核对的结果', items: known },
    { id: 'past', short: '待回查', label: '计划日期已过，需核对结果', items: dated.filter(e => e.day < today).reverse() },
  ]
  const queue = view.id === 'review'
  const calendar = view.id === 'events'
  const period = periods.find(p => p.id === params.get('period'))
  const count = calendar ? (period?.items.length ?? hits.length) : matches.length
  return <div className="topic-desk">
    <div className="rf-seg topic-tabs" role="group" aria-label="查看题材">
      {views.map(({ id, text, icon: Icon }) => <button key={id} type="button" aria-pressed={view.id === id}
        onClick={() => { if (id !== view.id) change({ view: id, find: '' }) }}>
        <Icon className="rf-icon" aria-hidden="true" />{text}
      </button>)}
    </div>
    {!view.id ? <>
      <div className="rf-seg topic-sectors" role="group" aria-label="按产业筛选">
        {['', ...sectors].map(s => <button type="button" key={s} aria-pressed={sector === s} onClick={() => change({ sector: s })}>
          {s || '全部'}<small>{themes.filter(t => !s || briefs[t.id].sector === s).length}</small>
        </button>)}
      </div>
      <div className="rf-panel topic-review">
        <strong>{REVIEW_DAY} 评级复核</strong>
        <button className="queue-jump" type="button" onClick={() => change({ view: 'review', topic: '', find: '' })}>
          <Bell size={15} aria-hidden="true" />{monitor.data ? '待复核 ' + monitor.pending.length + ' 条' : '自动复核'} {monitor.status} →
        </button>
        <button type="button" onClick={() => change({ view: 'companies', rating: 'changed', topic: '', find: '' })}>评级调整 {companies.filter(r => r.shown.changed).length} 条 →</button>
        <button type="button" onClick={() => change({ view: 'companies', rating: 'met', topic: '', find: '' })}>价格达线 {companies.filter(r => r.reached).length} 条 →</button>
      </div>
      <div className="rf-panel topic-ledger">
        <div className="topic-row topic-row--head" aria-hidden="true"><span>题材与原研究日期</span><span>重点跟踪</span><span>风险条件</span></div>
        {selected.map(t => {
          const brief = briefs[t.id]
          const Icon = icons[t.id]
          return <Link key={t.id} to={t.path} className="topic-row">
            <span className="topic-name"><span className="rf-mono"><Icon className="rf-icon" aria-hidden="true" /></span><strong>{t.title}</strong>
              <small>{t.asOf.slice(0, 10)} · {t.catalysts.length} 项事件</small></span>
            <span><b>跟踪</b>{brief.watch}</span>
            <span className="topic-risk"><b>风险</b>{brief.risk}</span>
            <ChevronRight size={17} aria-hidden="true" />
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
        <input type="search" aria-label={queue ? '查找复核提醒' : calendar ? '查找事件' : '查找公司'} value={term} onChange={e => change({ find: e.target.value })}
          placeholder={queue ? '搜公司、代码或事件' : calendar ? '搜事件、时间或指标' : '搜公司名或代码'} />
      </div>
      {queue ? <ReviewQueue monitor={monitor} topic={topic?.id} term={term} clear={() => change({ topic: '', find: '' })}/> : <>
      {calendar && <div className="rf-seg topic-sectors" role="group" aria-label="按计划日期筛选">
        <button type="button" aria-pressed={!period} onClick={() => change({ period: '' })}>全部<small>{hits.length}</small></button>
        {periods.map(p => <button key={p.id} type="button" aria-pressed={period === p} onClick={() => change({ period: p.id })}>
          {p.short}<small>{p.items.length}</small>
        </button>)}
      </div>}
      {!calendar && <div className="rf-seg topic-sectors" role="group" aria-label="按复核结果筛选">
        {[
          ['', '全部', candidates.length],
          ['changed', '评级调整', candidates.filter(r => r.shown.changed).length],
          ['met', '价格达线', candidates.filter(r => r.reached).length],
        ].map(([id, title, n]) => <button key={id} type="button" aria-pressed={scope === id} onClick={() => change({ rating: String(id) })}>{title} {n}</button>)}
      </div>}
      <p className="topic-note" role="status">{calendar ? `${count} 项事件 · 按研究计划列出，具体时间和结果以公告为准。` : `${REVIEW_DAY} 复核 · ${count} 条记录（含基金及跨题材）。达线仅指原模型盈亏比达到 2∶1，仍需核实经营条件。`}</p>
      {!count && <div className="topic-empty">没有匹配的{calendar ? '事件' : '公司'}。<button type="button" onClick={() => change({ topic: '', find: '', period: '', rating: '' })}>清空筛选</button></div>}
      {calendar ? (period ? [period] : periods).map(({ label, items }) => items.length > 0 && <section className="topic-period" key={label}>
        <h3>{label} · {items.length}</h3>
        <div className="rf-panel">{items.map(({ theme, index, event, day }) => <Link className="topic-result" key={theme.id + index} to={theme.path + '#mt-event-' + index}>
          <span><strong>{day ?? event.when}</strong><small>{theme.title}</small></span>
          <span>{event.what}<small>{outcomeOf(theme.id, event.what)?.so ?? event.watch}</small></span><ChevronRight size={16} aria-hidden="true" />
        </Link>)}</div>
      </section>) : <div className="rf-panel topic-list">{matches.map(({ theme, company: c, item, newer, shown }) => <Link className="topic-result topic-result--company" key={theme.id + c.code} to={theme.path + '#' + companyAnchor(c.code)}>
        <CompanyIcon market={marketOf(c)} code={c.code.split(' / ')[0]} label={iconLabel(c.name) ?? c.code.split(' / ')[0].replace('.HK', '')} />
        <span><strong>{c.name}</strong><small>{c.code}</small></span>
        <span data-rating={shown.group}>{!newer && shown.changed && c.rating + ' → '}{shown.rating}
          <small>{theme.title}{newer?.price !== undefined ? ` · 现价 ${priceText(newer.price, newer.currency ?? '')}` : item.primary && ` · ${priceText(item.primary.value, item.primary.currency)} · ${item.primary.date}`}</small>
          <small>{newer ? `${monthDay(newer.date)}新结论：${reviewVerdict(newer)}` : reviewLabel(atLatest(item, monitor.data?.quotes))}</small>
          {monitor.pending.some(a => a.topic === theme.id && a.code === c.code) && <small className="queue-flag">待复核</small>}
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </Link>)}</div>}
      </>}
    </>}
  </div>
}
