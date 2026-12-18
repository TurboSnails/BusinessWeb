// 「宏观数据日历」：华尔街见闻财经日历（/apiv1/finance/macrodatas）→ public/data/macro-calendar.json，页面 /invest/macro-calendar。
// 窗口：北京时间过去 7 天到未来 35 天，按 7 天一段请求（源站单次最多约 30 天）。
// 经济数据（calendar_type FD）保留重要性两星及以上；事件（FE）只留央行、议息、统计发布、峰会与贸易谈判、休市这类宏观事件，
// 公司发布会、行业大会不收（那些归财经热点）。时间 12:02 / 00:00 是源站「时间待定」的占位，记为 timeKnown: false。
// 某一段请求失败时沿用上次文件里这一段的条目，status 记 partial。
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { datasetPayload } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { beijingDay, createWscnClient } from './lib/finance-news/wscn.mjs'

const DATASET = 'macro-calendar.json'
const OUTPUT = fileURLToPath(new URL(`../public/data/${DATASET}`, import.meta.url))
const PATH = '/apiv1/finance/macrodatas'
const DAY = 86_400_000
const PAST_DAYS = 7
const FUTURE_DAYS = 35
const CHUNK_DAYS = 7

export const MACRO_EVENT = /央行|利率决议|议息|美联储|联储|欧央行|拉加德|鲍威尔|植田|货币政策|国新办|统计局|国民经济|经济工作会议|政治局|G20|二十国集团|领导人峰会|贸易谈判|贸易协定|关税|国会|休市|提前收盘|交割日|达沃斯|财政|预算|国债/

const REGIONS = [
  ['us', ['美国']],
  ['cn', ['中国']],
  ['hk', ['中国香港', '香港']],
  ['eu', ['欧元区', '德国', '法国', '意大利', '西班牙', '欧盟']],
  ['uk', ['英国']],
  ['jp', ['日本']],
]

export function regionOf(country) {
  return REGIONS.find(([, names]) => names.includes(country))?.[0] ?? 'other'
}

const beijingClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const value = raw => (typeof raw === 'string' && raw.trim() ? raw.trim() : typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : null)

export function windowOf(now) {
  const today = Date.parse(beijingDay(now))
  return { from: beijingDay(today - PAST_DAYS * DAY), to: beijingDay(today + FUTURE_DAYS * DAY) }
}

/** 一条源站记录 → 页面条目；不收的返回 null。 */
export function parseEntry(row) {
  if (!row || row.deleted_at || !Number.isFinite(row.public_date) || row.public_date <= 0) return null
  const kind = row.calendar_type === 'FD' ? 'data' : row.calendar_type === 'FE' ? 'event' : null
  const title = value(row.title)
  const importance = Number(row.importance)
  if (!kind || !title || !Number.isInteger(importance)) return null
  if (kind === 'data' && importance < 2) return null
  if (kind === 'event' && !MACRO_EVENT.test(title)) return null
  const ms = row.public_date * 1000
  const clock = beijingClock.format(ms)
  let url = null
  try { url = row.uri ? new URL(row.uri).href : null } catch { url = null }
  return {
    id: `wscn:macro:${row.id}`,
    kind,
    at: new Date(ms).toISOString(),
    day: beijingDay(ms),
    timeKnown: clock !== '12:02' && clock !== '00:00',
    country: value(row.country) ?? '其他',
    region: regionOf(value(row.country)),
    title,
    importance: Math.min(Math.max(importance, 1), 4),
    unit: value(row.unit),
    actual: value(row.actual),
    forecast: value(row.forecast),
    previous: value(row.previous),
    revised: value(row.revised),
    url,
  }
}

export function parsePage(payload) {
  if (payload?.code !== 20000 || !Array.isArray(payload?.data?.items)) throw new Error(`财经日历响应异常：${payload?.message ?? '结构不对'}`)
  return payload.data.items.map(parseEntry).filter(Boolean)
}

// ---- 手动补录：美联储 FOMC ----------------------------------------------------------------
// 源站一般到会前几天才录入议息条目（录入后带利率上下限），这里按美联储官网日程先补上，源站有了同类条目就让位。
// 2026-12-18 核对 https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm ：
// 决议美东 14:00 公布、主席新闻发布会 14:30；纪要在决议后三周发布（官网原文 "released three weeks after the date of the policy decision"），
// 发布时间沿用 14:00 惯例（2026-11-18 那次源站记为北京 11-19 03:00，相符）。sep = 会后公布经济预测（含点阵图）。
// 每年夏天美联储公布下一年日程后补进来。
export const FOMC_SOURCE = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'
export const FOMC_MEETINGS = [
  { start: '2026-12-08', end: '2026-12-09', sep: true },
  { start: '2027-01-26', end: '2027-01-27', sep: false },
  { start: '2027-03-16', end: '2027-03-17', sep: true },
  { start: '2027-04-27', end: '2027-04-28', sep: false },
  { start: '2027-06-08', end: '2027-06-09', sep: true },
  { start: '2027-07-27', end: '2027-07-28', sep: false },
  { start: '2027-09-14', end: '2027-09-15', sep: true },
  { start: '2027-10-26', end: '2027-10-27', sep: false },
  { start: '2027-11-16', end: '2027-11-17', sep: true },
]
/** FOMC 两次会议最长隔约 7 周：手动条目看未来 8 周，保证下一次议息总在列表里（可能晚于源站窗口）。 */
const MANUAL_FUTURE_DAYS = 56

