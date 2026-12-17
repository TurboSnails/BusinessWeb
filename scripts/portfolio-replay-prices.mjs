// 固定历史区间补充行情。只抓预设清单，绝不从账本取代码。历史窗口冻结，不需日更。
// node scripts/portfolio-replay-prices.mjs [--recent] [本地原件目录]，--recent 仅更新相关性日线
import fs from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
const windows = JSON.parse(fs.readFileSync(new URL('../src/features/portfolio-risk/windows.json', import.meta.url)))
const universe = ('SMH BABA JD BIDU NIO XPEV LI TCOM NTES TME BILI '+
  '2318.HK 9988.HK 0700.HK 3690.HK 1810.HK 9618.HK 9999.HK 1211.HK 0981.HK 0941.HK 0388.HK 0005.HK 1398.HK 0939.HK 1299.HK 3988.HK 0960.HK 2800.HK 2828.HK 3033.HK 3110.HK '+
  '601318.SS 600519.SS 300308.SZ 300750.SZ 600036.SS 300502.SZ 601899.SS 603259.SS 000333.SZ 600900.SS 002594.SZ 688981.SS 000858.SZ 601398.SS 600030.SS 601939.SS 000001.SZ 600000.SS').split(' ')

export function extract(symbol, raw, recent=false) {
  const s = raw?.chart?.result?.[0]
  const [currency,zone] = symbol.endsWith('.HK') ? ['HKD','Asia/Hong_Kong'] :
    /\.(SS|SZ)$/.test(symbol) ? ['CNY','Asia/Shanghai'] : ['USD','America/New_York']
  const a = s?.indicators?.adjclose?.[0]?.adjclose
  if (s?.meta?.symbol!==symbol || s.meta.currency!==currency || s.meta.exchangeTimezoneName!==zone ||
      s.meta.dataGranularity!=='1d' || !a?.length || a.length!==s.timestamp?.length) throw Error('行情身份或字段不匹配')
  const format = new Intl.DateTimeFormat('sv-SE',{timeZone:zone})
  const dates=[], values=[]
  const today=format.format(new Date())
  const lastDay=format.format(s.timestamp.at(-1)*1000)
  const floor=Date.parse(lastDay)-760*86400000
  for (const [i,t] of s.timestamp.entries()) {
    const day = format.format(t*1000)
    if (recent ? (day>=today || Date.parse(day)<floor || !(a[i]>0)) :
        !windows.some(w=>day>=w.start && day<=w.end)) continue
    if (dates.length && day<=dates.at(-1)) throw Error('日期重复或乱序')
    dates.push(day)
    values.push(Number.isFinite(a[i]) && a[i]>0 ? +a[i].toPrecision(10) : null)
  }
  if (!dates.length) throw Error('区间没有数据')
  const code = symbol.split('.')[0]
  return { key:currency+':'+(currency==='HKD'?code.padStart(5,'0'):code),symbol,dates,values }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const recent=process.argv.includes('--recent')
  const dir=process.argv.slice(2).find(arg=>arg!=='--recent')
  const out = new URL('../data-raw/portfolio-risk/'+(recent?'recent':'supplement')+'.json',import.meta.url)
  const domestic=recent ? JSON.parse(fs.readFileSync(new URL('../data-raw/portfolio-risk/domestic.json',import.meta.url))).funds
    .map(f=>f.symbol+(f.symbol.startsWith('1')?'.SZ':'.SS')) : []
  const symbols=[...new Set([...universe,...domestic])]
  const source='https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range='+(recent?'2y':'10y')+'&interval=1d&events=div%2Csplits'
  const prior=recent && fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)).items : []
  const next=new Map(prior.map(r=>[r.symbol,r]))
  let updated=0
  for (const symbol of symbols) {
    try {
      let raw
      if (dir) raw=JSON.parse(fs.readFileSync(join(dir,symbol+'.json')))
      else {
        await wait(1350)
        const res=await fetch(source.replace('{symbol}',symbol),{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0'}})
        if (res.status===429) throw Error('限流，停止采集')
        if (!res.ok) throw Error('HTTP '+res.status)
        raw=await res.json()
      }
      const row=extract(symbol,raw,recent)
      if (recent && row.dates.length<90) throw Error('近期有效日线不足')
      const prev=next.get(symbol)
      if (prev && (row.dates.at(-1)<prev.dates.at(-1) || row.dates.length<prev.dates.length*0.85))
        throw Error('日线覆盖倒退，沿用原行情')
      next.set(symbol,row)
      updated++
    } catch (error) {
      console.warn(symbol,error.message)
      if (error.message.includes('限流')) break
    }
  }
  if (updated<symbols.length*(recent?0.8:1)) throw Error('采集成功率不足，保留原存档')
  const items=Array.from(next.values())
  fs.mkdirSync(new URL('./',out),{recursive:true})
  fs.writeFileSync(out,JSON.stringify({source,field:'adjclose',items})+'\n')
  console.log('行情',items.length,'本次刷新',updated)
}
