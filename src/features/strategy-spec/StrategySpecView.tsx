import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, ListOrdered } from 'lucide-react'
import { Dialog, TableWrap } from '../../components/ui'
import { useActiveSection } from '../../components/ui/useActiveSection'
import { normalizeVersion } from './catalog'
import { compareSpecs, parseCompare, type SectionDiff } from './compare'
import { CURRENT_SPEC, SPEC_VERSIONS, currentSpec, findSpec, loadSpec, type SpecVersionInfo } from './index'
import type { SpecBlock, SpecSection, StrategySpec } from './types'

const DIFF_LABEL: Record<SectionDiff['status'], string> = {
  same: '相同',
  changed: '有变化',
  added: '新增',
  removed: '删除',
}

function Block({ block }: { block: SpecBlock }): JSX.Element {
  if (block.type === 'p') return <p className="ss-p">{block.text}</p>
  if (block.type === 'note') return <p className="ss-note" role="note">{block.text}</p>
  if (block.type === 'list') {
    const Tag = block.ordered ? 'ol' : 'ul'
    return <Tag className="ss-list">{block.items.map(item => <li key={item}>{item}</li>)}</Tag>
  }
  return (
    <figure className="ss-table">
      {block.caption ? <figcaption className="ss-table__caption">{block.caption}</figcaption> : null}
      <TableWrap label={block.caption ?? block.head.join('、')}>
        <table className="cs-table">
          <thead>
            <tr>{block.head.map(cell => <th key={cell} scope="col">{cell}</th>)}</tr>
          </thead>
          <tbody>
            {block.rows.map(row => (
              <tr key={row.join('|')}>
                {row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </figure>
  )
}

function Section({ section, groupLabel }: { section: SpecSection; groupLabel?: string }): JSX.Element {
  return (
    <section className="ss-section" id={`ss-${section.id}`} aria-labelledby={`ss-${section.id}-title`}>
      {groupLabel ? <p className="ss-section__group" aria-hidden="true">{groupLabel}</p> : null}
      {/* tabIndex=-1：从手机目录跳转后把焦点移到章标题 */}
      <h2 id={`ss-${section.id}-title`} tabIndex={-1}>{section.title}</h2>
      {section.blocks.map((block, i) => <Block key={i} block={block} />)}
    </section>
  )
}

function VersionMeta({ spec }: { spec: StrategySpec }): JSX.Element {
  return (
    <dl className="ss-meta" data-testid="ss-meta">
      <div><dt>版本</dt><dd>v{spec.version}{spec.status === 'current' ? '（现行）' : '（已归档）'}</dd></div>
      <div><dt>成文日期</dt><dd>{spec.date}</dd></div>
      <div><dt>数据截至</dt><dd>{spec.dataThrough}</dd></div>
      <div>
        <dt>组成部件</dt>
        <dd>{spec.components.map(c => `${c.label} ${c.version}`).join(' · ')}</dd>
      </div>
    </dl>
  )
}

const sectionAnchor = (section: SpecSection): string => `ss-${section.id}`

/** 目录分组：按章节 id 归类（所有版本通用）；版本里没有的章自动略过，没登记的章落到最后一组 */
const SPEC_GROUPS: { id: string; label: string; ids: string[] }[] = [
  { id: 'scope', label: '适用与配置', ids: ['overview', 'scope', 'tiers'] },
  { id: 'signal', label: '信号与执行', ids: ['macro-score', 'breakers', 'tactical', 'repair', 'data-timing', 'radar-heat', 'matrix', 'execution', 'warnings'] },
  { id: 'evidence', label: '历史检验与局限', ids: ['evidence', 'alternatives', 'return-objective', 'limits'] },
  { id: 'appendix', label: '版本与附录', ids: ['versioning'] },
]

export interface SpecSectionGroup { id: string; label: string; sections: SpecSection[] }

export function groupSections(sections: SpecSection[]): SpecSectionGroup[] {
  const placed = new Set<string>()
  const groups = SPEC_GROUPS.map(group => {
    const list = group.ids.flatMap(id => sections.filter(section => section.id === id))
    list.forEach(section => placed.add(section.id))
    return { id: group.id, label: group.label, sections: list }
  })
  const rest = sections.filter(section => !placed.has(section.id))
  if (rest.length) groups[groups.length - 1].sections.push(...rest)
  return groups.filter(group => group.sections.length > 0)
}

const groupLabelOf = (sections: SpecSection[]): Map<string, string> => {
  const map = new Map<string, string>()
  for (const group of groupSections(sections)) for (const section of group.sections) map.set(section.id, group.label)
  return map
}

function TocList({ spec, active, onPick }: {
  spec: StrategySpec
  active: string
  onPick?: (event: React.MouseEvent<HTMLAnchorElement>, id: string) => void
}): JSX.Element {
  return (
    <>
      {groupSections(spec.sections).map(group => (
        <div key={group.id} className="ss-toc__group" role="group" aria-label={group.label}>
          <p className="ss-toc__group-title" aria-hidden="true">{group.label}</p>
          <ol>
            {group.sections.map(section => {
              const id = sectionAnchor(section)
              const current = active === id
              return (
                <li key={section.id}>
                  <a
                    href={`#${id}`}
                    className={current ? 'is-active' : undefined}
                    aria-current={current ? 'location' : undefined}
                    onClick={onPick ? event => onPick(event, id) : undefined}
                  >
                    {section.title}
                  </a>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </>
  )
}

/** 宽屏右侧吸顶目录：高亮当前章，并把高亮项滚进目录自身的可视区（不带动整页） */
function Toc({ spec, active }: { spec: StrategySpec; active: string }): JSX.Element {
  const navRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const box = navRef.current
    const link = box?.querySelector<HTMLElement>('[aria-current="location"]')
    if (!box || !link || box.scrollHeight <= box.clientHeight) return
    const top = link.offsetTop
    if (top < box.scrollTop || top + link.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, top - box.clientHeight / 2)
    }
  }, [active])
  return (
    <nav className="ss-toc" aria-label="说明书目录" data-testid="ss-toc" ref={navRef}>
      <p className="ss-toc__title" aria-hidden="true">目录</p>
      <TocList spec={spec} active={active} />
    </nav>
  )
}

/**
 * 窄屏浮动「目录」按钮（左下角，避开右下角回到顶部）：显示当前章，点开底部弹层列出全部章节。
 * 点章节后关闭弹层、跳到该章并把焦点移到章标题；Esc、点遮罩或「关闭」也能关闭，焦点回到按钮。
 */
function TocSheet({ spec, active }: { spec: StrategySpec; active: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const pendingRef = useRef<string | null>(null)
  const current = spec.sections.find(section => sectionAnchor(section) === active) ?? spec.sections[0]

  useEffect(() => {
    if (open) {
      // Dialog 先聚焦第一个链接；改为聚焦当前章，长目录里直接看到自己读到哪
      document.querySelector<HTMLElement>('.ss-toc-sheet [aria-current="location"]')?.focus()
      return
    }
    const id = pendingRef.current
    if (!id) return
    pendingRef.current = null
    // 此时弹层已关、背景滚动已解锁、焦点已还给按钮：再跳转并把焦点交给章标题
    const target = document.getElementById(id)
    if (!target) return
    if (window.location.hash === `#${id}`) target.scrollIntoView?.({ block: 'start' })
    else window.location.hash = id
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }, [open])

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        className="ss-toc-fab"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={current ? `目录，当前：${current.title}` : '目录'}
        onClick={() => setOpen(true)}
        data-testid="ss-toc-fab"
      >
        <ListOrdered size={16} strokeWidth={2} aria-hidden="true" />
        <span className="ss-toc-fab__label">目录</span>
        {current ? <span className="ss-toc-fab__current">{current.title}</span> : null}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="目录"
        size="sm"
        className="ss-toc-sheet"
        fallbackFocusRef={buttonRef}
        actions={<button type="button" className="ss-picker__compare" onClick={() => setOpen(false)}>关闭</button>}
      >
        <nav aria-label="说明书目录" data-testid="ss-toc-sheet">
          <TocList
            spec={spec}
            active={active}
            onPick={(event, id) => {
              event.preventDefault()
              pendingRef.current = id
              setOpen(false)
            }}
          />
        </nav>
      </Dialog>
    </>
  )
}

function VersionPicker({ versions, latest, active, comparing }: {
  versions: SpecVersionInfo[]
  latest: string
  active: string
  comparing: boolean
}): JSX.Element {
  const [, setParams] = useSearchParams()
  const canCompare = versions.length >= 2
  return (
    <div className="ss-picker" data-testid="ss-picker">
      <label className="ss-picker__field">
        <span>查看版本</span>
        <select
          value={comparing ? '' : active}
          onChange={event => setParams(event.target.value ? { v: event.target.value } : {})}
          data-testid="ss-version-select"
        >
          {comparing ? <option value="">（对比中）</option> : null}
          {versions.map(info => (
            <option key={info.version} value={info.version}>
              v{info.version} · {info.date}{info.version === latest ? '（现行）' : ''}
            </option>
          ))}
        </select>
      </label>
      {canCompare ? (
        <button
          type="button"
          className="ss-picker__compare"
          data-testid="ss-compare-start"
          onClick={() => setParams({ compare: `${versions[1].version}..${versions[0].version}` })}
        >
          对比最近两个版本
        </button>
      ) : (
        <p className="ss-picker__hint" data-testid="ss-compare-hint">
          目前只有一个版本。以后升级后，可以在这里逐章对比任意两个版本。
        </p>
      )}
    </div>
  )
}

function CompareView({ left, right, versions }: { left: StrategySpec; right: StrategySpec; versions: SpecVersionInfo[] }): JSX.Element {
  const [, setParams] = useSearchParams()
  const diffs = useMemo(() => compareSpecs(left, right), [left, right])
  const changed = diffs.filter(diff => diff.status !== 'same').length
  const pick = (side: 'left' | 'right', version: string) => {
    const next = side === 'left' ? `${version}..${right.version}` : `${left.version}..${version}`
    setParams({ compare: next })
  }
  return (
    <div className="ss-compare" data-testid="ss-compare">
      <div className="ss-compare__pickers">
        {(['left', 'right'] as const).map(side => (
          <label key={side} className="ss-picker__field">
            <span>{side === 'left' ? '旧版本' : '新版本'}</span>
            <select
              value={(side === 'left' ? left : right).version}
              onChange={event => pick(side, event.target.value)}
              data-testid={`ss-compare-${side}`}
            >
              {versions.map(info => <option key={info.version} value={info.version}>v{info.version} · {info.date}</option>)}
            </select>
          </label>
        ))}
        <button type="button" className="ss-picker__compare" onClick={() => setParams({})}>退出对比</button>
      </div>
      <p className="ss-compare__summary" data-testid="ss-compare-summary">
        v{left.version} → v{right.version}：{diffs.length} 章里有 {changed} 章不同。
      </p>
      {right.changes.length ? (
        <div className="ss-changes">
          <h2>v{right.version} 的改动说明</h2>
          <ul className="ss-list">{right.changes.map(change => <li key={change}>{change}</li>)}</ul>
        </div>
      ) : null}
      {diffs.map(diff => (
        <details key={diff.id} className={`ss-diff ss-diff--${diff.status}`} open={diff.status !== 'same'} data-status={diff.status}>
          <summary>
            <span className="ss-diff__title">{diff.title}</span>
            <span className={`ss-diff__badge ss-diff__badge--${diff.status}`}>{DIFF_LABEL[diff.status]}</span>
          </summary>
          <div className="ss-diff__cols">
            <div className="ss-diff__col">
              <p className="ss-diff__side">v{left.version}</p>
              {diff.left ? diff.left.blocks.map((block, i) => <Block key={i} block={block} />) : <p className="ss-p ss-muted">（这一版没有这一章）</p>}
            </div>
            <div className="ss-diff__col">
              <p className="ss-diff__side">v{right.version}</p>
              {diff.right ? diff.right.blocks.map((block, i) => <Block key={i} block={block} />) : <p className="ss-p ss-muted">（这一版删除了这一章）</p>}
            </div>
          </div>
        </details>
      ))}
    </div>
  )
}

type SpecLibrary = {
  versions: SpecVersionInfo[]
  latest: StrategySpec
  /** undefined = 正文还在加载；null = 没有这个版本 */
  get: (version: string | null | undefined) => StrategySpec | null | undefined
  error: string | null
}

/**
 * 传入 specs（测试）时全部同步可得；不传时只有现行版本随页面打包，
 * 网址指定的已归档版本或对比版本按需加载。
 */
function useSpecLibrary(specs: StrategySpec[] | undefined, wanted: string[]): SpecLibrary {
  const [loaded, setLoaded] = useState<Record<string, StrategySpec>>({ [CURRENT_SPEC.version]: CURRENT_SPEC })
  const [error, setError] = useState<string | null>(null)
  const known = useMemo(() => new Set(SPEC_VERSIONS.map(info => info.version)), [])
  const pending = specs ? [] : wanted.map(normalizeVersion).filter(v => known.has(v) && !loaded[v])
  const pendingKey = [...new Set(pending)].join(',')

  useEffect(() => {
    if (!pendingKey) return
    let alive = true
    setError(null)
    Promise.all(pendingKey.split(',').map(v => loadSpec(v))).then(
      list => {
        if (!alive) return
        setLoaded(prev => {
          const next = { ...prev }
          for (const spec of list) if (spec) next[spec.version] = spec
          return next
        })
      },
      (reason: unknown) => {
        if (alive) setError(reason instanceof Error ? reason.message : String(reason))
      },
    )
    return () => { alive = false }
  }, [pendingKey])

  if (specs) {
    return {
      versions: specs.map(spec => ({ version: spec.version, date: spec.date })),
      latest: currentSpec(specs),
      get: version => findSpec(version, specs),
      error: null,
    }
  }
  return {
    versions: SPEC_VERSIONS,
    latest: CURRENT_SPEC,
    get: version => {
      if (!version) return null
      const v = normalizeVersion(version)
      if (!known.has(v)) return null
      return loaded[v] ?? (error ? null : undefined)
    },
    error,
  }
}

export default function StrategySpecView({ specs }: { specs?: StrategySpec[] }): JSX.Element {
  const [params] = useSearchParams()
  const compareVersions = parseCompare(params.get('compare'))
  const requested = params.get('v')
  const library = useSpecLibrary(specs, compareVersions ?? (requested ? [requested] : []))
  const compare = compareVersions ? [library.get(compareVersions[0]), library.get(compareVersions[1])] as const : null
  const comparePair = compare && compare[0] && compare[1] ? [compare[0], compare[1]] as [StrategySpec, StrategySpec] : null
  const requestedSpec = library.get(requested)
  const loading = compare
    ? compare.some(spec => spec === undefined)
    : requestedSpec === undefined
  const latest = library.latest
  const active = requestedSpec ?? latest
  const missing = !loading && !library.error && ((requested && !requestedSpec) || (compareVersions && !comparePair))
  const reading = !loading && !comparePair
  const groupLabels = useMemo(() => groupLabelOf(active.sections), [active])
  const activeSection = useActiveSection(reading ? active.sections.map(sectionAnchor) : [])
  // 手机上版本选择与「这一版的改动」默认收进一行，点开再看
  const [headOpen, setHeadOpen] = useState(false)
  const bodyClass = ['ss-body', reading && 'ss-body--reading', headOpen && 'is-head-open'].filter(Boolean).join(' ')

  return (
    <div className={bodyClass}>
      {reading ? (
        <button
          type="button"
          className="ss-head-toggle"
          aria-expanded={headOpen}
          aria-controls="ss-head-picker ss-cover-details"
          onClick={() => setHeadOpen(value => !value)}
          data-testid="ss-head-toggle"
        >
          <span className="ss-head-toggle__ver">v{active.version}{active.status === 'current' ? ' 现行' : ' 已归档'}</span>
          <span aria-hidden="true">·</span>
          <span>{active.date}</span>
          <span aria-hidden="true">·</span>
          <span className="ss-head-toggle__more">{headOpen ? '收起' : '更新内容与版本'}</span>
          <ChevronDown className="ss-head-toggle__icon" size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
      <div id="ss-head-picker" className="ss-head-picker">
        <VersionPicker
          versions={library.versions}
          latest={latest.version}
          active={requestedSpec ? requestedSpec.version : requested && loading ? normalizeVersion(requested) : latest.version}
          comparing={Boolean(compareVersions && (comparePair || loading))}
        />
      </div>
      {library.error ? (
        <p className="ss-note" role="status" data-testid="ss-load-error">这一版的正文没能加载（{library.error}），请刷新重试。</p>
      ) : null}
      {missing ? (
        <p className="ss-note" role="status" data-testid="ss-missing">找不到指定的版本，已显示现行版本 v{latest.version}。</p>
      ) : null}
      {loading ? (
        <p className="ss-note" role="status" aria-live="polite" data-testid="ss-loading">正在载入所选版本…</p>
      ) : comparePair ? (
        <CompareView left={comparePair[0]} right={comparePair[1]} versions={library.versions} />
      ) : (
        <div className="ss-layout">
          <div className="ss-main">
            {active.status === 'archived' ? (
              <p className="ss-note" role="status" data-testid="ss-archived">
                这是已归档的 v{active.version}，现行版本是 <Link to={`?v=${latest.version}`}>v{latest.version}</Link>。
              </p>
            ) : null}
            <header className="ss-cover" data-testid="ss-cover">
              <p className="ss-cover__kicker">{active.title} · v{active.version}</p>
              <p className="ss-cover__summary">{active.summary}</p>
              <div id="ss-cover-details" className="ss-cover__details">
                <VersionMeta spec={active} />
                <div className="ss-changes">
                  <h2>这一版的改动</h2>
                  <ul className="ss-list">{active.changes.map(change => <li key={change}>{change}</li>)}</ul>
                </div>
              </div>
            </header>
            {active.sections.map((section, i) => {
              const label = groupLabels.get(section.id)
              const prev = i > 0 ? groupLabels.get(active.sections[i - 1].id) : undefined
              return <Section key={section.id} section={section} groupLabel={label !== prev ? label : undefined} />
            })}
          </div>
          <aside className="ss-aside">
            <Toc spec={active} active={activeSection} />
          </aside>
          <TocSheet spec={active} active={activeSection} />
        </div>
      )}
    </div>
  )
}
