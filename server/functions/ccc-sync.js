import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const id = 'BAMLH0A3HYC'
const dailyFile = 'https://business-web-black.vercel.app/data/macro-masters-fred.json'
const day = 86_400_000
const deviceCookie = '__Secure-ccc-read'
const maxAge = 180 * 86400
const cookieFlags = 'Path=/api/market-data/ccc-sync; HttpOnly; Secure; SameSite=Strict'

// 独立的只读凭证。同步码轮换后，旧设备签名自动失效。
function signDevice(payload, key) {
  return createHmac('sha256', key).update('ccc-read-v1:' + payload).digest('base64url')
}

function deviceAllowed(cookie, key) {
  if (!key || key.length < 32 || typeof cookie !== 'string') return false
  const value = cookie.split(';').map(s => s.trim()).find(s => s.startsWith(deviceCookie + '='))?.slice(deviceCookie.length + 1)
  const parts = value?.match(/^(\d{13})\.([\w-]{22})\.([\w-]{43})$/)
  if (!parts || Number(parts[1]) <= Date.now()) return false
  return timingSafeEqual(Buffer.from(parts[3]), Buffer.from(signDevice(parts[1] + '.' + parts[2], key)))
}

function authorized(auth, key) {
  if (typeof auth !== 'string' || !key || key.length < 32) return false
  const expected = Buffer.from('Bearer ' + key)
  const supplied = Buffer.from(auth)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

function validRows(rows, today) {
  return Array.isArray(rows) && rows.length > 0 && rows.every((r,i) =>
    Array.isArray(r) && r.length === 2 && typeof r[0] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r[0])
    && Number.isFinite(Date.parse(r[0])) && new Date(r[0]).toISOString().slice(0,10) === r[0]
    && r[0] <= today && (!i || r[0] > rows[i-1][0]) && Number.isInteger(r[1]) && r[1] > 0 && r[1] < 10000)
}

// 只认站内已核验的 FRED 增量。重叠期冲突时保留原表，避免静默改变历史口径。
export function extendCccArchive(history, series, today) {
  if (series?.fred !== id || series.unit !== 'bp' || series.refreshError
    || !validRows(history, today) || !validRows(series.history, today)) throw Error('invalid source')
  const merged = new Map(history)
  let matches = 0
  for (const [date,bp] of series.history) {
    if (merged.has(date)) {
      if (merged.get(date) !== bp) throw Error('conflicting readings')
      matches++
    } else merged.set(date,bp)
  }
  const rows = [...merged].sort(([a],[b]) => a.localeCompare(b))
  const end = new Date(rows.at(-1)[0])
  end.setUTCFullYear(end.getUTCFullYear()-10)
  const result = rows.filter(([date]) => Date.parse(date) >= end.getTime())
  if (matches < 20 || result.length < 2400 || result.length > 3000
    || Date.parse(result[0][0]) - end.getTime() > 7*day
    || result.some(([date],i) => i && Date.parse(date)-Date.parse(result[i-1][0]) > 7*day)) throw Error('incomplete history')
  return result
}

export async function handleCcc(req, res, env, request) {
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const fail = (code,error) => res.status(code).json({error})
  const cron = req.query?.refresh === '1'
  const device = !cron && req.query?.device === '1'
  if (device && (req.method === 'POST' || req.method === 'DELETE')) {
    if (req.headers.origin !== 'https://business-web-black.vercel.app') return fail(403,'仅允许主站操作')
    if (req.method === 'DELETE') {
      res.setHeader('Set-Cookie', deviceCookie + '=; Max-Age=0; ' + cookieFlags)
      return res.status(200).json({connected:false})
    }
    if (!authorized(req.headers.authorization,env.CCC_SYNC_TOKEN)) return fail(401,'同步码无效')
    const payload = (Date.now() + maxAge * 1000) + '.' + randomBytes(16).toString('base64url')
    const value = payload + '.' + signDevice(payload,env.CCC_SYNC_TOKEN)
    res.setHeader('Set-Cookie', deviceCookie + '=' + value + '; Max-Age=' + maxAge + '; ' + cookieFlags)
    return res.status(200).json({connected:true})
  }
  if (req.method !== 'GET' && (req.method !== 'PUT' || cron)) return fail(405,'不支持该操作')
  if (device && req.method === 'GET') {
    if (!deviceAllowed(req.headers.cookie,env.CCC_SYNC_TOKEN)) return res.status(200).json({connected:false})
  } else if (!authorized(req.headers.authorization,cron ? env.CRON_SECRET : env.CCC_SYNC_TOKEN)) return fail(401,'同步码无效')
  const key = env.SUPABASE_SECRET_KEY
  const base = env.SUPABASE_URL?.replace(/\/$/,'')
  if (!key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)) return fail(503,'私有存档未配置')
  const url = base + '/rest/v1/businessweb_ccc_archive'
  const headers = { apikey:key, 'Content-Type':'application/json' }
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer '+key
  const options = { redirect:'error', signal:AbortSignal.timeout(16000), cache:'no-store' }
  try {
    const read = await request(url+'?series_id=eq.'+id+'&select=as_of,observations',{...options,headers})
    if (!read.ok) return fail(502,'存档暂时不可用')
    const [saved] = await read.json()
    if (!cron && req.method === 'GET') {
      if (!saved) return fail(404,'尚无私有存档')
      return res.status(200).json({series:id,unit:'bp',asOf:saved.as_of,observations:saved.observations})
    }
    // PUT 只用于首次初始化，不提供覆盖历史或删除接口。
    if (!cron && saved) return fail(409,'已有存档')
    if (cron && !saved) return fail(404,'尚无私有存档')
    const source = await request(dailyFile,options)
    if (!source.ok) return fail(502,'FRED 读数暂时不可用')
    const latest = (await source.json()).series?.cccSpread
    let observations
    try {
      observations = extendCccArchive(cron ? saved.observations : req.body?.observations, latest, new Date().toISOString().slice(0,10))
    } catch { return fail(422,'历史覆盖或重叠读数校验失败，未写入') }
    const asOf = observations.at(-1)[0]
    if (saved && asOf <= saved.as_of) return res.status(200).json({asOf,changed:false})
    const write = await request(saved ? url+'?series_id=eq.'+id+'&as_of=eq.'+saved.as_of+'&select=as_of' : url+'?select=as_of',{
      ...options, method:saved?'PATCH':'POST', headers:{...headers,Prefer:'return=representation'},
      body:JSON.stringify({series_id:id,as_of:asOf,observations,updated_at:new Date().toISOString()}),
    })
    if (!write.ok || (await write.json())[0]?.as_of !== asOf) return fail(502,'存档写入未确认')
    return res.status(200).json({asOf,count:observations.length,changed:true})
  } catch { return fail(502,'私有存档请求失败') }
}

export default function handler(req,res) {
  return handleCcc(req,res,process.env,fetch)
}
