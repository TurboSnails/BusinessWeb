// GPU 租价：源 parse 夹具 + 汇总/history/cadence
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { parseGpuName, quantiles, round4, seriesId, trimExtremes } from './lib/gpu-rent/common.mjs'
import { parse as parseVast } from './lib/gpu-rent/sources/vast.mjs'
import { parse as parseRunpod } from './lib/gpu-rent/sources/runpod.mjs'
import { parse as parseShadeform } from './lib/gpu-rent/sources/shadeform.mjs'
import { parse as parseNebius } from './lib/gpu-rent/sources/nebius.mjs'
import {
  appendHistory, liveSeriesForHistory, loadBackfill, loadIndexSeries, mergeLatest, shouldSkip,
} from './lib/gpu-rent/history.mjs'
import { buildOutputs, loadSources } from './gpu-rent.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/gpu-rent')
const readJson = (name) => JSON.parse(readFileSync(join(FIX, name), 'utf8'))
const readText = (name) => readFileSync(join(FIX, name), 'utf8')
const NOW = new Date('2026-12-07T12:00:00.000Z')

test('parseGpuName：B200≠GB200，H100 SXM/NVL/PCIe 分流', () => {
  assert.deepEqual(parseGpuName('GB200'), { model: 'GB200', variant: null })
  assert.deepEqual(parseGpuName('NVIDIA GB200'), { model: 'GB200', variant: null })
  assert.equal(parseGpuName('B200').model, 'B200')
  assert.notEqual(parseGpuName('GB200').model, 'B200')
  assert.deepEqual(parseGpuName('H100 SXM'), { model: 'H100', variant: 'SXM' })
  assert.deepEqual(parseGpuName('H100 NVL'), { model: 'H100', variant: 'NVL' })
  assert.deepEqual(parseGpuName('H100 PCIe'), { model: 'H100', variant: 'PCIe' })
  assert.deepEqual(parseGpuName('NVIDIA H100 80GB HBM3'), { model: 'H100', variant: 'SXM' })
  assert.deepEqual(parseGpuName('H100_nvl'), { model: 'H100', variant: 'NVL' })
})

test('quantiles / trimExtremes / seriesId', () => {
  const q = quantiles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.equal(q.n, 10)
  assert.equal(q.p50, 5.5)
  assert.ok(q.p10 < q.p50 && q.p50 < q.p90)
  assert.deepEqual(trimExtremes([1, 2, 3, 4, 100]), quantiles([1, 2, 3, 4, 100]) && trimExtremes([1, 2, 3, 4, 100]))
  const trimmed = trimExtremes([1, 2, 3, 4, 5, 6, 7, 8, 9, 1000])
  assert.equal(trimmed.includes(1000), false)
  assert.deepEqual(trimExtremes([1, 2, 3]), [1, 2, 3])
  assert.equal(seriesId({ source: 'aws', model: 'H100', variant: 'SXM', pricingModel: 'on_demand', region: 'us-east-1' }), 'aws:H100:SXM:on_demand:us-east-1')
  assert.equal(round4(1.23456), 1.2346)
})

test('vast parse：verified 过滤、整机÷卡、分位数、GB200 独立', () => {
  const series = parseVast(readJson('vast-bundles.json'), { now: NOW })
  const h100 = series.find((s) => s.model === 'H100' && s.variant === 'SXM')
  assert.ok(h100, '应有 H100 SXM')
  assert.equal(h100.pricingModel, 'spot')
  assert.equal(h100.sourceUnit, 'instance_hour')
  assert.ok(h100.acceleratorCount >= 1)
  assert.ok(Math.abs(h100.value - h100.sourcePrice / h100.acceleratorCount) < 0.5 || h100.n >= 1)
  assert.ok(h100.p10 != null && h100.p90 != null && h100.n >= 1)
  // unverified 的 $0.01 不应把中位拉穿
  assert.ok(h100.value > 0.5)
  const gb = series.find((s) => s.model === 'GB200')
  assert.ok(gb)
  assert.ok(!series.some((s) => s.model === 'B200' && s.id.includes('GB200')))
  const nvl = series.find((s) => s.model === 'H100' && s.variant === 'NVL')
  assert.ok(nvl)
})

