import { DOMESTIC_TABLE } from '../investment-plan/domesticProgress'
import { monthDay } from '../../utils/monthDay'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import PlainCard from '../../components/PlainCard'
import { hold } from '../../utils/hold'
import { ReachOddsNote } from './ReachOddsNote'
import { issuerGroups } from '../portfolio-risk/issuers'
import { issuerKey } from '../investment-plan/diversification'
import { researchHref } from './archive'
import { distanceToGate, gateText, nearCheap, nearRough, type ReviewedGate, useRoughGates } from './reviewedGates'

const crossListed = new Set(issuerGroups.flatMap(group => group.keys))

export function listedName(r: ReviewedGate): string {
  const venue = r.market === 'hk' || r.market === 'cn' ? r.market : 'us'
  const key = `${venue}:${venue === 'us' ? issuerKey(r.code) : r.code}`
  if (!crossListed.has(key)) return r.name
  const market = { cn: 'A 股', hk: '港股', us: '美股' }[venue]
  return `${r.name}（${market}）`
}

export const reviewPath = (r: ReviewedGate): string => `/research-notes/${r.market}/${encodeURIComponent(r.code)}`
/** 进公司页时记下从哪来，「返回公司研究」才能回到原列表 */
function useFrom(): { from: string } {
  const { pathname, search } = useLocation()
  return { from: pathname + search }
}
/** 去看新结论：有公司页的进公司页，没有的打开研究报告 */
export function ReviewLink({ review: r, children }: { review: ReviewedGate; children: ReactNode }): JSX.Element {
  const state = useFrom()
  return r.report ? <a href={researchHref(r.report, import.meta.env.BASE_URL)} target="_blank" rel="noreferrer">{children}</a> : <Link to={reviewPath(r)} state={state}>{children}</Link>
}
/** 粗算挑出来的公司，逐家细看后的结果（2026-12-25 第二十一、二十二批） */
const ROUGH_TRACK = '前六批排在最前面的一百五十六家（美国上市 70 家、A 股 76 家、港股 10 家），逐家细看以后没有一家够便宜。所以这里只说明下一批先看谁。'
const percent = (gap: number): string => `${Math.max(1, Math.round(gap * 100))}%`

/** 股价是哪天的：A 股和美股、港股收盘日常差一天，不同就分开写 */
export function pricedOn(list: readonly Pick<ReviewedGate, 'market' | 'priceDate'>[]): string {
  const oldest = (cn: boolean): string | undefined => list.filter(r => (r.market === 'cn') === cn && r.priceDate).map(r => r.priceDate!).sort()[0]
  const [cn, rest] = [oldest(true), oldest(false)]
  if (cn && rest && cn !== rest) return `股价：A 股截至 ${monthDay(cn)}，其他截至 ${monthDay(rest)}`
  return `股价截至 ${cn ?? rest ? monthDay((cn ?? rest)!) : '最近一天'}`
}

/** 离便宜价最近的几家好公司；每天跟着报价自动变。只用已有的估价，不改评级 */
export function NearCheapCard({ list, onOpen }: {
  list: ReviewedGate[] | null | undefined
  /** 点公司名时记下列表滚到哪了 */
  onOpen?: () => void
}): JSX.Element | null {
  const state = useFrom()
  if (list === undefined) return <div className="plain-card hold-height" style={hold(608, 350)} role="status">正在找最接近便宜价的公司…</div>
  if (!list) return null
  const near = nearCheap(list)
  if (!near.length) return null
  const arrived = near.filter(r => r.gap! <= 0)
  return (
    <PlainCard testId="near-cheap" className={arrived.length ? undefined : 'rn-near-odds'} tone={arrived.length ? 'good' : 'mid'}
      title={arrived.length ? `${arrived.map(listedName).join('、')}跌到便宜价了` : `各市场已复核的公司中，${listedName(near[0])}最接近便宜价`}
      action={arrived.length ? '先点进去看最新消息和财报，没有变坏再考虑。' : <>等的只是个股。方案里的钱按各自的条件走，不用一起等。<Link to={DOMESTIC_TABLE}>看逐笔金额表</Link></>}
      rows={near.map(r => ({
        id: r.key,
        label: <Link className="rn-link" to={reviewPath(r)} state={state} onClick={onOpen}>{listedName(r)}</Link>,
        word: distanceToGate(r),
        tone: r.gap! <= 0 ? 'good' : 'mid',
      }))}
      note={<>{`便宜价的意思：到了这个价，往上涨的空间是往下跌的两倍。${pricedOn(near)}，每天更新。`}{!arrived.length && <ReachOddsNote market={near[0].market} />}</>} />
  )
}

/** 还没细看过的公司里，电脑粗算离便宜价最近的几家：下一批先看谁 */
export function RoughNearCard({ market = 'all' }: { market?: 'all' | 'cn' | 'hk' | 'us' }): JSX.Element | null {
  const list = useRoughGates()
  const state = useFrom()
  const near = list ? nearRough(list, { market }) : []
  if (!near.length) return null
  return (
    <PlainCard testId="rough-near" title="还没仔细看过的公司里，看着离便宜最近的"
      action="先别买。这是电脑拿每家公司和它自己过去四年比，粗算出来的，误差常有两成。"
      rows={near.map(r => ({
        id: r.key,
        label: <Link className="rn-link" to={reviewPath(r)} state={state}>{listedName(r)}</Link>,
        word: r.gap! <= 0 ? `看着已经到了（约 ${gateText({ ...r, gate: Number(r.gate.toPrecision(3)) })}）` : `再跌约 ${percent(r.gap!)}（约 ${gateText({ ...r, gate: Number(r.gate.toPrecision(3)) })}）`,
        tone: 'mid' as const,
      }))}
      note={ROUGH_TRACK} />
  )
}

export function reviewVerdict(r: ReviewedGate, digits?: number): string {
  if (/^(回避|等待证据)/.test(r.rating)) return '先不碰'
  const price = gateText(r, digits)
  return r.gap !== undefined && r.gap <= 0 ? `已经到便宜价（${price}）` : `先不买，约 ${price}才算便宜`
}

/** 旧名单里的提醒：这家公司后来按最新财报重看过，以新结论为准 */
export function NewerReview({ review: r, after }: { review: ReviewedGate | undefined; after: string }): JSX.Element | null {
  if (!r || r.date <= after) return null
  return <small className="ftx-block"><ReviewLink review={r}>{monthDay(r.date)}新结论</ReviewLink>：{reviewVerdict(r)}</small>
}
