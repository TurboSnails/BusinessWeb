import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import CandidateButton from '../../components/CandidateButton'
import { Segmented, TableWrap } from '../../components/ui'
import type { CandidateMarket } from '../candidates/validation'
import { fmtWeight } from './MasterCards'
import type { Pick, PickHolder } from './picks'
import { holdingLink } from './links'

type TierFilter = 'all' | 'buy' | 'wait' | 'unresearched'

const FILTERS: { id: TierFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'buy', label: '可研究买入' },
  { id: 'wait', label: '等价格' },
  { id: 'unresearched', label: '未研究' },
]

const TIER_LABEL: Record<Pick['tier'], string> = {
  buy: '可研究买入',
  wait: '等价格',
  unresearched: '未研究',
  avoid: '回避类评级',
}

export const PICK_RULES =
  '分档：可研究买入（现价 ≤ 2:1 门槛，或现价介于悲观价与基准价之间且赔率 ≥ 2）＞ 等价格（公司库已研究、未达门槛或缺情景价）＞ 未研究 ＞ 回避类评级。'
  + '同档内依次比较：合计占比（各持有人组合占比相加）高者在前，其次持有人数多者，其次连续持有季度长者，最后本季有加仓者。'
  + '2:1 门槛 =（基准价 + 2 × 悲观价）÷ 3；赔率 =（基准价 − 现价）÷（现价 − 悲观价），只在现价介于悲观价与基准价之间时计算。'
  + '同一发行人的不同类别股（如 GOOGL 与 GOOG）合并为一行，代表代码取公司库里有研究的类别。'
  + '只用价值组六位的股票持仓，期权与可转债等不计；宏观组不进排序；排序不看名气。'

const PREVIEW_ROWS = 40
const money = (v: number | null): string => (v == null ? '—' : `$${v.toFixed(2)}`)
const ratioText = (v: number | null): string => (v == null ? '—' : v < 0.1 ? '<0.1' : v.toFixed(1))

const isFlat = (h: PickHolder): boolean => h.compared && (h.action === '持平' || h.action.endsWith(' 持平'))

/** 本季动作只列有变化的持有人；有上季对比且没动的合并为「持平」；没有上季对比的单独写明，不算持平 */
export function actionText(pick: Pick): string {
  const flat = pick.holders.filter(isFlat)
  const moved = pick.holders.filter(h => !isFlat(h))
  if (!moved.length) return pick.holders.length > 1 ? '均持平' : '持平'
  const lines = moved.map(h => `${h.name}：${h.action}`)
  if (flat.length) lines.push(moved.length ? `其余 ${flat.length} 位持平` : '持平')
  return lines.join('；')
}

function holderText(h: PickHolder, ticker: string | null): string {
  return `${h.name}${h.ticker && h.ticker !== ticker ? ` ${h.ticker}` : ''} ${fmtWeight(h.weight)}`
}

function CompanyCell({ pick }: { pick: Pick }): JSX.Element {
  const title = pick.ticker ?? pick.issuer
  const lookup = pick.company ? null : holdingLink({ ticker: pick.ticker }, null)
  return (
    <span className="mh-company">
      {pick.company
        ? <Link to={`/research-notes/${pick.company.market}/${encodeURIComponent(pick.company.code)}`} title="打开站内研究页" className="mh-company__link"><strong>{title}</strong></Link>
        : lookup
          ? <Link to={lookup.href} title={lookup.title} className="mh-company__link"><strong>{title}</strong></Link>
          : <strong>{title}</strong>}
      <small>{pick.company?.name ?? (pick.ticker ? pick.issuer : '代码待核')}</small>
    </span>
  )
}

function ActionCell({ pick, isCandidate, onToggle, marketsReady }: {
  pick: Pick
  isCandidate(market: CandidateMarket, code: string): boolean
  onToggle(market: CandidateMarket, code: string): void
  marketsReady: boolean
}): JSX.Element {
  const target = pick.candidate
  if (!target) return <span className="mh-pending">{pick.ticker ? '非美股，暂不支持' : '代码待核'}</span>
  if (!pick.company && !marketsReady) {
    return (
      <span className="mh-cand-off">
        <button type="button" className="rn-cand" disabled title="公司库未完整加载">＋ 加入候选</button>
        <small className="mh-sub">公司库未完整加载</small>
      </span>
    )
  }
  return <CandidateButton on={isCandidate(target.market, target.code)} onClick={() => onToggle(target.market, target.code)} />
}

