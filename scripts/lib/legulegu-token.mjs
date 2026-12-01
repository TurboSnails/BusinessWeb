// 乐咕乐股 API 当日 token：与 akshare stock_index_pe_lg 相同——北京日期的 MD5 小写 hex。
import { createHash } from 'node:crypto'

/** 北京时间当天的 YYYY-MM-DD */
export function beijingDate(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}

/** 乐咕接口 token = md5(当天北京日期).toLowerCase() */
export function leguleguToken(now = new Date()) {
  return createHash('md5').update(beijingDate(now)).digest('hex')
}
