// /lab/etf-timing「并行观察：朋友的创业板择时规则（Y1）」一节（L-123 前推并行记录）。
// 只陈述记录里的机械状态，不作买卖依据；y1Parallel 缺失（第一次运行前）时只显示说明。
import React from 'react'
import PlainFold from '../../components/PlainFold'
import type { Y1LOnly, Y1Parallel, Y1Signal } from './model'

const Y1_SPEC = 'https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/y1-forward-2026-12-01/SPEC.md'
const L122_DOC = 'https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/etf-y1-vs-l-2026-12-01/RESULTS.md'
const md = (d: string): string => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`
const when = (side: 'buy' | 'sell', at: 'close' | 'next-open'): string => (side === 'buy' ? '买入，下一交易日开盘' : at === 'close' ? '卖出，当日收盘' : '卖出，下一交易日开盘')

function SignalList({ items, label }: { items: Array<Y1Signal | Y1LOnly>; label: string }): JSX.Element {
  return (
    <ul className="et-y1__signals" aria-label={label}>
      {items.map(s => (
        <li key={`${s.code}-${s.side}`}>
          <span className={`et-chip ${s.side === 'buy' ? 'is-hold' : 'is-flat'}`}>{s.side === 'buy' ? '买入' : '卖出'}</span>
          <span className="et-y1__name">{s.name}<code>{s.code}</code></span>
          <span className="et-y1__why">{'reason' in s && s.reason ? `${s.reason} · ` : ''}{when(s.side, s.at)}</span>
        </li>
      ))}
    </ul>
  )
}

/** 白话说明：Y1 是什么、L-122 回测怎么说、这条记录怎么用 */
function Explainer(): JSX.Element {
  return (
    <div className="et-y1__note">
      <p><strong>朋友规则是什么</strong>：朋友 Train 提醒里「创业板组」用的规则。看「创业板 ETF ÷ 红利 ETF」（159915 ÷ 510880）比值是否在 20 日均线上方来判断偏进攻还是偏防守；偏进攻且空仓时，MACD 金叉，或收盘站上 10 日线且 KDJ 的 K 比 D 高出 5.3 以上，就下一交易日开盘买入；持有时 MACD 死叉，或偏防守且收盘跌破 10 日线，当日收盘卖出。本站规则（L）用「沪深300 ÷ 红利」判断，只认金叉。</p>
      <p><strong>回测怎么说（L-122，同样 76 只、同样成本）</strong>：等权组合全历史朋友规则年化 7.6%、最大回撤 −11.5%，本站规则 8.0% / −12.9%；2020 年起朋友规则 9.8% / −9.7%，本站 10.8% / −10.9%；2023 年起朋友规则 9.8% / −11.3%，本站 8.6% / −13.7%。2023 年以来等权组合朋友规则收益更高、回撤更浅，但 2020 年起和 2022 年那波新能源反弹里更差（2022 年本站 +14.6%，朋友规则+1.3%），所以「牛市里朋友规则更好」并没有得到证明，两条规则互有胜负。</p>
      <p><strong>这条记录怎么用</strong>：从 2026-11-30 收盘起，每个交易日在同一份名单、同一份行情上把朋友规则的状态和信号记下来，收益从 2026-12-01 起算。<strong>只记录、不作买卖依据</strong>；2027-11 起按事先写好的规则复核（第一次判定 2029-12），判出来更好也只是可以考虑另写方案，不会自动替换本站规则。</p>
      <p className="et-y1__links"><a href={L122_DOC} target="_blank" rel="noreferrer">L-122 回测报告</a><a href={Y1_SPEC} target="_blank" rel="noreferrer">L-123 记录与复核规则</a></p>
    </div>
  )
}

export function Y1ParallelSection({ y1 }: { y1: Y1Parallel | null }): JSX.Element {
  const l = y1?.status === 'running' ? y1.latest : null
  const differ = l ? l.signals.filter(s => !s.lSame) : []
  const same = l ? l.signals.filter(s => s.lSame) : []
  const plain = l
    ? `朋友那条规则现在${l.cybBull === null ? '缺数据' : l.cybBull ? '偏进攻' : '偏防守'}，持有 ${l.y1Holding} / ${l.n} 只；只记录，不照着做。`
    : y1?.status === 'error' ? '这份记录暂时读不出来。' : '还没有第一份记录；只记录，不照着做。'
  return (
    <PlainFold id="et-y1" title="并行观察：朋友的创业板择时规则" plain={plain}>
    <div className="et-stack">
      <p className="et-tag">并行观察 · 只记录，不作买卖依据</p>
      {!l && (
        <p className="et-lead">
          {y1?.status === 'error' ? '并行记录暂时读不出来，影子运行本身不受影响；下一次运行后会恢复。' : '记录从 2026-11-30 收盘开始，第一份数据会在下一次影子运行后出现。'}
        </p>
      )}
      {l && (
        <>
          <p className="et-lead">
            截至 {md(l.asOf)} 收盘，同一份冻结名单 {l.n + l.missing} 只{l.missing ? `（本次取到 ${l.n} 只）` : ''}。
            {l.baseline && '这是记录的起点（只记状态），收益从 2026-12-01 起算。'}
          </p>
          <ul className="et-y1__facts">
            <li>
              <span>朋友规则择时（创业板÷红利）</span>
              <strong className={l.cybBull ? 'is-bull' : l.cybBull === false ? 'is-bear' : ''}>{l.cybBull === null ? '无数据' : l.cybBull ? '偏进攻' : '偏防守'}</strong>
            </li>
            <li>
              <span>朋友规则持有</span>
              <strong>{l.y1Holding} / {l.n} 只</strong>
              <small>本站规则 {l.lHolding} 只，两边都持有 {l.both} 只</small>
            </li>
            <li>
              <span>朋友规则今天的新信号</span>
              <strong>{l.signals.length} 只</strong>
              <small>与本站不同 {differ.length} 只</small>
            </li>
          </ul>
          <div className="et-group" role="region" aria-label="朋友规则与本站不同的新信号">
            <h3>朋友规则有、本站规则没有的新信号 <span className="et-count">{differ.length}</span></h3>
            {differ.length ? <SignalList items={differ} label="朋友规则独有的新信号" /> : <p className="et-lead">没有。</p>}
            {same.length > 0 && <p className="et-lead">另有 {same.length} 只两边同日同向：{same.map(s => s.name).join('、')}。</p>}
          </div>
          {l.lOnly.length > 0 && (
            <div className="et-group" role="region" aria-label="本站有、朋友规则没有的新信号">
              <h3>本站规则有、朋友规则没有的新信号 <span className="et-count">{l.lOnly.length}</span></h3>
              <SignalList items={l.lOnly} label="本站独有的新信号" />
            </div>
          )}
        </>
      )}
      <Explainer />
    </div>
    </PlainFold>
  )
}
