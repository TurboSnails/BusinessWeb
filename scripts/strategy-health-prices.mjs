// L-107 补充行情。每对相邻日的比值取自同一份复权序列。旧比值冻结，不用新的拆分或分红回改。
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isTradingDay, tradingDaysBetween, latestReadySession } from './lib/trading-calendar.mjs'
import { parseCloses } from './lib/gsr-silver-forward.mjs'

const symbols = ['SPY', 'BIL', 'DBMF', 'KMLM']
const base = '2026-11-30'
const output = new URL('../data-raw/strategy-health/us.json', import.meta.url)
export function extend(previous, quotes, now) {
  const end = latestReadySession('us', now, '17:00')
  const maps = symbols.map(symbol => {
    const r = quotes[symbol]?.chart?.result?.[0]
    const prices = r?.indicators?.adjclose?.[0]?.adjclose
    if (r?.meta?.currency !== 'USD' || r.meta.dataGranularity !== '1d' || !prices?.length ||
      prices.length !== r.timestamp?.length || r.timestamp.some((v,i)=> !Number.isFinite(v) || (i && v<=r.timestamp[i-1]))) {
      throw Error(symbol+' 缺少美元复权日线')
    }
    return new Map(parseCloses(quotes[symbol], symbol, now))
  })
  if (previous && (previous.base !== base || previous.symbols?.join()!==symbols.join() || !Array.isArray(previous.rows))) throw Error('原档结构错误')
  const rows = previous ? previous.rows.slice() : []
  let from = base
  for (const row of rows) {
    if (row.length!==5 || !isTradingDay('us',row[0]) || row[0]<=from || row[0]>end ||
        tradingDaysBetween('us',from,row[0])!==1 || row.slice(1).some(v=>!Number.isFinite(v)||v<=-1)) throw Error('原档错期或有缺口')
    from=row[0]
  }
  // 雅虎会事后把某天收盘改成空值（2026-12-22）。那天的涨跌幅若已冻结，用同一份序列里前一天的价乘回去就是它的价。
  // corrections 记冻结行里后来查实的错（冻结行本身不改）：同一天按改正后的涨跌幅算。
  const corrections=previous?.corrections??[]
  if (rows.length) {
    const before=rows.at(-2)?.[0]??base
    maps.forEach((m,i)=>{
      if (!m.has(from) && m.has(before)) m.set(from,m.get(before)*(1+(corrections.find(c=>c.date===from&&c.symbol===symbols[i])?.value??rows.at(-1)[i+1])))
    })
  }
  for (const day of maps[0].keys()) {
    if (day<=from || day>end) continue
    if (!isTradingDay('us',day) || tradingDaysBetween('us',from,day)!==1) throw Error('交易日缺口 '+day)
    const returns=maps.map((m,i)=>{
      if (!m.has(day) || !m.has(from)) throw Error(symbols[i]+' 缺失 '+from+' 或 '+day)
      return +(m.get(day)/m.get(from)-1).toFixed(12)
    })
    rows.push([day,...returns])
    from=day
  }
  if (from!==end) throw Error('行情未到应有收盘 '+end)
  return {base,symbols,source:'Yahoo Finance adjclose · USD',rows,...(corrections.length?{corrections}:{})}
}

async function quote(symbol,start,now) {
  const p1=Date.parse(start)/1000, p2=Math.floor(+now/1000)
  let error
  for (const host of ['query1','query2']) {
    try {
      const res=await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${symbol}?period1=${p1}&period2=${p2}&interval=1d&events=div`,
        {headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(10000)})
      if (!res.ok) throw Error(symbol+' HTTP '+res.status)
      return await res.json()
    } catch (e) {error=e}
  }
  throw error
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const now=new Date()
  const prev=existsSync(output)?JSON.parse(readFileSync(output,'utf8')):null
  const quotes={}
  for (const symbol of symbols) quotes[symbol]=await quote(symbol,prev?.rows.at(-2)?.[0]??base,now)
  const next=extend(prev,quotes,now)
  if (next.rows.length!==(prev?.rows.length??0)) {
    const tmp=new URL('us.tmp',output)
    writeFileSync(tmp,JSON.stringify(next,null,1)+'\n')
    renameSync(tmp,output)
  }
  console.log('冻结收益日',next.rows.length,next.rows.at(-1)?.[0])
}