const eastern = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** 美东当地时间 → ISO（自动处理夏令时）。 */
export function easternToIso(day, time) {
  for (const offset of [5, 4]) {
    const date = new Date(`${day}T${time}:00Z`)
    date.setUTCHours(date.getUTCHours() + offset)
    if (eastern.format(date) === time) return date.toISOString()
  }
  throw new Error(`美东时间换算失败：${day} ${time}`)
}

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const md = day => `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`

function manualEntry(id, at, title, importance, note, match) {
  return {
    item: {
      id: `manual:fomc:${id}`, kind: 'event', at, day: beijingDay(at), timeKnown: true, country: '美国', region: 'us',
      title, importance, unit: null, actual: null, forecast: null, previous: null, revised: null, url: FOMC_SOURCE,
      manual: true, note,
    },
    match,
  }
}

export function fomcEntries(meetings = FOMC_MEETINGS) {
  return meetings.flatMap(({ start, end, sep }) => {
    const minutesDay = addDays(end, 21)
    const range = start.slice(5, 7) === end.slice(5, 7) ? `${md(start).replace(/ 日$/, '')}–${Number(end.slice(8, 10))} 日` : `${md(start)}–${md(end)}`
    return [
      manualEntry(`${end}:decision`, easternToIso(end, '14:00'), `美联储 FOMC 利率决议（${range}会议${sep ? '，含经济预测与点阵图' : ''}）`, 4,
        '手动补录：美联储官网日程', /FOMC利率决策|美联储.*利率决议/),
      manualEntry(`${end}:press`, easternToIso(end, '14:30'), '美联储主席召开 FOMC 新闻发布会', 4,
        '手动补录：美联储官网日程', /美联储主席.*新闻发布会|FOMC.*新闻发布会/),
      manualEntry(`${minutesDay}:minutes`, easternToIso(minutesDay, '14:00'), `美联储公布 FOMC ${Number(end.slice(5, 7))} 月会议纪要`, 3,
        '手动补录：按美联储「决议后三周发布」推算', /美联储.*会议纪要|FOMC.*纪要/),
    ]
  })
}

/** 窗口内（到未来 8 周）的手动条目；源站同一天已有同类条目时不补。 */
export function manualItems(fetched, window, entries = fomcEntries()) {
  const until = addDays(window.to, MANUAL_FUTURE_DAYS - 35)
  return entries
    .filter(({ item }) => item.day >= window.from && item.day <= until)
    .filter(({ item, match }) => !fetched.some(other => other.day === item.day && match.test(other.title)))
    .map(({ item }) => item)
}

const byTime = (a, b) => a.at.localeCompare(b.at) || b.importance - a.importance || a.id.localeCompare(b.id)

export async function collect({ now = new Date(), request = createWscnClient(), previous = null } = {}) {
  const window = windowOf(now)
  const start = Date.parse(`${window.from}T00:00:00+08:00`)
  const end = Date.parse(`${window.to}T23:59:59+08:00`)
  const byId = new Map()
  const errors = []
  for (let from = start; from <= end; from += CHUNK_DAYS * DAY) {
    const to = Math.min(from + CHUNK_DAYS * DAY - 1000, end)
    try {
      for (const item of parsePage(await request(PATH, { start: Math.floor(from / 1000), end: Math.floor(to / 1000) }))) byId.set(item.id, item)
    } catch (error) {
      errors.push(`${beijingDay(from)}–${beijingDay(to)}：${error.message}`)
      for (const item of previous?.items ?? []) {
        const at = Date.parse(item.at)
        if (at >= from && at <= to && !item.manual && !byId.has(item.id)) byId.set(item.id, item)
      }
    }
  }
  if (errors.length && !byId.size) throw new Error(`财经日历全部请求失败：${errors.join('；')}`)
  for (const item of manualItems([...byId.values()], window)) byId.set(item.id, item)
  return {
    fetchedAt: now.toISOString(),
    window,
    status: errors.length ? 'partial' : 'ok',
    errors,
    items: [...byId.values()].sort(byTime),
  }
}

export async function updateMacroCalendar({ out = OUTPUT, now = new Date(), request } = {}) {
  const previous = datasetPayload(readJson(out, null))
  const body = await collect({ now, request, previous })
  const envelope = envelopeFor(DATASET, body)
  return { envelope, changed: writeJsonIfChanged(out, envelope) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' } } })
    const { envelope, changed } = await updateMacroCalendar(values)
    const { window, items, errors } = datasetPayload(envelope)
    console.log(`宏观日历 ${window.from}–${window.to}：${items.length} 条（数据 ${items.filter(i => i.kind === 'data').length}，事件 ${items.filter(i => i.kind === 'event').length}；${changed ? '已更新' : '内容未变'}）`)
    for (const error of errors) console.warn(error)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
