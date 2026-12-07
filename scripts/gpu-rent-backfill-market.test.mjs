import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import {
  extractVastPricingStats,
  normalizeRunpodName,
  parseRunpodPricingPage,
  parseVastModelPage,
  parseVastPricingOverview,
} from './gpu-rent-backfill-market.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/gpu-rent/wayback')
const read = (name) => readFileSync(join(FIX, name), 'utf8')

test('vast 型号页：读出区间低/高（2025-02 H100 SXM）', () => {
  const quotes = parseVastModelPage(read('vast-202502.html'), { modelLabel: 'H100 SXM' })
  const low = quotes.find((q) => q.pricingModel === 'range_low')
  const high = quotes.find((q) => q.pricingModel === 'range_high')
  const avg = quotes.find((q) => q.pricingModel === 'page_average')
  assert.ok(low)
  assert.ok(high)
  assert.equal(low.id, 'vast-archive:H100:SXM:range_low:-')
  assert.equal(high.id, 'vast-archive:H100:SXM:range_high:-')
  assert.ok(Math.abs(low.value - 1.7336) < 0.01)
  assert.ok(Math.abs(high.value - 2.6678) < 0.01)
  assert.ok(avg)
  assert.match(low.label, /区间下限/)
})

test('vast 型号页：有 median 时写入 page_median（2025-06）', () => {
  const quotes = parseVastModelPage(read('vast-202506.html'), { modelLabel: 'H100 SXM' })
  const med = quotes.find((q) => q.pricingModel === 'page_median')
  assert.ok(med)
  assert.equal(med.id, 'vast-archive:H100:SXM:page_median:-')
  assert.ok(Math.abs(med.value - 1.867) < 0.01)
  assert.ok(quotes.some((q) => q.pricingModel === 'range_low'))
})

test('vast 结构变了 → 跳过不猜', () => {
  const quotes = parseVastModelPage(read('vast-202611-broken.html'), { modelLabel: 'H100 SXM' })
  assert.deepEqual(quotes, [])
})

test('vast 总表页：读出目标型号', () => {
  const quotes = parseVastPricingOverview(read('vast-pricing-202501.html'))
  const h100 = quotes.filter((q) => q.model === 'H100' && q.variant === 'SXM')
  assert.ok(h100.length >= 2)
  assert.ok(h100.some((q) => q.pricingModel === 'range_low' || q.pricingModel === 'page_average'))
})

test('runpod 旧页 NEXT_DATA：H100 SXM community/secure，复用实时 id', () => {
  const quotes = parseRunpodPricingPage(read('runpod-202407.html'))
  const c = quotes.find((q) => q.id === 'runpod:H100:SXM:community:-')
  const s = quotes.find((q) => q.id === 'runpod:H100:SXM:secure:-')
  assert.ok(c)
  assert.ok(s)
  assert.equal(c.value, 2.99)
  assert.equal(s.value, 3.99)
  assert.equal(c.kind, 'neocloud')
})

test('runpod 占位 community 0.5 且远低于 secure → 丢弃 community', () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        data: {
          gpu: {
            'NVIDIA H200': {
              id: 'NVIDIA H200',
              displayName: 'H200 SXM',
              communityPrice: 0.5,
              securePrice: 3.99,
              communityCloud: false,
            },
          },
        },
      },
    },
  })}</script>`
  const quotes = parseRunpodPricingPage(html)
  assert.ok(quotes.some((q) => q.id === 'runpod:H200:SXM:secure:-'))
  assert.ok(!quotes.some((q) => q.id === 'runpod:H200:SXM:community:-'))
})

test('runpod 新页 ld+json：短名 H200/B300 对齐 SXM 实时 id', () => {
  const quotes = parseRunpodPricingPage(read('runpod-202612.html'))
  const h100c = quotes.find((q) => q.id === 'runpod:H100:SXM:community:-')
  const h100s = quotes.find((q) => q.id === 'runpod:H100:SXM:secure:-')
  const h200c = quotes.find((q) => q.id === 'runpod:H200:SXM:community:-')
  const b300c = quotes.find((q) => q.id === 'runpod:B300:SXM:community:-')
  assert.equal(h100c?.value, 2.69)
  assert.equal(h100s?.value, 4.39)
  assert.equal(h200c?.value, 3.59)
  assert.equal(b300c?.value, 6.94)
})

test('extractVastPricingStats / normalizeRunpodName 边界', () => {
  assert.equal(extractVastPricingStats({ min: 0, max: 0 }), null)
  assert.equal(extractVastPricingStats(null), null)
  assert.equal(extractVastPricingStats({ price: 2.6669 }).listed, 2.6669)
  assert.deepEqual(normalizeRunpodName('H200'), { model: 'H200', variant: 'SXM' })
  assert.deepEqual(normalizeRunpodName('B300'), { model: 'B300', variant: 'SXM' })
  assert.deepEqual(normalizeRunpodName('B200'), { model: 'B200', variant: null })
  assert.equal(normalizeRunpodName('RTX 4090'), null)
})

test('runpod Webflow data-community-cloud-price（2025-07）', () => {
  const quotes = parseRunpodPricingPage(read('runpod-202507.html'))
  const c = quotes.find((q) => q.id === 'runpod:H100:SXM:community:-')
  const s = quotes.find((q) => q.id === 'runpod:H100:SXM:secure:-')
  assert.equal(c?.value, 2.69)
  assert.equal(s?.value, 2.99)
})

test('runpod Webflow data-community / data-secure（2026-07）', () => {
  const quotes = parseRunpodPricingPage(read('runpod-202607.html'))
  const c = quotes.find((q) => q.id === 'runpod:H100:SXM:community:-')
  const s = quotes.find((q) => q.id === 'runpod:H100:SXM:secure:-')
  assert.equal(c?.value, 2.69)
  assert.equal(s?.value, 3.29)
})

test('vast 早期单一 price 字段 → page_price', () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { gpuPricing: { price: 2.6669444444444443, timestamp: 1 } } },
  })}</script>`
  const quotes = parseVastModelPage(html, { modelLabel: 'H100 PCIe' })
  assert.equal(quotes.length, 1)
  assert.equal(quotes[0].pricingModel, 'page_price')
  assert.equal(quotes[0].id, 'vast-archive:H100:PCIe:page_price:-')
  assert.ok(Math.abs(quotes[0].value - 2.6669) < 0.001)
})
