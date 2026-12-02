// 组合视图：币种 / 市场 / 行业敞口、持仓盈亏、历史情景压力测试。只读。
import React, { useEffect, useMemo, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import type { CompanyIndexEntry } from '../../../data/siteMap'
import {
  CURRENCY_LABEL,
  MARKET_LABEL,
  selectExposure,
  selectStress,
  type Bucket,
  type SectorLookup,
} from '../exposure'
import { fenToYuan, bpsToPercent } from '../money'
import { priceSymbolOf } from '../volatility'
import { usePriceData } from './usePriceData'
import type { ExposureCurrency, ExposureMarket, PlanDocument } from '../types'
import type { StressResult } from '../../plan/stressTest'

const pctText = (bps: number): string => `${bpsToPercent(Math.round(bps / 10) * 10)}%`
const yuanText = (fen: bigint): string => {
  const [int, frac] = fenToYuan(fen).split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
}
const signedFen = (fen: bigint | null): string => {
  if (fen === null) return '—'
  const abs = fen < 0n ? -fen : fen
  return `${fen > 0n ? '+' : fen < 0n ? '−' : ''}${yuanText(abs)}`
}
/** 有自己价格、但价格覆盖不到这个窗口而按宽基近似的个股（全程近似的另在表下说明） */
const stockProxied = (r: StressResult, alwaysProxied: ReadonlySet<string>): string => {
  const list = r.proxied.filter(([name]) => !alwaysProxied.has(name)).map(([name, proxy]) => `${name}→${proxy}`)
  return list.length ? `；没有当时的价格、按宽基近似：${list.join('、')}` : ''
}
const signed = (n: number | null): string => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(1)}%`)

function BucketTable<K extends string>({
  caption,
  buckets,
  labelOf,
}: {
  caption: string
  buckets: Bucket<K>[]
  labelOf: (k: K) => string
}): JSX.Element {
  return (
    <table className="ip-table ip-exposure-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">分组</th>
          <th scope="col">金额（元）</th>
          <th scope="col">占比</th>
        </tr>
      </thead>
      <tbody>
        {buckets.map(b => (
          <tr key={b.key} className={b.key === 'unknown' ? 'is-unknown' : undefined}>
            <th scope="row">
              {b.key === 'unknown' ? '未标注' : labelOf(b.key)}
              {b.key === 'unknown' && <span className="ip-muted">（{b.labels.join('、')}）</span>}
            </th>
            <td className="ip-num">{yuanText(b.fen)}</td>
            <td className="ip-num">{pctText(b.bps)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

async function loadSectorLookup(): Promise<SectorLookup> {
  const data = await loadDataJson<{ items?: CompanyIndexEntry[] }>('company-index.json')
  const map = new Map<string, string>()
  for (const e of data.items ?? []) {
    if (!e.s) continue
    map.set(`${e.m}:${e.c}`, e.s)
    // 纳指 / 美股非标普分组的公司，研究持仓按交易地记成 us:代码，也要查得到
    if ((e.m === 'ndx' || e.m === 'adr') && !map.has(`us:${e.c}`)) map.set(`us:${e.c}`, e.s)
  }
  return map
}

export function PortfolioView({ doc }: { doc: PlanDocument }): JSX.Element {
  const [lookup, setLookup] = useState<SectorLookup | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    loadSectorLookup().then(
      m => {
        if (!cancelled) setLookup(m)
      },
      () => {
        if (!cancelled) setLookup(new Map())
      },
    )
    return () => {
      cancelled = true
    }
  }, [])
  const view = selectExposure(doc, lookup)
  // 研究持仓自己的复权收盘价（portfolio-prices）：有就用自己的走势放回危机窗口，没有才按宽基近似
  const symbols = useMemo(() => doc.research.map(r => priceSymbolOf(r)).filter((s): s is string => !!s), [doc.research])
  const prices = usePriceData(symbols, view.state === 'ok' && symbols.length > 0)
  const stress = view.state === 'ok'
    ? selectStress(doc, row => {
      const sym = priceSymbolOf(row)
      return sym ? prices.book[sym] ?? null : null
    })
    : null
  const alwaysProxied = new Set(stress?.proxied.map(p => p.name) ?? [])
  return (
    <section className="ip-portfolio" aria-labelledby="ip-portfolio-title">
      <h2 id="ip-portfolio-title" className="ip-h2">
        组合视图
      </h2>
      <p className="ip-muted">
        投资资产 = 配置类别 + 研究持仓，应急备用金不算。分组用的是人民币市值（mark）；原币明细经汇率表折算后写入 mark。
        币种看的是资产价格由哪种货币决定：港币与美元挂钩，黄金虽用人民币交易，金价按美元定价。
      </p>
      {view.state === 'empty' ? (
        <p className="ip-muted" role="status">
          还算不出敞口：{view.reason}。
        </p>
      ) : (
        <>
          <p>
            合计 {yuanText(view.totalFen)} 元，其中非人民币定价约 <strong>{pctText(view.foreignBps)}</strong>
            {view.byCurrency.some(b => b.key === 'unknown') ? '（未标注的部分没算进外币）' : ''}。
            {view.undated ? '部分金额没有核对日期，' : view.asOf ? `金额最早核对于 ${view.asOf}，` : ''}
            人民币升值时外币资产折回人民币会缩水，贬值时相反；这和资产本身涨跌是两回事，复盘时分开看。
          </p>
          <BucketTable<ExposureCurrency> caption="按定价币种" buckets={view.byCurrency} labelOf={k => CURRENCY_LABEL[k]} />
          <BucketTable<ExposureMarket> caption="按市场" buckets={view.byMarket} labelOf={k => MARKET_LABEL[k]} />
          <BucketTable<string> caption="按行业" buckets={view.bySector} labelOf={k => k} />
          {view.holdings.some(h => h.holding) && (
            <div className="ip-table-wrap">
              <table className="ip-table ip-pnl-table">
                <caption>持仓成本与盈亏（有原币明细的行）</caption>
                <thead>
                  <tr>
                    <th scope="col">名称</th>
                    <th scope="col">原币市值</th>
                    <th scope="col">成本</th>
                    <th scope="col">份额</th>
                    <th scope="col">原币盈亏</th>
                    <th scope="col">按当前汇率折算</th>
                  </tr>
                </thead>
                <tbody>
                  {view.holdings
                    .filter(h => h.holding)
                    .map(h => (
                      <tr key={h.id}>
                        <th scope="row">{h.label}</th>
                        <td className="ip-num">
                          {h.holding?.amount ?? '—'}
                          {h.holding ? ` ${h.holding.currency}` : ''}
                        </td>
                        <td className="ip-num">{h.holding?.cost ?? '—'}</td>
                        <td className="ip-num">{h.holding?.shares ?? '—'}</td>
                        <td
                          className={
                            h.pnl.pnlOriginalFen == null ? undefined : h.pnl.pnlOriginalFen < 0n ? 'is-down' : 'is-up'
                          }
                        >
                          {h.pnl.pnlOriginalFen == null
                            ? '—'
                            : `${signedFen(h.pnl.pnlOriginalFen)}${h.holding ? ` ${h.holding.currency}` : ''}`}
                        </td>
                        <td className={h.pnlCnyFen == null ? undefined : h.pnlCnyFen < 0n ? 'is-down' : 'is-up'}>
                          {signedFen(h.pnlCnyFen)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="ip-muted">
            「按当前汇率折算」= 原币盈亏 × 当前折算汇率，不含汇兑损益，不要当成人民币盈亏（成本日汇率不同时两者会差一截）。
          </p>
          {view.inferred.length > 0 && (
            <p className="ip-muted">
              按证券交易地、公司库行业或名称推断的：{view.inferred.join('、')}。不对的话，在「配置类别」里逐行改标注。
            </p>
          )}
          {view.byCurrency.some(b => b.key === 'unknown') && (
            <p className="ip-muted">未标注的行在「配置类别」里选一下定价币种和市场，就会分到对应分组。</p>
          )}
          {view.totalOnly.length > 0 && (
            <p className="ip-muted">{view.totalOnly.join('、')}只记了合计，拆不出币种和市场，归入「未标注」。</p>
          )}
          {view.missingAmount.length > 0 && (
            <p className="ip-muted">还没填金额、没计入：{view.missingAmount.join('、')}。</p>
          )}
        </>
      )}

      {stress && (
        <div className="ip-stress">
          <h3 className="ip-h3">如果历史重演：按当前金额放回过去的危机</h3>
          <p className="ip-muted">
            期初按金额买入、窗口内不再平衡；窗口事先固定，不按结果挑选。研究持仓用它自己的复权收盘价；价格覆盖不到那段时间的（当时还没上市，或价格文件从 2010 年才开始），按所在市场的宽基近似并在「数据覆盖」里注明。其他资产在窗口开始时还没有数据就不替代，只算有数据的部分。
          </p>
          {prices.status === 'loading' && <p className="ip-muted" role="status">正在载入个股历史价格，载入前先按宽基近似显示…</p>}
          <div className="ip-table-wrap">
            <table className="ip-table">
              <thead>
                <tr>
                  <th scope="col">情景</th>
                  <th scope="col">窗口</th>
                  <th scope="col">组合涨跌</th>
                  <th scope="col">最大回撤</th>
                  <th scope="col">数据覆盖</th>
                </tr>
              </thead>
              <tbody>
                {stress.results.map(r => (
                  <tr key={r.scenario.id}>
                    <th scope="row">{r.scenario.name}</th>
                    <td className="ip-muted">
                      {r.scenario.start} ~ {r.scenario.end}
                    </td>
                    <td className={r.portfolioReturn == null ? undefined : r.portfolioReturn < 0 ? 'is-down' : 'is-up'}>
                      {signed(r.portfolioReturn)}
                    </td>
                    <td>{r.maxDrawdown == null ? '—' : `−${(r.maxDrawdown * 100).toFixed(1)}%`}</td>
                    <td className="ip-muted">
                      {r.portfolioReturn == null
                        ? '无数据'
                        : `${Math.round(r.coverage * 100)}%${r.own.length ? `；${r.own.length} 只用自身价格` : ''}${stockProxied(r, alwaysProxied)}${r.unmatched.length ? `；认不出：${r.unmatched.join('、')}` : ''}${r.noData.length ? `；${r.noData.join('、')}当时无数据` : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {stress.proxied.length > 0 && (
            <p className="ip-muted">
              没有自己历史价格、全程近似：{stress.proxied.map(p => `${p.name}→${p.proxy}`).join('、')}。个股波动通常大于宽基，实际回撤可能更深；港股用恒生科技近似会偏重。
            </p>
          )}
          <p className="ip-muted">
            这是已发生的历史，不是预测，也不是最坏情形。个股为复权收盘价（含分红），红利、标普500、沪深300为全收益，国债指数含利息，黄金为 ETF 收盘价，恒生科技为价格指数；均未计汇率与交易成本；回撤按周采样，会略低估日内回撤。
          </p>
        </div>
      )}
    </section>
  )
}
