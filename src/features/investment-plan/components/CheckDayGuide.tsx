import React from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ListChecks } from 'lucide-react'
import type { PlanStatus } from '../selectors'

/** 检查日窗口：已到期，或离下次检查日不超过这么多天 */
export const GUIDE_WINDOW_DAYS = 1

export function inCheckWindow(review: PlanStatus['review']): boolean {
  if (review.due) return true
  return review.daysToNext !== null && review.daysToNext <= GUIDE_WINDOW_DAYS
}

/**
 * 检查日动线：把散在几页里的核对按顺序串起来，只给链接与顺序，不读不显示金额。
 * 每一步都在原页面完成和留痕，这里不另存状态。
 */
export function CheckDayGuide({ review, openReview }: { review: PlanStatus['review']; openReview: () => void }): JSX.Element | null {
  if (!inCheckWindow(review)) return null
  const date = review.due ?? review.next
  return (
    <section className="lp-guide" aria-labelledby="lp-guide-title">
      <h2 className="ip-h2" id="lp-guide-title"><ListChecks size={18} aria-hidden="true" />检查日按这个顺序走</h2>
      <p className="ip-muted">{review.due ? `检查日 ${review.due} 已到。` : `检查日 ${date} 快到了。`}每一步在原页面完成，各自留痕。</p>
      <ol className="lp-guide__steps">
        <li><Link to="/invest/returns">更新收益账本估值<small>先让持仓价格和汇率是最新的</small></Link></li>
        <li><Link to="/invest/my-rules">核对本月规则读数<small>四条月度规则现在怎么说</small></Link></li>
        <li><Link to="/invest/decision-quality?filter=due">复查到期判断与财报<small>评估或延期，到期的不再提醒</small></Link></li>
        <li><button type="button" onClick={openReview}>按计划检查并留痕<small>对照上限与目标，记下结论</small><ChevronRight size={16} aria-hidden="true" /></button></li>
        <li><Link to="/life#weekly-review-title">写本周复盘<small>记下这次做了什么、下次唯一动作</small></Link></li>
      </ol>
    </section>
  )
}
