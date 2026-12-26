import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { lynchFor, type ListCompany, type LynchInfo } from '../data/companies'
import CandidateButton from './CandidateButton'
import { DcfCell } from './DcfCell'
import { useToolSources } from '../features/candidates/useToolSources'
import { dcfOf, toolProgress } from '../features/candidates/links'
import { DCF_FILTERS, dcfFilterNote, matchDcfFilter, type DcfFilterId } from '../features/dcf/filter'
import { Card, TableWrap } from './ui'
import LynchMetrics from './research/LynchMetrics'
import '../styles/research.css'

// 公司字段只读列表子集（ListCompany）；完整 Company 也可传入
interface Props {
  companies: ListCompany[]
  lynch: Record<string, LynchInfo>
  ratingOf: (company: ListCompany) => string
  loading: boolean
  isCandidate?: (company: ListCompany) => boolean
  onToggleCandidate?: (company: ListCompany) => void
  /** 公司名下的附加标记（财报后未更新） */
  badgeOf?: (company: ListCompany) => React.ReactNode
  /** 当前列表的网址：公司页的「返回」按它回来 */
  listUrl?: string
  /** 点公司名离开前记住滚动位置 */
  onLeave?: () => void
}
const ratingOrder = ['优先关注', '条件关注', '观察', '回避', '未估值']
const types = ['快速增长型', '稳健型', '缓慢增长型', '周期型', '困境反转型', '资产型', '数据不足', '未分类']
const tiers = ['高', '中', '低', '待定'] // 待定：PE 等估值输入缺失

