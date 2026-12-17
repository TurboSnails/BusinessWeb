import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { computeCnWeeklyTurnoverRatio, parseCnTradingCalendar, collectCnTurnover } from './market-cycle-cn-turnover.mjs'
const add=(s,n)=>new Date(Date.parse(s)+n*864e5).toISOString().slice(0,10)
const dates=Array.from({length:400},(_,i)=>add('2025-09-15',i)).filter(d=>[1,2,3,4,5].includes(new Date(d).getUTCDay())).filter(d=>!(d>='2026-10-01'&&d<='2026-10-07')).filter(d=>!(d>='2026-02-16'&&d<='2026-02-27')).filter(d=>d!=='2026-01-01'&&d!=='2026-01-02')
const amounts=dates.map(date=>({date,amount:date>='2026-10-12'?200:100}))
test('precise 52 calendar weeks use actual sessions and accept a real zero-session holiday week',()=>{
 const r=computeCnWeeklyTurnoverRatio(amounts,dates,'2026-10-19')
 assert.equal(r.value,2);assert.equal(r.days,5);assert.equal(r.weekStart,'2026-10-12');assert.equal(r.baselineStart,'2025-10-13');assert.equal(r.baselineEnd,'2026-10-11')
 assert.equal(r.baselineDays,dates.filter(d=>d>='2025-10-13'&&d<'2026-10-12').length)
})
test('missing session, wrong date, future, insufficient span and incomplete calendar fail closed',()=>{
 assert.throws(()=>computeCnWeeklyTurnoverRatio(amounts.filter(r=>r.date!=='2026-10-14'),dates,'2026-10-19'),/交易日/)
 assert.throws(()=>computeCnWeeklyTurnoverRatio([...amounts,{date:'2026-10-11',amount:100}],dates,'2026-10-19'),/交易日/)
 assert.throws(()=>computeCnWeeklyTurnoverRatio([...amounts,{date:'2027-01-01',amount:100}],dates,'2026-10-19'),/未来/)
 assert.throws(()=>computeCnWeeklyTurnoverRatio(amounts.slice(60),dates.slice(60),'2026-10-19'),/历史/)
 assert.throws(()=>computeCnWeeklyTurnoverRatio(amounts,dates.filter(d=>d<'2026-10-12'),'2026-10-19'),/日历/)
})
const calendarBody=(symbol,calendar=dates)=>({code:0,data:{[symbol]:{qt:{[symbol]:['','',symbol.slice(2)]},day:calendar.map(d=>[d,'1','1','1','1','100'])}}})
test('calendar validates index identity, order, duplicates and weekdays',()=>{
 assert.deepEqual(parseCnTradingCalendar(calendarBody('sh000300'),'sh000300','2026-10-19'),dates)
 assert.throws(()=>parseCnTradingCalendar(calendarBody('sz399001'),'sh000300','2026-10-19'),/身份/)
 assert.throws(()=>parseCnTradingCalendar(calendarBody('sh000300',[dates[0],dates[0]]),'sh000300','2026-10-19'),/顺序/)
})
const sse=(date)=>({sqlId:'COMMON_SSE_SJ_SCGM_C',result:['主板A','科创板','基金'].map(PRODUCT_NAME=>({PRODUCT_NAME,TRADE_DATE:date.replaceAll('-',''),TOTAL_TRADE_AMT:date>='2026-10-12'?'20':'10'}))})
const szse=(date)=>[{metadata:{catalogid:'1803_sczm',tabkey:'tab1',subname:date,cols:{cjje:'成交金额(亿元)'}},data:['主板A股','创业板A股','基金'].map(lbmc=>({lbmc,cjje:date>='2026-10-12'?'20':'10'}))}]
async function fixture(failDate){const dir=await mkdtemp(path.join(os.tmpdir(),'cn-turnover-'));const issues=[];let calls=0;const ctx={now:'2026-10-19T10:00:00Z',issue:s=>issues.push(s),get:async url=>{calls++;const u=new URL(url);if(u.hostname.includes('gtimg'))return calendarBody(u.searchParams.get('param').split(',')[0]);const date=u.searchParams.get('TRADE_DATE')??u.searchParams.get('txtQueryDate');if(date===failDate)throw new Error('HTTP 503');return u.hostname.includes('sse.com')?sse(date):szse(date)}};return{ctx,dir,issues,calls:()=>calls}}
test('collector requires every official day and emits a real partial-failure issue, no ratio',async()=>{
 const f=await fixture('2026-10-14');const r=await collectCnTurnover(f.ctx,{cacheDir:f.dir});assert.deepEqual(r,[]);assert.ok(f.issues.some(s=>s.includes('2026-10-14')))
})
test('collector caches verified raw official responses and preserves the exact denominator scope',async()=>{
 const f=await fixture();const r=await collectCnTurnover(f.ctx,{cacheDir:f.dir});assert.ok(r[0],f.issues.join(';'));assert.equal(r[0].value,2);assert.equal(r[0].market,'csi300');assert.match(r[0].description,/A股与全部上市基金/)
 const before=f.calls();await collectCnTurnover(f.ctx,{cacheDir:f.dir});assert.equal(f.calls()-before,2)
})