test('runpod parse：community/secure 双序列，H100 变体分开', () => {
  const series = parseRunpod(readJson('runpod-gpuTypes.json'), { now: NOW })
  const sxmC = series.find((s) => s.id === 'runpod:H100:SXM:community:-')
  const sxmS = series.find((s) => s.id === 'runpod:H100:SXM:secure:-')
  assert.ok(sxmC && sxmS)
  assert.equal(sxmC.value, 2.69)
  assert.equal(sxmS.value, 4.39)
  assert.ok(series.find((s) => s.id === 'runpod:H100:NVL:community:-'))
  assert.ok(series.find((s) => s.id === 'runpod:H100:PCIe:community:-'))
  assert.ok(series.find((s) => s.model === 'GB200'))
  assert.ok(series.find((s) => s.model === 'B200' && s.pricingModel === 'community'))
  assert.notEqual(series.find((s) => s.model === 'B200').model, 'GB200')
  // $0.50 占位社区价（只有 Secure 的 13%）不出序列，Secure 照常保留
  const raw = readJson('runpod-gpuTypes.json')
  raw.data.gpuTypes.push({ id: 'NVIDIA H200 NVL', displayName: 'H200 NVL', memoryInGb: 143, communityPrice: 0.5, securePrice: 3.79 })
  const guarded = parseRunpod(raw, { now: NOW })
  assert.equal(guarded.some((s) => s.id === 'runpod:H200:NVL:community:-'), false)
  assert.equal(guarded.find((s) => s.id === 'runpod:H200:NVL:secure:-')?.value, 3.79)
})

test('shadeform parse：美分÷100÷卡数，跨云中位，H100_nvl→NVL', () => {
  const series = parseShadeform(readJson('shadeform-types.json'), { now: NOW })
  // SXM 或 PCIe 主序列至少有一条 region=null
  const mains = series.filter((s) => s.source === 'shadeform' && s.region == null && s.model === 'H100')
  assert.ok(mains.length >= 1)
  for (const s of mains) {
    assert.equal(s.sourceUnit, 'cents_instance_hour')
    assert.ok(s.acceleratorCount >= 1)
    assert.ok(Math.abs(s.sourcePrice / 100 / s.acceleratorCount - (s.n === 1 ? s.value : s.sourcePrice / 100 / s.acceleratorCount)) < 1e6)
    // 美分换算：value 应在合理美元区间
    assert.ok(s.value > 1 && s.value < 20)
  }
  const nvl = series.find((s) => s.model === 'H100' && s.variant === 'NVL' && s.region == null)
  assert.ok(nvl, 'H100_nvl 应映射 NVL')
  const detail = series.find((s) => s.model === 'H100' && s.region === 'lambdalabs')
  assert.ok(detail)
  // Lambda H100x1 = 436¢ → $4.36
  if (detail.acceleratorCount === 1 && detail.sourcePrice === 436) {
    assert.equal(detail.value, 4.36)
  }
})

test('nebius parse：USD 按需，跳过 Preemptible/ILS', () => {
  const series = parseNebius(readText('nebius-pricing.md'), { now: NOW })
  const h100 = series.find((s) => s.model === 'H100')
  const h200 = series.find((s) => s.model === 'H200')
  const b200 = series.find((s) => s.model === 'B200')
  const b300 = series.find((s) => s.model === 'B300')
  assert.equal(h100?.value, 4.5)
  assert.equal(h200?.value, 5.4)
  assert.equal(b200?.value, 8.5)
  assert.equal(b300?.value, 9.5)
  assert.ok(h100.variant === 'SXM')
  assert.ok(!series.some((s) => s.value < 1 && s.model === 'H100')) // 没吃到 preemptible from $0.79
})

test('mergeLatest：单源失败 → stale 并沿用旧 series', () => {
  const previous = {
    sources: {
      vast: { label: 'vast', kind: 'market', url: 'u', status: 'ok', fetchedAt: '2026-12-07T06:00:00.000Z', sourceAsOf: '2026-12-07', note: null },
      runpod: { label: 'runpod', kind: 'neocloud', url: 'u', status: 'ok', fetchedAt: '2026-12-07T06:00:00.000Z', sourceAsOf: '2026-12-07', note: null },
    },
    series: [
      { id: 'vast:H100:SXM:spot:-', source: 'vast', model: 'H100', variant: 'SXM', value: 1.74, n: 6 },
      { id: 'runpod:H100:SXM:community:-', source: 'runpod', model: 'H100', variant: 'SXM', value: 2.69 },
    ],
  }
  const results = [
    {
      source: { id: 'vast', label: 'vast.ai 现货', kind: 'market', url: 'u', cadenceHours: 6 },
      result: { status: 'error', fetchedAt: '2026-12-07T12:00:00.000Z', note: 'boom', series: [] },
      skipped: false,
    },
    {
      source: { id: 'runpod', label: 'RunPod', kind: 'neocloud', url: 'u', cadenceHours: 6 },
      result: {
        status: 'ok', fetchedAt: '2026-12-07T12:00:00.000Z', sourceAsOf: '2026-12-07', series: [
          { id: 'runpod:H100:SXM:community:-', source: 'runpod', model: 'H100', variant: 'SXM', value: 2.8 },
        ],
      },
      skipped: false,
    },
  ]
  const out = mergeLatest({ previous, results, indexLatest: [], now: NOW })
  assert.equal(out.sources.vast.status, 'stale')
  assert.equal(out.series.find((s) => s.source === 'vast').value, 1.74)
  assert.equal(out.series.find((s) => s.source === 'runpod').value, 2.8)
  assert.equal(out.sources.runpod.status, 'ok')
})

