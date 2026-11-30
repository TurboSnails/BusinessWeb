// 组合视图：币种敞口、市场敞口、历史情景压力测试。只读，数据全部来自本页计划。
import React from 'react'
import { CURRENCY_LABEL, MARKET_LABEL, selectExposure, selectStress, type Bucket } from '../exposure'
import { bpsToPercent, fenToYuan } from '../money'
import type { ExposureCurrency, ExposureMarket, PlanDocument } from '../types'

const pctText = (bps: number): string => `${bpsToPercent(Math.round(bps / 10) * 10)}%`
const yuanText = (fen: bigint): string => {
  const [int, frac] = fenToYuan(fen).split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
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
            <td className="ip-num">
              <span className="ip-bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, b.bps / 100)}%` }} />
              </span>
              {pctText(b.bps)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function PortfolioView({ doc }: { doc: PlanDocument }): JSX.Element {
  const view = selectExposure(doc)
  const stress = view.state === 'ok' ? selectStress(doc) : null
  return (
    <section className="ip-portfolio" aria-labelledby="ip-portfolio-title">
      <h2 id="ip-portfolio-title" className="ip-h2">
        组合视图
      </h2>
      <p className="ip-muted">
        投资资产 = 配置类别 + 研究持仓，应急备用金不算。金额是你按估值日折好的人民币，本页不换汇；这里只是把同一批金额按定价币种和市场重新分组。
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
          {view.inferred.length > 0 && (
            <p className="ip-muted">
              按证券交易地或名称推断的：{view.inferred.join('、')}。不对的话，在「配置类别」里逐行改「定价币种 / 市场」。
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
            期初按金额买入、窗口内不再平衡；窗口事先固定，不按结果挑选。某资产在窗口开始时还没有数据就不替代，只算有数据的部分。
          </p>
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
                        : `${Math.round(r.coverage * 100)}%${r.unmatched.length ? `；认不出：${r.unmatched.join('、')}` : ''}${r.noData.length ? `；${r.noData.join('、')}当时无数据` : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {stress.proxied.length > 0 && (
            <p className="ip-muted">
              近似计算：{stress.proxied.map(p => `${p.name.replace(/（按.+$/, '')}→${p.proxy}`).join('、')}。个股波动通常大于宽基，实际回撤可能更深；港股用恒生科技近似会偏重。
            </p>
          )}
          <p className="ip-muted">
            这是已发生的历史，不是预测，也不是最坏情形。红利、标普500、沪深300为全收益，国债指数含利息，黄金为 ETF 收盘价，恒生科技为价格指数；均未计汇率与交易成本；回撤按周采样，会略低估日内回撤。
          </p>
        </div>
      )}
    </section>
  )
}
