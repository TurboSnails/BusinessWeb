import React from 'react'
import { Link } from 'react-router-dom'
import { dcfLink, dcfOf, type ToolSources } from '../features/candidates/links'
import type { CandidateMarket } from '../features/candidates/validation'
import { autoDcfExclusion } from '../features/dcf/participation'
import { DCF_FILTERS, dcfFilterNote, type DcfFilterId } from '../features/dcf/filter'
import { fmtNum, fmtPct } from '../utils/format'
import '../styles/research.css'

const NOT_APPLICABLE: Record<string, string> = { financial: '不适用（金融）', negativeFcf: '不适用（现金流为负）', incomplete: '数据不全', outlier: '合理价异常，需人工核对' }
const pct = (v: number): string => fmtPct(v, { ratio: true, digits: 0, signed: true })

/** 列表里的 DCF 单元格：本人记录优先；有新鲜同币种现价才重算，否则中性显示保存时 MOS。点击进入 DCF 页重算或调整 */
export function DcfCell({ market, code, name, price, tools }: { market: CandidateMarket; code: string; name: string; price?: number | null; tools: ToolSources }): JSX.Element {
  const dcf = dcfOf(market, code, tools)
  const to = dcfLink(market, code, name, price ?? dcf?.current)
  if (!dcf) return <Link className="rn-dcf" to={to} aria-label={`算 DCF ${code}`}>算 DCF</Link>
  // 金融企业不适用 DCF：显示 PB-ROE 的偏离度，标签写明方法、中性色，不当成 DCF 贵贱信号
  if (dcf.price == null && dcf.status === 'financial' && dcf.model && dcf.current) {
    const gap = (dcf.model.fair - dcf.current) / dcf.current
    return (
      <Link className="rn-dcf is-na" to={to} title={`金融企业不适用 DCF；PB-ROE 合理价 ${dcf.model.fair.toFixed(2)}，现价 ${dcf.current}；点击查看模型输入`}
        aria-label={`DCF ${code} 不适用（金融），PB-ROE 偏离 ${pct(gap)}`}>
        <span className="rn-dcf__tag">PB-ROE</span>{pct(gap)}
      </Link>
    )
  }
  if (dcf.price == null) return <Link className="rn-dcf is-na" to={to} aria-label={`DCF ${code} ${NOT_APPLICABLE[dcf.status ?? ''] ?? '未得合理价'}`}>{NOT_APPLICABLE[dcf.status ?? ''] ?? '未得合理价'}</Link>
  const savedOnly = dcf.source === 'mine' && dcf.currentFresh !== true
  const tag = savedOnly ? '保存时' : dcf.source === 'mine' ? '我的' : '自动'
  // 偏离现价过大的自动 DCF 不作贵贱判断：中性色、不提示买入价
  const excluded = autoDcfExclusion(dcf)
  const buy = !excluded && dcf.buyBelow != null && dcf.current != null && dcf.current <= dcf.buyBelow
  // 低可信度自动 DCF 与缺新鲜现价的本人记录都用中性色，不暗示当前贵贱
  const low = dcf.source === 'auto' && dcf.credibility === 'low'
  const title = savedOnly
    ? `本人保存于 ${dcf.savedAt?.slice(0, 10) ?? ''}，合理价 ${fmtNum(dcf.price)}，显示保存时安全边际；待取得同币种新鲜现价后重算`
    : dcf.source === 'mine'
      ? `本人保存于 ${dcf.savedAt?.slice(0, 10) ?? ''}，合理价 ${fmtNum(dcf.price)}${dcf.current ? `，按最新价 ${dcf.current} 计算` : '（未取得最新价，沿用保存时）'}`
      : `按公开财报默认假设，合理价 ${fmtNum(dcf.price)}，买入参考 ${fmtNum(dcf.buyBelow)}，现价 ${dcf.current ?? '—'}${low ? '；现金流不稳定，可信度低，仅供参考' : excluded ? `；${excluded.reason}，不参与判断` : ''}；点击查看与调整`
  return (
    <Link className={`rn-dcf ${excluded || savedOnly ? 'is-na' : dcf.mos == null ? '' : dcf.mos >= 0 ? 'is-good' : 'is-bad'}`} to={to} title={title}
      aria-label={`DCF ${code} ${tag} 安全边际 ${dcf.mos == null ? '未知' : pct(dcf.mos)}${low ? ' 可信度低' : excluded ? ' 不参与判断' : ''}`}>
      <span className="rn-dcf__tag">{tag}</span>{dcf.mos == null ? '—' : pct(dcf.mos)}{low ? <span className="rn-dcf__low">低可信</span> : excluded ? <span className="rn-dcf__low">不参与</span> : buy ? <span className="rn-dcf__buy">低于买入价</span> : null}
    </Link>
  )
}

export function DcfFilterChips({ value, onChange, className }: { value: DcfFilterId; onChange: (id: DcfFilterId) => void; className?: string }): JSX.Element {
  return (
    <span className={className} role="group" aria-label="DCF 筛选">
      {DCF_FILTERS.map(f => (
        <button key={f.id} type="button" aria-pressed={value === f.id} onClick={() => onChange(f.id)} className={value === f.id ? 'tool-btn tool-btn--primary' : 'tool-btn'}>
          {f.id === 'all' ? 'DCF：全部' : f.label}
        </button>
      ))}
      {dcfFilterNote(value) && <small>{dcfFilterNote(value)}</small>}
    </span>
  )
}