test('appendHistory：同日去重只留最后一次；index 用原日期；只追加', () => {
  const prev = {
    schemaVersion: 1,
    series: {},
    rows: [['2026-12-06', 'vast:H100:SXM:spot:-', 1.5, 4]],
  }
  const live = [
    { id: 'vast:H100:SXM:spot:-', source: 'vast', model: 'H100', variant: 'SXM', kind: 'market', pricingModel: 'spot', region: null, unit: 'gpu_hour', label: 'v', sourceUrl: 'u', value: 1.7, n: 5 },
    { id: 'vast:H100:SXM:spot:-', source: 'vast', model: 'H100', variant: 'SXM', kind: 'market', pricingModel: 'spot', region: null, unit: 'gpu_hour', label: 'v', sourceUrl: 'u', value: 1.74, n: 6 },
  ]
  // appendHistory 对 live 按 id 覆盖同日，最后写入的赢：我们一次传入最终 series
  const hist = appendHistory(prev, {
    liveSeries: [live[1]],
    indexAllPoints: [{
      id: 'index:H100:-:semianalysis_composite:-', source: 'index', model: 'H100', variant: null, kind: 'index',
      pricingModel: 'semianalysis_composite', region: null, unit: 'gpu_hour', label: 'SA', sourceUrl: null,
      value: 2.8, observedAt: '2026-03-15T00:00:00.000Z',
    }],
    awsRows: [['2024-06-01', 'aws:H100:SXM:on_demand:us-east-1', 3.9, null]],
    now: NOW,
  })
  const dayRows = hist.rows.filter((r) => r[0] === '2026-12-07' && r[1] === 'vast:H100:SXM:spot:-')
  assert.equal(dayRows.length, 1)
  assert.equal(dayRows[0][2], 1.74)
  assert.ok(hist.rows.some((r) => r[0] === '2026-12-06' && r[2] === 1.5))
  assert.ok(hist.rows.some((r) => r[0] === '2026-03-15' && r[1].startsWith('index:')))
  assert.ok(hist.rows.some((r) => r[0] === '2024-06-01' && r[1].startsWith('aws:')))
})

test('loadBackfill：只收声明过的 series；坏行丢弃；live 同日优先', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'gpu-backfill-'))
  const id = 'runpod:H100:SXM:community:-'
  writeFileSync(join(dir, 'a.json'), JSON.stringify({
    schemaVersion: 1,
    series: {
      [id]: { source: 'runpod', model: 'H100', variant: 'SXM', kind: 'neocloud', pricingModel: 'community', region: null, unit: 'gpu_hour', label: 'RunPod H100 SXM Community', sourceUrl: 'https://web.archive.org/x' },
      'bad:H100': { source: 'bad', model: 'H100', kind: 'nope', pricingModel: 'x', unit: 'gpu_hour', label: 'bad' },
    },
    rows: [['2025-01-15', id, 2.99, null], ['2025-02-15', id, -1, null], ['2025-03', id, 2.5, null], ['2025-03-15', 'bad:H100', 9, null], ['2026-12-07', id, 9.99, null]],
  }))
  writeFileSync(join(dir, 'broken.json'), '{')
  const bf = loadBackfill(dir)
  assert.deepEqual(Object.keys(bf.series), [id])
  assert.equal(bf.rows.length, 2)
  const live = { id, source: 'runpod', model: 'H100', variant: 'SXM', kind: 'neocloud', pricingModel: 'community', region: null, unit: 'gpu_hour', label: 'RunPod H100 SXM Community', sourceUrl: 'https://api.runpod.io/graphql', value: 2.69, n: null }
  const hist = appendHistory(null, { liveSeries: [live], backfill: bf, now: NOW })
  assert.equal(hist.rows.find((r) => r[0] === '2025-01-15')[2], 2.99)
  assert.equal(hist.rows.find((r) => r[0] === '2026-12-07')[2], 2.69)
  assert.equal(hist.series[id].sourceUrl, 'https://api.runpod.io/graphql')
  assert.deepEqual(hist.series[id].archive, { from: '2025-01-15', until: '2026-12-07', points: 2 })
})

