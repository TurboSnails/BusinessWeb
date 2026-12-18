// 随财报前瞻在美股盘后运行。只比较模型主上市地的日末报价，不把盘中波动当成跨线。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { loadTsModule } from '../vite-plugins/loadTsModule.mjs'
import { monitor, reportKey } from './lib/theme-monitor.mjs'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const { MID_TERM_THEMES } = await loadTsModule('src/data/midTermThemes.ts')
const { eventDay } = await loadTsModule('src/features/mid-term/briefs.ts')
const { REVIEW_DAY: baseline, review } = await loadTsModule('src/features/mid-term/review.ts')
const registry = read('src/features/mid-term/quotes-' + baseline + '.json')
const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
const file = 'public/data/theme-monitor/latest.json'
const previous = existsSync(file) ? read(file) : undefined
if (day < baseline || previous?.day > day) throw Error('检查日期早于评级或上次快照')
const records = MID_TERM_THEMES.flatMap(t => t.companies.map(c => ({ topic: t.id, code: c.code, item: review(t.id, c) })))
const deadlines = MID_TERM_THEMES.flatMap(t => t.catalysts.map((event, index) =>
  ({ topic: t.id, index, date: eventDay(event.when, t.asOf), event })))
const prices = {}
const symbols = new Map(records.filter(r => r.item.model).map(({ item: { primary: q } }) => [registry[q.code][3], q]))
const market = new Map(Object.entries(read('src/data/companyMarketSnapshot.json')).map(([key,x]) => [
  reportKey(...key.split(':')), { day: x.date, value: x.price, currency: x.currency, source: x.provider },
]))
for (const [symbol, q] of symbols) {
  const key = symbol.startsWith('us') ? 'US.' + q.code : symbol.startsWith('hk') ? 'HK.' + symbol.slice(2) :
    'CN.' + symbol.slice(0,2).toUpperCase() + '.' + q.code
  const saved = market.get(key)
  if (saved?.currency === q.currency && saved.day <= day && saved.value > 0) prices[q.code] = saved
}

async function request(url, parse) {
  try {
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw Error('HTTP ' + response.status)
    await parse(response)
  } catch (error) {
    console.warn('::warning::题材报价抓取失败，沿用可用数据 ' + error.message)
  }
}

const batch = [...symbols.keys()].filter(s => !s.endsWith('.T'))
for (let i=0; i<batch.length; i+=22) {
  await request('https://qt.gtimg.cn/q=' + batch.slice(i,i+22).join(','), async response => {
    const text = new TextDecoder('gb18030').decode(await response.arrayBuffer())
    for (const [, symbol, data] of text.matchAll(/v_(\w+)="([^"]+)"/g)) {
      const q = symbols.get(symbol)
      const a = data.split('~')
      if (!q || a[2]?.split('.')[0] !== symbol.slice(2) || !(+a[3] > 0)) continue
      const time = a[30]?.replace(/\D/g,'')
      if (time?.length !== 14 || +time.slice(8,12) < (q.currency === 'CNY' ? 1500 : 1600)) continue
      const date = time.slice(0,4) + '-' + time.slice(4,6) + '-' + time.slice(6,8)
      if (date <= day && date >= (prices[q.code]?.day ?? '')) prices[q.code] = { day: date, value: +a[3], currency: q.currency, source: q.source }
    }
  })
}
for (const [symbol,q] of symbols) if (symbol.endsWith('.T')) {
  await request('https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?interval=1d&range=5d', async response => {
    const { meta } = (await response.json()).chart.result[0]
    if (meta.symbol !== symbol || meta.currency !== q.currency || !(meta.regularMarketPrice > 0)) return
    const local = new Date((meta.regularMarketTime + 9*3600)*1000).toISOString()
    if (local.slice(11,16) >= '15:30') prices[q.code] = { day: local.slice(0,10), value: meta.regularMarketPrice, currency: q.currency, source: q.source }
  })
}
const result = monitor({ day, baseline, records, deadlines, previous, prices,
  earnings: read('public/data/earnings-track.json'), disclosures: read('public/data/kpl-disclosure.json'),
  actions: read('public/data/corporate-actions.json'), news: read('public/data/us-market-news.json') })
if (result.missing.length) console.warn('::warning::题材行情沿用或滞后 ' + result.missing.join(', '))
console.log(day, result.models, 'models,', result.alerts.length, 'alerts')
mkdirSync('public/data/theme-monitor', { recursive: true })
writeFileSync(file + '.tmp', JSON.stringify(result, null, 2) + '\n')
renameSync(file + '.tmp', file)
