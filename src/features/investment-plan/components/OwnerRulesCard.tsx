// 作者选用的三条规则（2026-12-07 作者：「就弄这 3 个」）：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、港股用高股息 ETF。
// 底部加仓不另设：v2.2 升档就是把股票加回去；借钱加到 1.3 倍的三次检验（L-049 K2、L-060 C1、L-074）都没通过。
// v2.2 档位读 macro-posture.json，转债位置读 cbond-guide/market.json；股票占比按 ownerPortfolio.ts 的建仓目标算。
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { tierDef, useCompositePosture } from '../../macro-posture/composite/load'
import { loadDataJson } from '../../../utils/dataJson'
import { OWNER_LINES } from '../ownerPortfolio'

/** 建仓目标里股票（不含比特币）和比特币各占多少（%） */
export function ownerTargetShares(lines = OWNER_LINES): { stocks: number; crypto: number } {
  let stocks = 0, crypto = 0
  for (const line of lines) {
    if (line.kind === 'crypto') crypto += line.target
    else stocks += line.target
  }
  return { stocks, crypto }
}

/** v2.2 建议股票比例 vs 实际：差 5 个百分点以内算一致 */
export function postureAdvice(stocksPct: number, suggestedPct: number): string {
  const gap = stocksPct - suggestedPct
  if (Math.abs(gap) <= 5) return `你的股票约 ${stocksPct}%，和建议基本一致，不用动。`
  if (gap > 0) return `你的股票约 ${stocksPct}%，比建议多 ${gap} 个百分点；按规则该把股票降到约 ${suggestedPct}%，多出来的放现金。`
  return `你的股票约 ${stocksPct}%，比建议少 ${-gap} 个百分点；按规则可以加回到约 ${suggestedPct}%。`
}

type CbondMarket = { latest?: { date?: string; medPremium?: number; pctPremium?: number } }

function useCbondPremium(fetcher?: typeof fetch): CbondMarket['latest'] | null {
  const [latest, setLatest] = useState<CbondMarket['latest'] | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson<CbondMarket>('cbond-guide/market.json', { fetcher, timeoutMs: 15_000 })
      .then(body => { if (alive && body?.latest) setLatest(body.latest) })
      .catch(() => { /* 读不到就不显示这一句 */ })
    return () => { alive = false }
  }, [fetcher])
  return latest
}

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1 })

export function OwnerRulesCard({ fetcher }: { fetcher?: typeof fetch }): JSX.Element {
  const posture = useCompositePosture(fetcher)
  const premium = useCbondPremium(fetcher)
  const { stocks, crypto } = ownerTargetShares()
  const ready = posture.status === 'ready' ? posture.data : null
  const tier = ready ? tierDef(ready, ready.current.final.tier) : undefined
  const share = ready?.current.final.equityShare
  const suggested = share == null ? null : Math.round(share * 100)

  return (
    <section className="ip-owner-rules" aria-labelledby="ip-owner-rules-title" data-testid="ip-owner-rules">
      <h2 id="ip-owner-rules-title" className="ip-h2">我用的三条规则</h2>
      <p className="ip-muted">从「研究中」里挑出证据最扎实、和这组钱有关的三条（2026-12-07 定）。其余研究等前推出结果再说。</p>
      <ol className="ip-rules">
        <li>
          <h3 className="ip-h3">① 美股：用<Link to="/invest/macro-posture">宏观攻守 v2.2</Link>定股票放多少</h3>
          <p data-testid="ip-rule-posture">
            {posture.status === 'loading' && '正在读现在的档位…'}
            {posture.status === 'error' && '现在的档位暂时读不到，去宏观攻守页看。'}
            {tier && suggested !== null && <>
              现在是 <strong>{tier.label}</strong>（{ready?.current.asOf}），建议股票放 <strong>{suggested}%</strong>，其余放现金。{postureAdvice(stocks, suggested)}
            </>}
          </p>
          <p className="ip-muted">只管股票和现金的比例，不管选哪只。比特币（{crypto}%）不在这条规则里，算额外的风险。这条规则的好处在大熊市：2008 那种跌法里最深 −33%，一直满仓 −55%；代价是每年少赚约 0.8 个百分点。</p>
        </li>
        <li>
          <h3 className="ip-h3">② 卫星：<Link to="/invest/cbond-double-low-guide">可转债双低</Link>，每月最便宜的 20 只</h3>
          <p>还没建仓。计划用人民币闲钱，占总资金 5%–10% 以内，分两三个月买进，之后每月按名单换仓、强赎公告出来及时卖。按年化比转债指数多 4–7 个百分点来预期，前几年那种 20% 不要指望。</p>
          {premium?.medPremium != null && premium.pctPremium != null && (
            <p className="ip-muted" data-testid="ip-rule-cbond">
              现在转股溢价率中位数 {fmt1(premium.medPremium)}%，比 2018 年以来 {fmt1(premium.pctPremium)}% 的交易日都高{premium.pctPremium >= 90 ? '：市场偏贵，更要慢慢买' : ''}。
            </p>
          )}
        </li>
        <li>
          <h3 className="ip-h3">③ 港股：配港股时买高股息 ETF，不买恒指</h3>
          <p>现在没有港股仓位。要配时，买跟踪中证港股通高股息的 ETF（境内 513530，或香港的 3110），代替盈富 / 恒生 ETF。近十多年（3110 对盈富实盘）每年多约 4.6 个百分点、回撤浅 14 个百分点；境内 ETF 扣掉股息税和费用，每年比指数少 3–4 个百分点，仍比恒生 ETF 好。它不是防守资产，2008 年也跌了一半。</p>
        </li>
      </ol>
      <p className="ip-stress-line" data-testid="ip-rule-bottom">
        <strong>底部加仓不另设。</strong>v2.2 从防守升回进攻，就是在底部把股票加回去。想在底部借钱加到 1.3 倍，站里测过三种信号都没通过：假底时（2002 年、2008 年 10 月）回撤反而更深。
      </p>
    </section>
  )
}