test('last Friday is sufficient on Monday before the next session; weekend runs never require a Sunday bar',()=>{
 const fridayCalendar=dates.filter(d=>d<='2026-10-16')
 assert.equal(computeCnWeeklyTurnoverRatio(amounts,fridayCalendar,'2026-10-19').value,2)
 for(const today of ['2026-10-17','2026-10-18']){const r=computeCnWeeklyTurnoverRatio(amounts.filter(r=>r.date<=today),fridayCalendar,today);assert.equal(r.weekStart,'2026-10-05');assert.equal(r.days,2)}
})

test('collector refuses conflicting calendars and enforces the network cap on partial progress',async()=>{
 const f=await fixture();const original=f.ctx.get
 f.ctx.get=async url=>url.includes('sz399001')?calendarBody('sz399001',dates.filter(d=>d!=='2026-10-14')):original(url)
 assert.deepEqual(await collectCnTurnover(f.ctx,{cacheDir:f.dir}),[])
 assert.ok(f.issues.some(s=>s.includes('日历不一致')))
 const capped=await fixture();assert.deepEqual(await collectCnTurnover(capped.ctx,{cacheDir:capped.dir,maxRequests:8}),[])
 assert.equal(capped.calls(),8);assert.match(capped.issues[0],/缺.*日/)
})

test('a blocked exchange trips the circuit breaker instead of spending the whole request budget',async()=>{
 const f=await fixture();const original=f.ctx.get;let szse=0
 f.ctx.get=async url=>{if(url.includes('szse.cn')){szse++;throw new TypeError('fetch failed(ECONNRESET)')}return original(url)}
 assert.deepEqual(await collectCnTurnover(f.ctx,{cacheDir:f.dir,retryDelayMs:0}),[])
 assert.ok(szse>=8&&szse<=10,`szse calls=${szse} (each job: one call + one reset retry)`)
 assert.match(f.issues[0],/szse连续[45]次网络失败已熔断/)
})

test('a one-off connection reset is retried once so a single flaky day does not void the week',async()=>{
 const f=await fixture();const original=f.ctx.get;let resets=0
 f.ctx.get=async url=>{if(url.includes('szse.cn')&&url.includes('2025-10-20')&&resets++===0)throw new TypeError('fetch failed(ECONNRESET: Client network socket disconnected before secure TLS connection was established)');return original(url)}
 const r=await collectCnTurnover(f.ctx,{cacheDir:f.dir,retryDelayMs:0})
 assert.equal(resets,2);assert.ok(r[0],f.issues.join(';'));assert.equal(r[0].value,2)
 const timeouts=await fixture();const o2=timeouts.ctx.get;let tries=0
 timeouts.ctx.get=async url=>{if(url.includes('szse.cn')&&url.includes('2025-10-20')){tries++;throw new TypeError('fetch failed(ETIMEDOUT)')}return o2(url)}
 assert.deepEqual(await collectCnTurnover(timeouts.ctx,{cacheDir:timeouts.dir,retryDelayMs:0}),[]);assert.equal(tries,1,'timeouts (datacenter block) are not retried')
})

test('腾讯日历不可用时的雅虎兜底：身份校验、北京时间取日、去掉无收盘价与未来日', async () => {
  const { parseYahooCnCalendar } = await import('./market-cycle-cn-turnover.mjs')
  const t = d => Date.parse(`${d}T01:30:00Z`) / 1000 // 北京时间 09:30 开盘
  const body = { chart: { result: [{ meta: { symbol: '000300.SS' }, timestamp: [t('2026-11-11'), t('2026-11-12'), t('2026-11-13'), t('2026-11-16')], indicators: { quote: [{ close: [1, null, 3, 4] }] } }] } }
  assert.deepEqual(parseYahooCnCalendar(body, 'sh000300', '2026-11-14'), ['2026-11-11', '2026-11-13'])
  assert.throws(() => parseYahooCnCalendar(body, 'sz399001', '2026-11-14'), /身份/)
  for (const [date, close] of [['2026-11-15', 1], ['2026-11-16', 1], ['2026-11-12', null], ['2026-11-12', 'N/A']]) {
    const invalid = { chart: { result: [{ meta: { symbol: '000300.SS' }, timestamp: [t(date)], indicators: { quote: [{ close: [close] }] } }] } }
    assert.throws(() => parseYahooCnCalendar(invalid, 'sh000300', '2026-11-14'), /周末|无效/)
  }
  assert.deepEqual(parseYahooCnCalendar({ chart: { result: [{ meta: { symbol: '000001.SS' }, timestamp: [t('2026-11-11'), t('2026-11-13')], indicators: { quote: [{ close: [1, 2] }] } }] } }, 'sh000001', '2026-11-14'), ['2026-11-11', '2026-11-13'])
})

const yahooBody = (symbol, calendar) => ({
  chart: { result: [{ meta: { symbol }, timestamp: calendar.map(d => Date.parse(`${d}T01:30:00Z`) / 1000), indicators: { quote: [{ close: calendar.map(() => 1) }] } }] },
})

