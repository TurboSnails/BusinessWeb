import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  buildBackfillDoc,
  parseCoreweaveHtml,
  parseLambdaHtml,
  parseNebiusHtml,
  parseTogetherHtml,
} from './gpu-rent-backfill-neocloud.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/gpu-rent/wayback')
const load = (name) => readFileSync(join(FIX, name), 'utf8')

test('parseLambdaHtml：2025-03 已是 $/GPU/hr', () => {
  const items = parseLambdaHtml(load('lambda-202503.html'))
  const h100 = items.find((i) => i.id === 'lambda:H100:SXM:on_demand:-')
  assert.equal(h100?.value, 2.99)
  assert.match(h100.raw, /2\.99/)
  assert.ok(items.some((i) => i.id === 'lambda:H100:PCIe:on_demand:-' && i.value === 2.49))
})

test('parseLambdaHtml：2024-01 整机价 ÷ 卡数', () => {
  const items = parseLambdaHtml(load('lambda-202401.html'))
  const h100 = items.find((i) => i.id === 'lambda:H100:SXM:on_demand:-')
  assert.equal(h100?.value, 2.59)
  assert.match(h100.raw, /÷8/)
})

test('parseLambdaHtml：结构变了 → 跳过不猜', () => {
  assert.deepEqual(parseLambdaHtml(load('lambda-broken.html')), [])
})

test('parseCoreweaveHtml：8 卡整机价 ÷ 8', () => {
  const items = parseCoreweaveHtml(load('coreweave-202501.html'))
  const h100 = items.find((i) => i.id === 'coreweave:H100:SXM:on_demand:-')
  assert.equal(h100?.value, 6.155)
  assert.match(h100.raw, /49\.24/)
  assert.match(h100.raw, /8×/)
})

test('parseNebiusHtml：复用 eu-north1；近期快照对齐 $4.50', () => {
  const early = parseNebiusHtml(load('nebius-202411.html'))
  assert.equal(early.find((i) => i.id === 'nebius:H100:SXM:on_demand:eu-north1')?.value, 2.95)
  const late = parseNebiusHtml(load('nebius-202612.html'))
  assert.equal(late.find((i) => i.id === 'nebius:H100:SXM:on_demand:eu-north1')?.value, 4.5)
  assert.equal(late.find((i) => i.id === 'nebius:H200:SXM:on_demand:eu-north1')?.value, 5.4)
})

test('parseTogetherHtml：Clusters Starting at', () => {
  const items = parseTogetherHtml(load('together-202501.html'))
  assert.equal(items.find((i) => i.id === 'together:H100:-:on_demand:-')?.value, 1.75)
  assert.equal(items.find((i) => i.id === 'together:H200:-:on_demand:-')?.value, 2.09)
})

test('buildBackfillDoc：每月每 id 只留首张', () => {
  const doc = buildBackfillDoc([
    {
      site: 'lambda',
      timestamp: '20250310000000',
      original: 'https://lambdalabs.com/service/gpu-cloud',
      items: [{
        id: 'lambda:H100:SXM:on_demand:-',
        meta: {
          source: 'lambda', model: 'H100', variant: 'SXM', kind: 'neocloud',
          pricingModel: 'on_demand', region: null, unit: 'gpu_hour',
          label: 'Lambda H100 SXM 按需', sourceUrl: 'https://lambda.ai/service/gpu-cloud',
        },
        value: 2.99,
        raw: 'first',
      }],
    },
    {
      site: 'lambda',
      timestamp: '20250320000000',
      original: 'https://lambdalabs.com/service/gpu-cloud',
      items: [{
        id: 'lambda:H100:SXM:on_demand:-',
        meta: {
          source: 'lambda', model: 'H100', variant: 'SXM', kind: 'neocloud',
          pricingModel: 'on_demand', region: null, unit: 'gpu_hour',
          label: 'Lambda H100 SXM 按需', sourceUrl: 'https://lambda.ai/service/gpu-cloud',
        },
        value: 9.99,
        raw: 'second same month',
      }],
    },
  ])
  assert.equal(doc.rows.length, 1)
  assert.equal(doc.rows[0][2], 2.99)
  assert.equal(doc.snapshots[0].raw, 'first')
})
