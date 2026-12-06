import React from 'react'
import { MARKETS, SIGNAL_LABEL, type Market, type Signal } from './engine'
import type { AutomaticReport } from './storage'

const SHORT: Record<string, string> = { valuation: '估值', funding: '资金', breadth: '宽度', macro: '流动性', technical: '技术', overseas: '海外' }
const ORDER = ['valuation', 'funding', 'breadth', 'macro', 'technical', 'overseas']
/** 手机上的短标签：「偏空 / 风险」在窄单元格里会折成三行；完整说法仍在桌面列与 title 里。 */
const SHORT_SIGNAL: Partial<Record<Signal, string>> = { positive: '偏多', risk: '偏空', bottom: '偏低估', neutral: '中性' }
const beijing = (iso: string) => new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

/**
 * 周报历史：按周列出当时留档的观察状态、六维投票与影子分层标签（cycle-shadow-v2）。
 * 全部取自 market-cycle-report.json 当时写下的记录，不按现行规则重算、不补算缺失周，也不叠加之后的行情。
 */
export default function ReportTimeline({ report, market }: { report: AutomaticReport | null; market: Market }): JSX.Element {
  const label = MARKETS.find(m => m.id === market)?.label ?? market
  if (!report) return <p className="macro-muted">自动周报未读取，暂无周报历史。</p>
  const records = report.records.filter(r => r.markets[market])
  const first = records.at(-1)?.weekEnding
  return <div className="cycle-timeline">
    <p className="macro-muted">{label}：共 {records.length} 期周报{first ? `，自 ${first} 那周起` : ''}（最多保留52期，同一周重复运行只保留最后一次）。每行是<strong>当时记录</strong>的结论与投票，不按现行规则重算；缺失周说明那周没有生成周报。</p>
    {records.length === 0 ? <p>周报里还没有这个指数的记录。</p> : <div className="cycle-table-wrap ui-table-wrap" role="region" aria-label={`${label}周报历史`} tabIndex={0}>
      <table className="cycle-facts cycle-timeline__table">
        <thead><tr><th scope="col">周末</th><th scope="col">当时结论</th>{ORDER.map(id => <th key={id} scope="col">{SHORT[id]}</th>)}<th scope="col">分层读数（当时）</th></tr></thead>
        <tbody>{records.map(r => {
          const m = r.markets[market]!
          return <tr key={r.weekEnding}>
            <th scope="row">{r.weekEnding}<small>生成 {beijing(r.decisionAt)}</small></th>
            <td className="cycle-timeline__state">{m.legacyState}</td>
            {ORDER.map(id => {
              const row = m.rows.find(x => x.id === id)
              const signal: Signal = row?.available ? row.signal : 'missing'
              const text = signal === 'missing' ? row?.pendingReason ?? SIGNAL_LABEL.missing : SIGNAL_LABEL[signal]
              return <td key={id}><span className={`cycle-dot cycle-dot--${signal}`} title={`${row?.name ?? SHORT[id]}：${text}${row?.date ? `（观测 ${row.date}）` : ''}`}><span className="cycle-dot__mark" aria-hidden="true" />{SHORT_SIGNAL[signal] && SHORT_SIGNAL[signal] !== text ? <><span className="cycle-sig-full">{text}</span><span className="cycle-sig-short">{SHORT_SIGNAL[signal]}</span></> : text}</span></td>
            })}
            <td className="cycle-timeline__shadow">赔率 {m.shadow.valuationZone} · 趋势 {m.shadow.trendState} · {m.shadow.riskGate} · {m.shadow.dataQuality} · 确认 {m.shadow.confirmations}/2</td>
          </tr>
        })}</tbody>
      </table>
    </div>}
    <p className="macro-muted">规则标识：{[...new Set(records.map(r => r.ruleVersion))].join('、') || '—'}。影子分层读数是预先登记的观察规则，与上方结论一样未经检验。</p>
  </div>
}