test('腾讯失败且000300.SS明显截断时降级000001.SS作沪市日历，来源标注降级', async () => {
  const { cnTurnoverUrls } = await import('./market-cycle-cn-funding.mjs')
  const { writeFile, mkdir } = await import('node:fs/promises')
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cn-turnover-'))
  // 预填窗内两所缓存，避免日历降级多耗的请求把 500 上限挤掉最后几日成交额
  for (const date of dates.filter(d => d >= '2025-10-13' && d <= '2026-10-18')) {
    const urls = cnTurnoverUrls(date)
    for (const exchange of ['sse', 'szse']) {
      await mkdir(path.join(dir, exchange), { recursive: true })
      await writeFile(path.join(dir, exchange, `${date}.json`), JSON.stringify({
        url: urls[exchange], fetchedAt: '2026-10-19T10:00:00Z', body: exchange === 'sse' ? sse(date) : szse(date),
      }))
    }
  }
  const issues = []
  const seen = []
  const ctx = {
    now: '2026-10-19T10:00:00Z',
    issue: s => issues.push(s),
    get: async url => {
      seen.push(url)
      if (url.includes('gtimg')) throw new Error('HTTP 501')
      if (url.includes('000300.SS')) return yahooBody('000300.SS', ['2026-10-16'])
      if (url.includes('000001.SS')) return yahooBody('000001.SS', dates)
      if (url.includes('399001.SZ')) return yahooBody('399001.SZ', dates)
      throw new Error(`unexpected fetch ${url}`)
    },
  }
  const r = await collectCnTurnover(ctx, { cacheDir: dir })
  assert.ok(r[0], issues.join(';'))
  assert.equal(r[0].value, 2)
  assert.ok(seen.some(u => u.includes('000001.SS')))
  assert.ok(issues.some(s => s.includes('000300.SS历史明显截断') && s.includes('000001.SS')))
  assert.match(r[0].description, /000001\.SS.*降级|降级.*000001\.SS/)
})

test('两份完整雅虎日历冲突时不得改走000001.SS抹平', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cn-turnover-'))
  const issues = []
  const seen = []
  const shFull = dates.filter(d => d !== '2026-10-14')
  const ctx = {
    now: '2026-10-19T10:00:00Z',
    issue: s => issues.push(s),
    get: async url => {
      seen.push(url)
      if (url.includes('gtimg')) throw new Error('HTTP 501')
      if (url.includes('000300.SS')) return yahooBody('000300.SS', shFull)
      if (url.includes('000001.SS')) throw new Error('000001.SS should not be requested')
      if (url.includes('399001.SZ')) return yahooBody('399001.SZ', dates)
      throw new Error(`unexpected ${url}`)
    },
  }
  assert.deepEqual(await collectCnTurnover(ctx, { cacheDir: dir }), [])
  assert.ok(issues.some(s => s.includes('日历不一致')))
  assert.ok(!seen.some(u => u.includes('000001.SS')))
})

test('空或身份不明的雅虎000300不得降级000001，且日历请求前检查预算', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cn-turnover-'))
  const issues = []
  const seen = []
  const ctxInvalid = {
    now: '2026-10-19T10:00:00Z',
    issue: s => issues.push(s),
    get: async url => {
      seen.push(url)
      if (url.includes('gtimg')) throw new Error('HTTP 501')
      if (url.includes('000300.SS')) return { chart: { result: [{ meta: { symbol: '000300.SS' } }] } }
      if (url.includes('000001.SS')) throw new Error('000001.SS should not be requested for invalid')
      if (url.includes('399001.SZ')) return yahooBody('399001.SZ', dates)
      throw new Error(`unexpected ${url}`)
    },
  }
  assert.deepEqual(await collectCnTurnover(ctxInvalid, { cacheDir: dir }), [])
  assert.ok(issues.some(s => /身份\/日历无效/.test(s) && !s.includes('历史明显截断')))
  assert.ok(!seen.some(u => u.includes('000001.SS')))

  const seenBudget = []
  const issuesBudget = []
  const ctxBudget = {
    now: '2026-10-19T10:00:00Z',
    issue: s => issuesBudget.push(s),
    get: async url => {
      seenBudget.push(url)
      if (url.includes('gtimg')) throw new Error('HTTP 501')
      if (url.includes('000300.SS')) return yahooBody('000300.SS', ['2026-10-16'])
      if (url.includes('000001.SS')) throw new Error('000001.SS should not be requested when budget exhausted')
      throw new Error(`unexpected ${url}`)
    },
  }
  // sh: 腾讯+雅虎000300 已用2；再取000001前预算耗尽，不得发起综指请求
  assert.deepEqual(await collectCnTurnover(ctxBudget, { cacheDir: dir, maxRequests: 2 }), [])
  assert.ok(issuesBudget.some(s => s.includes('日历请求预算耗尽')), issuesBudget.join(';'))
  assert.ok(!seenBudget.some(u => u.includes('000001.SS')))
  assert.equal(seenBudget.filter(u => u.includes('000300.SS')).length, 1)
})
