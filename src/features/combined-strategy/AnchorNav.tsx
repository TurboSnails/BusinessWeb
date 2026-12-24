import React from 'react'
import InvestmentOutline from '../../components/InvestmentOutline'

/** 决定页只导航五块 + 细节；细节里各节的旧锚点（#cs-rules 等）仍可直达，进页时自动展开 */
export const STRATEGY_NAV = [
  { id: 'cs-now', label: '现在怎么做', group: '现在怎么做' },
  { id: 'cs-objective', label: '怎么算好规则', group: '什么时候改' },
  { id: 'cs-change', label: '什么时候会变', group: '什么时候改' },
  { id: 'cs-evidence', label: '靠不靠得住', group: '靠不靠得住' },
  { id: 'cs-view', label: '我的看法', group: '靠不靠得住' },
  { id: 'cs-details', label: '规则与依据', group: '靠不靠得住' },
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
] as const

export default function AnchorNav(): JSX.Element {
  return <InvestmentOutline label="综合策略目录" items={STRATEGY_NAV} />
}
