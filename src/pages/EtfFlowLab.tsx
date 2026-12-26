import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadDataJson } from '../utils/dataJson'
import { Callout, EmptyState, Page, PageToolbar } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { PageTabs } from '../components/ui/PageTabs'
import { EtfFlowChart } from '../features/etf-flow/EtfFlowChart'
import { asEtfFlow, type EtfFlowData } from '../features/etf-flow/model'
import { monthDay } from '../utils/monthDay'
import { glueNumbers } from '../utils/plainWrap'
import { useUrlTab } from '../hooks/useUrlTab'
import '../features/etf-flow/etf-flow.css'

type Scope = 'all' | 'broad'
const SCOPES = ['all', 'broad'] as const

const moved = (v: number | null): string => v === null ? '数据不全' : v === 0 ? '申购和赎回一样多' : `${v > 0 ? '净流入' : '净流出'} ${Math.abs(v).toFixed(2)} 亿元`

function dailyFlow(v: number | null): string {
  if (v === null) return '还没有数据'
  if (v === 0) return '申购和赎回一样多'
  const n = Math.abs(v)
  const amount = n < 0.5 ? '不到半亿元' : n >= 10000 ? `约 ${(n / 10000).toFixed(2)} 万亿元` : `约 ${Math.round(n)} 亿元`
  return `${v > 0 ? '申购比赎回' : '赎回比申购'}多${amount}`
}
const SCOPE_NAME: Record<Scope, string> = { all: 'A 股 ETF', broad: '大盘指数 ETF' }

export function EtfFlowView({ data, failed = false }: { data: EtfFlowData | null; failed?: boolean }): JSX.Element {
  const [scope, setScope] = useUrlTab<Scope>('tab', SCOPES, 'all')
  const k = data?.kpi[scope]
  const lastDate = data?.series.at(-1)?.date
  const startDate = data?.series.slice(-60)[0]?.date
  const generated = data?.updated ? new Date(data.updated) : undefined

  return (
    <Page title="ETF 资金净流入（实验）">
      <PageTabs<Scope>
        label="口径"
        items={[{ id: 'all', label: '全A' }, { id: 'broad', label: '宽基' }]}
        value={scope}
        onChange={setScope}
      />
      {failed ? (
        <EmptyState title="资金流快照读取失败">请刷新页面重试。</EmptyState>
      ) : !data ? (
        <p role="status" className="hold-screen">正在读取资金流快照…</p>
      ) : !k || !lastDate ? (
        <EmptyState title="暂无数据">资金流快照尚未生成，请稍后刷新再试。</EmptyState>
      ) : (
        <>
          {data.sample && <Callout tone="warn" title="示例数据">本页展示样本快照。</Callout>}
          <PlainCard
            testId="etf-flow-plain"
            title={`这页看 ${SCOPE_NAME[scope]} 的申购和赎回。`}
            action={glueNumbers(`${monthDay(lastDate)}，${dailyFlow(k.yesterday)}。你不用跟着买卖。`)}
            rows={[
              { id: 'last', label: `最近一天（${lastDate}）`, word: moved(k.yesterday), tone: 'mid' },
              { id: 'cum', label: '近 60 个记录日合计', word: moved(k.cum60), tone: 'mid' },
              { id: 'span', label: '从哪天到哪天', word: `${monthDay(startDate!)}至 ${monthDay(lastDate)}`, tone: 'mid' },
              { id: 'covered', label: '有数据的天数', word: `${k.covered}/60 日`, tone: 'mid' },
            ]}
          />
          <EtfFlowChart series={data.series} scope={scope} />
          {data.note && <p className="etf-flow__note">{data.note}</p>}
          <p className="etf-flow__foot">
            数据截至 {lastDate}
            {generated && Number.isFinite(generated.getTime())
              ? ` · 快照生成于 ${generated.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`
              : ''}
          </p>
        </>
      )}
      <PlainFold id="etf-flow-about" title="数据怎么来的" plain="来自同花顺，算的是新买进基金的钱减去赎回的钱；这一页还在实验。">
        <PageToolbar note={<>这里展示同花顺提供的全 A 和宽基 ETF 申购净流入金额。按份额变化推算的资金流见 <Link to="/ths-mood/etf">同花顺 · ETF资金</Link>。顶部固定统计近 60 个记录日，图内累计随所选区间变化。</>} />
        <Callout tone="warn" title="观察中，不是买卖指令">实验页；历史统计与展示口径仍可能调整。不构成投资建议。</Callout>
      </PlainFold>
    </Page>
  )
}

export default function EtfFlowLab(): JSX.Element {
  const [data, setData] = useState<EtfFlowData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    loadDataJson<unknown>('etf-flow.json')
      .then(body => {
        const snapshot = asEtfFlow(body)
        if (!snapshot) throw new Error('快照格式异常')
        if (live) setData(snapshot)
      })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])
  return <EtfFlowView data={data} failed={failed} />
}
