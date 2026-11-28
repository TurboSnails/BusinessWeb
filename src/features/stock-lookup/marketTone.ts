// 个股查询的涨跌配色按市场区分（站内约定见 src/styles/colorSemantics.test.ts）：
// 沪深港 → A 股令牌 --up / --down（红涨绿跌）；美股 → 中性 --system-green / --system-red（绿涨红跌）。
// CSS 侧由 .sl-page[data-market] 设 --sl-rise / --sl-fall；canvas（K 线、成交量）读不到作用域变量，用下面的令牌名直接取值。
import { parseLookupSymbol } from './panels/symbolParse'
import type { LookupMarket } from './types'

export interface RiseFallTokens {
  rise: string
  fall: string
}

const RED_UP: RiseFallTokens = { rise: '--up', fall: '--down' }
const GREEN_UP: RiseFallTokens = { rise: '--system-green', fall: '--system-red' }

/** 代码所属市场；解析不了时按前缀推断（hk/sh/sz 开头算中国市场，其余当美股） */
export function lookupMarketOf(symbol: string): LookupMarket {
  const parsed = parseLookupSymbol(symbol)
  if (parsed) return parsed.market
  if (/^hk/i.test(symbol)) return 'hk'
  if (/^(sh|sz)/i.test(symbol)) return 'cn'
  return 'us'
}

/** 沪深港红涨绿跌；美股绿涨红跌 */
export function isRedUpMarket(market: LookupMarket): boolean {
  return market !== 'us'
}

export function riseFallTokens(symbol: string): RiseFallTokens {
  return isRedUpMarket(lookupMarketOf(symbol)) ? RED_UP : GREEN_UP
}
