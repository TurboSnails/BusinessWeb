import React, { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import CandidateButton from '../../../components/CandidateButton'
import PlainCard from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { EmptyState, TableWrap } from '../../../components/ui'
import { hasCandidate } from '../../candidates/store'
import { useCandidates } from '../../candidates/useCandidates'
import { useScreen } from '../data'
import { VerdictLegend } from '../VerdictLegend'
import type { FactorGroup, FactorKey, FactorMeta, PresetKey, PresetMeta, ScreenFile } from '../types'
import { VERDICT_LABEL } from '../verdict'
import { researchNotesPath, useCnResearchCodes } from './companyResearch'
import { buildExposure, type DistItem } from './exposure'
import {
  applyScreenFilters, FIRST_ROWS, PAGE_CHUNK, parseScreenFilters, toggleSort,
  writeScreenFilters, type ScreenFilters, type SortKey,
} from './filters'
import {
  flagLabels, formatMcapYi, formatPeDisplay, formatPctRank, formatRaw, formatScore,
  presetComponentsText, presetShort, SIZE_TIER_LABEL,
} from './format'
import { expandRows, type ScreenRow } from './rows'

const TABLE_FACTORS: { sort: SortKey; key: FactorKey; fallbackShort: string }[] = [
  { sort: 'pe', key: 'cn_ep_ttm', fallbackShort: 'PE' },
  { sort: 'pb', key: 'cn_bp', fallbackShort: 'PB' },
  { sort: 'dy', key: 'cn_dy_ttm', fallbackShort: '股息率' },
  { sort: 'roe', key: 'cn_roe_ttm', fallbackShort: 'ROE' },
  { sort: 'gpa', key: 'cn_gpa_ttm', fallbackShort: '毛利/资产' },
  { sort: 'growth', key: 'cn_np_growth_yoy', fallbackShort: '扣非同比' },
  { sort: 'sue', key: 'cn_sue', fallbackShort: 'SUE' },
]

const GROUP_ORDER: FactorGroup[] = ['价值', '股东回报', '盈利', '质量', '投资', '成长', '盈余惊喜']

function useScreenFilters(presets: PresetKey[]): [ScreenFilters, (patch: Partial<ScreenFilters> | ScreenFilters) => void] {
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => parseScreenFilters(params, presets), [params, presets])
  const setFilters = (patch: Partial<ScreenFilters> | ScreenFilters) => {
    const nextFilters = { ...filters, ...patch }
    setParams(writeScreenFilters(params, nextFilters), { replace: true, preventScrollReset: true })
  }
  return [filters, setFilters]
}

function PctBar({ pct }: { pct: number | null }): JSX.Element {
  const width = pct == null ? 0 : Math.max(0, Math.min(100, pct))
  return (
    <svg className="fq-pctbar" viewBox="0 0 100 6" width={36} height={6} aria-hidden="true">
      <rect className="fq-pctbar__track" width="100" height="6" />
      <rect className="fq-pctbar__fill" width={width} height="6" />
    </svg>
  )
}

function factorRaw(row: ScreenRow, meta: FactorMeta): string {
  if (meta.key === 'cn_ep_ttm' || meta.key === 'cn_ep_ded_ttm') {
    return formatPeDisplay(row.display[meta.key], row.flags, meta.key, row.pct[meta.key])
  }
  return formatRaw(row.display[meta.key], meta.unit)
}

function FactorCell({
  row, meta,
}: { row: ScreenRow; meta: FactorMeta | undefined }): JSX.Element {
  if (!meta) return <td className="fq-num">—</td>
  const pct = row.pct[meta.key]
  const scope = row.pctScope[meta.key]
  return (
    <td className="fq-cell-factor">
      <span className="fq-cell-factor__raw">{factorRaw(row, meta)}</span>
      <span className="fq-cell-factor__pct">
        <PctBar pct={pct} />
        <small>{formatPctRank(pct, scope)}</small>
      </span>
    </td>
  )
}

