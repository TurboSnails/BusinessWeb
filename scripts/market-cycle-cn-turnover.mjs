// Same denominator as mainland financing: both exchanges' A shares and all listed funds.
// Never substitute index constituent turnover, trading volume, calendar days, or an assumed 252 sessions.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cnTurnoverUrls, parseSseTurnover, parseSzseTurnover } from './market-cycle-cn-funding.mjs'
export const CN_CALENDAR_URLS = {
  sh000300: 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000300,day,,,400,qfq',
  sz399001: 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz399001,day,,,400,qfq',
}
// 腾讯日 K 在部分网络（如本机境外家用 IP）返回 WAF 501；此时用雅虎同一指数的日线取交易日历，仍做沪深双日历交叉核验
export const CN_CALENDAR_FALLBACK_URLS = {
  sh000300: 'https://query1.finance.yahoo.com/v8/finance/chart/000300.SS?range=2y&interval=1d',
  sz399001: 'https://query1.finance.yahoo.com/v8/finance/chart/399001.SZ?range=2y&interval=1d',
}
// 雅虎 000300.SS 偶发只返回 1 根日 K（历史实质截断）；仅在该情形下降级用上证综指 000001.SS 作沪市日历，不用于抹平两份完整日历冲突
export const CN_CALENDAR_YAHOO_SH_COMPOSITE_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/000001.SS?range=2y&interval=1d'
const YAHOO_CN_SYMBOL = { sh000300: '000300.SS', sz399001: '399001.SZ', sh000001: '000001.SS' }
export const CN_TURNOVER_CACHE = fileURLToPath(new URL('../.cache/market-cycle-cn-turnover', import.meta.url))
const dateOK = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d
const add = (d,n) => new Date(Date.parse(d)+n*864e5).toISOString().slice(0,10)
const monday = d => add(d,-((new Date(d).getUTCDay()+6)%7))
export function cnTurnoverWindow(today) {
  if (!dateOK(today)) throw new Error('观察日无效')
  const weekStart=add(monday(today),-7),weekEnd=add(weekStart,6)
  return {weekStart,weekEnd,baselineStart:add(weekStart,-364),baselineEnd:add(weekStart,-1)}
}
/** 用北京时间提取有收盘价的交易日。无有效交易日、身份错配和周末数据均不可当成短历史。 */
export function parseYahooCnCalendar(body,symbol,today) {
  const r=body?.chart?.result?.[0], ts=r?.timestamp, close=r?.indicators?.quote?.[0]?.close
  const want=YAHOO_CN_SYMBOL[symbol]
  if(!want||r?.meta?.symbol!==want||!Array.isArray(ts)||!Array.isArray(close)||!ts.length||close.length!==ts.length)throw new Error('雅虎沪深参考指数身份/日历无效')
  const dates=new Set()
  for(const [i,t] of ts.entries()){
    if(close[i]==null)continue
    if(!Number.isFinite(t)||!Number.isFinite(close[i])||close[i]<=0)throw new Error('雅虎交易日历时间或收盘价无效')
    const d=new Date(t*1000+8*3600e3).toISOString().slice(0,10)
    if(![1,2,3,4,5].includes(new Date(d).getUTCDay()))throw new Error('雅虎交易日历含周末')
    if(d<=today)dates.add(d)
  }
  if(!dates.size)throw new Error('雅虎沪深参考指数身份/日历无效')
  return [...dates].sort()
}
export function parseCnTradingCalendar(body,symbol,today) {
  const data=body?.data?.[symbol]
  if (!Object.hasOwn(CN_CALENDAR_URLS,symbol)||body?.code!==0||data?.qt?.[symbol]?.[2]!==symbol.slice(2)||!Array.isArray(data?.day)||!data.day.length) throw new Error('沪深参考指数身份/日历无效')
  const dates=[];let previous=''
  for(const row of data.day){const date=row?.[0];if(!dateOK(date)||date<=previous||![1,2,3,4,5].includes(new Date(date).getUTCDay()))throw new Error('交易日历顺序/日期无效');previous=date;if(date<=today)dates.push(date)}
  return dates
}
export function computeCnWeeklyTurnoverRatio(rows,calendarDates,today) {
  const w=cnTurnoverWindow(today)
  if(!Array.isArray(rows)||!rows.length||!Array.isArray(calendarDates)||!calendarDates.length)throw new Error('历史日历或成交额为空')
  if(rows.some(r=>!dateOK(r.date)||r.date>today))throw new Error('成交额日期无效或未来')
  if(calendarDates.some(d=>!dateOK(d)||d>today)||new Set(calendarDates).size!==calendarDates.length)throw new Error('交易日历重复/未来/无效')
  if(calendarDates[0]>w.baselineStart)throw new Error('参考日历历史跨度不足')
  // The target week is already over in wall-clock time; Sunday itself is not a trading date.
  if(today<=w.weekEnd||calendarDates.at(-1)<w.weekStart||(Date.parse(today)-Date.parse(calendarDates.at(-1)))/864e5>7)throw new Error('参考日历过期或完整周未确认')
  const expected=calendarDates.filter(d=>d>=w.baselineStart&&d<=w.weekEnd)
  const points=rows.filter(r=>r.date>=w.baselineStart&&r.date<=w.weekEnd),lookup=new Map(points.map(r=>[r.date,r.amount]))
  if(lookup.size!==points.length||expected.some(d=>!lookup.has(d))||points.some(r=>!expected.includes(r.date)))throw new Error('两所成交额与真实交易日不一致/缺失')
  if(points.some(r=>typeof r.amount!=='number'||!Number.isFinite(r.amount)||r.amount<=0))throw new Error('成交额必须为正数')
  const baseline=points.filter(r=>r.date<w.weekStart),week=points.filter(r=>r.date>=w.weekStart)
  if(baseline.length<200||!week.length)throw new Error('历史不足52周或目标周无交易')
  const mean=rs=>rs.reduce((s,r)=>s+r.amount,0)/rs.length
  return {...w,value:mean(week)/mean(baseline),days:week.length,baselineDays:baseline.length,observationDate:week.at(-1).date,weekDailyAverage:mean(week),baselineDailyAverage:mean(baseline)}
}
async function readJson(file){try{return JSON.parse(await readFile(file,'utf8'))}catch{return null}}
async function atomic(file,value){await mkdir(path.dirname(file),{recursive:true});const tmp=`${file}.${process.pid}.tmp`;await writeFile(tmp,JSON.stringify(value));await rename(tmp,file)}
/** Bounded 500 requests including two independent mainland calendars, concurrency <=2, six-minute incremental fill.
 * Missing dates stay missing. Cache entries retain the raw official response, exact dated URL and original fetch time.
 */
