// L-093 / L-139 前推的交易日历：东财 000832（中证转债）日线的日期，各域名都连不上时改用腾讯沪深 300 日线的日期。
// 两家给的是同一份沪深交易日历；备用时只拿日期，不拿收盘（em 为空 Map），中证转债收盘仍只认中证官网与东财。
// 依据：docs/research/cbond-forward-2026-11-30/CLARIFY-2.md（L-139 同，写法与 L-087 CLARIFY-2 一致）。
import { EM_KLINE_HOSTS, calendarUrl, parseKlineCloses, parseKlineDates } from './cbond-forward.mjs'
import { fetchTencentRows, tencentToEmKlines } from './em-kline.mjs'

export const CALENDAR_DAYS = 400

/** req(url, { referer, tag, tries }) → 解析后的 JSON；返回 { cal, em, source: 'eastmoney' | 'tencent' } */
export async function fetchCbondCalendar(req, { log = console.log } = {}) {
  const errors = []
  for (const host of EM_KLINE_HOSTS) {
    try {
      const body = await req(calendarUrl(host), { referer: 'https://quote.eastmoney.com/', tag: 'calendar', tries: 2 })
      return { cal: parseKlineDates(body), em: parseKlineCloses(body), source: 'eastmoney' }
    } catch (error) {
      errors.push(`${new URL(host).host} ${error.message}`)
    }
  }
  try {
    const rows = await fetchTencentRows({ secid: '1.000300', lmt: CALENDAR_DAYS }, { get: (url) => req(url, { referer: 'https://gu.qq.com/', tag: 'calendar', tries: 2 }) })
    const cal = parseKlineDates({ rc: 0, data: { klines: tencentToEmKlines(rows, 'f51') } })
    log(`交易日历：东财 000832 日线各域名都连不上，改用腾讯沪深 300 日线日期（CLARIFY-2；${errors.join(' | ')}）`)
    return { cal, em: new Map(), source: 'tencent' }
  } catch (error) {
    errors.push(`腾讯备用 ${error.message}`)
  }
  throw new Error(`交易日历（东财 000832 日线、腾讯备用）都失败：${errors.join(' | ')}`)
}
