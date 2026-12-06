import React, { useMemo, useState } from 'react'
import { useElementWidth } from '../../hooks/useElementWidth'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, LoadError } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { CHANGE_WINDOWS, daysBetween, parseMemory, periodChange, useStaticData, type ChangeWindow, type MemoryData, type MemoryItem } from './feeds'
import { DataTable, type Col } from './DataTable'
import { formatChange, formatNyTime } from './format'
import { PanelGuide } from './PanelGuide'
import './feeds.css'

const WINDOWS: ChangeWindow[] = ['d1', 'w1', 'm1']
/** DRAM 颗粒表按台湾交易日更新；超过 7 天没有新报价就提示（春节等长假会触发，属正常） */
const STALE_DAYS = 7
const W = 760, H = 240, LEFT = 56, RIGHT = 16, TOP = 18, BOTTOM = 34

const money = (value: number): string => value >= 1000 ? value.toLocaleString('en-US', { maximumFractionDigits: 0 }) : value >= 100 ? value.toFixed(1) : value.toFixed(value >= 10 ? 2 : 3)
const tone = (value: number | null): 'up' | 'down' | 'flat' => value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down'
const todayIso = (): string => new Date().toISOString().slice(0, 10)

function Sparkline({ history }: { history: [string, number][] }): JSX.Element | null {
  const points = history.slice(-90)
  if (points.length < 2) return null
  const values = points.map(point => point[1])
  const lo = Math.min(...values), hi = Math.max(...values)
  const span = hi - lo || 1
  const d = points.map((point, index) => `${index ? 'L' : 'M'}${(index / (points.length - 1) * 96).toFixed(1)},${(26 - (point[1] - lo) / span * 24).toFixed(1)}`).join('')
  const change = values.at(-1)! - values[0]
  return <svg className={`usdcf-spark usdcf-spark--${tone(change)}`} viewBox="0 0 96 28" aria-hidden="true" focusable="false"><path d={d} /></svg>
}

function TrendChart({ item }: { item: MemoryItem }): JSX.Element {
  const [chartRef, measuredW] = useElementWidth<HTMLElement>(W)
  const svgW = Math.max(300, measuredW)
  const points = item.history
  const values = points.map(point => point[1])
  const min = Math.min(...values), max = Math.max(...values)
  const pad = Math.max((max - min) * 0.1, max * 0.01)
  const lo = Math.max(0, min - pad), hi = max + pad
  const total = Math.max(daysBetween(points[0][0], points.at(-1)![0]), 1)
  const x = (date: string) => LEFT + (daysBetween(points[0][0], date) / total) * (svgW - LEFT - RIGHT)
  const y = (value: number) => TOP + (1 - (value - lo) / (hi - lo)) * (H - TOP - BOTTOM)
  const d = points.map((point, index) => `${index ? 'L' : 'M'}${x(point[0]).toFixed(1)},${y(point[1]).toFixed(1)}`).join('')
  const ticks = [lo, (lo + hi) / 2, hi]
  const dateIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])]
  const changeAll = (values.at(-1)! / values[0] - 1) * 100
  return <figure className="usdc-pc-chart usdcf-trend" ref={chartRef}>
    <figcaption className="usdcf-trend__head"><strong>{item.name}</strong><span>{points[0][0]} 至 {points.at(-1)![0]}，{points.length} 个观测点，区间 {formatChange(changeAll)}</span></figcaption>
    <svg viewBox={`0 0 ${svgW} ${H}`} role="img" aria-label={`${item.name} 现货均价走势：${points[0][0]} 为 ${money(values[0])} 美元，${points.at(-1)![0]} 为 ${money(values.at(-1)!)} 美元，区间 ${formatChange(changeAll)}。`}>
      {ticks.map(tick => <g key={tick}>
        <line className="usdc-chart-grid" x1={LEFT} x2={svgW - RIGHT} y1={y(tick)} y2={y(tick)} />
        <text className="usdc-chart-tick" x={LEFT - 8} y={y(tick) + 4} textAnchor="end">{money(tick)}</text>
      </g>)}
      <path className="usdcf-trend__line" d={d} />
      <circle className="usdcf-trend__dot" cx={x(points.at(-1)![0])} cy={y(values.at(-1)!)} r={3.5} />
      {dateIndexes.map(index => <text key={index} className="usdc-chart-date" x={x(points[index][0])} y={H - 10} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}>{points[index][0]}</text>)}
    </svg>
    <p className="usdcf-trend__note">纵轴为现货均价（美元，按源站报价单位）。早期观测来自 Internet Archive 保存的源站首页，缺快照的日子不补值，线段直接相连。</p>
  </figure>
}

const memCols = (group: MemoryData['groups'][number], selected: string | null, onSelect: (id: string) => void): Col<MemoryItem>[] => [
  {
    id: 'name', head: '品项', sortValue: item => item.name,
    render: item => <>
      <button type="button" className="usdcf-mem-name" aria-pressed={item.id === selected} onClick={() => onSelect(item.id)} title="在上方显示这个品项的完整走势">{item.name}</button>
      {item.latest.high !== null && item.latest.low !== null && <small>{group.rangeLabel} {money(item.latest.low)}–{money(item.latest.high)}</small>}
    </>,
  },
  { id: 'avg', head: '均价（美元）', num: true, hint: '源站报价的现货平均成交价，单位以源站为准。', sortValue: item => item.latest.avg, render: item => money(item.latest.avg), className: 'usdcf-mem-price' },
  ...WINDOWS.map((window): Col<MemoryItem> => ({
    id: window, head: CHANGE_WINDOWS[window].label, num: true, hint: `用本站逐日留存的均价计算；对比日没有报价时显示「—」。`,
    sortValue: item => periodChange(item.history, window).pct, render: item => formatChange(periodChange(item.history, window).pct),
    cellProps: item => {
      const change = periodChange(item.history, window)
      return { 'data-change': tone(change.pct), title: change.base ? `对比 ${change.base}` : '缺少对比日的报价' }
    },
  })),
  {
    id: 'source', head: '源站本期', num: true, hint: '源站表格自带的「较上一期」涨跌，按源站自己的更新周期计算。',
    sortValue: item => item.latest.change, render: item => formatChange(item.latest.change), cellProps: item => ({ 'data-change': tone(item.latest.change) }),
  },
  { id: 'spark', head: '走势', className: 'usdcf-mem-spark', render: item => <Sparkline history={item.history} /> },
]

