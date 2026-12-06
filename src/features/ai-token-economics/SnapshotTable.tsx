import React, { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { impliedPriceChange, type Snapshot } from './data'
import { TableWrap } from '../../components/ui'

const pct = (v: number) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}%` : '—')
const share = (v?: number) => (v === undefined ? '—' : `${(v * 100).toFixed(1)}%`)

interface Col { key: string; label: string; value: (s: Snapshot) => number | string; show: (s: Snapshot) => React.ReactNode; csv: (s: Snapshot) => string }

export const SNAPSHOT_COLUMNS: Col[] = [
  { key: 'week', label: '当周截至', value: s => s.weekEnding, show: s => s.weekEnding, csv: s => s.weekEnding },
  { key: 'compared', label: '对比周', value: s => s.comparedWeekEnding, show: s => s.comparedWeekEnding, csv: s => s.comparedWeekEnding },
  { key: 'usage', label: 'Token 用量', value: s => s.tokenUsage, show: s => pct(s.tokenUsage), csv: s => String(s.tokenUsage) },
  { key: 'spend', label: 'Token 支出', value: s => s.tokenSpend, show: s => pct(s.tokenSpend), csv: s => String(s.tokenSpend) },
  { key: 'implied', label: '反推单价', value: s => impliedPriceChange(s.tokenSpend, s.tokenUsage), show: s => pct(impliedPriceChange(s.tokenSpend, s.tokenUsage)), csv: s => impliedPriceChange(s.tokenSpend, s.tokenUsage).toFixed(4) },
  { key: 'combined', label: '两家综合价', value: s => s.price.combined.now, show: s => <>${s.price.combined.now.toFixed(2)} <small>{pct(s.price.combined.change)}</small></>, csv: s => String(s.price.combined.now) },
  { key: 'openai', label: 'OpenAI 价', value: s => s.price.openai.now, show: s => `$${s.price.openai.now.toFixed(2)}`, csv: s => String(s.price.openai.now) },
  { key: 'anthropic', label: 'Anthropic 价', value: s => s.price.anthropic.now, show: s => `$${s.price.anthropic.now.toFixed(2)}`, csv: s => String(s.price.anthropic.now) },
  { key: 'antShare', label: 'Anthropic 支出份额', value: s => s.spendShare.anthropic?.now ?? -1, show: s => share(s.spendShare.anthropic?.now), csv: s => String(s.spendShare.anthropic?.now ?? '') },
  { key: 'oaiShare', label: 'OpenAI 支出份额', value: s => s.spendShare.openai?.now ?? -1, show: s => share(s.spendShare.openai?.now), csv: s => String(s.spendShare.openai?.now ?? '') },
]

export function snapshotsCsv(rows: Snapshot[]): string {
  const head = [...SNAPSHOT_COLUMNS.map(c => c.key), 'combined_change', 'archive', 'note']
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [head.join(','), ...rows.map(s => [...SNAPSHOT_COLUMNS.map(c => c.csv(s)), String(s.price.combined.change), s.archive ?? '', s.note ?? ''].map(esc).join(','))].join('\n') + '\n'
}

/** Ramp Tokenomics 历次快照：可按任一列排序（默认最新在前），可下载 CSV */
export default function SnapshotTable({ history }: { history: Snapshot[] }): JSX.Element {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'week', dir: -1 })
  const rows = useMemo(() => {
    const col = SNAPSHOT_COLUMNS.find(c => c.key === sort.key) ?? SNAPSHOT_COLUMNS[0]
    return [...history].sort((a, b) => {
      const x = col.value(a), y = col.value(b)
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir
    })
  }, [history, sort])

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([`﻿${snapshotsCsv([...history].reverse())}`], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'ramp-tokenomics-snapshots.csv'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <div className="ate-table-head">
        <p className="ate-note">共 {history.length} 期，每期是当周对比 4 周前那一周。点表头排序。</p>
        <button type="button" className="ate-reset" onClick={download}><Download size={15} aria-hidden="true" />下载 CSV</button>
      </div>
      <TableWrap label="快照历史对比" className="ate-table-wrap">
        <table className="ate-snap-table">
          <thead><tr>{SNAPSHOT_COLUMNS.map(c => (
            <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
              <button type="button" className="ate-sort" data-dir={sort.key === c.key ? sort.dir : undefined}
                onClick={() => setSort(cur => ({ key: c.key, dir: cur.key === c.key ? (cur.dir === 1 ? -1 : 1) : -1 }))}>
                {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
              </button>
            </th>
          ))}<th scope="col">出处</th></tr></thead>
          <tbody>{rows.map(s => (
            <tr key={s.weekEnding}>
              {SNAPSHOT_COLUMNS.map((c, i) => i === 0 ? <th key={c.key} scope="row">{c.show(s)}</th> : <td key={c.key}>{c.show(s)}</td>)}
              <td>{s.archive ? <a href={s.archive} target="_blank" rel="noopener noreferrer" title={s.note}>网页存档{s.note ? '（有修订）' : ''}</a> : '页面直接抓取'}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
    </>
  )
}
