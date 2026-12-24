import React from 'react'
import { dataJsonUrl } from '../../utils/dataJson'
import { fmtNum, fmtPct } from '../../utils/format'
import { hold } from '../../utils/hold'
import { PREMIUM_FILE, PRICEY, premiumList, type Premium, type PremiumState } from './premium'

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

function Readings({ data }: { data: NonNullable<PremiumState['data']> }) {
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
    <p>收盘价来自腾讯行情或新浪日线，参考净值来自腾讯行情，单位净值和申购标注来自天天基金。暂停申购与场内停牌含义不同，最新安排以基金公告为准。<a href={dataJsonUrl(PREMIUM_FILE)} target="_blank" rel="noreferrer">查看原始快照</a></p>
  </>
}

function PremiumGroup({ title, note, list, pricey }: { title: string; note: string; list: Premium[]; pricey?: boolean }) {
  if (!list.length) return null
  return <div className="etf-pricey__group">
    <h3>{title}（{list.length} 只）</h3>
    <p className="etf-overview__muted">{note}</p>
    <ul className={pricey ? 'etf-pricey__list is-pricey' : 'etf-pricey__list'}>{list.map(p => <li key={p.code}>
      <span>{p.name}<small>{p.code}</small></span>
      <b>{fmtPct(p.premium, { ratio: true, digits: 1, signed: true })}</b>
    </li>)}</ul>
  </div>
}

/** 海外基金现在有没有加价卖：先给结论和两组名单，逐只的净值依据收在下面 */
export default function CrossBorderPremium({ state }: { state: PremiumState }): JSX.Element {
  const { data, loading, error, retry } = state
  if (loading && !data) return <section className="etf-overview etf-pricey hold-height" style={hold(1043, 748)} aria-label="海外基金有没有加价"><p className="etf-overview__muted" role="status">正在读取海外基金的价格…</p></section>
  if (error || !data) return <section className="etf-overview etf-pricey" aria-label="海外基金有没有加价"><p className="etf-overview__muted" role="alert">没读到海外基金的价格，现在看不出有没有加价。<button className="etf-linkbtn" type="button" onClick={retry}>重试</button></p></section>
  const list = premiumList(data.data)
  const pricey = list.filter(p => p.premium > PRICEY)
  const fair = list.filter(p => p.premium <= PRICEY)
  const asOf = list.map(p => p.date).sort().at(-1)
  const worst = pricey[0]
  return <section className="etf-overview etf-pricey" aria-labelledby="etf-pricey-title">
    <div className="etf-overview__head">
      <h2 id="etf-pricey-title" className="etf-overview__title">买海外基金，先看有没有加价</h2>
      {asOf && <span className="etf-overview__asof">按 <strong>{asOf}</strong> 收盘价算</span>}
    </div>
    {list.length === 0
      ? <p className="etf-overview__lead">暂无可用的价格和净值，现在看不出有没有加价。</p>
      : <p className="etf-overview__lead">
        {worst
          ? <>{list.length} 只里有 <strong>{pricey.length} 只</strong>在加价卖。最贵的是{worst.name}，值 100 元的东西要花 <strong>{fmtNum(100 * (1 + worst.premium), { digits: 0 })} 元</strong>买。加价一旦缩回去，就算海外股市没跌，你也会亏。</>
          : <>{list.length} 只都没有明显加价（都在 {PRICEY * 100}% 以内）。</>}
      </p>}
    <div className="etf-overview__grid">
      <PremiumGroup pricey title="加价明显，先别买" note={`比里面的股票实际值的钱贵 ${PRICEY * 100}% 以上。`} list={pricey} />
      <PremiumGroup title="价格正常" note={`相差在 ${PRICEY * 100}% 以内。只说明没有多付钱，不代表会涨。`} list={fair} />
    </div>
    <details className="etf-premium">
      <summary>每只是怎么算的</summary>
      <Readings data={data} />
    </details>
  </section>
}
