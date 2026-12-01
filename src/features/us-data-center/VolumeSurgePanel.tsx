import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState, LoadError, Segmented } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { formatChange, formatMarketCap, formatPrice, formatVolume } from './format'
import { MethodNote, PanelGuide } from './PanelGuide'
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

const SURGE_COLS: Col<SurgeRow>[] = [
  {
    id: 'symbol', head: '代码 / 名称', sortValue: row => row.symbol,
    render: row => {
      const link = companyLink(row)
      return <><Link className="usdc-symbol" to={link.to} title={link.inLibrary ? '打开站内公司页' : '打开个股查询'}>{row.symbol}</Link>
        <small className="usdc-dt__name">{row.name}{link.inLibrary && <span className="usdc-scan-tag">公司库</span>}</small></>
    },
  },
  { id: 'close', head: '收盘价', num: true, hint: '这个交易日的收盘价，单位美元。', sortValue: row => row.close, render: row => formatPrice(row.close) },
  {
    id: 'change1d', head: '1 日涨跌', num: true, hint: '收盘价相对前一个交易日收盘价的涨跌（按复权价算）。',
    sortValue: row => row.change1d, render: row => formatChange(row.change1d), cellProps: row => ({ 'data-change': changeTone(row.change1d) }),
  },
  {
    id: 'change5d', head: '5 日涨跌', num: true, hint: '收盘价相对 5 个交易日前收盘价的涨跌（按复权价算）。',
    sortValue: row => row.change5d, render: row => formatChange(row.change5d), cellProps: row => ({ 'data-change': changeTone(row.change5d) }),
  },
  {
    id: 'ratio', head: '量比', num: true, hint: '当天成交量 ÷ 前 20 个交易日平均成交量（不含当天）。3 倍 = 成交是平时的 3 倍。',
    sortValue: row => row.volumeRatio, render: row => (row.volumeRatio === null ? '—' : `${row.volumeRatio.toFixed(2)} 倍`),
  },
  {
    id: 'volume', head: '成交量', num: true, hint: '当天成交股数；下方小字是 20 日平均成交量，方便对比。',
    sortValue: row => row.volume, render: row => <>{formatVolume(row.volume)}<small>20 日均 {formatVolume(row.avgVolume20)}</small></>,
  },
  { id: 'cap', head: '市值', num: true, hint: '股价 × 总股数，用来看公司大小。', sortValue: row => row.marketCap, render: row => (row.marketCap === null ? '—' : formatMarketCap(row.marketCap)) },
]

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
    <PanelGuide
      what="每个交易日收盘后，从约 770 只美股里挑出三类「今天不寻常」的股票：成交量突然放大、单日涨跌很大、5 天累计涨跌很大。"
      how="选一个榜单看名单，点表头可按量比、涨跌幅排序；量比高又大涨或大跌的，通常是有消息的股票，点代码去查原因。"
      watch="这里只说明「有事发生」，不说明方向会延续；名单外的小盘股可能漏掉。"
      terms={[
        ['放量', '成交量明显高于平时。这里的门槛是量比达到 3 倍左右（以榜单按钮上的数字为准）。'],
        ['复权价', '把分红、拆股的影响调整掉后的价格，这样前后涨跌才能直接比。'],
      ]}
    />
    <Segmented label="异动类型" items={items} value={list} onChange={setList} />
    {state.status === 'loading' && <Loading label="正在读取收盘后扫描…" />}
    {state.status === 'error' && <LoadError reason={state.error === '数据文件尚未生成' ? '收盘后扫描文件还没有生成，请等下一个交易日收盘后再看。' : undefined} detail={state.error} onRetry={retry} />}
    {data && <>
      <ScanMeta asOf={data.asOf} generatedAt={data.generatedAt} now={now} />
      <MethodNote summary="入榜条件与扫描范围"><p>量比 = 当日成交量 ÷ 前 {data.thresholds.avgWindow} 个交易日平均成交量（不含当日）；涨跌按复权收盘价计算。
        只列收盘价至少 {data.thresholds.minPrice} 美元、当日成交至少 {formatVolume(data.thresholds.minVolume)} 股的股票，每榜最多 {data.thresholds.limit} 只。
        扫描范围：标普 500（{data.universe.spx}）、Nasdaq-100（{data.universe.ndx}）、站内公司库美股（{data.universe.library}），
        另从 Yahoo 公开筛选器（当日成交量前 250、涨跌幅榜）补入 {data.universe.screener} 只，去重后共 {data.universe.total} 只，有效计算 {data.universe.scanned} 只。名单外的小盘股可能漏掉。</p></MethodNote>
      {data.lists[list].length === 0
        ? <EmptyState title={LIST_TEXT[list].empty}><p>可以切换其他榜单，或等下一个交易日收盘后再看。</p></EmptyState>
        : <DataTable key={list} rows={data.lists[list]} cols={SURGE_COLS} rowKey={row => row.symbol}
          caption={list === 'volume' ? '放量榜，按量比从高到低' : '急速涨跌榜，按涨跌幅绝对值从大到小'}
          defaultOrder={list === 'volume' ? '按量比从高到低' : '按涨跌幅绝对值从大到小'}
          search={{ placeholder: '筛选代码或公司名', match: (row, q) => matchSymbol(row.symbol, row.name, q) }} />}
      <p className="usdc-note">放量与急涨急跌常见于财报、并购、指数调整、增发或消息面。点击代码：在站内公司库的（标「公司库」）进入公司页，其余进入个股查询。</p>
      <ScanIssues issues={data.issues} />
      <ScanFooter source="Yahoo Finance 日线与公开筛选器" />
    </>}
  </section>
}
