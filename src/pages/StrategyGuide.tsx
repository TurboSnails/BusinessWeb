import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, Search } from 'lucide-react'
import SmartLink from '../components/SmartLink'
import { Page } from '../components/ui'
import { markets } from '../features/short-term-theme/strategyCatalog'
import { useStrategyActions } from '../features/strategy-guide/useStrategyActions'
import { CandidateFindings } from '../features/research-registry/CandidateFindings'
import { buildCatalog, inView, matches, views, type Entry } from '../features/strategy-guide/catalog'
import { sections, type Section } from '../features/strategy-guide/families'
import { Decisions } from '../features/strategy-guide/Decisions'
import { ActionPanel } from '../features/strategy-guide/DailyActions'
import '../styles/refine.css'
import '../styles/strategy-guide.css'

function Strategy({ entry: e }: { entry: Entry }) {
  return <details className="sg-item">
    <summary className="rf-row">
      <div>
        <div className="sg-title"><strong>{e.title}</strong><span data-advice={e.advice}>{e.advice}</span></div>
        <p>{e.note}</p>
        <small className="rf-sub">{[e.source === '本站' ? '本站' : e.source + (e.rows.length ? ' · 本站复核' : ''), e.evidence,
          e.rows.length > 0 && [...new Set(e.rows.map(r => r.id))].join(' / ')].filter(Boolean).join('　·　')}</small>
      </div>
      <ChevronDown aria-hidden="true" size={17} />
    </summary>
    <div className="sg-detail">
      {!!e.refs.length && <div className="sg-links">
        {e.refs.map(r => r.to.startsWith(import.meta.env.BASE_URL + 'research/') ?
          <a key={r.to + r.label} href={r.to}>{r.label}</a> : <SmartLink key={r.to + r.label} to={r.to}>{r.label}</SmartLink>)}
      </div>}
      {e.rows.map(r => <div className="sg-record" key={r.key}>
        <Link to={'/invest/strategy-lab?tab=search&q=' + encodeURIComponent('=' + r.key)}>{r.id}{r.key !== r.id ? '（追加记录）' : ''} · 查看登记</Link>
        <span className="rf-sub">{r.date} · {r.market} · {r.review?.nature ?? (r.verdict === '未能归类' ? '见原文' : r.verdict)}</span>
        <p>{r.title}</p><p className="rf-sub">{r.review?.reason ?? r.conclusion}</p>
        {r.review?.breakdown && <CandidateFindings id={r.key} review={r.review.breakdown} />}
      </div>)}
    </div>
  </details>
}

function Group({ section, entries }: { section: Section; entries: Entry[] }) {
  const [show, setShow] = useState(5)
  const [label, hint] = sections[section]
  return <section className="rf-panel sg-group" aria-label={label}>
    <header className="rf-panel__bar"><h3>{label} <span>{entries.length}</span></h3><span className="rf-sub">{hint}</span></header>
    {entries.slice(0, show).map(e => <Strategy key={e.title} entry={e} />)}
    {show < entries.length && <div className="rf-row sg-more">
      <button type="button" className="rf-link" onClick={() => setShow(entries.length)}>展开其余 {entries.length - show} 组{label}</button>
    </div>}
  </section>
}

const statusFilters: Record<string, (entry: Entry) => boolean> = {
  '作者模拟采用': e => !!e.simulated,
  '通过检验页收录': e => !!e.originalPass,
  '前推不成立': e => !!e.forward?.some(item => item.state === 'failed'),
  '前推待核对': e => !!e.forward?.some(item => item.state === 'invalid'),
  '前推或监测': e => e.tracking && !e.shortMarket,
  '短线模拟观察': e => e.tracking && !!e.shortMarket,
  '有未通过记录': e => e.rows.some(r => r.verdict === '不通过'),
  '有候选明细': e => e.rows.some(r => r.review?.breakdown),
}
const origins = ['本站', '朋友', '公开方法', '博主']
const advice = ['优先了解', '有条件参考', '只观察', '暂不采用', '核查资料', '已归档']
const known = (options: readonly string[], s: string | null) => options.find(v => v === s) ?? ''

