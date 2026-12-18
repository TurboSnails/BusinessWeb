import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { datasetPayload } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { beijingDay, createWscnClient, fetchPaged, parseArticles, parseHot, parseLives, weekWindow } from './lib/finance-news/wscn.mjs'
import { classify } from './lib/finance-news/taxonomy.mjs'
import { SOFT_TITLE, clusterItems, comparableFigures, normalizedTitle, pickHeadlines } from './lib/finance-news/cluster.mjs'

const DATASET = 'finance-news/week.json'
const OUTPUT = fileURLToPath(new URL(`../public/data/${DATASET}`, import.meta.url))
const MAX_KIB = 1024
const MAX_BYTES = MAX_KIB * 1024
const EMPTY_HOT = { day: [], week: [] }
const byLatest = (a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)
const articlePrefix = 'wscn:article:'

function cleanUrl(value) {
  const url = new URL(value)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_.+|spm|from|source|share_source|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.href
}

function normalizeItem(row) {
  const { channels, articleId, ...item } = row
  return { ...item, ...classify({ ...item, channels }), day: beijingDay(row.publishedAt) }
}

function uniqueItems(byId) {
  const items = []
  const aliases = new Map()
  const byUrl = new Map()
  const byTitle = new Map()
  // A matching article preserves the original report and lets hot entries find it.
  const preferred = [...byId.values()].sort((a, b) =>
    Number(b.kind === 'article') - Number(a.kind === 'article') || byLatest(a, b))
  for (const item of preferred) {
    const url = cleanUrl(item.url)
    const title = normalizedTitle(item.title)
    const titleKey = title ? `${title}|${comparableFigures(item.title)}` : null
    const match = byUrl.get(url) ?? byTitle.get(titleKey)
    const canonical = match ?? item.id
    byUrl.set(url, canonical)
    if (titleKey) byTitle.set(titleKey, canonical)
    if (match) aliases.set(item.id, match)
    else items.push(item)
  }
  return { items: items.sort(byLatest), aliases }
}

function boardEntries(rows, { liveIds, aliases, removed, inWindow }) {
  return rows.flatMap(row => {
    // The carried board has the public shape, with the source article ID in its URL.
    const source = row.id ?? row.itemId ?? articleIdFromUrl(row.url)
    if ((source && removed.has(source)) || !inWindow(row)) return []
    const id = aliases.get(source) ?? source
    return [{
      rank: row.rank, title: row.title, url: row.url, publishedAt: row.publishedAt,
      pageviews: row.pageviews, itemId: liveIds.has(id) ? id : null,
    }]
  })
}

function articleIdFromUrl(url) {
  const id = new URL(url).pathname.match(/^\/articles\/(\d+)\/?$/)?.[1]
  return id ? articlePrefix + id : null
}

function oldLinks(previous, incoming, byId, links) {
  const oldItems = new Map(previous.items.map(item => [item.id, item]))
  for (const event of previous.events) {
    const rows = event.itemIds.map(id => byId.get(id)).filter(Boolean)
    const articles = rows.filter(item => item.kind === 'article')
    if (articles.length !== 1) continue
    const [article] = articles
    if (article.title !== oldItems.get(article.id)?.title) continue
    for (const row of rows) {
      if (row.kind === 'live' && !incoming.has(row.id) && row.title === oldItems.get(row.id)?.title) {
        // Keep a known relationship when this live no longer appears in the paged feed.
        links.set(row.id, article.id)
      }
    }
  }
}

