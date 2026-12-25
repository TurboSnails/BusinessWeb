import { CARDS_TAB, SOURCES, type SourceId } from './IndustryLandscape.data'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  BatteryCharging,
  Banknote,
  Dna,
  Gem,
  Bot,
  BrainCircuit,
  Car,
  Atom,
  Shield,
  Smartphone,
  Sparkles,
  Wine,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  Building2,
  Cpu,
  Microscope,
  Pill,
  Plane,
  Rocket,
  Search,
  SunMedium,
  X,
} from 'lucide-react'
import { Link, useInRouterContext, useSearchParams } from 'react-router-dom'
import { PageTitle, type TabItem } from '../components/ui/PageTabs'
import GroupedPageTabs from '../components/invest-trail/GroupedPageTabs'
import { INDUSTRY_GROUP_OF, INDUSTRY_GROUP_ORDER, groupTabItems } from '../features/invest-depth/groups'
import RelatedLinks from '../features/invest-depth/RelatedLinks'
import { relatedForIndustry } from '../features/invest-depth/relations'
import { companyNameOf, useCompanyLinks } from '../data/industryCompanyLinks'
import ThemeCards from './ThemeCards'
import '../styles/industry-landscape.css'
import { Page, LeadText } from '../components/ui'

interface TreeNode {
  t: string
  n?: string
  img?: string
  c?: TreeNode[]
}
const BASE = import.meta.env.BASE_URL
const sourceIcons = {
  solid: BatteryCharging,
  semi: Cpu,
  ai: BrainCircuit,
  aiapp: Sparkles,
  robot: Bot,
  ev: Car,
  pv: SunMedium,
  drug: Pill,
  onco: Microscope,
  lowalt: Plane,
  space: Rocket,
  military: Shield,
  nuclear: Atom,
  consumer: Smartphone,
  baijiu: Wine,
  bank: Banknote,
  material: Gem,
  frontier: Dna,
}
type TabId = SourceId | 'cards'
const TAB_IDS: readonly TabId[] = [...(Object.keys(SOURCES) as SourceId[]), 'cards']
const sourceIds = Object.keys(SOURCES) as SourceId[]
/** 18 份资料树 + 主题研究卡，按产业方向分组；页签 id 即 ?tab= 的值，不随分组改变 */
const TAB_ITEMS: TabItem<TabId>[] = groupTabItems<TabId>(
  [...sourceIds.map((id) => ({ id: id as TabId, label: SOURCES[id].label })), CARDS_TAB],
  INDUSTRY_GROUP_OF,
  INDUSTRY_GROUP_ORDER,
)
const BENEFIT_TITLE = '受益公司'
const title = (node: TreeNode) => node.t.split('\n')[0]
function countNodes(node: TreeNode): number {
  return 1 + (node.c || []).reduce((sum, child) => sum + countNodes(child), 0)
}
function ownMatch(node: TreeNode, q: string): boolean {
  return `${node.t}\n${node.n || ''}`.toLowerCase().includes(q)
}
function matches(node: TreeNode, q: string): boolean {
  return ownMatch(node, q) || !!node.c?.some((child) => matches(child, q))
}
function countMatches(node: TreeNode, q: string): number {
  return Number(ownMatch(node, q)) + (node.c || []).reduce((sum, child) => sum + countMatches(child, q), 0)
}

