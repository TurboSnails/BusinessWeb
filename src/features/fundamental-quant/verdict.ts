import type { Verdict } from './types'

/** 判定徽标文字（三页签统一） */
export const VERDICT_LABEL: Record<Verdict, string> = {
  gate1_failed: '第 1 关未过',
  gate2_failed: '第 2 关未过',
  not_incremental: '无增量',
  lockbox_pending: '锁箱待确认',
  lockbox_weak: '方向对，证据不够',
  lockbox_passed: '锁箱已通过',
  lockbox_failed: '锁箱未通过',
  reference: '对照',
}

/** 判定徽标图例（读者可见，不含内部 key） */
export const VERDICT_LEGEND: { label: string; meaning: string }[] = [
  { label: '第 1 关', meaning: '用 70% 股票、2005–2023.9 历史检验' },
  { label: '第 2 关', meaning: '换另外 30% 股票再检验一次' },
  { label: '无增量', meaning: '能被已有因子解释' },
  { label: '方向对，证据不够', meaning: '拿 2023.11–2026.11 这段从没看过的数据确认过：赚钱方向一样，但不能排除是运气' },
  { label: '对照', meaning: '只作比较' },
]