export default function StrategyGuide() {
  const actions = useStrategyActions()
  const { registry: {data, error, retry}, registryIssue, forward } = actions
  const entries = useMemo(() => data ? buildCatalog(data, registryIssue, forward) : [], [data, registryIssue, forward])
  const [params, setParams] = useSearchParams()
  const view = known(views, params.get('view')) || views[0]
  const origin = known(origins, params.get('source'))
  const action = known(advice, params.get('advice'))
  const status = known(Object.keys(statusFilters), params.get('status'))
  const market = view === '短线' && known(markets, params.get('market'))
  const q = params.get('q') ?? ''
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (name === 'view') next.delete('market')
    if (value && value !== '全部') next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const filtered = entries.filter(e => (!status || statusFilters[status](e)) && (!action || e.advice === action) && (!origin || origin === e.source) && matches(e, q))
  const selected = filtered.filter(e => inView(e, view) && (!market || e.shortMarket === market))
  const last = data?.rows.map(r => r.date).sort().at(-1)
  return <Page className="rf sg">
    <header className="rf-top">
      <div><h1 className="rf-title">策略总览</h1>
        <p className="rf-sub">先核对当日信号，再查历史证据与适用范围。未验证的策略只作模拟。</p>
      </div>
      <nav className="sg-links" aria-label="核查研究"><Link to="/invest/strategy-lab?tab=long">中长线回测</Link><Link to="/invest/short-term-theme#st-ranking">短线回测</Link><Link to="/invest/strategy-lab?tab=forward">前推日历</Link><Link to="/invest/strategy-health">失效监测</Link></nav>
    </header>
    <ActionPanel readings={actions} />
    <h2 className="rf-h2">按投资目标看历史证据</h2>
    <Decisions rows={data?.rows ?? []} registryIssue={registryIssue} forward={forward} />
    <section className="rf-section" aria-label="全部策略目录">
      <div className="rf-head">
        <h2 className="rf-h2">按用途查策略</h2>
        {data && <Link className="rf-link" to="/invest/strategy-lab?tab=search">登记至 {last} · {data.rows.length} 条原始记录 ↗</Link>}
      </div>
      {!actions.registry.loading && (error || data) && registryIssue && <p role="alert">{registryIssue}。<button type="button" className="rf-btn" onClick={retry}>重试</button></p>}
      {!error && !data && <p role="status">正在核对研究登记…</p>}
      {data && <>
        <div className="sg-controls">
          <label><Search size={18} aria-hidden="true" /><input type="search" aria-label="查找策略" value={q} placeholder="搜策略、作者或编号，如 L-093" onChange={e => set('q', e.target.value)} /></label>
          <select aria-label="策略来源" value={origin} onChange={e => set('source', e.target.value)}>
            <option value="">全部来源</option>{origins.map(v => <option key={v}>{v}</option>)}
          </select>
          <select aria-label="研究与采用" value={status} onChange={e => set('status', e.target.value)}>
            <option value="">研究与采用</option>{Object.keys(statusFilters).map(v => <option key={v}>{v}</option>)}
          </select>
          <select aria-label="当前建议" value={action} onChange={e => set('advice', e.target.value)}>
            <option value="">全部建议</option>{advice.map(v => <option key={v}>{v}</option>)}
          </select>
        </div>
        <div className="rf-seg" role="group" aria-label="按周期与进度筛选">
          {views.map(v => <button type="button" key={v} aria-pressed={v === view} onClick={() => set('view', v)}>{v} {filtered.filter(e => inView(e, v)).length}</button>)}
        </div>
        {view === '短线' && <div className="rf-seg" role="group" aria-label="短线回测市场">
          <button type="button" aria-pressed={!market} onClick={() => set('market', '')}>全部短线</button>
          {markets.map(m => <button type="button" key={m} aria-pressed={market === m} onClick={() => set('market', m)}>{m} {filtered.filter(e => e.shortMarket === m).length}</button>)}
        </div>}
        <div className="rf-head sg-count"><span role="status" className="rf-sub">{selected.length ? '显示 ' + selected.length + ' 组' : '没有符合条件的策略'} · 同类变体合并。研究中含前推、监测和短线模拟观察，和周期分类有重叠。展开看原判与依据。</span>
          {(view !== views[0] || origin || q || action || status) && <button className="rf-link" type="button" onClick={() => setParams({}, { replace: true, preventScrollReset: true })}>清除筛选</button>}
        </div>
        {(Object.keys(sections) as Section[]).map(section => {
          const rows = selected.filter(e => e.section === section)
          return rows.length > 0 && <Group key={section + params.toString()} section={section} entries={rows} />
        })}
      </>}
    </section>
  </Page>
}
