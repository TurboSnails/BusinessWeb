// scripts/lib/security-id.mjs 的类型声明，供 src/ 下 TypeScript 代码复用同一套证券代码规则。
export type SecurityMarket = 'CN' | 'HK' | 'US'
export type CnExchange = 'SH' | 'SZ' | 'BJ'
export type CnIndexExchange = 'SH' | 'SZ' | 'CSI'
export type UsExchange = 'NASDAQ' | 'NYSE' | 'AMEX'
export interface SecurityRef { market: string; code: string; assetType?: 'stock' | 'index' }
export type SecurityInput = string | SecurityRef
export interface ParsedSecurityId {
  id: string
  market: SecurityMarket
  assetType: 'stock' | 'index'
  exchange: CnExchange | CnIndexExchange | 'HKEX' | null
  code: string
}
export interface VendorIds { em: string | null; tencent: string | null; sina: string | null; yahoo: string | null }

export const MARKETS: readonly SecurityMarket[]
export const CURRENCY: Record<SecurityMarket, 'CNY' | 'HKD' | 'USD'>
export const LEGACY_VENUE: Record<string, SecurityMarket>
export const LEGACY_MEMBERSHIP: Record<string, string>
export const EM_US_MARKET: Record<UsExchange, number>

export function toHalfWidth(value: unknown): string
export function normalizeAlias(value: unknown): string
export function issuerKey(name: unknown): string
export function normalizeHkCode(code: unknown): string | null
export function normalizeUsTicker(code: unknown): string | null
export function legacyUsCode(ticker: string): string
export function cnExchangeOf(code: unknown): CnExchange | null
export function cnIndexExchangeOf(code: unknown): CnIndexExchange | null
export function cnAssetTypeOf(code: unknown): 'fund' | 'bond' | 'stock'
export function securityId(ref?: Partial<SecurityRef>): string | null
export function parseSecurityId(id: unknown): ParsedSecurityId | null
export function isSecurityId(id: unknown): boolean
export function fromLegacyKey(key: unknown): { id: string; legacyMarket: string; memberships: string[] } | null
export function toVenueKey(id: string): string | null
export function toEastmoneySecid(ref: SecurityInput, opts?: { usExchange?: UsExchange | string | null }): string | null
export function toTencentSymbol(ref: SecurityInput): string | null
export function toSinaSymbol(ref: SecurityInput): string | null
export function toYahooSymbol(ref: SecurityInput): string | null
export function vendorIds(ref: SecurityInput, opts?: { usExchange?: UsExchange | string | null }): VendorIds
export function fromVendorSymbol(symbol: unknown): string | null