export async function collectCnTurnover(ctx,opts={}) {
  const cacheDir=opts.cacheDir??process.env.MARKET_CYCLE_CN_TURNOVER_CACHE_DIR??CN_TURNOVER_CACHE
  const maxRequests=Math.min(500,Math.max(2,Number(opts.maxRequests??500))),deadline=Date.now()+Math.min(360000,Math.max(0,Number(opts.deadlineMs??360000)))
  const today=ctx.now.slice(0,10);let requests=0
  try {
    const calendars=[]
    const calendarSources=[]
    const takeCalendarRequest=()=>{if(requests>=maxRequests)throw new Error('日历请求预算耗尽');requests++}
    for(const [symbol,url] of Object.entries(CN_CALENDAR_URLS)){
      takeCalendarRequest()
      try{calendars.push(parseCnTradingCalendar(await ctx.get(url),symbol,today));calendarSources.push(url)}
      catch(e){
        const why=e instanceof Error?e.message:e
        takeCalendarRequest()
        const fallback=CN_CALENDAR_FALLBACK_URLS[symbol]
        const days=parseYahooCnCalendar(await ctx.get(fallback),symbol,today)
        if(symbol==='sh000300'&&days[0]>cnTurnoverWindow(today).baselineStart){
          takeCalendarRequest()
          calendars.push(parseYahooCnCalendar(await ctx.get(CN_CALENDAR_YAHOO_SH_COMPOSITE_URL),'sh000001',today))
          calendarSources.push(`${CN_CALENDAR_YAHOO_SH_COMPOSITE_URL}（降级：雅虎000300.SS历史截断→000001.SS沪市日历）`)
          ctx.issue?.(`cn-turnover: sh000300 腾讯日历不可用（${why}）且雅虎000300.SS历史明显截断，降级用000001.SS作沪市交易日历`)
        }else{
          calendars.push(days)
          calendarSources.push(fallback)
          ctx.issue?.(`cn-turnover: ${symbol} 腾讯日历不可用（${why}），改用雅虎日线核验交易日`)
        }
      }
    }
    const w=cnTurnoverWindow(today),calendar=calendars[0]
    const inWindow=ds=>ds.filter(d=>d>=w.baselineStart&&d<=w.weekEnd)
    if(JSON.stringify(inWindow(calendar))!==JSON.stringify(inWindow(calendars[1])))throw new Error('沪深参考交易日历不一致')
    // Fresh responses may end on Friday while the completed calendar week ends on Sunday.
    if(calendars.some(ds=>ds[0]>w.baselineStart||ds.at(-1)<w.weekStart||(Date.parse(today)-Date.parse(ds.at(-1)))/864e5>7))throw new Error('沪深参考日历历史不足/过期或完整周未确认')
    const dates=inWindow(calendar),parts=new Map(),jobs=[],failures=[]
    for(const date of dates){const urls=cnTurnoverUrls(date);for(const exchange of ['sse','szse']){
      const url=urls[exchange],file=path.join(cacheDir,exchange,`${date}.json`),parse=exchange==='sse'?parseSseTurnover:parseSzseTurnover
      const cached=await readJson(file)
      try {if(!cached||cached.url!==url||typeof cached.fetchedAt!=='string'||!Number.isFinite(Date.parse(cached.fetchedAt))||cached.fetchedAt.slice(0,10)>today)throw new Error('uncached');const p=parse(cached.body,date);parts.set(`${exchange}:${date}`,p.amountYi)}catch{jobs.push({date,exchange,url,file,parse})}
    }}
    let next=0
    // Circuit breaker: SZSE resets/403s every non-mainland datacenter IP (GitHub runners included). After 4 network-level
    // failures with no success from an exchange, stop asking it this round instead of spending the whole request budget.
    const net={sse:{ok:0,fail:0},szse:{ok:0,fail:0}},blocked=ex=>net[ex].ok===0&&net[ex].fail>=4
    // A single TLS/connection reset is transient on residential networks (szse.cn resets the odd cold connection); one
    // delayed retry inside the budget keeps one flaky day from voiding the whole all-or-nothing week. Timeouts/403 (the
    // datacenter block) are not retried, so CI cost is unchanged.
    const retryDelayMs=Math.max(0,Number(opts.retryDelayMs??1500)),transient=e=>/ECONNRESET|socket disconnected|socket hang up/i.test(e instanceof Error?e.message:String(e))
    const fetchJob=async j=>{const o={headers:{Referer:j.exchange==='sse'?'https://www.sse.com.cn/':'https://www.szse.cn/'}}
      try{return await ctx.get(j.url,o)}catch(e){if(!transient(e)||requests>=maxRequests||Date.now()>=deadline||ctx.signal?.aborted)throw e;await new Promise(r=>setTimeout(r,retryDelayMs));requests++;return ctx.get(j.url,o)}}
    const worker=async()=>{while(next<jobs.length&&requests<maxRequests&&Date.now()<deadline&&!ctx.signal?.aborted){const j=jobs[next++];if(blocked(j.exchange))continue;requests++;try{
      const body=await fetchJob(j)
      net[j.exchange].ok++
      const parsed=j.parse(body,j.date);await atomic(j.file,{url:j.url,fetchedAt:ctx.now,body});parts.set(`${j.exchange}:${j.date}`,parsed.amountYi)
    }catch(e){const msg=e instanceof Error?e.message:String(e);if(/fetch failed|HTTP 403|超时|timeout|abort/i.test(msg))net[j.exchange].fail++;failures.push(`${j.exchange} ${j.date}: ${msg}`)}}}
    await Promise.all([worker(),worker()])
    const rows=[],missing=[]
    for(const date of dates){const sh=parts.get(`sse:${date}`),sz=parts.get(`szse:${date}`);if(sh===undefined||sz===undefined)missing.push(date);else rows.push({date,amount:Number((sh+sz).toFixed(2))})}
    const breaker=['sse','szse'].filter(blocked).map(ex=>`${ex}连续${net[ex].fail}次网络失败已熔断（深交所拒绝境外数据中心IP，需在境内/住宅网络运行）`).join('；')
    if(missing.length)throw new Error(`53周${dates.length}个真实交易日，两所均具备${rows.length}日，缺${missing.length}日（${missing.slice(0,5).join(',')}）；本轮请求${requests}/${maxRequests}，${breaker?`${breaker}；`:''}${failures.slice(0,3).join('；')||'预算/时限耗尽'}`)
    const r=computeCnWeeklyTurnoverRatio(rows,calendar,today),sources=cnTurnoverUrls(r.observationDate)
    return [{metricId:'turnover_ratio_52w',market:'csi300',value:Number(r.value.toFixed(6)),observationDate:r.observationDate,source:sources.sse,unit:'倍',kind:'observed',frequency:'weekly',description:`沪深A股与全部上市基金成交额（亿元人民币，与融资比例同分母，非沪深300成分成交额）；完整周${r.weekStart}~${r.weekEnd}，${r.days}个真实交易日，日均${r.weekDailyAverage.toFixed(2)}亿元；此前52个日历周${r.baselineStart}~${r.baselineEnd}，${r.baselineDays}个真实交易日，日均${r.baselineDailyAverage.toFixed(2)}亿元；按真实交易日均值相除，整周休市不补零；沪市主板A+科创板+基金，深市主板A+创业板A+基金；逐日官方历史查询（各日替换日期参数）：${sources.sse}；${sources.szse}；沪深交易日历交叉核验：${calendarSources.join('；')}`}]
  }catch(e){ctx.issue(`cn-turnover: ${e instanceof Error?e.message:String(e)}`);return []}
}
