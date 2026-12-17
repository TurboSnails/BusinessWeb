import React, { useState } from 'react'
import { z } from 'zod'
import useFetch from '../../hooks/useFetch'
import { dataJsonUrl, loadDataset } from '../../utils/dataJson'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { fmtNum, fmtPct } from '../../utils/format'

const FILE = 'qdii-funds.json'
const date = z.string().refine(isCalendarDate)
const price = z.number().positive().nullish()
const snapshot = z.object({
  funds: z.array(z.object({
    kind: z.string(), code: z.string().regex(/^\d{6}$/), name: z.string().nullish(),
    stale: z.boolean().optional(),
    latest: z.object({ date: date.nullish(), close: price, iopv: price, purchase: z.string().nullish(), navDate: date.nullish() }),
    // 只取同一历史行的日期、场内收盘和单位净值，避免与其他日期的净值配对。
    history: z.array(z.tuple([date, price, price]).rest(z.unknown())),
  })),
  failures: z.array(z.string()).optional(),
  navCheck: z.object({
    mismatches: z.array(z.object({ code: z.string(), date })),
    unavailable: z.array(z.string()),
  }).optional(),
})
const fetchSnapshot = () => loadDataset(FILE, snapshot, { fresh: true, timeoutMs: 15000 })
const yuan = (n: number) => fmtNum(n, { digits: 4, trim: true })

function Reading({ day, close, base, label }: {
  day?: string | null; close?: number | null; base?: number | null; label: string
}) {
  return <div>
    <span className="etf-premium__label">{label}</span>
    {day && close && base ? <>
      <strong>{fmtPct(close / base - 1, { ratio: true, digits: 2, signed: true })}</strong>
      <small>{day} · {yuan(close)} ÷ {yuan(base)}</small>
    </> : <span>{day && !close ? '缺收盘价' : '缺' + label}</span>}
  </div>
}

function Readings() {
  const { data, loading, error, retry } = useFetch(fetchSnapshot)
  if (loading) return <p role="status">正在读取收盘价和净值…</p>
  if (error || !data) return <p role="alert">未能读取折溢价数据。<button className="etf-linkbtn" type="button" onClick={retry}>重试</button></p>
  const { funds, failures, navCheck } = data.data
  const etfs = funds.filter(f => f.kind === 'etf')
  if (!etfs.length) return <p>暂无跨境 ETF 数据。</p>
  return <>
    <p>共 {etfs.length} 只，独立于下方清单筛选。正数表示溢价，负数表示折价。每格列出日期和计算用的收盘价 ÷ 每份净值（元），比值减 1 得到折溢价。</p>
    <p>跨境基金的净值可能晚于收盘公布。“同日净值”取最近一个收盘价和单位净值都齐全的日期。“参考净值”用收盘时的 IOPV 估算。参考净值旁的日期是采集报价的收盘日，境外市场可能尚未开盘，参考值可能仍接近前一日净值。</p>
    {data.freshness?.stale && <p role="status">快照日期待核。{data.freshness.detail}</p>}
    {data.freshness?.partial && <p role="status">本次更新不完整，请核对各行日期。</p>}
    <ul>{etfs.map(f => {
      const same = [...f.history].reverse().find(([, close, nav]) => close && nav)
      const { date: day, close, iopv } = f.latest
      const failed = failures?.some(reason => reason.startsWith(f.code))
      const mismatch = navCheck?.mismatches.find(m => m.code === f.code)
      return <li key={f.code}>
        <div><strong>{f.name}</strong> {f.code}
          {f.latest.purchase === '暂停申购' && f.latest.navDate && <small>{f.latest.navDate} 净值记录标注暂停申购</small>}
          {failed ? <small>本次采集失败，沿用旧数据</small> : f.stale && <small>收盘数据滞后</small>}
          {mismatch && <small>{mismatch.date} 净值有分歧，以基金公告为准</small>}
          {navCheck?.unavailable.includes(f.code) && <small>净值未能交叉核对</small>}
        </div>
        <Reading label="同日净值" day={same?.[0]} close={same?.[1]} base={same?.[2]} />
        <Reading label="参考净值" day={day} close={close} base={iopv} />
      </li>
    })}</ul>
    <p>收盘价来自腾讯行情或新浪日线，参考净值来自腾讯行情，单位净值和申购标注来自天天基金。暂停申购与场内停牌含义不同，最新安排以基金公告为准。<a href={dataJsonUrl(FILE)} target="_blank" rel="noreferrer">查看原始快照</a></p>
  </>
}

export default function CrossBorderPremium() {
  const [opened, setOpened] = useState(false)
  return <details className="etf-howto etf-premium" onToggle={e => { if (e.currentTarget.open) setOpened(true) }}>
    <summary>跨境 ETF 折溢价 · 同日净值与参考净值对照</summary>
    {opened && <Readings />}
  </details>
}