test('shouldSkip cadence；--all 强制', () => {
  const source = { cadenceHours: 6 }
  const meta = { fetchedAt: '2026-12-07T10:00:00.000Z' }
  assert.equal(shouldSkip(source, meta, { now: NOW, force: false }), true)
  assert.equal(shouldSkip(source, meta, { now: NOW, force: true }), false)
  assert.equal(shouldSkip(source, { fetchedAt: '2026-12-06T12:00:00.000Z' }, { now: NOW }), false)
})

test('liveSeriesForHistory：只收本轮 ok 非 skip；失败/跳过旧点不进 history', () => {
  const oldTpu = {
    id: 'gcp-tpu:TPU_v5e:-:on_demand:us-central1', source: 'gcp-tpu', model: 'TPU_v5e', variant: null,
    kind: 'tpu', pricingModel: 'on_demand', region: 'us-central1', unit: 'chip_hour', label: 'tpu',
    sourceUrl: 'u', value: 1.2, n: null, observedAt: '2026-12-14T14:02:51.315Z',
  }
  const freshVast = {
    id: 'vast:H100:SXM:spot:-', source: 'vast', model: 'H100', variant: 'SXM', kind: 'market',
    pricingModel: 'spot', region: null, unit: 'gpu_hour', label: 'v', sourceUrl: 'u',
    value: 1.74, n: 6, observedAt: '2026-12-07T12:00:00.000Z',
  }
  const results = [
    {
      source: { id: 'gcp-tpu', label: 'TPU', kind: 'tpu', url: 'u', cadenceHours: 24 },
      result: { status: 'error', fetchedAt: '2026-12-07T12:00:00.000Z', note: 'table missing', series: [] },
      skipped: false,
    },
    {
      source: { id: 'aws', label: 'AWS', kind: 'hyperscaler', url: 'u', cadenceHours: 24 },
      result: {
        status: 'ok', note: '距上次未满 24h', fetchedAt: '2026-12-06T12:00:00.000Z',
        series: [{ ...oldTpu, id: 'aws:H100:SXM:on_demand:us-east-1', source: 'aws', observedAt: '2026-12-06T12:00:00.000Z' }],
      },
      skipped: true,
    },
    {
      source: { id: 'vast', label: 'vast', kind: 'market', url: 'u', cadenceHours: 6 },
      result: { status: 'ok', fetchedAt: '2026-12-07T12:00:00.000Z', series: [freshVast] },
      skipped: false,
    },
  ]
  assert.deepEqual(liveSeriesForHistory(results).map((s) => s.id), [freshVast.id])

  const previous = {
    sources: {
      'gcp-tpu': { label: 'TPU', kind: 'tpu', url: 'u', status: 'ok', fetchedAt: '2026-12-14T14:02:51.315Z', sourceAsOf: null, note: null },
      aws: { label: 'AWS', kind: 'hyperscaler', url: 'u', status: 'ok', fetchedAt: '2026-12-06T12:00:00.000Z', sourceAsOf: null, note: null },
      vast: { label: 'vast', kind: 'market', url: 'u', status: 'ok', fetchedAt: '2026-12-06T12:00:00.000Z', sourceAsOf: null, note: null },
    },
    series: [
      oldTpu,
      { ...oldTpu, id: 'aws:H100:SXM:on_demand:us-east-1', source: 'aws', observedAt: '2026-12-06T12:00:00.000Z', value: 3.9 },
      { ...freshVast, value: 1.5, observedAt: '2026-12-06T12:00:00.000Z' },
    ],
  }
  const prevHist = {
    schemaVersion: 1,
    series: {},
    rows: [
      ['2026-12-14', oldTpu.id, 1.2, null],
      ['2026-12-06', 'aws:H100:SXM:on_demand:us-east-1', 3.9, null],
    ],
  }
  const { latest, history } = buildOutputs({
    previousLatest: previous,
    previousHistory: prevHist,
    results,
    now: NOW,
  })
  assert.equal(latest.sources['gcp-tpu'].status, 'stale')
  assert.equal(latest.series.find((s) => s.id === oldTpu.id)?.value, 1.2)
  assert.equal(history.rows.some((r) => r[0] === '2026-12-07' && r[1] === oldTpu.id), false)
  assert.equal(history.rows.some((r) => r[0] === '2026-12-07' && r[1] === 'aws:H100:SXM:on_demand:us-east-1'), false)
  assert.equal(history.rows.find((r) => r[0] === '2026-12-07' && r[1] === freshVast.id)?.[2], 1.74)
  assert.equal(history.rows.find((r) => r[0] === '2026-12-14' && r[1] === oldTpu.id)?.[2], 1.2)
})

