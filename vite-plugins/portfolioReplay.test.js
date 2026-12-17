import { expect, it } from 'vitest'
import { makeBundles } from './portfolioReplay.mjs'
import { replay } from '../src/features/portfolio-risk/replay'
import { readPortfolio } from '../src/features/portfolio-risk/sources'
import windows from '../src/features/portfolio-risk/windows.json'

const bundles = makeBundles()
it('窗口从同一清单生成，逐条校验日线、周线和期初期末',()=>{
  expect(bundles.size).toBe(windows.length)
  for (const event of windows) {
    const b=JSON.parse(bundles.get('data/portfolio-replay-'+event.id+'.json'))
    expect(b).toMatchObject({id:event.id,start:event.start,end:event.end})
    for (const [key,s] of Object.entries(b.prices)) {
      const [currency,symbol]=key.split(':')
      const portfolio={cash:0n,total:1n,asOf:event.end,holdings:[{symbol,currency,value:1n}]}
      const result=replay(portfolio,new Map([[key,s]]),event.start,event.end)
      expect(result.covered).toBe(1)
      expect(result.impact).toBeCloseTo(s.values.at(-1)/s.values[0]-1,8)
    }
  }
})
it('2020 冲击与 2022 加息按独立复算校准，境内 510300 按比例复权',()=>{
  for (const [id,ret,dd,cn] of [['covid',-0.259275,-0.259275,-0.1209],['rates',-0.296995,-0.308995,-0.1908]]) {
    const b=JSON.parse(bundles.get('data/portfolio-replay-'+id+'.json'))
    const portfolio=readPortfolio('example',b.end).portfolio
    const result=replay(portfolio,new Map(Object.entries(b.prices)),b.start,b.end)
    expect(result.impact).toBeCloseTo(ret,4)
    expect(result.drawdown).toBeCloseTo(dd,4)
    const v=b.prices['CNY:510300'].values
    expect(v.at(-1)/v[0]-1).toBeCloseTo(cn,3)
  }
})

it('跨市场示例按实际上市证券回放，同一公司多地报价各自独立',()=>{
  const b=JSON.parse(bundles.get('data/portfolio-replay-covid.json'))
  const portfolio=readPortfolio('cross',b.end).portfolio
  const result=replay(portfolio,new Map(Object.entries(b.prices)),b.start,b.end)
  expect(result.covered).toBeCloseTo(0.9)
  expect(result.rows.find(r=>r.symbol==='02318').change).not.toEqual(result.rows.find(r=>r.symbol==='601318').change)
  expect(result.rows.find(r=>r.symbol==='09988').change).not.toEqual(result.rows.find(r=>r.symbol==='BABA').change)
})

it('美港与内地证券的代码、交易所时区和币种不可替换',async()=>{
  const {extract}=await import('../scripts/portfolio-replay-prices.mjs')
  const feed={meta:{symbol:'2318.HK',currency:'HKD',dataGranularity:'1d',exchangeTimezoneName:'Asia/Hong_Kong'},
    timestamp:[Date.parse('2020-02-21T08:00:00Z')/1000],indicators:{adjclose:[{adjclose:[110]}]}}
  const data={chart:{result:[feed]}}
  expect(extract('2318.HK',data).key).toBe('HKD:02318')
  expect(()=>extract('601318.SS',data)).toThrow()
  feed.meta.currency='USD'
  expect(()=>extract('2318.HK',data)).toThrow()
})

it('七个区间的汇率按币种独立折算，美元示例与原始 ECB 汇率复算一致',async()=>{
  const {replayFx}=await import('../src/features/portfolio-risk/replayFx')
  for (const w of windows) {
    const b=JSON.parse(bundles.get('data/portfolio-replay-'+w.id+'.json'))
    for(const currency of ['USD','HKD']) {
      const p={cash:0n,total:1n,asOf:w.end,holdings:[{currency,symbol:'test',value:1n}]}
      const dates=b.fx[currency].dates.filter(d=>d>w.start && d<w.end)
      const prices={dates:[w.start,...dates,w.end],values:new Array(dates.length+2).fill(1)}
      const r=replayFx(p,new Map([[currency+':test',prices]]),w.start,w.end,b.fx)
      const rate=b.fx[currency]
      const start=rate.dates.findLastIndex(d=>d<=w.start)
      expect(r.impact).toBeCloseTo(rate.values.at(-1)/rate.values[start]-1,9)
    }
    if (w.id!=='covid' && w.id!=='rates') continue
    const r=replayFx(readPortfolio('example',w.end).portfolio,new Map(Object.entries(b.prices)),w.start,w.end,b.fx)
    expect(r.impact).toBeCloseTo(w.id==='rates'?-0.219393:-0.253871,5)
    expect(r.drawdown).toBeCloseTo(w.id==='rates'?-0.231378:-0.255714,5)
  }
})

