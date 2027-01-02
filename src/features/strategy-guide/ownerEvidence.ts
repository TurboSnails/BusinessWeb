import type { RegistryRow } from '../research-registry/model'
import { decisionSources, reviewedIssue } from './evidence'

// 单项规则可独立复核。整套模拟配置同时引用组成项的评级、重测和 L-158 配置复核。
export const postureSources = [7, 10, 14, 15, 28] as const
export const premiumSources = [112] as const
export const broadSources = [4, 56, 157] as const
export const BROAD_EXECUTION_NOTE = '站点用 510300 与 510880 的比值，按下次开盘模拟买卖。L-056 用 000300 与 000922 的比值，买入按次日收盘，卖出按当日收盘。两种规则的历史成绩不能混用。'
export const objectiveSources = [128, 142, 157] as const
export const ownerRankSources = {
  l093: [...decisionSources.bonds, 108, ...objectiveSources],
  l078: [...decisionSources.bear, 94, ...objectiveSources],
  v22: [...postureSources, 94, 106, 107, ...objectiveSources],
  l004: [3, ...broadSources, 94, 95, 108, 128, 153, 154],
  l152: [...decisionSources.cn, 149, 151, 154, 155, 156],
} as const
export const ownerPlanSources = [...new Set([157, 158, ...premiumSources, ...Object.values(ownerRankSources).flat()])]

export function ownerIssues(rows: readonly RegistryRow[], issue?: string) {
  return {
    plan: issue || reviewedIssue(rows, ownerPlanSources),
    posture: issue || reviewedIssue(rows, postureSources),
    broad: issue || reviewedIssue(rows, broadSources),
  }
}
