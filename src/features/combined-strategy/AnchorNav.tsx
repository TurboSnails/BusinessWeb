import React from 'react'
import SharedAnchorNav from '../../components/ui/AnchorNav'

/** 决定页只导航五块 + 细节；细节里各节的旧锚点（#cs-rules 等）仍可直达，进页时自动展开 */
export const STRATEGY_NAV = [
  { id: 'cs-now', label: '现在怎么做' },
  { id: 'cs-objective', label: '标准' },
  { id: 'cs-evidence', label: '证据有多硬' },
  { id: 'cs-change', label: '什么时候会变' },
  { id: 'cs-view', label: '我的看法' },
  { id: 'cs-details', label: '细节' },
] as const

/** 收在「细节」里的旧分区（顺序即页面顺序） */
export const DETAIL_SECTIONS = [
  { id: 'cs-diagnostics', label: '主结论与诊断' },
  { id: 'cs-position', label: '现在的位置' },
  { id: 'cs-why', label: '为什么' },
  { id: 'cs-rules', label: '仓位规则' },
  { id: 'cs-matrix', label: '九种状态' },
  { id: 'cs-return', label: '× 1.3 对照' },
  { id: 'cs-research', label: '研究记录' },
  { id: 'cs-input-dates', label: '数据日期' },
] as const

export default function AnchorNav(): JSX.Element {
  return <SharedAnchorNav items={STRATEGY_NAV} classPrefix="cs-toc" />
}
