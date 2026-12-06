// 组合视图：币种 / 市场 / 行业敞口、持仓盈亏、历史情景压力测试（StressSection）。只读。
import React, { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import type { CompanyIndexEntry } from '../../../data/siteMap'
import { researchKeysOf } from '../../candidates/identity'
import {
  CURRENCY_LABEL,
  MARKET_LABEL,
  selectExposure,
  type Bucket,
  type SectorLookup,
} from '../exposure'
import { fenToYuan, bpsToPercent } from '../money'
import { StressSection } from './StressSection'
import type { ExposureCurrency, ExposureMarket, PlanDocument } from '../types'
import { TableWrap } from '../../../components/ui'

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
    // 与候选身份同一套键：研究持仓记 us:代码时，也能命中 ndx/adr 分组的行业
    for (const k of researchKeysOf({ market: e.m, code: e.c })) if (!map.has(k)) map.set(k, e.s)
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
            <TableWrap label="持仓成本与盈亏" className="ip-table-wrap">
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
            </TableWrap>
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

      {view.state === 'ok' && <StressSection doc={doc} />}
    </section>
  )
}
