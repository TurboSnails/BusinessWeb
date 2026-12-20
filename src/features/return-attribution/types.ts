import type { CandidateMarket } from '../candidates/validation'

/** 本机收益账本。所有金额是原币总额（两位小数），汇率为一单位原币兑人民币。 */
export const currencies = ['CNY', 'USD', 'HKD'] as const
export type Currency = typeof currencies[number]
export const kindLabels = {
  deposit: '入金', withdraw: '出金', opening: '期初持仓', buy: '买入', sell: '卖出',
  dividend: '现金分红', exchange: '换汇', fee: '手续费', tax: '税费',
} as const
export type Kind = keyof typeof kindLabels
/** 买入/卖出流水可选关联的候选池判断。market+code 用 candidateIdentity 对证券，at 对上那一条决策。 */
export type DecisionLink = { market: CandidateMarket; code: string; at: string }
export interface Entry {
  id: string
  date: string
  kind: Kind
  currency: Currency
  amount: string
  rate: string
  fee: string
  tax: string
  symbol?: string
  shares?: string
  toCurrency?: Currency
  toAmount?: string
  toRate?: string
  note?: string
  decision?: DecisionLink
}
export interface Mark {
  currency: Currency
  symbol: string
  shares: string
  amount: string
}
export interface Ledger {
  version: 1
  asOf: string
  entries: Entry[]
  /** 每笔外部资金进出前的全账户人民币市值。旧账本不含此字段。 */
  flowValues?: { id: string; amount: string }[]
  marks: Mark[]
  rates: Partial<Record<Currency, string>>
}
/** 以下 bigint 金额为分，费用、税费、出金均为正值，盈亏项带符号。 */
export interface Position {
  currency: Currency
  symbol: string
  shares: string
  cost: bigint
  value: bigint | null
  valueCny: bigint | null
  realized: bigint
  unrealized: bigint | null
  fx: bigint | null
  dividends: bigint
  fees: bigint
  taxes: bigint
  profit: bigint | null
}
export interface Cash {
  currency: Currency
  balance: bigint
  valueCny: bigint | null
  fx: bigint | null
}
export interface Totals {
  deposits: bigint
  withdrawals: bigint
  netCapital: bigint
  realized: bigint
  unrealized: bigint
  dividends: bigint
  fees: bigint
  taxes: bigint
  securityFx: bigint
  cashFx: bigint
  exchangeFx: bigint
  cash: bigint
  securities: bigint
  ending: bigint
  profit: bigint
  residual: bigint
}
export interface ExternalFlow {
  id: string
  date: string
  kind: 'opening' | 'deposit' | 'withdraw'
  /** 人民币分，账户视角，投入为正。 */
  amount: bigint
  before: bigint | null
  source: 'initial' | 'cash' | 'manual' | 'missing'
  minimum: bigint
}
export interface Report {
  flows?: ExternalFlow[]
  errors: { message: string; entryId?: string }[]
  missing: string[]
  positions: Position[]
  cash: Cash[]
  totals: Totals | null
}
export const emptyLedger = (asOf: string): Ledger => ({ version: 1, asOf, entries: [], marks: [], rates: {} })
