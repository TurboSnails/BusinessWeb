import React, { useEffect, useState } from 'react'
import { loadDataJson } from '../utils/dataJson'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import { hold } from '../utils/hold'
import MoreRows from '../features/ths-plain/MoreRows'
import { Card, EmptyState, Page, PageToolbar, TableWrap } from '../components/ui'
import { glueNumbers } from '../utils/plainWrap'
import { monthDay } from '../utils/monthDay'
import { fmtPct } from '../features/etf-watch-pool/model'
import '../features/etf-flow/etf-flow.css'


type Kind = 'macd-good' | 'hs300-timing'

const META: Record<Kind, { title: string; file: string; note: string }> = {
  'macd-good': {
    title: '创业板研究名单',
    file: 'etf-macd-good.json',
    note: '先看创业板有没有走强。再看基金最近有没有转强，或价格是否高于 10 日均价。名单只留下过去各年表现较稳的基金。',
  },
  'hs300-timing': {
    title: '沪深 300 研究名单',
    file: 'etf-hs300-timing.json',
    note: '先看沪深 300 有没有走强。再看基金最近有没有转强。名单只留下过去各年表现较稳的基金。',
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
      <div className={!data && !error ? 'hold-height' : undefined} style={hold(450, 231)}><PlainCard
        testId="etf-list-plain"
        tone="bad"
        title={data?.asOf ? `${monthDay(data.asOf)}的${meta.title}。` : meta.title}
        action={<>名单按过去行情挑出，用来研究何时买卖。名单已停止更新。你不用据此买卖。<Link to="/invest/my-rules">看作者怎样做模拟记录</Link>。</>}
        rows={data ? [
          { id: 'why', label: '怎么挑的', word: '用同一段历史挑的，看着会比实际好', tone: 'bad' },
          { id: 'stop', label: '更新', word: `停在 ${data.asOf}，不再更新`, tone: 'mid' },
          { id: 'count', label: '名单里有', word: `${data.items.length} 只基金`, tone: 'mid' },
        ] : []}
        note="「年化」是过去平均每年赚多少。「最大回撤」是从高点最多跌了多少。"
      /></div>
      <PageToolbar note={glueNumbers(meta.note)} />
      {error && <EmptyState title="无法加载">{error}</EmptyState>}
      {data && (
        <Card title={`${data.items.length} 只`} as="section" description={`${data.asOf} 挑出来的名单，之后不自动更新，表里的数字也停在那天。`}>
          <p className="etf-flow__note etf-lab-swipe">向左滑动表格，看后面的比较结果。</p>
          <MoreRows total={data.items.length} unit="只">
          <TableWrap label={meta.title} stickyFirst>
            <table className="ui-table etf-lab-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">每年赚<br />（年化）</th>
                  <th scope="col">最深跌过<br />（最大回撤）</th>
                  <th scope="col">赚跌比<br />（年化÷回撤）</th>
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
          </MoreRows>
          <details className="etf-lab-rule"><summary>名单怎么挑出来的</summary><p>{data.rule}</p></details>
        </Card>
      )}
    </Page>
  )
}
