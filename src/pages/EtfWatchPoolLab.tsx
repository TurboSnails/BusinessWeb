import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import { Card, EmptyState, Page, TableWrap } from '../components/ui'
import { asWatchPool, fmtPct, PLAN_LABEL, type WatchPool } from '../features/etf-watch-pool/model'
import '../features/etf-flow/etf-flow.css'
import { monthDay } from '../utils/monthDay'
import { loadDataJson } from '../utils/dataJson'


/** 上市不满三年的，历史太短，数字不能当真 */
const SHORT_YEARS = 3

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
      <PlainCard
        testId="watch-pool-plain"
        title={data?.asOf ? `${monthDay(data.asOf)}留下了 ${data.items.length} 只行业基金的研究记录。` : '行业基金研究记录'}
        action="现在不用操作。"
        rows={[
          { id: 'proof', label: '照着买能多赚吗', word: '没有证据', tone: 'bad' },
          { id: 'fresh', label: '数字停在', word: data?.asOf ?? '……', tone: 'mid' },
          { id: 'alert', label: '会提醒你买卖吗', word: '不会', tone: 'mid' },
        ]}
        note={<>想买国内的行业基金，看<Link to="/industry-etf">国内基金清单</Link>；放多少钱，看<Link to="/invest/strategy">综合策略</Link>。</>}
      />
      {error && <EmptyState title="无法加载">{error}</EmptyState>}
      {data && (
        <Card title={`${data.items.length} 只`} as="section" description="按过去的数据算：一年大约涨多少，中途最多跌多少。灰字的上市不满三年，不能当真。">
          <p className="etf-flow__note etf-lab-swipe">向左滑动表格，看上市年数和详情。</p>
          <TableWrap label="行业观察池" stickyFirst>
            <table className="ui-table etf-lab-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">一年约</th>
                  <th scope="col">最多跌</th>
                  <th scope="col">上市几年</th>
                  <th scope="col">怎么进出</th>
                  <th scope="col">细看</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(item => (
                  <tr key={item.code} data-short={item.years < SHORT_YEARS || undefined}>
                    <th scope="row">{item.name}<small>{item.code} · {item.industry}</small></th>
                    <td className="num">{fmtPct(item.annual)}</td>
                    <td className="num">{fmtPct(item.drawdown)}</td>
                    <td className="num">{item.years.toFixed(1)}</td>
                    <td>{PLAN_LABEL[item.plan]}</td>
                    <td>
                      <Link to={`/lab/etf-signal-plans?code=${encodeURIComponent(item.code)}&name=${encodeURIComponent(item.name)}`}>三种做法</Link>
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