function Highlight({ text, q }: { text: string; q: string }): JSX.Element {
  if (!q) return <>{text}</>
  const parts: React.ReactNode[] = []
  let start = 0
  let at = text.toLowerCase().indexOf(q)
  while (at !== -1) {
    parts.push(text.slice(start, at), <mark key={at}>{text.slice(at, at + q.length)}</mark>)
    start = at + q.length
    at = text.toLowerCase().indexOf(q, start)
  }
  parts.push(text.slice(start))
  return <>{parts}</>
}
function NodeText({ text, q }: { text: string; q: string }): JSX.Element {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2 || !lines.every((line) => line.startsWith('|'))) return <Highlight text={text} q={q} />
  const rows = lines
    .filter((line) => !/^\|[\s:|-]+\|?$/.test(line))
    .map((line) =>
      line
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim()),
    )
  return (
    <div className="industry-table-scroll" role="region" aria-label="资料对照表" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {rows[0].map((cell, i) => (
              <th scope="col" key={i}>
                <Highlight text={cell} q={q} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(1).map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>
                  <Highlight text={cell} q={q} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
const CompanyLink = React.createContext<(text: string) => string | undefined>(() => undefined)
function AnalysisLink({ text }: { text: string }): JSX.Element | null {
  const linkOf = React.useContext(CompanyLink)
  const inRouter = useInRouterContext()
  const to = linkOf(text)
  if (!to || !inRouter) return null
  return (
    <Link className="industry-company-link" to={to} aria-label={`${companyNameOf(text)}的公司分析`}>
      公司分析 →
    </Link>
  )
}
function Node({
  node,
  depth,
  q,
  mode,
  revealAll = false,
}: {
  node: TreeNode
  depth: number
  q: string
  mode: 'default' | 'open' | 'closed'
  revealAll?: boolean
}): JSX.Element | null {
  const [open, setOpen] = useState(!!q || mode === 'open' || (mode === 'default' && depth < 2))
  const id = useId()
  if (q && !revealAll && !matches(node, q)) return null
  const hasKids = !!node.c?.length
  const expanded = open
  // A matching parent keeps its context, including its descendants.
  const revealChildren = revealAll || (!!q && ownMatch(node, q))
  return (
    <div className={`industry-node ${depth === 0 ? 'industry-node--root' : ''}`}>
      <div className="industry-node-row">
        {hasKids ? (
          <>
          <button
            type="button"
            className="industry-node-toggle"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span>
              <Highlight text={node.t} q={q} />
            </span>
            <small>{node.c!.length} 项</small>
          </button>
          <AnalysisLink text={node.t} />
          </>
        ) : (
          <div className="industry-node-leaf">
            <NodeText text={node.t} q={q} />
            <AnalysisLink text={node.t} />
          </div>
        )}
        {node.n && (
          <p className="industry-node-note">
            <Highlight text={node.n} q={q} />
          </p>
        )}
        {node.img && (
          <img src={`${BASE}industry/solid-state/${node.img}`} alt={`${title(node)}配图`} loading="lazy" />
        )}
      </div>
      {hasKids && expanded && (
        <div id={id} className="industry-node-children">
          {node.c!.map((child, i) => (
            <Node key={i} node={child} depth={depth + 1} q={q} mode={mode} revealAll={revealChildren} />
          ))}
        </div>
      )}
    </div>
  )
}

type Trees = Partial<Record<SourceId, TreeNode | null>>

// 单产业按需读取。只有用户选择跨产业查找并输入内容时才加载其余资料。
function useTrees(tab: TabId, all: boolean) {
  const [trees, setTrees] = useState<Trees>({})
  const requests = useRef(new Map<SourceId, Promise<TreeNode | null>>())
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (tab === 'cards') return
    let active = true
    const cache = requests.current
    for (const id of all ? sourceIds : [tab]) {
      let task = cache.get(id)
      if (!task) {
        task = fetch(BASE + SOURCES[id].file).then(async response => {
          if (response.ok === false) return null
          const data: TreeNode = await response.json()
          return typeof data?.t === 'string' && Array.isArray(data.c) ? data : null
        }).catch(() => null)
        cache.set(id, task)
      }
      task.then(data => {
        if (active) setTrees(current => current[id] === data ? current : { ...current, [id]: data })
      })
    }
    return () => { active = false }
  }, [tab, all, attempt])
  function retry() {
    for (const id of sourceIds) if (trees[id] === null) requests.current.delete(id)
    setTrees(current => Object.fromEntries(Object.entries(current).filter(([, value]) => value)))
    setAttempt(n => n + 1)
  }
  return { trees, retry }
}

function chapterGroup(name: string) {
  if (name === BENEFIT_TITLE) return '公司索引'
  if (/^(产业全景|产业特点|解决痛点|现状)$/.test(name)) return '产业概览'
  if (name.startsWith('附：')) return '补充资料'
  if (/风险|约束|瓶颈|缺点|监管|证伪|时间表|预测|关注指标|估值/.test(name)) return '风险与验证'
  return '产业环节'
}

function buildDirectory(tree: TreeNode) {
  const chapters = tree.c ?? []
  const companies = chapters.flatMap(chapter => {
    const benefit = chapter.c?.find(child => child.t === BENEFIT_TITLE)
    return benefit?.c ? [{ t: title(chapter), c: benefit.c }] : []
  })
  const directory = ['产业概览', '产业环节', '风险与验证', '补充资料'].flatMap(group =>
    chapters.filter(chapter => chapterGroup(title(chapter)) === group))
  if (companies.length) directory.push({
    t: BENEFIT_TITLE, n: '按产业环节归类，企业可能出现在多个环节。仅作研究线索，业务与技术进展待核实。', c: companies,
  })
  return directory
}

function AcrossIndustries({ trees, query, choose, retry }: {
  trees: Trees; query: string; choose: (id: SourceId, chapter: string) => void; retry: () => void
}) {
  const loaded = sourceIds.filter(id => trees[id])
  const failed = sourceIds.filter(id => trees[id] === null)
  const results = loaded.flatMap(id => {
    const hits = trees[id]?.c?.flatMap(chapter => {
      const count = countMatches(chapter, query)
      return count ? [{ name: title(chapter), count }] : []
    })
    return hits?.length ? [{ id, hits }] : []
  })
  return <section className="industry-across" aria-label="跨产业搜索结果">
    <p role="status">已检索 {loaded.length}/{sourceIds.length} 个产业，{results.length} 个有匹配资料</p>
    {failed.length > 0 && <p>{failed.map(id => SOURCES[id].label).join('、')} 暂不可用 <button onClick={retry}>重新加载</button></p>}
    {results.map(({ id, hits }) => <div key={id}>
      <h3>{SOURCES[id].label}</h3>
      <div>{hits.map(({ name, count }) => <button key={name} onClick={() => choose(id, name)}>
        <span>{name}</span><small>{count} 处</small><ChevronRight size={15} aria-hidden="true"/>
      </button>)}</div>
    </div>)}
    {!results.length && loaded.length + failed.length === sourceIds.length && <p>已加载的资料中没有匹配项，试试公司简称或技术名称。</p>}
  </section>
}

export default function IndustryLandscape(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as TabId
  const tab = TAB_IDS.includes(raw) ? raw : 'solid'
  const remembered = useRef<Partial<Record<TabId, string>>>({})
  const readerRef = useRef<HTMLElement>(null)
  const directoryRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  const switchingTab = useRef(false)
  const q = params.get('q') ?? ''
  const query = q.trim().toLowerCase()
  const all = params.get('scope') === 'all'
  const across = all && !!query
  const withinChapter = !!query && params.has('within')
  const { trees, retry } = useTrees(tab, across)
  const linkOf = useCompanyLinks()
  const tree = tab === 'cards' ? undefined : trees[tab]
  const directory = useMemo(() => tree ? buildDirectory(tree) : [], [tree])
  const wanted = params.get('ch')
  const selected = Math.max(0, directory.findIndex(chapter => title(chapter) === wanted))
  const activeChapter = directory[selected]
  const companies = directory.find(chapter => chapter.t === BENEFIT_TITLE)
  const [category, setCategory] = useState('')
  const [stage, setStage] = useState('')
  const [expansion, setExpansion] = useState<{ mode: 'default' | 'open' | 'closed'; revision: number }>({
    mode: 'default', revision: 0,
  })
  const stages = useMemo(() => companies?.c?.filter(group => !stage || title(group) === stage) ?? [], [companies, stage])
  const categories = useMemo(() => Array.from(new Set(stages.flatMap(c => c.c?.map(title) ?? []))), [stages])
  const chapter = useMemo(() => {
    if (!companies || activeChapter !== companies) return activeChapter
    const groups = stages.flatMap(group => {
      const items = group.c?.filter(item => !category || title(item) === category)
      return items?.length ? [{ ...group, c: items }] : []
    })
    return { ...companies, c: groups }
  }, [companies, activeChapter, category, stages])

  function filterCompanies(nextStage: string, nextCategory: string) {
    setStage(nextStage)
    setCategory(nextCategory)
    setExpansion(e => ({ mode: 'open', revision: e.revision + 1 }))
  }

  useEffect(() => {
    setCategory('')
    setStage('')
    setExpansion({ mode: 'default', revision: 0 })
    if (!activeChapter) return
    remembered.current[tab] = title(activeChapter)
    const sidebar = directoryRef.current
    const current = sidebar?.querySelector<HTMLElement>('[aria-current]')
    if (sidebar && current && (current.offsetTop < sidebar.scrollTop ||
        current.offsetTop + current.offsetHeight > sidebar.scrollTop + sidebar.clientHeight)) {
      sidebar.scrollTop = current.offsetTop - sidebar.clientHeight / 2
    }
    if (switchingTab.current) {
      switchingTab.current = false
      return
    }
    if (!wanted || wanted !== title(activeChapter) || across || document.activeElement === searchRef.current?.querySelector('input')) return
    readerRef.current?.scrollIntoView?.({ block: 'start' })
  }, [tab, activeChapter, wanted, across])

  function navigate(id: TabId, name?: string, find?: string) {
    const next = new URLSearchParams(params)
    for (const key of ['tab', 'ch', 'scope', 'q', 'within']) next.delete(key)
    if (id !== 'solid') next.set('tab', id)
    if (name) next.set('ch', name)
    if (find) {
      next.set('q', find)
      next.set('within', '1')
    }
    setParams(next, { preventScrollReset: true })
  }

  function search(value: string, everywhere = all, fromReader = false) {
    if (fromReader) searchRef.current?.scrollIntoView?.({ block: 'start' })
    const next = new URLSearchParams(params)
    if (value) next.set('q', value)
    else next.delete('q')
    if (everywhere) next.set('scope', 'all')
    else next.delete('scope')
    next.delete('within')
    setParams(next, { replace: true, preventScrollReset: true })
  }

  const tabs = <GroupedPageTabs label="产业格局栏目" value={tab} items={TAB_ITEMS}
    onChange={id => {
      switchingTab.current = tab !== id && id !== 'cards'
      navigate(id, remembered.current[id])
    }}/>
  const lead = <LeadText data-testid="industry-plain">这一页帮你看懂一个行业是怎么回事、有哪些公司参与。别照着买：产业增长不等于公司盈利或股价回报。</LeadText>
  if (tab === 'cards') return <Page className="industry-page"><PageTitle>产业格局</PageTitle>{lead}{tabs}<ThemeCards /></Page>

  const source = SOURCES[tab]
  const Icon = sourceIcons[tab]
  const scope = withinChapter ? activeChapter : tree
  const hits = scope && query && !across ? countMatches(scope, query) : 0
  const choose = (index: number) => {
    if (selected === index && wanted && !across) readerRef.current?.scrollIntoView?.({ block: 'start' })
    navigate(tab, title(directory[index]))
  }
  const paging = <div className="industry-paging">
    <button aria-label="上一章" disabled={!selected} onClick={() => choose(selected - 1)}><ChevronLeft size={17}/></button>
    <label>
      章节目录 · {selected + 1} / {directory.length} <ChevronDown size={15} aria-hidden="true"/>
      <select aria-label="跳转章节" value={selected} onChange={e => choose(Number(e.target.value))}>
        {directory.map((item, i) => <option key={i} value={i}>{i + 1}. {title(item)}</option>)}
      </select>
    </label>
    <button aria-label="下一章" disabled={selected >= directory.length - 1} onClick={() => choose(selected + 1)}><ChevronRight size={17}/></button>
  </div>
  return <CompanyLink.Provider value={linkOf}>
    <Page className="industry-page">
      <PageTitle>产业格局</PageTitle>
      {lead}
      <div id="industry-top">{tabs}</div>
      <div className={`industry-workspace industry-workspace--${tab}`}>
        <header className="industry-intro">
          <div className="industry-intro-icon"><Icon size={27} aria-hidden="true"/></div>
          <div>
            <h2>{source.label}</h2>
            <p>{source.description}</p>
          </div>
          <RelatedLinks links={relatedForIndustry(tab)} />
        </header>
        {tree && <nav className="industry-guide" aria-label="研究导读">
          {source.guide.map(([name, question]) => {
            const index = directory.findIndex(item => title(item) === name)
            return index < 0 ? null : <button key={name} aria-label={question} onClick={() => choose(index)}>
              <span>{question}</span><small>{name} <ArrowUpRight size={14} aria-hidden="true"/></small>
            </button>
          })}
          {companies && <button className="industry-benefit" onClick={() => choose(directory.indexOf(companies))}>
            <span><Building2 size={17} aria-hidden="true"/>按环节找公司</span><small>{companies.c?.length} 个环节 <ArrowUpRight size={14} aria-hidden="true"/></small>
          </button>}
        </nav>}
        <details className="industry-source-note">
          <summary>历史资料与预测需核实 · 查看说明</summary>
          <p role="note">公司按产业参与环节收录，数据和预测未逐条注明来源与日期。产业增长不等于公司盈利或股价回报。研究方法见书第31章，主题投资额度见第9章。不构成投资建议。
            {tab === 'solid' && <a href="https://energy.sandia.gov/news/safer-more-powerful-batteries-for-electric-cars-power-grid/" target="_blank" rel="noreferrer">固态电池安全性研究（Sandia，2022）↗</a>}
          </p>
        </details>
        <div ref={searchRef} className="industry-search">
          <Search size={18} aria-hidden="true"/>
          <input value={q} onChange={e => search(e.target.value)} placeholder="搜公司、材料或技术" aria-label="搜索节点"
            onKeyDown={e => { if (e.key === 'Escape') search('') }}/>
          {q && <button type="button" aria-label="清空搜索" onClick={() => search('')}><X size={17}/></button>}
          <select aria-label="搜索范围" value={all ? 'all' : 'current'} onChange={e => search(q, e.target.value === 'all')}>
            <option value="current">当前产业</option><option value="all">全部产业</option>
          </select>
        </div>
        {across ? <AcrossIndustries trees={trees} query={query} retry={retry} choose={(id, name) => navigate(id, name, q)}/>
        : tree ? <div className="industry-layout">
          <nav ref={directoryRef} className="industry-directory" aria-label={`${source.label}章节目录`}>
            <div className="industry-directory-title">章节目录 · {directory.length} 项</div>
            {directory.map((item, i) => {
              const name = title(item)
              const group = chapterGroup(name)
              return <React.Fragment key={name}>
                {(!i || group !== chapterGroup(title(directory[i-1]))) && <div className="industry-band" data-group={group}>{group}</div>}
                <button aria-current={(!query || withinChapter) && selected === i ? 'true' : undefined}
                  className={(!query || withinChapter) && selected === i ? 'is-active' : ''}
                  onClick={() => query ? navigate(tab, name, q) : choose(i)}>
                  <span>{name}</span><small>{query ? countMatches(item, query) + ' 处' : (countNodes(item) - 1) + ' 项'}</small>
                </button>
              </React.Fragment>
            })}
          </nav>
          <section ref={readerRef} className="industry-reader" aria-label="产业资料阅读区">
            {!query && directory.length > 0 && paging}
            <div className="industry-reader-toolbar">
              <div>
                <span className="industry-reader-context">{source.label} · {query ? (withinChapter ? title(activeChapter ?? tree) : '全部章节') : chapterGroup(title(activeChapter ?? tree))}</span>
                <h3>{query ? `“${q.trim()}”的搜索结果` : title(activeChapter ?? tree)}</h3>
                {query && <p role="status">找到 {hits} 个匹配节点，保留所属章节与层级</p>}
              </div>
              {query ? <div className="industry-expand-actions">
                {withinChapter && <button onClick={() => search(q, false, true)}>搜当前产业</button>}
                <button onClick={() => search(q, true, true)}>搜全部产业</button>
                <button onClick={() => search('')}>退出搜索</button>
              </div> : <div className="industry-expand-actions">
                <button onClick={() => setExpansion(e => ({ mode: 'open', revision: e.revision + 1 }))}>全部展开</button>
                <button onClick={() => setExpansion(e => ({ mode: 'closed', revision: e.revision + 1 }))}>全部收起</button>
              </div>}
            </div>
            {companies && !query && activeChapter === companies && <div className="industry-filters" role="group" aria-label="公司分类">
              <select aria-label="按产业环节筛选" value={stage} onChange={e => {
                const value = e.target.value
                const group = companies.c?.find(item => title(item) === value)
                filterCompanies(value, !group || group.c?.some(item => title(item) === category) ? category : '')
              }}>
                <option value="">全部环节（{companies.c?.length}）</option>
                {companies.c?.map(group => <option key={title(group)}>{title(group)}</option>)}
              </select>
              {['', ...categories].map(name => (
                <button key={name} aria-pressed={category === name} onClick={() => filterCompanies(stage, name)}>
                  {name || '全部'}
                </button>
              ))}
            </div>}
            <div className="industry-reader-content" data-reading={!query && !chapter?.t.includes('\n') || undefined}
              data-companies={!!companies && activeChapter === companies || undefined}
              key={`${tab}-${selected}-${expansion.revision}-${query}-${category}-${withinChapter}`}>
              {query && scope ? hits ?
                (ownMatch(scope, query) || withinChapter ? [scope] : (tree.c ?? []).filter(item => matches(item, query)))
                  .map((item, i) => <Node key={i} node={item} depth={0} q={query} mode={expansion.mode}/>)
                : <div className="industry-empty">
                    <Search size={28}/><h4>没有找到相关资料</h4>
                    <p>试试公司简称、材料名称或更短的关键词。</p>
                    <button onClick={() => search(q, true, true)}>搜索全部产业</button>
                    <button onClick={() => search('')}>返回章节阅读</button>
                  </div>
              : <Node node={chapter || tree} depth={0} q=""
                  mode={companies && activeChapter === companies && expansion.mode === 'default' ? 'open' : expansion.mode}/>}
            </div>
            {!query && directory.length > 0 && <div className="industry-next">
              <button disabled={selected === 0} onClick={() => choose(selected - 1)}>← 上一章</button>
              <a href="#industry-top">返回产业目录 ↑</a>
              <button disabled={selected === directory.length - 1} onClick={() => choose(selected + 1)}>下一章 →</button>
            </div>}
          </section>
        </div> : <div className="industry-loading" role="status">
          {tree === null ? <><p>资料加载失败</p><button onClick={retry}>重新加载</button></> : '正在加载产业资料…'}
        </div>}
      </div>
    </Page>
  </CompanyLink.Provider>
}