function GroupTable({ data, groupId, selected, onSelect }: { data: MemoryData; groupId: string; selected: string | null; onSelect: (id: string) => void }): JSX.Element | null {
  const group = data.groups.find(entry => entry.id === groupId)
  const rows = data.items.filter(item => item.group === groupId && group && item.latest.date === group.date)
  if (!group || !rows.length) return null
  return <section className="usdcf-mem-group" aria-labelledby={`usdcf-mem-${group.id}`}>
    <div className="usdcf-mem-group__head">
      <h3 id={`usdcf-mem-${group.id}`}>{group.label}</h3>
      <p>报价日 {group.date}{group.time ? ` ${group.time}（台北时间）` : ''} · {group.note}</p>
    </div>
    <DataTable rows={rows} cols={memCols(group, selected, onSelect)} rowKey={item => item.id} pageSize={0} className="usdcf-mem-table"
      caption={`${group.label}：现货均价与区间涨跌`} defaultOrder="按源站表格顺序" rowClassName={item => (item.id === selected ? 'is-selected' : undefined)} />
  </section>
}

export default function MemoryPricePanel(): JSX.Element {
  const { state, retry } = useStaticData('memory-prices.json', parseMemory)
  const data = state.status === 'ready' ? state.data : null
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = useMemo(() => {
    if (!data) return null
    return data.items.find(item => item.id === selectedId) ?? data.items.find(item => item.group === 'dram' && item.history.length > 1) ?? data.items[0] ?? null
  }, [data, selectedId])
  const dram = data?.groups.find(group => group.id === 'dram')
  const lag = dram ? daysBetween(dram.date, todayIso()) : null
  const choose = (id: string): void => {
    setSelectedId(id)
    document.getElementById('usdcf-mem-trend')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }
  return <section className="usdc-panel" aria-labelledby="usdc-memory-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-memory-title">存储芯片价格追踪</h2><p>DRAM 与 NAND 现货价，跟踪美光、SK 海力士、三星、闪迪等存储公司所处的价格周期。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="内存（DRAM）和闪存（NAND）芯片的现货价格。美光、SK 海力士、三星、闪迪等存储公司的利润，和这个价格的涨跌周期关系很大。"
      how="看表里多数品项的 1 周、1 月涨跌是普遍为正（涨价阶段）还是普遍为负（降价阶段）；点品项名，上方图表会换成它的完整走势。"
      watch="现货成交量小、波动大，和大厂与客户签的合约价不是一回事；早期数据有缺口。"
      terms={[
        ['DRAM', '电脑、手机、服务器里的内存芯片，如 DDR4、DDR5。'],
        ['NAND', '固态硬盘、手机存储里的闪存芯片；晶圆是还没封装切割的原片。'],
        ['现货价 / 合约价', '现货是渠道市场随买随卖的价格；合约价是大厂与客户按月或季度谈定的价格。'],
      ]}
    />
    <p className="usdc-explain">现货价是渠道市场的即时成交报价，量小、波动大，通常领先大厂与客户签的合约价。1 日 / 1 周 / 1 月涨跌按本站逐日留存的均价计算，对比日没有报价时显示「—」；点品项名可在上方看完整走势。</p>
    {state.status === 'loading' && <Loading label="正在读取存储芯片现货价…" />}
    {state.status === 'error' && <LoadError detail={state.error} onRetry={retry} />}
    {data && <>
      <p className="usdc-meta">DRAM 颗粒报价日：{dram?.date ?? '—'}（台北时间收盘后发布）<span>本站取数：{formatNyTime(data.fetchedAt)}（纽约时间）</span></p>
      {lag !== null && lag > STALE_DAYS && <Callout tone="warn" className="usdc-filter">DRAM 颗粒报价已有 {lag} 天没有更新（源站长假或抓取失败），表中涨跌以最近一次报价为准。</Callout>}
      {data.items.length === 0 ? <EmptyState title="暂时没有现货报价"><p>请稍后刷新。</p></EmptyState> : <>
        <div id="usdcf-mem-trend">{selected && selected.history.length > 1 ? <TrendChart item={selected} /> : <p className="usdc-empty-line">走势至少需要两天报价，正在逐日积累。</p>}</div>
        <div className="usdcf-mem-groups">{data.groups.map(group => <GroupTable key={group.id} data={data} groupId={group.id} selected={selected?.id ?? null} onSelect={choose} />)}</div>
      </>}
      <p className="usdc-source usdcf-foot">来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">DRAMeXchange（TrendForce 集邦咨询）<ExternalLink size={12} aria-hidden="true" /></a> 首页公开现货价，每个工作日收盘后抓取一次；源站历史图与合约价需会员登录，本站未使用。价格单位以源站为准。仅供参考，不构成买卖建议。</p>
    </>}
  </section>
}
