// V3 独立前推，禁止用历史重放补写。冻结每日原始票和目标，绩效只读冻结收盘。
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { isCalendarDate } from './dataset-envelope.mjs'
import { previousTradingDay } from './trading-calendar.mjs'
import { tenMonthTrendOk, ON_WINDOW, THRESHOLD } from './stress-signal.mjs'
import { columns, votes } from './stress-v3-inputs.mjs'
import { POLICY_IDS, countVotes, policyWeights, simulatePath } from './stress-policies.mjs'

const RULE = 'v3-20261218'
const SINCE = '2026-12-18'
const ny = new Intl.DateTimeFormat('en-CA', {
  timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23',
})
function timely(date, now) {
  const p = Object.fromEntries(ny.formatToParts(now).map(x=>[x.type,x.value]))
  const delta = Date.parse(p.year+'-'+p.month+'-'+p.day) - Date.parse(date)
  return (delta === 0 && +p.hour >= 17) || (delta === 86400000 && +p.hour < 9)
}

export function laggedVotes(sources, axis) {
  // 缺一侧时配对窗口须为空，不能把相对表现退化为单基金变化率。
  const inputs = Object.fromEntries(['eem','hyg','ieac','ihyg','ibgx','corp','pub','cash','swap']
    .map(k=>[k, sources[k] ?? { d:[], v:[] }]))
  const dates = axis.slice(0,-2).filter(d=>d>='1990-01-01')
  const series = Object.values(columns(inputs))
  const extra = series.map(s=>votes(s,dates).at(-1) ?? '-').join('')
  const extraDate = dates.at(-1)
  const sourceDates = series.map(s=>s.d.findLast(d=>d<=extraDate) ?? null)
  return { extra, extraDate, sourceDates }
}

function decide(previous, input) {
  const { main, base, extra, trendOk, gap } = input
  // 2013–2026 历史比较窗的最低覆盖为 26 + 7，缺项日只记收盘和覆盖。
  const valid = main && main.n >= 8 && base && base.n >= 26 && !extra.includes('-') && typeof trendOk === 'boolean'
  const tally = valid ? countVotes(base, extra) : null
  const prev = previous.at(-1)
  const streak = tally ? 1 + (gap ? 0 : prev?.streak ?? 0) : 0
  const peak = streak >= ON_WINDOW
    ? Math.max(tally.share, ...previous.slice(1-ON_WINDOW).map(r=>r.tally.share)) : null
  // 需看到前一日完整且关闭的窗口，防止把首次上线或断档后的延续期当新事件。
  const start = streak > ON_WINDOW && prev.peak < THRESHOLD && peak >= THRESHOLD
  const weights = policyWeights(peak, trendOk)
  if (weights) {
    // 同期对照也仅使用冻结票，和 V3 在完全相同的窗口内调仓。
    const window = [...previous.slice(1-ON_WINDOW), input]
    for (const key of ['main','base']) {
      weights[key] = window.some(r=>r[key].hits/r[key].n >= THRESHOLD) ? 0.5 : 1
    }
  }
  return { ...input, tally, streak, peak, start, weights }
}

function archive(rows) {
  const events = []
  for (let i=0; i<rows.length; i++) {
    if (!rows[i].start) continue
    const result = h => {
      const end = i+1+h
      if (end >= rows.length || rows.slice(i+1,end+1).some(r=>r.gap)) return null
      return rows[end].close / rows[i+1].close - 1
    }
    events.push({date:rows[i].date, entry:rows[i+1]?.gap ? null : rows[i+1]?.date ?? null, r21:result(21), r63:result(63)})
  }
  const paths = rows.length < 2 ? null : Object.fromEntries(['hold','main','base',...POLICY_IDS].map(id=>{
    const { total, maxDD, weight, trades } = simulatePath(rows,id,10,id==='hold'?1:null)
    return [id,{total,maxDD,weight,trades}]
  }))
  const checksum = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  return { rule:RULE, since:SINCE, rows, events, paths, checksum }
}

function validCount(x, max) {
  return x === null || (Number.isInteger(x.n) && x.n<=max && Number.isInteger(x.hits) && x.hits>=0 && x.hits<=x.n)
}

export function validateV3(book) {
  if (book === undefined) return archive([])
  function fail() { throw Error('V3 已冻结记录异常，拒绝覆盖') }
  if (!Array.isArray(book?.rows)) fail()
  const rows = []
  for (const r of book.rows) {
    const { date, seenAt, close, main, base, extra, extraDate, sourceDates, trendOk, gap } = r
    if (!isCalendarDate(date) || date < SINCE || date <= (rows.at(-1)?.date ?? '') ||
        !Number.isFinite(Date.parse(seenAt)) || !timely(date,new Date(seenAt)) ||
        !Number.isFinite(close) || close <= 0 || typeof gap !== 'boolean' ||
        !isCalendarDate(extraDate) || extraDate >= date || !/^[01-]{7}$/.test(extra) ||
        !Array.isArray(sourceDates) || sourceDates.length !== 7 ||
        sourceDates.some((d,i)=>d===null ? extra[i]!=='-' : !isCalendarDate(d) || d>extraDate) ||
        !(trendOk === null || typeof trendOk === 'boolean') ||
        !validCount(main,23) || !validCount(base,28)) fail()
    rows.push(decide(rows,{date,seenAt,close,main,base,extra,extraDate,sourceDates,trendOk,gap}))
  }
  if (!isDeepStrictEqual(archive(rows),book)) fail()
  return book
}

export function updateV3(previous, { axis, acwi, primary, latest, sources, now, live }) {
  const book = validateV3(previous)
  const date = axis.at(-1), close = acwi.at(-1), prev = book.rows.at(-1)
  if (!live || !date || date < SINCE || date <= (prev?.date ?? '') || !timely(date,now)) return book
  if (!Number.isFinite(close) || close <= 0 || axis.length !== acwi.length || axis.length < 3) return book
  // 来源事后抹掉前一天收盘时（2026-12-22 雅虎），账本里那天还在，不算断档。
  const gap = Boolean(prev && axis.at(-2) !== prev.date && previousTradingDay('us', date) !== prev.date)
  const main = primary?.date === date ? {hits:primary.hits, n:primary.n} : null
  const base = latest?.date === date ? {hits:latest.hits, n:latest.n} : null
  const trendOk = prev?.date.slice(0,7) === date.slice(0,7) ? prev.trendOk : tenMonthTrendOk(axis,acwi,axis.length-1)
  const input = { date, seenAt:now.toISOString(), close, main, base, ...laggedVotes(sources,axis), trendOk, gap }
  const row = decide(book.rows,input)
  return validateV3(archive([...book.rows,row]))
}
