// 每个事件只生成一个固定数据包。浏览器不发送用户的证券代码、持仓或权重。
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { proportionalAdjust } from '../scripts/lib/proportional-adjust.mjs'

const file = path => readFileSync(new URL('../' + path, import.meta.url))
const json = path => JSON.parse(file(path))
const windows = json('src/features/portfolio-risk/windows.json')
const pathOf = id => 'data/portfolio-replay-' + id + '.json'
const positive = v => Number.isFinite(v) && v>0

const holdingsPath='data/portfolio-full.json'
const correlationPath='data/portfolio-correlation.json'
// 按相同的两次收盘核对收益率，可发现除权日前后的拆分错位。
// 差异超过 0.8 个百分点时，整段使用站内比例复权存档，不拼接两条价格。
export function conflictsWithArchive(row, archive) {
  const prices=new Map(archive.map(b=>[b.date,b.close]))
  for (let i=1;i<row.dates.length;i++) {
    const a=prices.get(row.dates[i-1]), b=prices.get(row.dates[i])
    if (a && b && Math.abs(b/a-row.values[i]/row.values[i-1])>0.008) return true
  }
  return false
}
export function makeBundles(recent=false) {
  const fx=json('data-raw/portfolio-risk/fx.json').windows
  const prices={}
  const fallback=[]
  const bundles = windows.map(({id,start,end}) => ({id,start,end,prices:{},fx:fx[id]}))
  function add(key, dates, values, weekly = false, purpose='both') {
    if (dates.length !== values.length || dates.some((d,i)=>i && d<=dates[i-1])) return
    if (recent && purpose!=='event' && !weekly && !prices[key]) {
      // 按日期保留约两年日线。缺失日不补价，由前端按共同观测日匹配。
      const from=Date.parse(dates.at(-1))-760*86400000
      const row={dates:[],values:[]}
      dates.forEach((d,i)=>{
        if (Date.parse(d)>=from && positive(values[i])) {
          row.dates.push(d)
          row.values.push(+values[i].toPrecision(10))
        }
      })
      if (row.dates.length>=31) prices[key]=row
    }
    if (purpose==='recent') return
    for (const b of bundles) {
      if (b.prices[key]) continue
      const i = dates.indexOf(b.start), j = dates.indexOf(b.end)
      if (i<0 || j<=i) continue
      const v = values.slice(i,j+1)
      const days = dates.slice(i,j+1)
      if (!v.every(positive) || days.some((d,k)=>k && Date.parse(d)-Date.parse(days[k-1])>15*86400000)) continue
      b.prices[key] = {dates:days,values:v.map(n=>+n.toPrecision(10)),weekly}
    }
  }
  for (const {symbol} of json('public/data/portfolio-prices/index.json').items) {
    // 名单里的 stale 只表示最近一次更新没通过核对，文件里仍是上次核对过的日线；历史区间照用，不整只丢掉。
    if (!/^[A-Z0-9.-]+$/.test(symbol)) continue
    const p = json('public/data/portfolio-prices/'+symbol+'.json')
    if (p.symbol===symbol && p.seriesStatus==='ok' && p.currency==='USD') add('USD:'+symbol,p.dates,p.adjClose)
  }
  if (recent) for (const item of json('data-raw/portfolio-risk/recent.json').items) {
    add(item.key,item.dates,item.values,false,'recent')
  }
  for (const item of json('data-raw/portfolio-risk/supplement.json').items) {
    // 历史事件的冻结行情不用于近期相关性。
    add(item.key,item.dates,item.values,false,'event')
  }
  // 同一标的已有日线时优先日线。其余美股 ETF 保留站内周线实际观察日。
  const {dates,funds} = json('public/data/tech-etf-compare.json').weekly
  for (const [symbol,{start,v}] of Object.entries(funds)) {
    if (Number.isInteger(start) && start>=0) add('USD:'+symbol,dates.slice(start,start+v.length),v,true)
  }
  const {kline} = JSON.parse(gunzipSync(file('docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz')))
  const bars = rows => rows.map(([date,open,close,high,low])=>({date,open,close,high,low}))
  for (const key of Object.keys(kline)) {
    if (!/^\d{6}_fqt0$/.test(key)) continue
    const symbol = key.slice(0,6)
    const qfq = kline[symbol+'_fqt1']
    if (!qfq?.length) continue
    const result = proportionalAdjust(bars(kline[key]),bars(qfq)).bars
    const id='CNY:'+symbol
    if (prices[id] && conflictsWithArchive(prices[id],result)) {
      delete prices[id]
      fallback.push(id)
    }
    add(id,result.map(b=>b.date),result.map(b=>b.close))
  }
  const result=new Map(bundles.map(b=>[pathOf(b.id),JSON.stringify(b)]))
  if (recent) {
    result.set(correlationPath,JSON.stringify({prices,fallback,fx:json('data-raw/portfolio-risk/recent-fx.json').windows.recent}))
    result.set(holdingsPath,JSON.stringify({
      domestic:json('data-raw/portfolio-risk/full.json'),
      usd:json('data-raw/tech-etf-compare/holdings.json').funds,
    }))
  }
  return result
}

export function portfolioReplayPlugin() {
  return {
    name:'portfolio-replay',
    configureServer(server) {
      let bundles
      server.middlewares.use((req,res,next)=>{
        const path = (req.url || '').split('?')[0].replace(/^\/(?:BusinessWeb\/)?/,'')
        if (path!==holdingsPath && path!==correlationPath && !windows.some(w=>pathOf(w.id)===path)) return next()
        bundles ??= makeBundles(true)
        res.setHeader('Content-Type','application/json; charset=utf-8')
        res.end(bundles.get(path))
      })
    },
    generateBundle() {
      for (const [fileName,source] of makeBundles(true)) this.emitFile({type:'asset',fileName,source})
    },
  }
}