it('ECB 以欧元为共同基准，交叉汇率拒绝空值、重复日期和超期回填',async()=>{
  const {fxArchive}=await import('../scripts/portfolio-replay-fx.mjs')
  const csv='Date,HKD,CNY,USD\n2020-01-03,8,7,1\n2020-01-02,10,6,2'
  const events=[{id:'a',start:'2020-01-02',end:'2020-01-03'}]
  const {USD,HKD}=fxArchive(csv,events).windows.a
  expect(USD.values).toEqual([3,7])
  expect(HKD.values).toEqual([0.6,0.875])
  expect(()=>fxArchive(csv.replace(',7,',',N/A,'),events)).toThrow()
  expect(()=>fxArchive(csv.replace('01-03','01-02'),events)).toThrow()
  expect(()=>fxArchive(csv,[{...events[0],end:'2020-02-01'}])).toThrow()
})

it('生产数据包按固定路径加载，近期相关性不拼接冻结事件，完整表可供两类组合使用',async()=>{
  const all=makeBundles(true)
  const {fullCatalog}=await import('../src/features/portfolio-risk/fullCatalog')
  const {buildCatalog}=await import('../src/features/portfolio-risk/catalog')
  const raw=JSON.parse(all.get('data/portfolio-full.json'))
  const cat=fullCatalog(buildCatalog(null,null),raw,null,'2099-12-31')
  expect(cat.domestic.size).toBe(raw.domestic.funds.length)
  for (const f of raw.domestic.funds) {
    const fund=cat.domestic.get(f.symbol)
    expect(fund.full).toBe(f.unparsedCount===0)
    expect(fund.members.reduce((t,r)=>t+r.weight,0)).toBeCloseTo(f.members.reduce((t,r)=>t+r.weight,0),8)
  }
  expect(cat.funds.get('SMH').members.length).toBeGreaterThan(15)
  expect(cat.funds.has('IXN')).toBe(false)
  const {prices,fx}=JSON.parse(all.get('data/portfolio-correlation.json'))
  for(const {dates,values} of [fx.USD,fx.HKD]){
    expect(dates.length).toBeGreaterThan(450)
    expect(values.length).toBe(dates.length)
    expect(dates.every((day,i)=>!i||day>dates[i-1])).toBe(true)
    expect(values.every(v=>Number.isFinite(v)&&v>0)).toBe(true)
  }
  for (const key of ['USD:QQQ','USD:SPY','USD:SMH','CNY:510300','HKD:02318']) {
    const {dates,values}=prices[key]
    expect(dates.length).toBeGreaterThan(100)
    expect(values.length).toBe(dates.length)
    expect(dates.every((d,i)=>!i||dates[i-1]<d)).toBe(true)
    expect(values.every(v=>Number.isFinite(v)&&v>0)).toBe(true)
  }
})

it('境内基金复权收益与存档冲突时拒用异常跳变，不比较绝对价格',async()=>{
  const {conflictsWithArchive}=await import('./portfolioReplay.mjs')
  const dates=['2026-02-03','2026-02-04','2026-02-05']
  const archive=[1,1.02,1.03].map((close,i)=>({date:dates[i],close}))
  expect(conflictsWithArchive({dates,values:[2,2.04,2.06]},archive)).toBe(false)
  expect(conflictsWithArchive({dates,values:[2,1.02,2.06]},archive)).toBe(true)
})

it('跨市场示例按原始汇率独立校准美元和港元，两地平安仍各用当地报价',async()=>{
  const {replayFx}=await import('../src/features/portfolio-risk/replayFx')
  for(const [id,impact,dd] of [['covid',-0.11884079,-0.13527383],['rates',-0.21311553,-0.24554214]]) {
    const b=JSON.parse(bundles.get('data/portfolio-replay-'+id+'.json'))
    const r=replayFx(readPortfolio('cross',b.end).portfolio,new Map(Object.entries(b.prices)),b.start,b.end,b.fx)
    expect(r.impact).toBeCloseTo(impact,6)
    expect(r.drawdown).toBeCloseTo(dd,6)
  }
})
