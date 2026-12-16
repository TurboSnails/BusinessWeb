import type { Profit } from '../ownerProfit'
import { pct, usd } from './profitFormat'

export function ProfitValue({ profit }: { profit: Profit | null }) {
  if (!profit) return <>—</>
  return <>{profit.amount > 0 ? '+' : ''}{usd(profit.amount, 2)} <em>{pct(profit.rate, 2)}</em></>
}
