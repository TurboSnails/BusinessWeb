import assert from 'node:assert/strict'
import test from 'node:test'
import { extendCccArchive, handleCcc } from './ccc-sync.js'

const dates = Array.from({length:3653},(_,i)=>new Date(Date.UTC(2015,0,i+1)))
const points = dates.filter(d=>![0,6].includes(d.getUTCDay())).map(d=>[d.toISOString().slice(0,10),800])
const series = {fred:'BAMLH0A3HYC',unit:'bp',history:points.slice(-40)}
const today = points.at(-1)[0]
const env = { SUPABASE_URL:'https://example.supabase.co', SUPABASE_SECRET_KEY:'sb_secret_test', CCC_SYNC_TOKEN:'a'.repeat(43), CRON_SECRET:'b'.repeat(40) }
function response() {
  return {setHeader(){}, status(n){this.code=n;return this},json(body){this.body=body;return this}}
}
test('滚动保留十年，不接受错单位、日期倒退导致的冲突、缺口或刷新失败',()=>{
  const result = extendCccArchive(points.slice(0,-1),series,today)
  assert.deepEqual(result.at(-1),points.at(-1))
  assert.throws(()=>extendCccArchive(points,{...series,unit:'%'},today))
  assert.throws(()=>extendCccArchive(points,{...series,refreshError:'403'},today))
  assert.throws(()=>extendCccArchive(points,{...series,history:series.history.map(([d])=>[d,700])},today))
  assert.throws(()=>extendCccArchive(points.slice(0,500),series,today))
})
test('无授权或混用定时任务与读取凭证，不访问数据库',async()=>{
  for (const [query,authorization] of [[{},undefined],[{},'Bearer '+env.CRON_SECRET],[{refresh:'1'},'Bearer '+env.CCC_SYNC_TOKEN]]) {
    const res = response()
    await handleCcc({method:'GET',query,headers:{authorization}},res,env,()=>assert.fail())
    assert.equal(res.code,401)
  }
})
test('首次写入后拒绝覆盖，定时追加仅返回元数据，数据库密钥不发往公开数据源',async()=>{
  let record
  const request = async (url,opts)=>{
    if (!url.startsWith(env.SUPABASE_URL+'/')) {
      assert.equal(opts.headers,undefined)
      return Response.json({series:{cccSpread:series}})
    }
    if(opts.method) record=JSON.parse(opts.body)
    return Response.json(record?[record]:[])
  }
  const run = (method,cron=false)=>handleCcc({
    method,query:cron?{refresh:'1'}:{},headers:{authorization:'Bearer '+(cron?env.CRON_SECRET:env.CCC_SYNC_TOKEN)},
    body:{observations:points},
  },response(),env,request)
  assert.equal((await run('PUT')).code,200)
  assert.equal((await run('PUT')).code,409)
  record.observations.pop()
  record.as_of=record.observations.at(-1)[0]
  assert.equal((await run('GET',true)).body.changed,true)
  assert.equal((await run('GET',true)).body.observations,undefined)
  assert.deepEqual((await run('GET')).body.observations,points)
})

test('授权只读设备，禁止跨站设置，独立于写入、定时刷新及原有同步码调用',async()=>{
  const origin = 'https://business-web-black.vercel.app'
  const authorization = 'Bearer '+env.CCC_SYNC_TOKEN
  const run = async (method,headers,query={device:'1'},config=env) => {
    const res = response()
    res.setHeader = (k,v)=>{res[k]=v}
    return handleCcc({method,headers,query},res,config,async (_,options)=>{
      assert.equal(options.method,undefined)
      return Response.json([{as_of:today,observations:points}])
    })
  }
  assert.equal((await run('POST',{origin:'https://example.net',authorization})).code,403)
  assert.equal((await run('POST',{origin,authorization:'Bearer wrong'})).code,401)
  const result = await run('POST',{origin,authorization})
  assert.deepEqual(result.body,{connected:true})
  const set = result['Set-Cookie']
  for (const flag of ['Secure','HttpOnly','SameSite=Strict','Path=/api/market-data/ccc-sync','Max-Age=15552000']) assert.ok(set.includes(flag))
  assert.equal(set.includes(env.CCC_SYNC_TOKEN),false)
  const cookie = 'unrelated=1; '+set.split(';')[0]
  assert.deepEqual((await run('GET',{cookie})).body.observations,points)
  assert.deepEqual((await run('GET',{})).body,{connected:false})
  assert.deepEqual((await run('GET',{cookie:cookie+'x'})).body,{connected:false})
  assert.deepEqual((await run('GET',{cookie},{device:'1'},{...env,CCC_SYNC_TOKEN:'c'.repeat(43)})).body,{connected:false})
  assert.equal((await run('PUT',{cookie})).code,401)
  assert.equal((await run('GET',{cookie},{refresh:'1',device:'1'})).code,401)
  assert.equal((await run('DELETE',{cookie})).code,403)
  assert.match((await run('DELETE',{cookie,origin}))['Set-Cookie'],/Max-Age=0;/)
})
