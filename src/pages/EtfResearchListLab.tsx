import React, { useEffect, useState } from 'react'
import { loadDataJson } from '../utils/dataJson'
import { Link } from 'react-router-dom'
import { Callout, Card, EmptyState, Page, PageToolbar, TableWrap } from '../components/ui'
import { fmtPct } from '../features/etf-watch-pool/model'
import '../features/etf-flow/etf-flow.css'


type Kind = 'macd-good' | 'hs300-timing'

const META: Record<Kind, { path: string; title: string; file: string; note: string }> = {
  'macd-good': {
    path: '/lab/etf-macd-good',
    title: '创业板择时优选（实验）',
    file: 'etf-macd-good.json',
    note: '按「创业板走强，且短线转强或站上 10 日线」这条规则，历史上每年表现较稳的 ETF。不进正式名单。',
  },
  'hs300-timing': {
    path: '/lab/etf-hs300-timing',
    title: '沪深300择时优选（实验）',
    file: 'etf-hs300-timing.json',
    note: '按「沪深300走强，且短线转强」这条规则，历史上每年表现较稳的 ETF。不进正式名单。',
  },
}

interface Item {
  code: string
  name: string
  industry?: string
  years?: number
  annual?: number
  drawdown?: number
  calmar?: number
  yearAvg?: number
  worstYear?: number
}

interface Pool {
  asOf: string
  rule: string
  items: Item[]
}

export default function EtfResearchListLab({ kind }: { kind: Kind }): JSX.Element {
  const meta = META[kind]
  const [data, setData] = useState<Pool | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    loadDataJson<Pool>(meta.file)
      .then(body => { if (live) { if (!Array.isArray(body.items)) throw new Error('格式不对'); setData(body) } })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : '加载失败') })
    return () => { live = false }
  }, [meta.file])

  return (
    <Page title={meta.title}>
      <PageToolbar note={meta.note} />
      <Callout tone="warn" title="研究名单 · 不是投资建议">名单是用同一段历史挑出来的，看着会比实际好。历史年化和回撤只供对照。</Callout>
      {error && <EmptyState title="无法加载">{error}</EmptyState>}
      {data && (
        <Card title={`${data.items.length} 只`} as="section" description={`${data.asOf} 挑出来的名单，之后不自动更新，表里的数字也停在那天。`}>
          <TableWrap label={meta.title} stickyFirst>
            <table className="ui-table etf-lab-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">年化</th>
                  <th scope="col">最大回撤</th>
                  <th scope="col">年化÷回撤</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(item => (
                  <tr key={item.code}>
                    <th scope="row">{item.name}<small>{item.code}</small></th>
                    <td className="num">{item.annual == null ? '—' : fmtPct(item.annual)}</td>
                    <td className="num">{item.drawdown == null ? '—' : fmtPct(item.drawdown)}</td>
                    <td className="num">{item.calmar == null ? '—' : item.calmar.toFixed(2)}</td>
                    <td>
                      <Link to={`/lab/etf-signal-plans?code=${encodeURIComponent(item.code)}&name=${encodeURIComponent(item.name)}`}>三方案</Link>
                      {' · '}
                      <Link to={`/grid-trading?code=${encodeURIComponent(item.code)}&name=${encodeURIComponent(item.name)}`}>网格</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <details className="etf-lab-rule"><summary>名单怎么挑出来的</summary><p>{data.rule}</p></details>
        </Card>
      )}
    </Page>
  )
}