export function buildWeek({ previous, articles, lives, hot, now = new Date() }) {
  const statuses = { articles, hot, lives }
  const failed = Object.entries(statuses).filter(([, source]) => source.error)
  const errors = failed.map(([key, { error }]) => `${key}: ${error.message ?? error}`)
  if (failed.length === 3) throw new Error(`财经热点所有接口失败：${errors.join('；')}`)

  const window = weekWindow(now)
  const inWindow = row => {
    const date = Date.parse(row.publishedAt)
    if (!Number.isFinite(date) || date > +now + 300_000) return false
    const day = beijingDay(date)
    return day >= window.from && day <= window.to
  }
  const removals = new Set([
    ...(hot.error ? [] : hot.data.offlineIds.map(id => id.startsWith(articlePrefix) ? id : articlePrefix + id)),
    ...(!articles.error ? articles.removedIds ?? [] : []),
    ...(!lives.error ? lives.removedIds ?? [] : []),
  ])
  const byId = new Map((previous?.items ?? []).filter(inWindow).map(row => [row.id, { ...row }]))
  const incoming = new Set()
  const links = new Map()
  for (const source of [articles, lives]) {
    if (source.error) continue
    for (const row of source.items) {
      incoming.add(row.id)
      if (!inWindow(row)) {
        byId.delete(row.id)
        continue
      }
      byId.set(row.id, normalizeItem(row))
      if (row.articleId) links.set(row.id, row.articleId)
    }
  }
  for (const id of removals) byId.delete(id)
  if (previous) oldLinks(previous, incoming, byId, links)

  const { items, aliases } = uniqueItems(byId)
  const liveIds = new Set(items.map(item => item.id))
  const board = hot.error ? previous?.hot ?? EMPTY_HOT : hot.data
  const boardOptions = { liveIds, aliases, removed: removals, inWindow }
  const hotBoard = {
    day: boardEntries(board.day, boardOptions),
    week: boardEntries(board.week.slice(0, 20), boardOptions),
  }
  const views = new Map()
  for (const row of [...hotBoard.day, ...hotBoard.week]) {
    if (row.itemId) views.set(row.itemId, Math.max(views.get(row.itemId) ?? 0, row.pageviews))
  }
  for (const item of items) item.pageviews = views.get(item.id) ?? null
  for (const [live, article] of links) {
    const canonical = aliases.get(article)
    if (canonical?.startsWith(articlePrefix)) links.set(live, canonical)
  }
  const organized = organizeEvents(items, previous?.events, links, hot.error ? EMPTY_HOT : hotBoard, now)
  const status = (source, hasBackup) => !source.error ? 'ok' : hasBackup ? 'carried' : 'error'
  const sourceStatus = {
    articles: status(articles, items.some(item => item.kind === 'article')),
    hot: status(hot, hotBoard.day.length > 0 || hotBoard.week.length > 0),
    lives: status(lives, items.some(item => item.kind === 'live')),
    errors,
  }

  return {
    schemaVersion: 1, fetchedAt: now.toISOString(), window, sourceStatus,
    ...organized, hot: hotBoard,
  }
}

function organizeEvents(rows, previousEvents, links, hot, now) {
  // soft：花边标题或日程栏目（规则见 cluster.mjs 的 SOFT_TITLE）；前端题材页据此排除，不再另抄一份词表
  const items = rows.map(row => ({ ...row, soft: SOFT_TITLE.test(row.title) }))
  const events = clusterItems(items, previousEvents, links)
  const headlines = pickHeadlines(events, new Map(items.map(row => [row.id, row])), hot, now)
  return { counts: { items: items.length, events: events.length }, items, events, headlines }
}

function reclassifyWeek(previous) {
  if (!previous) throw new Error('重分类需要一份现有的财经热点快照')
  const items = previous.items.map(row => {
    // Persist market/asset tags derived from source channels that are absent from the snapshot.
    // 没有市场标签的条目可以只按标题补上（规则新增海外市场词时用得到）。
    const { category, unverified, markets } = classify(row)
    return { ...row, category, unverified, markets: row.markets.length ? row.markets : markets }
  })
  const links = new Map()
  oldLinks(previous, new Set(), new Map(items.map(item => [item.id, item])), links)
  const hot = previous.sourceStatus.hot === 'ok' ? previous.hot : EMPTY_HOT
  // Match the original capture's Beijing day when choosing its headlines.
  const now = new Date(previous.fetchedAt)
  return { ...previous, ...organizeEvents(items, previous.events, links, hot, now) }
}

