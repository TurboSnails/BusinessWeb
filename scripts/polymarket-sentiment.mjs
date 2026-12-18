#!/usr/bin/env node
/**
 * 拉取 Polymarket（Gamma）宏观 / 股市相关预测市场，写入 public/data/polymarket-sentiment.json。
 * 只作环境与情绪参考，不构成买卖建议。
 *
 *   node scripts/polymarket-sentiment.mjs
 */
import { pathToFileURL } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { fetchJson, sleep } from './lib/http.mjs'
import {
  GAMMA, PRICE_HISTORY, WATCHLIST, attachHistory, buildPayload, normalizeEvent,
} from './lib/polymarket.mjs'

const OUT = 'public/data/polymarket-sentiment.json'

async function fetchEventBySlug(slug, { fetchJsonImpl = fetchJson, pause = sleep } = {}) {
  const url = `${GAMMA}/events?slug=${encodeURIComponent(slug)}&limit=1`
  const body = await fetchJsonImpl(url, { timeoutMs: 20_000, retries: 2 })
  const event = Array.isArray(body) ? body[0] : null
  await pause(120)
  return event ?? null
}

async function fetchPriceHistory(tokenId, { fetchJsonImpl = fetchJson, pause = sleep } = {}) {
  const url = `${PRICE_HISTORY}?token_id=${encodeURIComponent(tokenId)}&interval=max&bucket_seconds=86400`
  const body = await fetchJsonImpl(url, { timeoutMs: 20_000, retries: 1 })
  await pause(120)
  return Array.isArray(body?.data) ? body.data : []
}

export async function collect({
  watchlist = WATCHLIST,
  fetchJsonImpl = fetchJson,
  pause = sleep,
  now = () => new Date(),
} = {}) {
  const events = []
  const missing = []
  for (const item of watchlist) {
    try {
      const raw = await fetchEventBySlug(item.slug, { fetchJsonImpl, pause })
      const normalized = raw ? normalizeEvent(raw, item) : null
      if (!normalized) {
        missing.push({ slug: item.slug, reason: raw ? 'closed-or-empty' : 'not-found' })
        continue
      }
      events.push(await attachHistory(normalized, tokenId => fetchPriceHistory(tokenId, { fetchJsonImpl, pause })))
    } catch (error) {
      missing.push({ slug: item.slug, reason: error?.message ?? String(error) })
    }
  }
  const fetchedAt = now().toISOString()
  return buildPayload({ events, missing, fetchedAt })
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help')) {
    console.log('Usage: node scripts/polymarket-sentiment.mjs')
    return 0
  }
  const payload = await collect()
  const changed = writeDatasetFile(OUT, payload)
  const { counts } = payload
  console.log(
    `${changed ? 'updated' : 'unchanged'} ${OUT} · events ${counts.events}/${WATCHLIST.length}`
    + ` · markets ${counts.markets}`
    + (counts.missing ? ` · missing ${counts.missing}` : ''),
  )
  if (counts.events === 0) {
    console.error('polymarket-sentiment: 一个事件都没拉到')
    return 1
  }
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then(code => process.exit(code ?? 0)).catch(error => {
    console.error(error)
    process.exit(1)
  })
}
