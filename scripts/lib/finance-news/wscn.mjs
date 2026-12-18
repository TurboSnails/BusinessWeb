import { fetchJson, sleep } from '../http.mjs'

export const WSCN_HOSTS = ['https://api-one-wscn.awtmt.com', 'https://api-one.wallstcn.com']
const beijing = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })
const ad = /早餐FM|见闻历|送礼|年终礼遇|直播预告/i
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', middot: '·' }

export const beijingDay = date => beijing.format(new Date(date))
export function weekWindow(now) {
  const to = beijingDay(now)
  const from = new Date(Date.parse(to) - 6 * 86_400_000).toISOString().slice(0, 10)
  return { from, to }
}

function plain(value) {
  return typeof value === 'string'
    ? value.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, name) => {
        if (name[0] !== '#') return Object.hasOwn(entities, name) ? entities[name] : match
        const hex = name[1].toLowerCase() === 'x'
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
      })
      .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    : ''
}

export function clip(value, max = 100) {
  const text = plain(value)
  const chars = Array.from(text)
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : text || null
}

function sourceId(value) {
  return /^\d+$/.test(String(value)) ? String(value) : null
}

function publication(item, now) {
  if (!item || item.is_priced || item.is_paid || item.is_in_vip_privilege) return null
  const id = sourceId(item.id)
  const utc = Number(item.display_time) * 1000
  if (!id || !Number.isFinite(utc) || utc <= 0 || utc > Number(now) + 300_000) return null
  if (!/^https?:\/\//i.test(item.uri)) return null
  try {
    return { id, url: new URL(item.uri).href, publishedAt: new Date(utc).toISOString() }
  } catch {
    return null
  }
}

const strings = values => Array.isArray(values) ? values.filter(v => typeof v === 'string' && v.trim()) : []

function parseItem(item, kind, now) {
  const base = publication(item, now)
  if (!base || (kind === 'live' && item.score !== 2)) return null
  const heading = plain(item.title)
  const body = plain(kind === 'live' ? item.content_text : item.content_short)
  const title = heading || (kind === 'live' && clip(body, 60))
  if (!title || ad.test(title)) return null
  const snippet = kind === 'live' && body.startsWith(title) ? body.slice(title.length) : body
  const linkedId = kind === 'live' && sourceId(item.article?.id ?? item.article)
  return {
    ...base, id: `wscn:${kind}:${base.id}`, kind, title,
    excerpt: heading ? clip(snippet) : null,
    symbols: [...new Set((Array.isArray(item.symbols) ? item.symbols : [])
      .map(symbol => typeof symbol === 'string' ? symbol : symbol?.symbol ?? symbol?.code)
      .filter(symbol => typeof symbol === 'string' && symbol.trim())
      .map(symbol => symbol.trim().toUpperCase()))],
    channels: strings(item.channels), important: kind === 'live', pageviews: null,
    ...(linkedId ? { articleId: `wscn:article:${linkedId}` } : {}),
  }
}

function dataOf(payload) {
  if (payload?.code !== 20000 || !payload.data || typeof payload.data !== 'object') {
    throw new Error('见闻响应结构异常')
  }
  return payload.data
}

function rowsOf(payload) {
  const rows = dataOf(payload).items
  if (!Array.isArray(rows) || !rows.length) throw new Error('见闻列表为空或结构异常')
  return rows
}

export function parseArticles(payload, now = new Date()) {
  const rows = rowsOf(payload)
  if (!rows.some(row => row?.resource_type === 'article' && sourceId(row.resource?.id))) {
    throw new Error('见闻文章结构异常')
  }
  return rows.filter(row => row?.resource_type === 'article')
    .map(row => parseItem(row.resource, 'article', now)).filter(Boolean)
}

export function parseLives(payload, now = new Date()) {
  const rows = rowsOf(payload)
  if (!rows.some(row => sourceId(row?.id) && typeof row.score === 'number')) throw new Error('见闻快讯结构异常')
  return rows.map(row => parseItem(row, 'live', now)).filter(Boolean)
}

export function parseHot(payload, now = new Date()) {
  const data = dataOf(payload)
  if (![data.day_items, data.week_items, data.offline_ids].every(Array.isArray) ||
      !data.day_items.length || !data.week_items.length) throw new Error('见闻热榜为空或结构异常')
  const offlineIds = data.offline_ids.map(sourceId).filter(Boolean)
  const offline = new Set(offlineIds)
  const rankRows = rows => rows.map((row, index) => {
    const base = publication(row, now)
    const title = plain(row?.title)
    if (!base || !title || ad.test(title) || offline.has(base.id) ||
        !Number.isFinite(row.pageviews)) return null
    return { ...base, id: `wscn:article:${base.id}`, rank: index + 1, title, pageviews: row.pageviews }
  }).filter(Boolean)
  const day = rankRows(data.day_items)
  const week = rankRows(data.week_items.slice(0, 20))
  if (!day.length || !week.length) throw new Error('见闻热榜无有效条目')
  return { day, week, offlineIds }
}

const userAgent = 'Mozilla/5.0 (compatible; market-data-bot/1.0)'

export function createWscnClient({ fetchImpl = globalThis.fetch, sleepImpl = sleep, timeoutMs = 20_000 } = {}) {
  let host
  let nextRequestAt = 0
  const request = async (origin, path, params) => {
    const url = new URL(path, origin)
    url.search = new URLSearchParams(params)
    return fetchJson(url.href, {
      timeoutMs, retries: 2, retryDelayMs: n => 1000 * 2 ** n,
      retryOn: ({ kind, status }) => kind === 'network' || kind === 'timeout' || status === 408 || status >= 500,
      userAgent, sleepImpl, init: { redirect: 'error' },
      fetchImpl: async (requestUrl, init) => {
        // A gap is measured between request starts, including retries.
        const wait = nextRequestAt - Date.now()
        if (wait > 0) await sleepImpl(wait)
        nextRequestAt = Date.now() + 1000
        return fetchImpl(requestUrl, init)
      },
    })
  }
  return async (path, params) => {
    if (host) return request(host, path, params)
    for (const origin of WSCN_HOSTS.slice(0, -1)) {
      try {
        const payload = await request(origin, path, params)
        host = origin
        return payload
      } catch (error) {
        if (error.kind === 'parse' || [403, 429].includes(error.status)) throw error
      }
    }
    const fallback = WSCN_HOSTS.at(-1)
    const payload = await request(fallback, path, params)
    host = fallback
    return payload
  }
}

export async function fetchPaged({
  path, params, stopWhen = () => false, maxPages, parse,
  fetchImpl, sleepImpl, request = createWscnClient({ fetchImpl, sleepImpl }),
}) {
  const items = []
  const cursors = new Set()
  let cursor
  try {
    for (let page = 0; page < maxPages; page++) {
      const payload = await request(path, cursor ? { ...params, cursor } : params)
      const rows = parse(payload)
      items.push(...rows)
      const next = dataOf(payload).next_cursor
      if (!next || cursors.has(String(next)) || stopWhen(rows, payload)) break
      cursor = String(next)
      cursors.add(cursor)
    }
    return { items, error: null }
  } catch (error) {
    return { items: [], error }
  }
}