export function sizeLimitedEnvelope(week) {
  let envelope = envelopeFor(DATASET, week)
  if (Buffer.byteLength(JSON.stringify(envelope)) + 1 <= MAX_BYTES) return envelope
  const items = week.items.map(item => item.kind === 'article' ? { ...item, excerpt: null } : item)
  envelope = envelopeFor(DATASET, { ...week, items })
  const bytes = Buffer.byteLength(JSON.stringify(envelope)) + 1
  if (bytes > MAX_BYTES) throw new Error(`财经热点去掉文章摘录后仍超出 ${MAX_KIB} KiB（${bytes} 字节）`)
  return envelope
}

const SOURCES = {
  articles: { path: '/apiv1/content/information-flow', params: { channel: 'global', accept: 'article', limit: 40 }, parse: parseArticles },
  lives: { path: '/apiv1/content/lives', params: { channel: 'global-channel', limit: 100 }, parse: parseLives },
  hot: { path: '/apiv1/content/articles/hot', params: { period: 'all' }, parse: parseHot },
}

export async function collectSources(previous, now, request = createWscnClient(), { backfill = false } = {}) {
  const { from } = weekWindow(now)
  const previousIds = new Set(previous?.items.map(row => row.id))
  const previousDays = new Set(previous?.items.filter(row => row.kind === 'article').map(row => row.day))
  const incremental = !backfill && previousDays.has(from) && previous?.sourceStatus.articles === 'ok' &&
    now - Date.parse(previous.fetchedAt) <= 36 * 3600_000
  async function feed(key, kind, maxPages, allowOverlap) {
    const { path, params, parse } = SOURCES[key]
    const removedIds = new Set()
    const result = await fetchPaged({
      path, params, maxPages, request, parse: payload => parse(payload, now),
      stopWhen: (items, { data }) => {
        let beforeWindow = false
        for (const row of data.items) {
          const item = key === 'articles' ? row?.resource : row
          if (!item) continue
          if (item.is_priced || item.is_paid || item.is_in_vip_privilege) removedIds.add(`wscn:${kind}:${item.id}`)
          const time = Number(item.display_time)
          if (time > 0 && time < 8.64e12 && beijingDay(time * 1000) < from) beforeWindow = true
        }
        return beforeWindow || (allowOverlap && items.some(item => previousIds.has(item.id)))
      },
    })
    return { ...result, removedIds }
  }
  const articles = await feed('articles', 'article', incremental ? 6 : 18, incremental)
  const hot = { data: null, error: null }
  try {
    const { path, params, parse } = SOURCES.hot
    hot.data = parse(await request(path, params), now)
  } catch (error) {
    hot.error = error
  }
  // 重要快讯每 100 条约覆盖 4 小时：常规 6 页够 12 小时一次的增量；补抓七天约需 42 页
  const lives = await feed('lives', 'live', incremental ? 6 : 45, incremental)
  return { articles, hot, lives }
}

export async function updateFinanceNews({ out = OUTPUT, now = new Date(), request, backfill = false, reclassify = false } = {}) {
  if (backfill && reclassify) throw new Error('--backfill 和 --reclassify 不能同时使用')
  const previous = datasetPayload(readJson(out, null))
  const week = reclassify
    ? reclassifyWeek(previous)
    : buildWeek({ previous, ...await collectSources(previous, now, request, { backfill }), now })
  const envelope = sizeLimitedEnvelope(week)
  return { envelope, changed: writeJsonIfChanged(out, envelope) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({
      options: { out: { type: 'string' }, backfill: { type: 'boolean' }, reclassify: { type: 'boolean' } },
    })
    const { envelope, changed } = await updateFinanceNews(values)
    const { window, counts, sourceStatus, headlines } = datasetPayload(envelope)
    console.log(`财经热点 ${window.from}–${window.to}：${counts.items} 条，${counts.events} 个事件，${headlines.length} 条要闻（${changed ? '已更新' : '内容未变'}）`)
    for (const error of sourceStatus.errors) console.warn(error)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
