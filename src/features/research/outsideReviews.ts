// 不在公司库里、但旧页面上还挂着旧结论的公司，最近单独重算过的。和公司库的 w 字段一起由 useReviewedGates 给出，
// 便宜价与 src/data/coverage202612/priorityEvent.ts 的 outsideRows、priorityPool.ts 的 poolOutsideRows 一致（测试对齐）。没有公司页，链接指到研究报告。
import type { ReviewedGate } from './reviewedGates'

export const OUTSIDE_REVIEWS: ReviewedGate[] = [
  { key: 'adr:LEGN', market: 'adr', code: 'LEGN', name: '传奇生物', rating: '观察', date: '2026-12-25', gate: 13.48, currency: 'USD', report: 'research/event-refresh-2026-12-25/index.html#adr-LEGN' },
  { key: 'cn:688378', market: 'cn', code: '688378', name: '奥来德', rating: '观察', date: '2026-12-25', gate: 17.97, currency: 'CNY', report: 'research/pool-refresh-2026-12-25/index.html#cn-688378' },
]