export default function CompanyCombined({ companies, lynch, ratingOf, loading, isCandidate, onToggleCandidate, badgeOf, listUrl, onLeave }: Props): JSX.Element {
  const [query, setQuery] = useState('')
  const [sector, setSector] = useState('全部')
  const [group, setGroup] = useState('全部') // adr 地区（region）/ cn 主题（theme）
  const [rating, setRating] = useState('全部')
  const [type, setType] = useState('全部')
  const [tier, setTier] = useState('全部')
  const [moat, setMoat] = useState('全部')
  const [dcfF, setDcfF] = useState<DcfFilterId>('all')
  const tools = useToolSources()
  const [limit, setLimit] = useState(60)
  // 公司池为左表，林奇数据补充字段；缺标签不丢公司，跨市场同代码不合并。
  const unique = Array.from(new Map(companies.map(c => [`${c.market}:${c.code}`, c])).values())
  const sectors = Array.from(new Set(unique.map(c => c.sector))).sort()
  const groupOf = (c: ListCompany): string | undefined => c.region ?? c.theme
  const groups = Array.from(new Set(unique.map(groupOf).filter((g): g is string => !!g))).sort()
  const ratings = Array.from(new Set(unique.map(ratingOf))).sort((a, b) => (ratingOrder.indexOf(a) + 1 || 99) - (ratingOrder.indexOf(b) + 1 || 99))
  const rows = unique.map(company => ({ company, info: lynchFor(lynch, company) }))
  const shown = rows.filter(({ company: c, info: l }) =>
    (sector === '全部' || c.sector === sector) &&
    (group === '全部' || groupOf(c) === group) &&
    (rating === '全部' || ratingOf(c) === rating) &&
    (type === '全部' || (l?.t || '未分类') === type) &&
    (tier === '全部' || l?.r === tier) &&
    (moat === '全部' || (moat === '未提供' ? !l?.m : l?.m?.l.startsWith(moat))) &&
    (dcfF === 'all' || matchDcfFilter(dcfF, dcfOf(c.market, c.code, tools))) &&
    (!query.trim() || `${c.name} ${c.code}`.toLowerCase().includes(query.trim().toLowerCase())),
  )
  useEffect(() => { setLimit(60) }, [query, sector, group, rating, type, tier, moat, dcfF])
  const reset = (): void => { setQuery(''); setSector('全部'); setGroup('全部'); setRating('全部'); setType('全部'); setTier('全部'); setMoat('全部'); setDcfF('all') }
  const select = (label: string, value: string, values: string[], change: (value: string) => void): JSX.Element => (
    <label className="rn-select-label">
      {label}<select aria-label={label} value={value} onChange={e => change(e.target.value)} className="rn-select">
        {['全部', ...values].map(v => <option key={v} value={v}>{v}</option>)}
      </select>
    </label>
  )
  const exportRows = (all: boolean): void => {
    const data = (all ? rows : shown).map(({ company: c, info: l }) => ({
      市场: c.market, 代码: c.code, 公司: c.name, 行业: c.sector, 分组: groupOf(c) ?? null, 评级: c.rating, 评级归类: ratingOf(c),
      研究结论: c.headline, 研究时点: c.asOf, 林奇类型: l?.t || '未分类', 同类关注度: l?.r || '未提供',
      护城河: l?.m?.l || '未提供', 护城河证据: l?.m ? `${l.m.s}/${l.m.n}` : null,
      林奇判断: l?.v || l?.w.join('；') || '', 林奇指标: l ? { PE: l.pe ?? null, 盈利增速: l.g ?? null, 两年年化: l.c ?? null, PEG: l.peg ?? null, 股息率: l.dy ?? null } : null,
      林奇提示: l?.f || [],
      DCF合理价: toolProgress(c.market, c.code, tools).dcf?.price ?? null,
      DCF安全边际: toolProgress(c.market, c.code, tools).dcf?.mos ?? null,
    }))
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url
    anchor.download = `${companies[0]?.market || '公司'}-综合分类-${all ? '全部' : '筛选'}-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Card as="section" label="综合分类" title="综合分类 · 公司研究与林奇分组" className="rn-card">
      <p className="rn-text">
        同一家公司同时展示两套分类；研究评级与林奇同类关注度分别保留。缺少林奇标签的公司显示“未分类”，仍在列表中。林奇分类来自历史程序化筛选，同类关注度仅在同类型内比较；最新研究结论以公司复核记录为准。
      </p>
      <div className="ui-cluster rn-filters">
        <input aria-label="搜索综合分类" placeholder="搜索公司名称或代码" value={query} onChange={e => setQuery(e.target.value)} className="rn-search" />
        {select('行业', sector, sectors, setSector)}
        {groups.length > 0 && select('分组', group, groups, setGroup)}
        {select('研究评级', rating, ratings, setRating)}
        {select('林奇类型', type, types, setType)}
        {select('同类关注度', tier, tiers, setTier)}
        {select('护城河', moat, ['宽', '窄', '未提供'], setMoat)}
        <label className="rn-select-label">
          DCF<select aria-label="DCF" value={dcfF} onChange={e => setDcfF(e.target.value as DcfFilterId)} className="rn-select">
            {DCF_FILTERS.map(f => <option key={f.id} value={f.id}>{f.id === 'all' ? '全部' : f.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={reset} className="tool-btn">重置筛选</button>
        {dcfFilterNote(dcfF) && <small className="rn-small">{dcfFilterNote(dcfF)}</small>}
      </div>
      <div className="ui-cluster rn-filters">
        <span aria-live="polite" className="rn-pool-status">符合筛选 {shown.length} / 全部 {rows.length} 家{loading ? ' · 公司数据加载中…' : ''}</span>
        <button type="button" onClick={() => exportRows(false)} className="tool-btn">下载当前筛选 JSON（{shown.length} 家）</button>
        <button type="button" onClick={() => exportRows(true)} className="tool-btn">下载市场全部 JSON（{rows.length} 家）</button>
      </div>
      <TableWrap label="综合分类列表" stickyFirst>
        <table className="ui-table rn-table rn-table--top">
          <thead><tr>{['公司', '行业', '研究评级', '研究结论', '林奇类型', '同类关注度', '护城河', '关键指标', '林奇判断', 'DCF', ...(onToggleCandidate ? ['候选'] : [])].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{shown.slice(0, limit).map(({ company: c, info: l }) => (
            <tr key={`${c.market}:${c.code}`}>
              <td className="rn-nowrap"><Link to={`/research-notes/${c.market}/${encodeURIComponent(c.code)}`} state={listUrl ? { from: listUrl } : undefined} onClick={onLeave} className="rn-link">{c.name} {c.code}</Link>{c.auto && <small className="rn-small">程序化</small>}{badgeOf?.(c)}</td>
              <td className="rn-nowrap">{c.sector}</td>
              <td className="rn-mid">{c.rating}</td>
              <td className="rn-wide">{c.headline}</td>
              <td className="rn-nowrap">{l?.t || '未分类'}</td>
              <td>{l?.r || '未提供'}</td>
              <td className="rn-mid">{l?.m ? `${l.m.l} ${l.m.s}/${l.m.n}` : '未提供'}</td>
              <td>{l ? <LynchMetrics info={l} market={c.market} /> : '未提供'}</td>
              <td className="rn-wide">{l?.v || l?.w.join('；') || '未提供'}{l?.f.length ? <small className="rn-small">提示：{l.f.join('；')}</small> : null}</td>
              <td className="rn-nowrap"><DcfCell market={c.market} code={c.code} name={c.name} tools={tools} /></td>
              {onToggleCandidate && <td><CandidateButton on={!!isCandidate?.(c)} onClick={() => onToggleCandidate(c)} /></td>}
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      {!shown.length && <p className="rn-empty">没有符合当前筛选条件的公司。</p>}
      {shown.length > limit && <div className="rn-more"><button type="button" className="tool-btn" onClick={() => setLimit(n => n + 100)}>显示更多（已显示 {limit} / {shown.length}）</button></div>}
    </Card>
  )
}
