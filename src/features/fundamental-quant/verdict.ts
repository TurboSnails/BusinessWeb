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
  { label: '锁箱待确认', meaning: '已预先登记，尚未取得确认结论' },
  { label: '锁箱已通过', meaning: '达到预先写定的确认标准，未来表现仍有不确定性' },
  { label: '锁箱未通过', meaning: '独立确认未达到预先写定的标准' },
  { label: '方向对，证据不够', meaning: '2023.11–2026.11 的独立样本方向一致，但证据不足以排除偶然性' },
  { label: '对照', meaning: '只作比较' },
]

/** 只汇总调用方指定的一类规则。未确认与确认后证据不足必须分开。 */
export function confirmationSummary(items: { label: string; verdict: Verdict }[]) {
  const select = (verdict: Verdict) => items.filter(item => item.verdict === verdict).map(item => item.label)
  const passed = select('lockbox_passed')
  const pending = select('lockbox_pending')
  const weak = select('lockbox_weak')
  const rest = items.length - passed.length - pending.length - weak.length
  const rows = [
    ...(passed.length ? [{ id: 'passed', label: VERDICT_LABEL.lockbox_passed, word: passed.join('、'), tone: 'good' as const }] : []),
    ...(weak.length ? [{ id: 'weak', label: VERDICT_LABEL.lockbox_weak, word: weak.join('、'), tone: 'mid' as const }] : []),
    ...(pending.length ? [{ id: 'pending', label: VERDICT_LABEL.lockbox_pending, word: pending.join('、'), tone: 'mid' as const }] : []),
  ]
  return { passed: passed.length, rest, rows }
}
