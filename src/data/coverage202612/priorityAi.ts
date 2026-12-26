// 2026-12-26 第二十八批：AI 产业链里还没按最新财报看过的十三家（芯片设计和设备四家、网络和算力四家、安全和数据软件四家，加上刚上市的 Anthropic）。
// 套用方式同 priority.ts；报告：public/research/ai-chain-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const AI_REVIEW_DATE = '2026-12-26'
export const AI_REPORT = 'research/ai-chain-refresh-2026-12-26/index.html'

export type AiRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { sec } from './priorityBlue.ts'
