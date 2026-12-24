import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, Card, EmptyState, Page, PageToolbar, TableWrap } from '../components/ui'
import { asWatchPool, fmtPct, PLAN_LABEL, type WatchPool } from '../features/etf-watch-pool/model'
import '../features/etf-flow/etf-flow.css'
import { loadDataJson } from '../utils/dataJson'


export default function EtfWatchPoolLab(): JSX.Element {
  const [data, setData] = useState<WatchPool | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    loadDataJson<unknown>('etf-watch-pool.json')
      .then(body => {
        if (!live) return
        const pool = asWatchPool(body)
        if (!pool) setError('数据格式不对')
        else setData(pool)
      })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : '加载失败') })
    return () => { live = false }
  }, [])

  return (
    <Page title="行业观察池（实验）">
      <PageToolbar note="放一批波动大或规模大的行业 ETF，只看规则给它们的信号。不发提醒，也不进正式名单。" />
      <Callout tone="warn" title="只看信号 · 不是优选组合">
        没有证据说明照它买能多赚。历史年化和回撤只供对照。
      </Callout>
      {error && <EmptyState title="无法加载">{error}</EmptyState>}
      {data && (
        <Card title={`${data.items.length} 只`} as="section" description={`${data.asOf} 挑出来的名单，之后不自动更新，表里的数字也停在那天。`}>
          <TableWrap label="行业观察池" stickyFirst>
            <table className="ui-table etf-lab-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">行业</th>
                  <th scope="col">方案</th>
                  <th scope="col">年化</th>
                  <th scope="col">最大回撤</th>
                  <th scope="col">年化÷回撤</th>
                  <th scope="col">上市几年</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(item => (
                  <tr key={item.code}>
                    <th scope="row">{item.name}<small>{item.code}</small></th>
                    <td>{item.industry}</td>
                    <td>{PLAN_LABEL[item.plan]}</td>
                    <td className="num">{fmtPct(item.annual)}</td>
                    <td className="num">{fmtPct(item.drawdown)}</td>
                    <td className="num">{item.calmar.toFixed(2)}</td>
                    <td className="num">{item.years.toFixed(1)}</td>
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