/** ① 优中选优：价值组持仓按分档与持仓强度排序，可一键加入候选池 */
export default function PicksTable({ picks, isCandidate, onToggle, marketsReady }: {
  picks: Pick[]
  isCandidate(market: CandidateMarket, code: string): boolean
  onToggle(market: CandidateMarket, code: string): void
  /** 公司库与指数名单都完整读到；否则未研究公司的市场归属不可靠，暂不允许加入候选 */
  marketsReady: boolean
}): JSX.Element {
  const [filter, setFilter] = useState<TierFilter>('all')
  const [showAll, setShowAll] = useState(false)
  const counts = picks.reduce<Record<Pick['tier'], number>>((acc, p) => ({ ...acc, [p.tier]: acc[p.tier] + 1 }), { buy: 0, wait: 0, unresearched: 0, avoid: 0 })
  const filtered = filter === 'all' ? picks : picks.filter(p => p.tier === filter)
  const visible = showAll ? filtered : filtered.slice(0, PREVIEW_ROWS)

  return (
    <>
      <div className="mh-toolbar">
        <Segmented<TierFilter> label="按分档筛选" items={FILTERS} value={filter} onChange={id => { setFilter(id); setShowAll(false) }} />
        <p className="mh-counts">可研究买入 {counts.buy} · 等价格 {counts.wait} · 未研究 {counts.unresearched} · 回避类 {counts.avoid}</p>
      </div>
      {filtered.length ? (
        <TableWrap label="优中选优：价值组持仓排序" className="mh-table-wrap">
          <table className="ui-table mh-table mh-table--picks">
            <thead>
              <tr>
                <th scope="col">公司</th>
                <th scope="col">持有人</th>
                <th scope="col" className="mh-num">合计占比</th>
                <th scope="col" className="mh-num">连续持有</th>
                <th scope="col">本季动作</th>
                <th scope="col">站内评级</th>
                <th scope="col" className="mh-num">现价 / 2:1 门槛</th>
                <th scope="col" className="mh-num">赔率</th>
                <th scope="col">候选池</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((pick, index) => (
                <tr key={`${pick.ticker ?? pick.issuer}:${index}`} className={`mh-row--${pick.tier}`}>
                  <th scope="row"><CompanyCell pick={pick} /></th>
                  <td>
                    <span className="mh-holders">{pick.holders.length} 位</span>
                    <small className="mh-sub">{pick.holders.map(h => holderText(h, pick.ticker)).join('、')}</small>
                  </td>
                  <td className="mh-num">{fmtWeight(pick.sumWeight)}</td>
                  <td className="mh-num">{pick.maxQuartersHeld} 季</td>
                  <td><small className="mh-sub">{actionText(pick)}</small></td>
                  <td>
                    <span className={`mh-tier mh-tier--${pick.tier}`}>{TIER_LABEL[pick.tier]}</span>
                    {pick.company && <small className="mh-sub">{pick.company.rating}</small>}
                  </td>
                  <td className="mh-num">
                    {pick.price == null && pick.threshold == null ? '—' : `${money(pick.price)} / ${money(pick.threshold)}`}
                    {pick.priceDate && <small className="mh-sub">行情日 {pick.priceDate}</small>}
                  </td>
                  <td className="mh-num">{ratioText(pick.ratio)}</td>
                  <td><ActionCell pick={pick} isCandidate={isCandidate} onToggle={onToggle} marketsReady={marketsReady} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="mh-empty">这一档目前没有公司。</p>}
      {filtered.length > PREVIEW_ROWS && (
        <button type="button" className="mh-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? `收起，只看前 ${PREVIEW_ROWS} 家` : `显示全部 ${filtered.length} 家`}
        </button>
      )}
      <p className="mh-rules"><strong>排序规则</strong> {PICK_RULES}</p>
    </>
  )
}
