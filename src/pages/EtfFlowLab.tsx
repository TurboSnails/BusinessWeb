import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadDataJson } from '../utils/dataJson'
import { Callout, EmptyState, Page, PageToolbar } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { PageTabs } from '../components/ui/PageTabs'
import { EtfFlowChart } from '../features/etf-flow/EtfFlowChart'
import { asEtfFlow, type EtfFlowData } from '../features/etf-flow/model'
import { useUrlTab } from '../hooks/useUrlTab'
import '../features/etf-flow/etf-flow.css'

type Scope = 'all' | 'broad'
const SCOPES = ['all', 'broad'] as const

/** 「流进 12.30 亿元」；正负号换成说法，不只靠颜色 */
const moved = (v: number | null): string => (v == null ? '暂无数据' : v === 0 ? '没进没出' : `${v > 0 ? '流进' : '流出'} ${Math.abs(v).toFixed(2)} 亿元`)
/** 标题用的约数：「流进约 159 亿元」「流进约 1.01 万亿元」 */
const movedAbout = (v: number): string => {
  const n = Math.abs(v)
  if (n < 0.5) return '几乎没进没出'
  return `${v > 0 ? '流进' : '流出'}约 ${n >= 10000 ? `${(n / 10000).toFixed(2)} 万` : `${Math.round(n)} `}亿元`
}
const dayCn = (d: string): string => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`
const SCOPE_NAME: Record<Scope, string> = { all: '全部 A 股基金', broad: '大盘指数基金（宽基）' }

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
        <p role="status">正在读取资金流快照…</p>
      ) : !k || !lastDate ? (
        <EmptyState title="暂无数据">资金流快照尚未生成，请稍后刷新再试。</EmptyState>
      ) : (
        <>
          {data.sample && <Callout tone="warn" title="示例数据">本页展示样本快照。</Callout>}
          <PlainCard
            testId="etf-flow-plain"
            title={`${SCOPE_NAME[scope]}：${k.yesterday == null ? `${dayCn(lastDate)}没有数据` : `${dayCn(lastDate)}${movedAbout(k.yesterday)}`}，${k.cum60 == null ? '近 60 个记录日数据不全' : `近 60 个记录日合计${movedAbout(k.cum60)}`}`}
            action="不用做什么。这不是买卖信号，只当背景看。"
            rows={[
              { id: 'last', label: `最近一天（${lastDate}）`, word: moved(k.yesterday), tone: 'mid' },
              { id: 'cum', label: '近 60 个记录日合计', word: moved(k.cum60), tone: 'mid' },
              { id: 'span', label: '从哪天到哪天', word: `${dayCn(startDate!)}至 ${dayCn(lastDate)}`, tone: 'mid' },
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
