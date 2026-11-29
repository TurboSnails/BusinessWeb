import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError, Segmented } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { formatChange, formatMarketCap, formatPrice, formatVolume } from './format'
import { ScanFooter, ScanIssues, ScanMeta } from './ScanChrome'
import { VOLUME_SURGE_FILE, changeTone, companyLink, parseVolumeSurge, useScanFile, type SurgeList, type SurgeRow, type VolumeSurgeData } from './scanData'
import './us-scan.css'

type ListThresholds = Pick<VolumeSurgeData['thresholds'], 'volumeRatio' | 'move1d' | 'move5d'>
/** 文件读到之前按钮先用脚本默认门槛（scripts/us-volume-surge.mjs THRESHOLDS） */
const DEFAULT_THRESHOLDS: ListThresholds = { volumeRatio: 3, move1d: 8, move5d: 20 }
const LISTS: SurgeList[] = ['volume', 'move1d', 'move5d']
const LIST_TEXT: Record<SurgeList, { label: (t: ListThresholds) => string; empty: string }> = {
  volume: { label: t => `放量 ≥ ${t.volumeRatio} 倍`, empty: '这个交易日没有量比达到门槛的股票' },
  move1d: { label: t => `单日涨跌 ≥ ${t.move1d}%`, empty: '这个交易日没有单日涨跌达到门槛的股票' },
  move5d: { label: t => `五日涨跌 ≥ ${t.move5d}%`, empty: '最近五个交易日没有涨跌达到门槛的股票' },
}

function SurgeTable({ rows, list }: { rows: SurgeRow[]; list: SurgeList }): JSX.Element {
  return <div className="usdc-table-wrap">
    <table className="usdc-table usdc-scan-table">
      <caption className="visually-hidden">{list === 'volume' ? '按量比从高到低' : '按涨跌幅绝对值从大到小'}</caption>
      <thead><tr>
        <th scope="col">代码</th><th scope="col">名称</th><th scope="col">收盘价</th><th scope="col">1 日涨跌</th>
        <th scope="col">5 日涨跌</th><th scope="col">量比</th><th scope="col">成交量</th><th scope="col">市值</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const link = companyLink(row)
        return <tr key={row.symbol}>
          <th scope="row"><Link className="usdc-symbol" to={link.to} title={link.inLibrary ? '打开站内公司页' : '打开个股查询'}>{row.symbol}</Link></th>
          <td data-label="名称" className="usdc-company">{row.name}{link.inLibrary && <small className="usdc-scan-tag">公司库</small>}</td>
          <td data-label="收盘价">{formatPrice(row.close)}</td>
          <td data-label="1 日涨跌" data-change={changeTone(row.change1d)}>{formatChange(row.change1d)}</td>
          <td data-label="5 日涨跌" data-change={changeTone(row.change5d)}>{formatChange(row.change5d)}</td>
          <td data-label="量比">{row.volumeRatio === null ? '—' : `${row.volumeRatio.toFixed(2)} 倍`}</td>
          <td data-label="成交量">{formatVolume(row.volume)}<small>20 日均 {formatVolume(row.avgVolume20)}</small></td>
          <td data-label="市值">{row.marketCap === null ? '—' : formatMarketCap(row.marketCap)}</td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

export default function VolumeSurgePanel({ now }: { now?: Date } = {}): JSX.Element {
  const [list, setList] = useState<SurgeList>('volume')
  const { state, retry } = useScanFile(VOLUME_SURGE_FILE, parseVolumeSurge)
  const data = state.status === 'ready' ? state.data : null
  const items = LISTS.map(id => ({ id, label: data ? `${LIST_TEXT[id].label(data.thresholds)}（${data.lists[id].length}）` : LIST_TEXT[id].label(DEFAULT_THRESHOLDS) }))
  return <section className="usdc-panel" aria-labelledby="usdc-surge-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-surge-title">成交量激增 / 急速涨跌</h2><p>每个交易日收盘后扫描一次：成交量突然放大、单日或五日涨跌特别大的美股。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Segmented label="异动类型" items={items} value={list} onChange={setList} />
    {state.status === 'loading' && <Loading label="正在读取收盘后扫描…" />}
    {state.status === 'error' && <LoadError reason={state.error === '数据文件尚未生成' ? '收盘后扫描文件还没有生成，请等下一个交易日收盘后再看。' : undefined} detail={state.error} onRetry={retry} />}
    {data && <>
      <ScanMeta asOf={data.asOf} generatedAt={data.generatedAt} now={now} />
      <Callout tone="muted" className="usdc-filter">
        量比 = 当日成交量 ÷ 前 {data.thresholds.avgWindow} 个交易日平均成交量（不含当日）；涨跌按复权收盘价计算。
        只列收盘价至少 {data.thresholds.minPrice} 美元、当日成交至少 {formatVolume(data.thresholds.minVolume)} 股的股票，每榜最多 {data.thresholds.limit} 只。
        扫描范围：标普 500（{data.universe.spx}）、Nasdaq-100（{data.universe.ndx}）、站内公司库美股（{data.universe.library}），
        另从 Yahoo 公开筛选器（当日成交量前 250、涨跌幅榜）补入 {data.universe.screener} 只，去重后共 {data.universe.total} 只，有效计算 {data.universe.scanned} 只。名单外的小盘股可能漏掉。
      </Callout>
      {data.lists[list].length === 0
        ? <EmptyState title={LIST_TEXT[list].empty}><p>可以切换其他榜单，或等下一个交易日收盘后再看。</p></EmptyState>
        : <SurgeTable rows={data.lists[list]} list={list} />}
      <p className="usdc-note">放量与急涨急跌常见于财报、并购、指数调整、增发或消息面，只说明「今天有事发生」，不说明方向会延续。点击代码：在站内公司库的进入公司页，其余进入个股查询。</p>
      <ScanIssues issues={data.issues} />
      <ScanFooter source="Yahoo Finance 日线与公开筛选器" />
    </>}
  </section>
}
