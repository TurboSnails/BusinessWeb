import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Pause, Play, RefreshCw } from 'lucide-react'
import GardenScene, { type GardenSceneText } from '../knowledge/GardenScene'
import { loadDataJson } from '../../utils/dataJson'
import { Page } from '../../components/ui'
import { SearchInput } from '../../components/ui/SearchInput'
import type { CompanyIndexEntry } from '../../data/siteMap'
import { loadSiteIndex } from '../site-search/load'
import { openSitePath } from '../site-search/navigate'
import type { SiteIndex } from '../site-search/types'
import { buildExploreGraph, selectSeeds, type ExploreGraph } from './model'
import { errorText } from '../../utils/errorText'
import '../knowledge/knowledge.css'
import './site-explore.css'

const SCENE_TEXT: GardenSceneText = {
  idle: '整个站点，一株蒲公英',
  focus: '一颗种子，一片关联',
  aria: '3D 全站蒲公英：每颗种子是站内一个页面或一篇内容，亮线是页面之间真实存在的链接',
  fallback: '当前浏览器无法启用 3D 渲染，请使用右侧列表浏览。',
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; index: SiteIndex; graph: ExploreGraph }

async function loadAll(fresh: boolean): Promise<{ index: SiteIndex; graph: ExploreGraph }> {
  const [index, companies] = await Promise.all([
    loadSiteIndex({ fresh }),
    // 公司索引失败不挡整页：没有公司库种子照样能用
    loadDataJson<{ items?: unknown }>('company-index.json').then(d => (Array.isArray(d.items) ? d.items as CompanyIndexEntry[] : []), () => []),
  ])
  return { index, graph: buildExploreGraph(index, companies) }
}