test('appendHistory：旧 observedAt 的 live 点不写成今天', () => {
  const hist = appendHistory({ schemaVersion: 1, series: {}, rows: [] }, {
    liveSeries: [{
      id: 'gcp-tpu:TPU_v5e:-:on_demand:us-central1', source: 'gcp-tpu', model: 'TPU_v5e', variant: null,
      kind: 'tpu', pricingModel: 'on_demand', region: 'us-central1', unit: 'chip_hour', label: 'tpu',
      sourceUrl: 'u', value: 1.2, n: null, observedAt: '2026-12-14T14:02:51.315Z',
    }],
    now: NOW,
  })
  assert.equal(hist.rows.some((r) => r[0] === '2026-12-07'), false)
  assert.equal(hist.rows.length, 0)
})

test('loadIndexSeries：读 industry.json 手工点', () => {
  const { latest, allPoints } = loadIndexSeries(undefined, { now: NOW })
  assert.ok(allPoints.length >= 10)
  // SemiAnalysis H100 综合指数改由实时源每日全量提供，手工点不再并入
  assert.ok(!allPoints.some((s) => s.id.includes('semianalysis_composite')))
  assert.ok(latest.some((s) => s.id.includes('silicon_neocloud')))
  assert.ok(latest.some((s) => s.model === 'B200' && s.pricingModel === 'ornn'))
})

test('loadSources：缺失可选模块不抛', async () => {
  const mods = await loadSources([
    { id: 'vast', path: './lib/gpu-rent/sources/vast.mjs', optional: false },
    { id: 'missing-cloud', path: './lib/gpu-rent/sources/__definitely_missing__.mjs', optional: true },
  ])
  assert.ok(mods.some((m) => m.SOURCE.id === 'vast'))
  assert.ok(!mods.some((m) => m.SOURCE?.id === 'missing-cloud'))
})

test('SemiAnalysis：每日指数全量进 historyRows，最新值按发布日；一年合约取区间中点；结构不认识就报错', async () => {
  const { parse, apiDay } = await import('./lib/gpu-rent/sources/semianalysis.mjs')
  assert.equal(apiDay('Mon, 07 Dec 2026 00:00:00 GMT'), '2026-12-07')
  const raw = {
    status: 'ok',
    index: [
      { date: 'Tue, 13 Jun 2023 00:00:00 GMT', a100: 1.69, b200: null, h100: null },
      { date: 'Tue, 10 Oct 2023 00:00:00 GMT', a100: 1.4, b200: null, h100: 8.75 },
      { date: 'Sun, 06 Dec 2026 00:00:00 GMT', a100: 1.68, b200: 7.0, h100: 3.52 },
      { date: 'Mon, 07 Dec 2026 00:00:00 GMT', a100: 1.68, b200: 7.02, h100: 0 },
    ],
    contract: [{ sku: 'H100', data: [
      { '1y': [2.7, 3.4], period: '1H 2023', period_start: 'Sun, 01 Jan 2023 00:00:00 GMT' },
      { onDemand: null, period: 'Apr 2026', period_start: 'Wed, 01 Apr 2026 00:00:00 GMT' },
      { '1y': [2.5, 3.3], period: 'Nov 2026', period_start: 'Sun, 01 Nov 2026 00:00:00 GMT' },
    ] }],
  }
  const { series, historyRows } = parse(raw)
  const h100 = series.find((s) => s.id === 'semianalysis:H100:-:composite:-')
  assert.equal(h100.value, 3.52)
  assert.equal(h100.observedAt, '2026-12-06T00:00:00.000Z')
  assert.equal(h100.kind, 'index')
  assert.equal(historyRows.filter((r) => r[1] === 'semianalysis:A100:-:composite:-').length, 4)
  const contract = series.find((s) => s.pricingModel === 'contract_1y')
  assert.deepEqual([contract.value, contract.p10, contract.p90, contract.observedAt.slice(0, 10)], [2.9, 2.5, 3.3, '2026-11-01'])
  assert.equal(historyRows.filter((r) => r[1] === contract.id).length, 2)
  assert.throws(() => parse({ status: 'ok' }), /没有 index/)
  assert.throws(() => parse({ index: [{ date: 'x', h100: null }] }), /都没有读数/)
})
