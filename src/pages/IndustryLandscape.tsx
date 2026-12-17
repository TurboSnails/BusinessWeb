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
import { useUrlTab } from '../hooks/useUrlTab'
import ThemeCards from './ThemeCards'
import '../styles/industry-landscape.css'
import { Page } from '../components/ui'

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
const isSource = (id: TabId): id is SourceId => id in SOURCES
/** 18 份资料树 + 主题研究卡，按产业方向分组；页签 id 即 ?tab= 的值，不随分组改变 */
const TAB_ITEMS: TabItem<TabId>[] = groupTabItems<TabId>(
  [...(Object.keys(SOURCES) as SourceId[]).map((id) => ({ id: id as TabId, label: SOURCES[id].label })), CARDS_TAB],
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
  const [open, setOpen] = useState(mode === 'open' || (mode === 'default' && depth < 2))
  const id = useId()
  if (q && !revealAll && !matches(node, q)) return null
  const hasKids = !!node.c?.length
  const expanded = !!q || open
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

export default function IndustryLandscape(): JSX.Element {
  const [tab, setTab] = useUrlTab<TabId>('tab', TAB_IDS, 'solid')
  const readerRef = useRef<HTMLElement>(null)
  const [trees, setTrees] = useState<Partial<Record<SourceId, TreeNode | null>>>({})
  const [q, setQ] = useState('')
  const [sections, setSections] = useState<Record<SourceId, number>>(
    () => Object.fromEntries(Object.keys(SOURCES).map((id) => [id, 0])) as Record<SourceId, number>,
  )
  const [expansion, setExpansion] = useState<{ mode: 'default' | 'open' | 'closed'; revision: number }>({
    mode: 'default',
    revision: 0,
  })
  const linkOf = useCompanyLinks()
  const tree = isSource(tab) ? trees[tab] : undefined
  const query = q.trim().toLowerCase()
  useEffect(() => {
    if (!isSource(tab) || tab in trees) return
    let alive = true
    fetch(`${BASE}${SOURCES[tab].file}`)
      .then((response) => {
        if (response.ok === false) throw new Error('Load failed')
        return response.json()
      })
      .then((data: TreeNode) => {
        if (alive) setTrees((current) => ({ ...current, [tab]: data }))
      })
      .catch(() => {
        if (alive) setTrees((current) => ({ ...current, [tab]: null }))
      })
    return () => {
      alive = false
    }
  }, [tab, trees])
  const total = useMemo(() => (tree ? countNodes(tree) : 0), [tree])
  const hits = useMemo(() => (tree && query ? countMatches(tree, query) : 0), [tree, query])
  const resetExpansion = () =>
    setExpansion((current) => ({ mode: 'default', revision: current.revision + 1 }))
  const source = isSource(tab) ? SOURCES[tab] : undefined
  const Icon = isSource(tab) ? sourceIcons[tab] : BatteryCharging
  const chapters = useMemo(() => tree?.c || [], [tree])
  // 把各章末尾的「受益公司」汇总成目录里的最后一项，按章节分组
  const directory = useMemo(() => {
    const groups = chapters.flatMap((chapter) => {
      const benefit = chapter.c?.find((child) => child.t === BENEFIT_TITLE)
      return benefit?.c ? [{ t: title(chapter), c: benefit.c }] : []
    })
    return groups.length ? [...chapters, { t: BENEFIT_TITLE, n: '各章节的受益公司汇总，按技术壁垒与技术前景分类。', c: groups }] : chapters
  }, [chapters])
  // ?ch=章节标题：从外部入口（如中线题材）直达某一章；定位后从地址里去掉，之后按目录正常切换
  const [params, setParams] = useSearchParams()
  const wantedChapter = params.get('ch')
  useEffect(() => {
    if (!wantedChapter || !isSource(tab) || !tree) return
    const index = directory.findIndex((chapter) => title(chapter) === wantedChapter)
    if (index >= 0) {
      setSections((current) => ({ ...current, [tab]: index }))
      setQ('')
      setExpansion((current) => ({ mode: 'default', revision: current.revision + 1 }))
      requestAnimationFrame(() => readerRef.current?.scrollIntoView?.({ block: 'start' }))
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('ch')
        return next
      },
      { replace: true },
    )
  }, [wantedChapter, tab, tree, directory, setParams])
  const selected = isSource(tab) ? sections[tab] : 0
  const activeChapter = directory[selected]
  return (
    <CompanyLink.Provider value={linkOf}>
    <Page>
      <PageTitle>产业格局</PageTitle>
      <GroupedPageTabs
        label="产业格局栏目"
        value={tab}
        onChange={(id) => {
          setTab(id)
          setQ('')
          resetExpansion()
        }}
        items={TAB_ITEMS}
      />
      {!isSource(tab) ? (
        <ThemeCards />
      ) : (
        <div className={`industry-workspace industry-workspace--${tab}`}>
          <header className="industry-intro">
            <div className="industry-intro-icon">
              <Icon size={30} strokeWidth={1.5} />
            </div>
            <div>
              <h2>{source!.label}</h2>
              <p>{source!.description}</p>
              <RelatedLinks links={relatedForIndustry(tab as SourceId)} />
            </div>
            {tree && (
              <div className="industry-overview">
                <span>
                  <strong>{chapters.length}</strong> 个章节
                </span>
                <span>
                  <strong>{total}</strong> 个资料节点
                </span>
              </div>
            )}
          </header>
          <details className="industry-source-note">
            <summary>资料使用说明 · 历史整理，预测待核对</summary>
            <p role="note">
              这里是产业结构和技术路线的资料整理，用来看懂产业，不是买入清单。节点里出现的公司只是产业参与者；数据和预测多为早期整理，未逐条注明来源与日期，用前请自行核对。产业增长不等于公司盈利，更不等于股价回报，研究方法见书第31章；主题投资只放主动额度（第9章）。不构成投资建议。
            </p>
          </details>
          <div className="industry-search">
            <Search size={19} aria-hidden="true" />
            <input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={`搜索公司、材料或技术路线${total ? `，共 ${total} 个节点` : ''}`}
              aria-label="搜索节点"
            />
            {q && (
              <button type="button" aria-label="清空搜索" onClick={() => setQ('')}>
                <X size={17} />
              </button>
            )}
          </div>
          {tree ? (
            <div className="industry-layout">
              <nav className="industry-directory" aria-label={`${source!.label}章节目录`}>
                <div className="industry-directory-title">章节目录</div>
                {directory.map((chapter, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-current={!query && index === selected ? 'true' : undefined}
                    className={!query && index === selected ? 'is-active' : ''}
                    onClick={() => {
                      setSections((current) => ({ ...current, [tab]: index }))
                      setQ('')
                      resetExpansion()
                      requestAnimationFrame(() => readerRef.current?.scrollIntoView?.({ block: 'start' }))
                    }}
                  >
                    <span>{title(chapter)}</span>
                    <small>{countNodes(chapter) - 1}</small>
                  </button>
                ))}
              </nav>
              <section ref={readerRef} className="industry-reader" aria-label="产业资料阅读区">
                <div className="industry-reader-toolbar">
                  <div>
                    <span className="industry-reader-context">{query ? '全局搜索' : source!.label}</span>
                    <h3>
                      {query ? `“${q.trim()}”的搜索结果` : activeChapter ? title(activeChapter) : title(tree)}
                    </h3>
                    <p role="status">
                      {query ? `找到 ${hits} 个匹配节点，保留所属章节与层级` : '点击条目展开，逐层查看资料'}
                    </p>
                  </div>
                  <div className="industry-expand-actions">
                    <button
                      type="button"
                      disabled={!!query}
                      onClick={() =>
                        setExpansion((current) => ({ mode: 'open', revision: current.revision + 1 }))
                      }
                    >
                      全部展开
                    </button>
                    <button
                      type="button"
                      disabled={!!query}
                      onClick={() =>
                        setExpansion((current) => ({ mode: 'closed', revision: current.revision + 1 }))
                      }
                    >
                      全部收起
                    </button>
                  </div>
                </div>
                <div
                  className="industry-reader-content"
                  key={`${tab}-${selected}-${expansion.revision}-${query}`}
                >
                  {query ? (
                    hits ? (
                      (ownMatch(tree, query)
                        ? [tree]
                        : chapters.filter((chapter) => matches(chapter, query))
                      ).map((chapter, i) => (
                        <Node key={i} node={chapter} depth={0} q={query} mode={expansion.mode} />
                      ))
                    ) : (
                      <div className="industry-empty">
                        <Search size={28} />
                        <h4>没有找到相关资料</h4>
                        <p>试试公司简称、材料名称或更短的关键词。</p>
                        <button type="button" onClick={() => setQ('')}>
                          返回章节阅读
                        </button>
                      </div>
                    )
                  ) : (
                    <Node node={activeChapter || tree} depth={0} q="" mode={expansion.mode} />
                  )}
                </div>
              </section>
            </div>
          ) : (
            <div className="industry-loading" role="status">
              {tree === null ? (
                <>
                  <p>资料加载失败</p>
                  <button
                    type="button"
                    onClick={() =>
                      setTrees((current) => {
                        const next = { ...current }
                        delete next[tab]
                        return next
                      })
                    }
                  >
                    重新加载
                  </button>
                </>
              ) : (
                '正在加载产业资料…'
              )}
            </div>
          )}
        </div>
      )}
    </Page>
    </CompanyLink.Provider>
  )
}