export default function SiteExplore(): JSX.Element {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const cluster = params.get('c') ?? ''
  const focus = params.get('focus') ?? ''
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [revision, setRevision] = useState(0)
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    loadAll(revision > 0).then(
      data => { if (active) setState({ status: 'ready', ...data }) },
      (e: unknown) => { if (active) setState({ status: 'error', message: errorText(e) }) },
    )
    return () => { active = false }
  }, [revision])

  useEffect(() => { setPage(0) }, [query, cluster, focus])

  // 地址里只留非空参数；输入搜索词时 replace，不在历史里堆一串
  const update = useCallback((next: { q?: string; c?: string; focus?: string }, replace = false) => {
    const merged = { q: query, c: cluster, focus, ...next }
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(merged)) if (v) out.set(k, v)
    setParams(out, { replace })
  }, [query, cluster, focus, setParams])

  const ready = state.status === 'ready' ? state : null
  const graph = ready?.graph
  const selection = useMemo(
    () => (ready ? selectSeeds(ready.graph, ready.index, { query, cluster, focus, page }) : null),
    [ready, query, cluster, focus, page],
  )
  const clusterLabel = useMemo(() => new Map(graph?.clusters.map(c => [c.id, c.label]) ?? []), [graph])
  const categoryOf = useCallback((path: string) => clusterLabel.get(graph?.byPath.get(path)?.cluster ?? '') ?? '其他', [graph, clusterLabel])
  const groups = useMemo(() => graph?.clusters.map(c => c.label) ?? [], [graph])
  const sceneNodes = useMemo(() => selection?.visible.map(n => ({ path: n.path, title: n.title })) ?? [], [selection])
  const selected = selection?.focused
  const open = (path: string) => { const n = graph?.byPath.get(path); openSitePath(navigate, path, n?.full) }

  return (
    <Page className="site-explore">
      <section className="kb-garden" aria-label="全站蒲公英">
        <div className="kb-garden-head">
          <div>
            <span className="kb-eyebrow">一张图看全站</span>
            <h1 className="site-explore__title">全站蒲公英</h1>
            <p>{graph ? `${graph.nodes.length} 颗种子 · ${graph.edges.length} 条站内链接 · ${graph.clusters.length} 个栏目` : '站内每个页面、页签和每篇内容都是一颗种子，真实的站内链接把它们连在一起。'}</p>
          </div>
          <button type="button" onClick={() => setRevision(n => n + 1)} disabled={state.status === 'loading'}><RefreshCw size={15} />重新载入</button>
        </div>
        <div className="kb-garden-controls">
          <SearchInput aria-label="搜索全站" placeholder="搜索页面、页签、文章、公司，如 龙虎榜、固态、txkg" value={query} onQuery={q => update({ q, focus: '' }, true)} />
          <select aria-label="栏目" value={cluster} onChange={e => update({ c: e.target.value, focus: '' })}>
            <option value="">全部栏目</option>
            {graph?.clusters.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <label>缩放 <input aria-label="网络缩放" type="range" min="0.6" max="1.6" step="0.1" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
          <button type="button" aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? <Play size={14} /> : <Pause size={14} />}{paused ? '播放动效' : '暂停动效'}</button>
          {focus && <button type="button" onClick={() => update({ focus: '' })}>返回全景</button>}
        </div>
        {state.status === 'error' && <p role="alert" className="kb-alert">站点索引载入失败：{state.message}。点「重新载入」再试。</p>}
        {state.status === 'loading' ? <p role="status" className="kb-muted">正在载入站点索引…</p> : selection && graph && (
          <div className="kb-garden-layout">
            <div className="kb-garden-canvas">
              <GardenScene
                nodes={sceneNodes} groups={groups} edges={graph.edges} focus={focus} zoom={zoom} paused={paused} decorative={false}
                categoryOf={categoryOf} text={SCENE_TEXT}
                onBack={() => update({ focus: '' })}
                onFocus={path => update({ focus: path })}
              />
              <p className="kb-garden-legend">显示 {selection.visible.length} / {selection.filtered.length} 颗种子 · 颜色：栏目 · 亮线：当前种子之间的站内链接</p>
            </div>
            <aside className="kb-garden-list">
              {selected && (
                <div className="kb-garden-selected">
                  <span className="kb-eyebrow">{selected.kindLabel} · {clusterLabel.get(selected.cluster) ?? ''} · {(graph.neighbors.get(selected.path)?.size ?? 0)} 个关联</span>
                  <h3>{selected.title}{selected.code && <small className="site-explore__code">{selected.code}</small>}</h3>
                  {selected.summary && <p className="site-explore__summary">{selected.summary}</p>}
                  <button type="button" className="kb-primary" onClick={() => open(selected.path)}>打开这一页<ArrowUpRight size={15} /></button>
                </div>
              )}
              <h3>{focus ? '关联' : query ? '搜索结果' : cluster ? clusterLabel.get(cluster) : '全景'} <small>{selection.filtered.length - (selected ? 1 : 0)}</small></h3>
              {selection.visible.filter(n => n !== selected).map(n => (
                <div key={n.path}>
                  <button type="button" onClick={() => update({ focus: n.path })}>{n.title}{n.archived ? '（已舍弃）' : ''}</button>
                  <button type="button" aria-label={`打开 ${n.title}`} onClick={() => open(n.path)}><ArrowUpRight size={14} /></button>
                  <small>{n.kindLabel} · {clusterLabel.get(n.cluster) ?? ''}{n.code ? ` · ${n.code}` : ''}</small>
                </div>
              ))}
              {!selection.filtered.length && <p className="kb-muted">没有匹配的种子，换个词试试。</p>}
              <div className="kb-garden-paging">
                <button type="button" disabled={!page} onClick={() => setPage(n => n - 1)}>上一页</button>
                <span>{Math.min(page, selection.pageCount - 1) + 1} / {selection.pageCount}</span>
                <button type="button" disabled={page + 1 >= selection.pageCount} onClick={() => setPage(n => n + 1)}>下一页</button>
              </div>
            </aside>
          </div>
        )}
      </section>
    </Page>
  )
}
