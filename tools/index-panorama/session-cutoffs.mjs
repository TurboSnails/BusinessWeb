// Python 刷新器一次取三个市场的截止日，复用全站休市表；香港收市竞价最长到 16:10（半日 12:10）。
import { latestReadySession, localParts, MARKETS } from '../../scripts/lib/trading-calendar.mjs'
import { NYSE_SHORT_SESSIONS } from '../../scripts/lib/us-market-calendar.mjs'

const now = new Date(process.argv[2])
const localDate = market => localParts(now, MARKETS[market].tz).date
const hkDate = localDate('hk')
const hkHalf = /-12-(24|31)$/.test(hkDate) || ['2025-01-28', '2026-02-16', '2027-02-05'].includes(hkDate)
const usHalf = NYSE_SHORT_SESSIONS.includes(localDate('us'))
// 给延时报价留半小时；休市日与非交易日始终回到上一场。
console.log(JSON.stringify({
  A: latestReadySession('cn', now, '15:30'),
  HK: latestReadySession('hk', now, hkHalf ? '12:40' : '16:40'),
  US: latestReadySession('us', now, usHalf ? '13:30' : '16:30'),
}))
