// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createCandidateAlertsDigest, SITE, type MailMessage } from './candidate-alerts-digest'
import { parseStrategyFeed } from './strategy-digest'
import { buildHealthAssets } from '../src/features/strategy-health/deskBuild'
import { SOURCES } from '../src/features/strategy-lab/monitor/records'

const now = new Date('2026-12-05T00:30:00Z')
const base = { id:'lv-timing-l110', name:'低波', asOf:'2026-12-04' }
const active = { ...base, kind:'behind', triggered:'2026-12-02', anchor:'2026-12-01',
  triggerValue:-.03, current:-.01, ended:null, benchmark:'沪深300' }
const resolved = { ...active, ended:'2026-12-03', current:0 }
const failure = { ...base, kind:'failed', label:'管理期货 · 前推不成立' }
const feed = (...events:unknown[]) => ({version:1, generatedAt:'2026-12-04T23:15:00.000Z', total:23, unavailable:1, expires:{}, events})
const response = (data:unknown,status=200) => ({ok:status<300,status,json:async()=>data})

function setup(data:unknown=feed(active), vars:Record<string,string>={}) {
  const env = { CRON_SECRET:'test-credential', SUPABASE_URL:'https://demo.supabase.co', SUPABASE_SECRET_KEY:'sb_secret_test',
    GMAIL_USER:'sender@example.org', GMAIL_APP_PASSWORD:'test-password', ALERT_EMAIL_TO:'demo@example.org', ...vars }
  const state = { data, dbFail:false, smtpFail:false, telegramFail:false, releaseFail:false,
    claimFail:false, raceFirst:false, invalidLog:false }
  const sent = new Set<string>()
  const messages: MailMessage[] = []
  const log = { warn:vi.fn(), info:vi.fn(), error:vi.fn() }
  const fetchImpl = vi.fn(async (url:string, init?:Record<string,unknown>) => {
    if (url===SITE+'/data/strategy-health-alerts.json') return response(state.data)
    if (url.startsWith('https://api.telegram.org/')) return response({},state.telegramFail?500:200)
    if (!url.startsWith(env.SUPABASE_URL+'/rest/v1/businessweb_candidate_alert_log?')) throw Error('unexpected request')
    if (state.dbFail) return response({},404)
    if (state.invalidLog) return response(null)
    if (init?.method==='POST') {
      if (state.claimFail) return response({},500)
      const rows = JSON.parse(String(init.body)) as {fingerprint:string}[]
      if (state.raceFirst) sent.add(rows[0].fingerprint)
      const claimed = rows.filter(r=>!sent.has(r.fingerprint))
      claimed.forEach(r=>sent.add(r.fingerprint))
      return response(claimed,201)
    }
    const condition = new URL(url).searchParams.get('fingerprint')
    const keys = condition ? JSON.parse('['+condition.slice(4,-1)+']') as string[] : []
    if (init?.method==='DELETE') {
      if (state.releaseFail) return response({},500)
      keys.forEach(k=>sent.delete(k))
      return response(null,204)
    }
    return response(keys.filter(k=>sent.has(k)).map(fingerprint=>({fingerprint})))
  })
  const handler = createCandidateAlertsDigest({env,log,fetchImpl,now:()=>now,createTransport:()=>({
    sendMail:async (m:MailMessage)=>{
      if (state.smtpFail) throw Error(env.GMAIL_APP_PASSWORD)
      messages.push(m)
    },
  })})
  async function run(query:Record<string,string|string[]>={}, auth='Bearer '+env.CRON_SECRET, method='GET') {
    const res = {
      statusCode:0, body:{} as Record<string,unknown>, setHeader:vi.fn(),
      status(n:number){this.statusCode=n;return this},
      json(b:Record<string,unknown>){this.body=b},
    }
    await handler({method,headers:{authorization:auth},query:{strategy:'1',...query}},res)
    return res
  }
  return {run,fetchImpl,sent,state,messages,log}
}

