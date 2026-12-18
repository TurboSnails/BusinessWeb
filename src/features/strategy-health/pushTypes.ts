// 仅传输已发布账本的公开信息。由构建端生成，服务端验证后按事件去重。
type Identity = { id: string; name: string; asOf: string }
export type StrategyEvent = Identity & (
  | { kind: 'failed'; label: string }
  | { kind: 'behind' | 'drawdown'; triggered: string; ended: string | null;
      triggerValue: number; current: number; benchmark: string; anchor: string }
)
export type StrategyFeed = { version: 1; generatedAt: string; events: StrategyEvent[]; unavailable: number; total: number }
export const RECOVERY_DAYS = 14
