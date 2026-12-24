import React from 'react'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { impliedPriceChange, type Snapshot } from './data'
import { capexSum, latestOf, pointNear, pointsOf, yoyOf } from './industry'
import { REVENUE } from './series'
import { TabLink } from './nav'
import { capexStatus, spendStatus, stallStatus } from './tabs/DangerCheck'

const move = (v: number, up: string, down: string): string => v === 0 ? '没变' : `${v > 0 ? up : down} ${(Math.abs(v) * 100).toFixed(1)}%`

/** 总览最上面的大白话卡片：只把页面已有读数换个说法 */
export default function PlainOverview({ snapshot, history }: { snapshot: Snapshot; history: Snapshot[] }): JSX.Element {
  const prev = history[history.findIndex(s => s.weekEnding === snapshot.weekEnding) - 1]
  const usage = snapshot.tokenUsage
  const price = impliedPriceChange(snapshot.tokenSpend, usage)
  const azure = pointsOf('Azure', '同比增速')
  const clouds = [
    [yoyOf(latestOf('AWS', '季度收入')!), yoyOf(pointNear('AWS', '季度收入', '2025-09-30')!)],
    [yoyOf(latestOf('Google Cloud', '季度收入')!), yoyOf(pointNear('Google Cloud', '季度收入', '2025-09-30')!)],
    [azure[azure.length - 1]?.value, azure[azure.length - 5]?.value],
  ]
  const faster = clouds.filter(([now, ago]) => now !== undefined && ago !== undefined && now > ago).length
  const oai = REVENUE.points.filter(p => p.company === 'OpenAI' && p.metric === '年化收入').sort((a, b) => a.date.localeCompare(b.date))
  const [o0, o1] = oai.slice(-2)
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const checks = [stallStatus(o0!.valueB, o1!.valueB), spendStatus(usage, snapshot.tokenSpend), capexStatus(capNow && capAgo ? capNow / capAgo - 1 : undefined)]
  const hit = checks.filter(c => c === '已出现').length, part = checks.filter(c => c === '部分出现').length

  const title = usage <= 0 ? '最新数据里，企业用 AI 的量没有再增加'
    : prev && usage < prev.tokenUsage ? 'AI 还在越用越多，但企业这边增长慢下来了'
      : 'AI 还在越用越多'
  const rows: PlainRow[] = [
    { id: 'usage', label: '企业用 AI 的量（四周）', word: move(usage, '多了', '少了'), tone: 'mid' },
    { id: 'price', label: '同样用量的价格', word: move(price, '贵了', '便宜了'), tone: 'mid' },
    { id: 'spend', label: '企业花的钱', word: move(snapshot.tokenSpend, '多了', '少了'), tone: 'mid' },
    { id: 'cloud', label: '三大云公司收入', word: faster === 3 ? '三家都涨得比一年前快' : `${faster} 家涨得比一年前快`, tone: 'mid' },
    { id: 'risk', label: '三个危险信号', word: `${hit} 个出现，${part} 个有苗头`, tone: 'mid' },
  ]
  return (
    <PlainCard testId="ate-plain" title={title} rows={rows}
      action={<>这是研究参考，不用照着买卖。想看对各家公司的看法，点 <TabLink tab="invest">投资建议</TabLink>。</>}
      note={`企业数据是美国一批公司的样本，截至 ${snapshot.weekEnding} 当周，和 4 周前比。`} />
  )
}