function SortTh({
  label, sortKey, filters, onSort,
}: { label: string; sortKey: SortKey; filters: ScreenFilters; onSort: (k: SortKey) => void }): JSX.Element {
  const active = filters.sort === sortKey
  const ariaSort = active ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'
  return (
    <th scope="col" aria-sort={ariaSort}>
      <button type="button" className={active ? 'fq-sort is-active' : 'fq-sort'} onClick={() => onSort(sortKey)}>
        {label}
        {active ? <span aria-hidden="true">{filters.dir === 'asc' ? ' ↑' : ' ↓'}</span> : null}
      </button>
    </th>
  )
}

function ResearchBadge({ code }: { code: string }): JSX.Element {
  return (
    <Link
      className="fq-research-badge"
      to={researchNotesPath(code)}
      onClick={e => e.stopPropagation()}
      title="打开站内研究页"
    >
      有研究
    </Link>
  )
}

function StockPortrait({
  row, factors, hasResearch, isCandidate, onToggleCandidate,
}: {
  row: ScreenRow
  factors: FactorMeta[]
  hasResearch: boolean
  isCandidate: boolean
  onToggleCandidate: () => void
}): JSX.Element {
  const labels = flagLabels(row.flags)
  const byGroup = GROUP_ORDER
    .map(group => ({ group, items: factors.filter(f => f.group === group) }))
    .filter(g => g.items.length > 0)
  return (
    <div className="fq-portrait">
      <div className="fq-portrait__meta">
        <p>
          <strong>{row.name}</strong>
          {hasResearch ? <>{' '}<ResearchBadge code={row.code} /></> : null}
          <span className="fq-mono"> {row.code}</span>
          <span> · {row.industry}</span>
          {row.sizeTier != null ? <span> · 市值档 {SIZE_TIER_LABEL[row.sizeTier]}</span> : null}
        </p>
        <p className="fq-note">
          最新报告期 {row.reportPeriod ?? '—'}
          {row.f8 != null ? ` · F8 总分 ${row.f8}` : ' · F8 —'}
          {labels.length ? ` · ${labels.join('、')}` : ''}
        </p>
        <p className="fq-portrait__actions">
          <Link to={`/market-mood/stock?code=${encodeURIComponent(row.code)}`}>开盘啦 · 个股页</Link>
          {hasResearch ? (
            <>
              {' · '}
              <Link to={researchNotesPath(row.code)}>站内研究页</Link>
            </>
          ) : null}
          <span
            className="fq-portrait__cand"
            onClick={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
          >
            <CandidateButton on={isCandidate} onClick={onToggleCandidate} />
          </span>
        </p>
      </div>
      <div className="fq-portrait__groups">
        {byGroup.map(({ group, items }) => (
          <div key={group} className="fq-portrait__group">
            <h4>{group}</h4>
            <ul>
              {items.map(f => {
                const pct = row.pct[f.key]
                return (
                  <li key={f.key}>
                    <span className="fq-portrait__label">{f.short}</span>
                    <PctBar pct={pct} />
                    <span className="fq-portrait__vals">
                      <strong>{factorRaw(row, f)}</strong>
                      <small>{formatPctRank(pct, row.pctScope[f.key])}</small>
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="fq-note">百分位按申万一级行业内计算（样本不足时改全市场），只作展示；规则本身不做行业中性。</p>
    </div>
  )
}

function ExposurePanel({
  data, rows, preset, presets,
}: { data: ScreenFile; rows: ScreenRow[]; preset: PresetKey; presets: PresetMeta[] }): JSX.Element {
  const summary = useMemo(() => buildExposure(rows, data, preset), [rows, data, preset])
  const shortOf = (key: PresetKey) => presetShort(presets.find(p => p.key === key))
  const labelOf = (key: PresetKey) => presets.find(p => p.key === key)?.label ?? key
  return (
    <PlainFold id="fq-exposure" className="fq-exposure" title="名单里都是些什么公司" plain={exposurePlain(summary.industry)}>
      <p className="fq-intro">
        本规则进入前 20% 约 {summary.top20Count} 只（主口径股票池 {summary.poolCount} 只）。散户难以全部照做，下面名单用于缩小研究范围，不是买入清单。
      </p>
      <div className="fq-exposure__grid">
        <div>
          <h3>行业分布（对比股票池）</h3>
          <ul className="fq-dist">
            {summary.industry.slice(0, 12).map(item => (
              <li key={item.label}>
                <span className="fq-dist__label">{item.label}</span>
                <span className="fq-dist__bars" title={`前 20% ${(item.topShare * 100).toFixed(0)}% · 股票池 ${(item.poolShare * 100).toFixed(0)}%`}>
                  <svg className="fq-dist__svg" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">
                    <rect className="fq-dist__bar fq-dist__bar--top" x="0" y="0" width={Math.max(0, Math.min(100, item.topShare * 100))} height="5" />
                    <rect className="fq-dist__bar fq-dist__bar--pool" x="0" y="8" width={Math.max(0, Math.min(100, item.poolShare * 100))} height="5" />
                  </svg>
                </span>
                <span className="fq-dist__num">{(item.topShare * 100).toFixed(0)}% / {(item.poolShare * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
          <p className="fq-note">上条为当前规则前 20%，下条为股票池。</p>
        </div>
        <div>
          <h3>市值档分布</h3>
          <ul className="fq-dist">
            {summary.sizeTier.map(item => (
              <li key={item.label}>
                <span className="fq-dist__label">{item.label}</span>
                <span className="fq-dist__bars">
                  <svg className="fq-dist__svg" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">
                    <rect className="fq-dist__bar fq-dist__bar--top" x="0" y="0" width={Math.max(0, Math.min(100, item.topShare * 100))} height="5" />
                    <rect className="fq-dist__bar fq-dist__bar--pool" x="0" y="8" width={Math.max(0, Math.min(100, item.poolShare * 100))} height="5" />
                  </svg>
                </span>
                <span className="fq-dist__num">{(item.topShare * 100).toFixed(0)}% / {(item.poolShare * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <h3>{summary.overlap.keys.length} 套规则两两重叠（前 20% 只数）</h3>
      <TableWrap label="规则两两重叠" className="fq-table-scroll">
        <table className="fq-overlap">
          <thead>
            <tr>
              <th scope="col">规则</th>
              {summary.overlap.keys.map(key => (
                <th key={key} scope="col" title={labelOf(key)}>{shortOf(key)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.overlap.keys.map((rowKey, i) => (
              <tr key={rowKey}>
                <th scope="row" title={labelOf(rowKey)}>{shortOf(rowKey)}</th>
                {summary.overlap.matrix[i].map((n, j) => (
                  <td key={summary.overlap.keys[j]} className={i === j ? 'fq-overlap__diag' : undefined}>{n}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </PlainFold>
  )
}

function exposurePlain(industry: DistItem[]): string {
  const first = industry[0]
  return first ? `${first.label}最多，占 ${(first.topShare * 100).toFixed(0)}%。` : '还没有名单。'
}

function PresetPicker({
  presets, value, onChange,
}: { presets: PresetMeta[]; value: PresetKey; onChange: (key: PresetKey) => void }): JSX.Element {
  const current = presets.find(p => p.key === value) ?? presets[0]
  return (
    <PlainFold id="fq-presets" className="fq-presets" title="换一套排队规则"
      plain={current ? `现在用「${current.label}」：${VERDICT_LABEL[current.verdict]}。` : '还没有规则。'}>
      <p className="fq-intro">每套规则都是事先写好的，点一下就按它重新排队。</p>
      <VerdictLegend />
      <div className="fq-preset-grid" role="list">
        {presets.map(preset => {
          const active = preset.key === value
          return (
            <button
              key={preset.key}
              type="button"
              role="listitem"
              className={active ? 'fq-preset is-active' : 'fq-preset'}
              aria-pressed={active}
              onClick={() => onChange(preset.key)}
            >
              <strong>{preset.label}</strong>
              <span className="fq-preset__parts">{presetComponentsText(preset)}</span>
              <span className="fq-verdict" data-verdict={preset.verdict}>
                <span className="fq-verdict__text">{VERDICT_LABEL[preset.verdict]}</span>
              </span>
            </button>
          )
        })}
      </div>
      {current && (
        <div className="fq-preset-note">
          <p><span className="fq-label">{VERDICT_LABEL[current.verdict]}</span> {current.verdictNote}</p>
          <p className="fq-note">成分：{presetComponentsText(current)}</p>
          {current.selectionNote ? <p className="fq-note">选股口径说明：{current.selectionNote}</p> : null}
        </div>
      )}
    </PlainFold>
  )
}

/** 最上面一句话：这些规则到底有没有用。只数判定，不改判定 */
function ScreenVerdict({ data }: { data: ScreenFile }): JSX.Element {
  const passed = data.presets.filter(p => p.verdict === 'lockbox_passed')
  const close = data.presets.filter(p => p.verdict === 'lockbox_weak' || p.verdict === 'lockbox_pending')
  const rest = data.presets.length - passed.length - close.length
  return (
    <PlainCard testId="fq-verdict" tone={passed.length ? 'good' : 'mid'}
      title={passed.length ? `有 ${passed.length} 套选股规则通过了检验` : '这些选股规则，还没有一套能证明赚钱'}
      action="只拿来找研究对象。看到不认识的公司，先看它的研究，别照着名单买。"
      rows={[
        ...(passed.length ? [{ id: 'passed', label: '通过的', word: passed.map(p => p.label).join('、'), tone: 'good' as const }] : []),
        ...(close.length ? [{ id: 'close', label: '最接近的', word: `${close.map(p => p.label).join('、')}：方向对，证据不够`, tone: 'mid' as const }] : []),
        { id: 'rest', label: '没通过或只作比较的', word: `${rest} 套`, tone: 'bad' as const },
      ]}
      note={`名单按 ${data.asof} 的数据算，每月初更新一次；财报最新到 ${data.dataSnapshot.latestReportPeriod}。`} />
  )
}

export function ScreenTab({ data }: { data: ScreenFile }): JSX.Element {
  const presetKeys = useMemo(() => data.presets.map(p => p.key), [data.presets])
  const [filters, setFilters] = useScreenFilters(presetKeys)
  const { codes: researchCodes } = useCnResearchCodes()
  const candidates = useCandidates(true)
  const allRows = useMemo(() => expandRows(data), [data])
  const filtered = useMemo(
    () => applyScreenFilters(allRows, filters, { researchedCodes: researchCodes }),
    [allRows, filters, researchCodes],
  )
  const [limit, setLimit] = useState(FIRST_ROWS)
  const [expanded, setExpanded] = useState<string | null>(null)
  const visible = filtered.slice(0, limit)
  const factorMeta = useMemo(() => {
    const map = new Map(data.factors.map(f => [f.key, f]))
    return TABLE_FACTORS.map(col => ({ ...col, meta: map.get(col.key) }))
  }, [data.factors])

  const filterKey = JSON.stringify(filters)
  useEffect(() => {
    setLimit(FIRST_ROWS)
    setExpanded(null)
  }, [filterKey])

  const onSort = (key: SortKey) => setFilters(toggleSort(filters, key))

  return (
    <div className="fq-screen">
      <ScreenVerdict data={data} />
      <PresetPicker
        presets={data.presets}
        value={filters.preset}
        onChange={preset => setFilters({ preset, sort: 'score', dir: 'desc' })}
      />

      <PlainFold id="fq-filters" className="fq-screen-filters" title="筛一筛" plain="按行业、公司大小挑，或只看站里研究过的。">
        <div className="fq-filter fq-filter--screen">
          <div className="fq-filter-row">
            <fieldset className="fq-categories">
              <legend>名单范围</legend>
              <div>
                <button type="button" aria-pressed={filters.list === 'top20'} onClick={() => setFilters({ list: 'top20' })}>进入前 20%</button>
                <button type="button" aria-pressed={filters.list === 'all'} onClick={() => setFilters({ list: 'all' })}>全部</button>
              </div>
            </fieldset>
            <fieldset className="fq-categories">
              <legend>股票池</legend>
              <div>
                <button type="button" aria-pressed={!filters.showOut && !filters.showMin30} onClick={() => setFilters({ showOut: false, showMin30: false, sizeTier: filters.sizeTier === '0' ? '' : filters.sizeTier })}>主口径</button>
                <button type="button" aria-pressed={filters.showMin30} onClick={() => setFilters({ showMin30: !filters.showMin30 })}>含最小 30%</button>
                <button type="button" aria-pressed={filters.showOut} onClick={() => setFilters({ showOut: !filters.showOut })}>含池外</button>
                <button type="button" aria-pressed={filters.researchedOnly} onClick={() => setFilters({ researchedOnly: !filters.researchedOnly })}>只看有研究的</button>
              </div>
            </fieldset>
          </div>
          <div className="fq-filter-row">
            <label className="fq-field">
              <span>行业（申万一级）</span>
              <select value={filters.industry} onChange={e => setFilters({ industry: e.target.value })}>
                <option value="">全部行业</option>
                {data.industries.map(ind => <option key={ind} value={ind}>{ind}</option>)}
              </select>
            </label>
            <label className="fq-field">
              <span>市值档</span>
              <select
                value={filters.sizeTier}
                onChange={e => {
                  const sizeTier = e.target.value as ScreenFilters['sizeTier']
                  // 主口径已剔除最小 30%；选这一档时自动打开「含最小 30%」，避免必然空结果
                  if (sizeTier === '0') setFilters({ sizeTier, showMin30: true })
                  else setFilters({ sizeTier })
                }}
              >
                <option value="">全部</option>
                <option value="2">最大 30%</option>
                <option value="1">中间 40%</option>
                <option value="0">最小 30%（会打开「含最小 30%」）</option>
              </select>
            </label>
            <label className="fq-field">
              <span>F8 最低分</span>
              <select
                value={filters.f8Min == null ? '' : String(filters.f8Min)}
                onChange={e => setFilters({ f8Min: e.target.value === '' ? null : Number(e.target.value) })}
              >
                <option value="">不限</option>
                {[4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n} 分及以上</option>)}
              </select>
            </label>
          </div>
          <fieldset className="fq-categories">
            <legend>标记排除（可选；金融业默认显示）</legend>
            <div>
              <button type="button" aria-pressed={filters.excludeSt} onClick={() => setFilters({ excludeSt: !filters.excludeSt })}>排除 ST</button>
              <button type="button" aria-pressed={filters.excludeFin} onClick={() => setFilters({ excludeFin: !filters.excludeFin })}>排除金融业</button>
              <button type="button" aria-pressed={filters.excludeLoss} onClick={() => setFilters({ excludeLoss: !filters.excludeLoss })}>排除亏损</button>
            </div>
          </fieldset>
          <p className="fq-note">百分位只是展示量（行业内，越高越好）；规则本身不做行业中性。</p>
        </div>
      </PlainFold>

      <div className="fq-screen-find">
        <label className="fq-search fq-field">
          <span>名称 / 代码</span>
          <span className="fq-search-input">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={filters.sq}
              onChange={e => setFilters({ sq: e.target.value })}
              placeholder="如 600519 或 茅台"
              aria-label="按名称或代码搜索"
            />
          </span>
        </label>
        <p role="status">共 <span className="nowrap-unit">{filtered.length} 只</span>{filters.list === 'top20' ? '（前 20%）' : ''}，先列 <span className="nowrap-unit">{Math.min(limit, filtered.length)} 只</span></p>
        <p className="fq-note">按所选规则，分数越高，排名越靠前。满分也不保证赚钱。名单只用来挑公司做研究。</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="没有符合条件的股票">试试放宽行业、市值档或名单范围，或清空搜索。</EmptyState>
      ) : (
        <>
          <TableWrap label="选股结果表" className="fq-table-scroll">
              <table className="fq-table">
                <thead>
                  <tr>
                    <SortTh label="代码" sortKey="code" filters={filters} onSort={onSort} />
                    <SortTh label="名称" sortKey="name" filters={filters} onSort={onSort} />
                    <SortTh label="行业" sortKey="industry" filters={filters} onSort={onSort} />
                    <SortTh label="总市值（亿）" sortKey="mcap" filters={filters} onSort={onSort} />
                    <SortTh label="排名分" sortKey="score" filters={filters} onSort={onSort} />
                    {factorMeta.map(col => (
                      <SortTh key={col.key} label={col.meta?.short ?? col.fallbackShort} sortKey={col.sort} filters={filters} onSort={onSort} />
                    ))}
                    <SortTh label="F8" sortKey="f8" filters={filters} onSort={onSort} />
                  </tr>
                </thead>
                <tbody>
                  {visible.map(row => {
                    const open = expanded === row.code
                    const score = row.scores[filters.preset]
                    const rank = row.ranks[filters.preset]
                    const hasResearch = researchCodes.has(row.code)
                    return (
                      <React.Fragment key={row.code}>
                        <tr
                          className={open ? 'fq-row is-open' : 'fq-row'}
                          onClick={() => setExpanded(open ? null : row.code)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setExpanded(open ? null : row.code)
                            }
                          }}
                          tabIndex={0}
                          aria-expanded={open}
                        >
                          <td className="fq-mono">{row.code}</td>
                          <td>
                            {row.name}
                            {hasResearch ? <>{' '}<ResearchBadge code={row.code} /></> : null}
                            {flagLabels(row.flags).length > 0 && (
                              <small className="fq-row-flags"> {flagLabels(row.flags).join('·')}</small>
                            )}
                          </td>
                          <td>{row.industry}</td>
                          <td className="fq-num">{formatMcapYi(row.mcap)}</td>
                          <td className="fq-score">
                            <strong>{formatScore(score)}</strong>
                            {rank != null ? <small> 第 {rank} 名</small> : null}
                          </td>
                          {factorMeta.map(col => (
                            <FactorCell key={col.key} row={row} meta={col.meta} />
                          ))}
                          <td className="fq-num">{row.f8 == null ? '—' : row.f8}</td>
                        </tr>
                        {open && (
                          <tr className="fq-row-detail">
                            <td colSpan={5 + factorMeta.length + 1}>
                              <StockPortrait
                                row={row}
                                factors={data.factors}
                                hasResearch={hasResearch}
                                isCandidate={hasCandidate(candidates.items, 'cn', row.code)}
                                onToggleCandidate={() => candidates.toggle('cn', row.code)}
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
          </TableWrap>
          {filtered.length > limit && (
            <button type="button" className="fq-button" onClick={() => setLimit(n => n + PAGE_CHUNK)}>
              显示更多（还有 {filtered.length - limit} 只）
            </button>
          )}
        </>
      )}

      <ExposurePanel data={data} rows={allRows} preset={filters.preset} presets={data.presets} />

      <PlainFold id="fq-rules" className="fq-screen-foot" title="这份名单怎么来的" plain="先排除太小和有风险的，再按规则打分，留前 20%。">
        <ul>
          {data.universe.rules.map(rule => <li key={rule}>股票池：{rule}</li>)}
          <li>主口径在股票池内再剔除流通市值最小 30%；页面默认只显示主口径。</li>
          <li>前 20% 即回测买入组（名额按有效值个数 × 0.2 取整）。</li>
          <li>因子百分位在申万一级行业内计算（样本不足改全市场），仅供展示，规则不做行业中性。</li>
          {data.selectionRules.map(rule => <li key={rule}>{rule}</li>)}
          <li>数据日期 {data.asof}{data.asofNote ? `（${data.asofNote}）` : ''} · 最新报告期参考 {data.dataSnapshot.latestReportPeriod}</li>
        </ul>
        <p>规则排序用于缩小研究范围，不是买入建议。</p>
      </PlainFold>
    </div>
  )
}

/** 仅选股器页签挂载时请求 screen-cn.json；前推页签自行 useScreen */
export function ScreenPanel(): JSX.Element {
  const screen = useScreen()
  if (screen.state === 'loading') return <p className="fq-loading" role="status">选股数据加载中…</p>
  if (screen.state === 'error') {
    return (
      <div className="fq-empty" role="alert">
        <h3>数据暂不可用</h3>
        <p>选股快照还没就绪或读取失败。稍后再试；方法手册与其它页签仍可浏览。</p>
      </div>
    )
  }
  return <ScreenTab data={screen.data} />
}
