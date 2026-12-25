import { DOMESTIC_TABLE } from '../investment-plan/domesticProgress'
import { monthDay } from '../../utils/monthDay'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../../components/PlainCard'
import { ReachOddsNote } from './ReachOddsNote'
import { researchHref } from './archive'
import { gateText, nearCheap, nearRough, type ReviewedGate, useReviewedGates, useRoughGates } from './reviewedGates'

export const reviewPath = (r: ReviewedGate): string => `/research-notes/${r.market}/${encodeURIComponent(r.code)}`
/** 去看新结论：有公司页的进公司页，没有的打开研究报告 */
export function ReviewLink({ review: r, children }: { review: ReviewedGate; children: ReactNode }): JSX.Element {
  return r.report ? <a href={researchHref(r.report, import.meta.env.BASE_URL)} target="_blank" rel="noreferrer">{children}</a> : <Link to={reviewPath(r)}>{children}</Link>
}
/** 粗算挑出来的公司，逐家细看后的结果（2026-12-25 第二十一、二十二批） */
const ROUGH_TRACK = '前五批排在最前面的一百一十六家（美国上市 46 家、A 股 64 家、港股 6 家），逐家细看以后没有一家够便宜。所以这里只说明下一批先看谁。'
const percent = (gap: number): string => `${Math.max(1, Math.round(gap * 100))}%`

/** 离便宜价最近的几家好公司；每天跟着报价自动变。只用已有的估价，不改评级 */
export function NearCheapCard(): JSX.Element | null {
  const list = useReviewedGates()
  if (!list) return null
  const near = nearCheap(list)
  if (!near.length) return null
  const arrived = near.filter(r => r.gap! <= 0)
  const dates = near.map(r => r.priceDate).filter((d): d is string => !!d).sort()
  return (
    <PlainCard testId="near-cheap" tone={arrived.length ? 'good' : 'mid'}
      title={arrived.length ? `${arrived.map(r => r.name).join('、')}跌到便宜价了` : `还没有好公司跌到便宜价，最近的是${near[0].name}`}
      action={arrived.length ? '先点进去看最新消息和财报，没有变坏再考虑。' : <>等的只是个股。方案里的钱按各自的条件走，不用一起等。<Link to={DOMESTIC_TABLE}>看逐笔金额表</Link></>}
      rows={near.map(r => ({
        id: r.key,
        label: <Link className="rn-link" to={reviewPath(r)}>{r.name}</Link>,
        word: r.gap! <= 0 ? `到价了：现在不到 ${gateText(r)}` : `${gateText(r)}，再跌 ${percent(r.gap!)}`,
        tone: r.gap! <= 0 ? 'good' : 'mid',
      }))}
      note={<>{`便宜价的意思：到了这个价，往上涨的空间是往下跌的两倍。股价截至 ${dates.length ? monthDay(dates[0]) : '最近一天'}，每天更新。`}{!arrived.length && <ReachOddsNote market={near[0].market} />}</>} />
  )
}

/** 还没细看过的公司里，电脑粗算离便宜价最近的几家：下一批先看谁 */
export function RoughNearCard({ market = 'all' }: { market?: 'all' | 'cn' | 'hk' | 'us' }): JSX.Element | null {
  const list = useRoughGates()
  const near = list ? nearRough(list, { market }) : []
  if (!near.length) return null
  return (
    <PlainCard testId="rough-near" title="还没仔细看过的公司里，看着离便宜最近的"
      action="先别买。这是电脑拿每家公司和它自己过去四年比，粗算出来的，误差常有两成。"
      rows={near.map(r => ({
        id: r.key,
        label: <Link className="rn-link" to={reviewPath(r)}>{r.name}</Link>,
        word: r.gap! <= 0 ? `看着已经到了（约 ${gateText({ ...r, gate: Number(r.gate.toPrecision(3)) })}）` : `再跌约 ${percent(r.gap!)}（约 ${gateText({ ...r, gate: Number(r.gate.toPrecision(3)) })}）`,
        tone: 'mid' as const,
      }))}
      note={ROUGH_TRACK} />
  )
}

/** 旧名单里的提醒：这家公司后来按最新财报重看过，以新结论为准 */
export function NewerReview({ review: r, after }: { review: ReviewedGate | undefined; after: string }): JSX.Element | null {
  if (!r || r.date <= after) return null
  const avoid = /^(回避|等待证据)/.test(r.rating)
  const text = avoid ? '先不碰' : r.gap !== undefined && r.gap <= 0 ? `已经到便宜价（${gateText(r)}）` : `先不买，约 ${gateText(r)}才算便宜`
  return <small className="ftx-block"><ReviewLink review={r}>{monthDay(r.date)}新结论</ReviewLink>：{text}</small>
}