describe('策略预警推送',()=>{
  it('定时任务只注册一次，拒绝未授权请求、写方法和混用其他模式', async()=>{
    const cfg = JSON.parse(readFileSync('vercel.json','utf8'))
    expect(cfg.crons.filter((c:{path:string})=>c.path.includes('strategy='))).toEqual([
      {path:'/api/market-data/candidate-alerts-digest?strategy=1',schedule:'0 0 * * *'}])
    const s=setup()
    expect((await s.run({},'bad')).statusCode).toBe(401)
    expect((await s.run({},undefined,'POST')).statusCode).toBe(405)
    for (const q of [{testEmail:'1',dryRun:'1'},{weekly:'1'},{timing:'1'},{strategy:'2'},{dryRun:['1','1']}])
      expect((await s.run(q)).statusCode).toBe(400)
    expect(s.fetchImpl).not.toHaveBeenCalled()
    expect(s.messages).toHaveLength(0)
  })
  it('从 L110 原始账本生成两种预警，预览无写入，合并发送，收复后分别解除',async()=>{
    const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
    async function assets(last:number, time=now, state:{shadow:number}|null={shadow:0}) {
      const raw={study:'L-110',since:dates[1],asOf:dates[4],basePoint:dates[0],status:'complete',
        ...(state && {state}),
        days:dates.map(d=>[d]),nav:{dates,LVF2:[1,1.1,.91,.92,last],HOLD300:dates.map(()=>1)}}
      return buildHealthAssets(async path=>{if(path===SOURCES.lvTiming.path)return JSON.stringify(raw);throw Error()},null,time)
    }
    // 净值已触线，但缺少可核对的影子仓位时，不能向推送端提供有效预警。
    const incomplete=await assets(.94,now,null)
    expect(incomplete.summary.alerts).toBeNull()
    expect(incomplete.alerts.events).toEqual([])
    const a=await assets(.94)
    expect(a.summary.alerts).toBe(1)
    expect(a.alerts.events).toHaveLength(2)
    const s=setup(a.alerts)
    const preview=await s.run({dryRun:'1'})
    expect(preview.body).toMatchObject({wouldSend:true,sent:false})
    expect(preview.body.text).toContain('?strategy=lv-timing-l110#health-lv-timing-l110')
    expect(s.sent.size+s.messages.length).toBe(0)
    expect(s.fetchImpl.mock.calls.every(([,init])=>!init?.method)).toBe(true)
    expect((await s.run()).body).toMatchObject({sent:true,delivered:2})
    expect(s.messages[0].text).toEqual(preview.body.text)
    expect(s.messages[0].to).toBe('demo@example.org')
    expect((await s.run()).body.sent).toBe(false)
    s.state.data=(await assets(1.1)).alerts
    expect((await s.run()).body).toMatchObject({sent:true,delivered:2})
    expect(s.messages[1].subject).toContain('已解除 1')
    expect((await s.run()).body.sent).toBe(false)
    expect(s.messages).toHaveLength(2)
    // 无新部署时，第四个交易日行情应已落地的时刻起暂停，不能发旧预警。
    const lag=await assets(.94,new Date('2026-12-10T07:30:00Z'))
    expect(lag.alerts.expires[base.id]).toBe('2026-12-10T10:00:00.000Z')
    expect(parseStrategyFeed(lag.alerts,new Date('2026-12-10T09:59:59Z'))?.events).toHaveLength(2)
    expect(parseStrategyFeed(lag.alerts,new Date('2026-12-10T10:00:00Z'))?.events).toHaveLength(0)
  })
  it('首次不补发历史，数值更新不重复，复发重新推送，正式否决不按每日滚动日期重复',async()=>{
    const s=setup(feed(resolved))
    expect((await s.run()).body.sent).toBe(false)
    s.state.data=feed(active,failure)
    expect((await s.run()).body.delivered).toBe(2)
    s.state.data=feed({...active,current:-.06},{...failure,asOf:'2026-12-03'})
    expect((await s.run()).body.sent).toBe(false)
    s.state.data=feed(resolved,{...active,anchor:'2026-12-03',triggered:'2026-12-04'})
    expect((await s.run()).body.delivered).toBe(2)
    expect(s.messages[1].subject).toContain('表现预警 1、已解除 1')
  })
  it('并发执行只发一次',async()=>{
    const s=setup()
    await Promise.all([s.run(),s.run()])
    expect(s.messages).toHaveLength(1)
    expect(s.sent.size).toBe(1)
  })
  it('只发送成功认领的部分，认领失败时不发，释放失败需人工核查',async()=>{
    const s=setup(feed(active,failure))
    s.state.raceFirst=true
    expect((await s.run()).body.delivered).toBe(1)
    expect(s.messages[0].subject).not.toContain('表现预警')
    const t=setup()
    t.state.claimFail=true
    expect((await t.run()).statusCode).toBe(502)
    expect(t.messages).toHaveLength(0)
    t.state.claimFail=false
    t.state.smtpFail=t.state.releaseFail=true
    expect((await t.run()).body.error).toContain('人工核对')
  })
  it('无变化静默，停用时不访问网络，邮件配置缺失不写表',async()=>{
    expect((await setup(feed()).run()).body.skipped).toBe('no-changes')
    const s=setup(undefined,{STRATEGY_ALERTS_DISABLED:'1'})
    expect((await s.run()).body.skipped).toBe('disabled')
    expect(s.fetchImpl).not.toHaveBeenCalled()
    const m=setup(undefined,{GMAIL_USER:''})
    expect((await m.run()).statusCode).toBe(503)
    expect((await m.run({dryRun:'1'})).body).toMatchObject({mailConfigured:false,wouldSend:false})
    expect(m.sent.size).toBe(0)
  })
  it('快照过期、未来、损坏、非正式否决、日期错误、门槛未达、重复或冲突均不投递',async()=>{
    for (const data of [null,'<html>',{...feed(active),unavailable:23},{...feed(active),generatedAt:'2026-12-04T00:30:00.000Z'},
      {...feed(active),generatedAt:'2026-12-05T00:31:00.000Z'},feed({...failure,label:'前推确认'}),
      feed({...active,anchor:'2026-11-31'}),feed({...active,triggerValue:-.02}),feed(active,resolved),
      feed({...active,ended:'2026-12-05'}),feed({...active,asOf:'2026-12-05'})]) {
      const s=setup(data)
      expect((await s.run()).statusCode).toBe(502)
      expect(s.messages.length+s.sent.size).toBe(0)
    }
  })
  it('跨日后暂停已过期策略，既不误报解除也不拦其他策略',()=>{
    const alerts={...feed(active,{...active,id:'cbond-l093'}),expires:{[base.id]:'2026-12-05T00:00:00.000Z'}}
    expect(parseStrategyFeed(alerts,now)).toMatchObject({unavailable:2,events:[{id:'cbond-l093'}]})
  })
  it('缺去重表时不发，SMTP 失败只释放本次认领，下次重试且日志脱敏',async()=>{
    const s=setup()
    s.state.dbFail=true
    expect((await s.run()).statusCode).toBe(502)
    expect(s.messages).toHaveLength(0)
    s.state.dbFail=false
    s.state.invalidLog=true
    expect((await s.run()).statusCode).toBe(502)
    s.state.invalidLog=false
    await s.run()
    s.state.data=feed(active,failure)
    s.state.smtpFail=true
    expect((await s.run()).statusCode).toBe(502)
    expect(JSON.stringify(s.log.error.mock.calls)).not.toContain('test-password')
    expect(s.sent.size).toBe(1)
    s.state.smtpFail=false
    expect((await s.run()).body.delivered).toBe(1)
    expect(s.messages[1].subject).not.toContain('表现预警')
  })
  it('Telegram 仅在单独启用且邮件成功后投递，失败不回滚邮件',async()=>{
    const s=setup(undefined,{STRATEGY_ALERTS_TELEGRAM:'1',TELEGRAM_BOT_TOKEN:'secret-token',TELEGRAM_CHAT_ID:'chat'})
    s.state.telegramFail=true
    await s.run({dryRun:'1'})
    await s.run()
    await s.run()
    expect(s.fetchImpl.mock.calls.filter(([url])=>url.includes('telegram.org'))).toHaveLength(1)
    expect(s.messages).toHaveLength(1)
    expect(JSON.stringify(s.log.warn.mock.calls)).not.toContain('secret-token')
  })
})
