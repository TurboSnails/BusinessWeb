import type { History, HistoryRow, Latest, Quote } from './types'

export function quote(fields: Partial<Quote> & Pick<Quote, 'id' | 'value'>): Quote {
  return {
    source: 'vast', model: 'H100', variant: 'SXM', kind: 'market', pricingModel: 'spot',
    region: null, unit: 'gpu_hour', acceleratorCount: 1, sourcePrice: fields.value,
    sourceUnit: 'gpu_hour', p10: null, p90: null, n: null, label: fields.id,
    sourceUrl: 'https://vast.ai/', observedAt: '2026-12-07T12:00:00Z', ...fields,
  }
}

const series = [
  quote({ id: 'vast:H100:SXM:spot:-', value: 2.40, label: 'vast.ai H100 现货中位', p10: 1.65, p90: 3.20, n: 52 }),
  quote({ id: 'runpod:H100:SXM:community:-', value: 3.10, source: 'runpod', kind: 'neocloud', pricingModel: 'community',
    label: 'RunPod H100 社区云', sourceUrl: 'https://www.runpod.io/pricing' }),
  quote({ id: 'azure:H100:SXM:on_demand:eastus', value: 6.20, source: 'azure', kind: 'hyperscaler', pricingModel: 'on_demand',
    label: 'Azure H100', region: 'eastus', acceleratorCount: 8, sourcePrice: 49.6, sourceUnit: 'instance_hour',
    sourceUrl: 'https://azure.microsoft.com/' }),
  quote({ id: 'azure:H100:SXM:spot:eastus', value: 3.70, source: 'azure', kind: 'hyperscaler', pricingModel: 'spot',
    label: 'Azure H100 Spot', region: 'eastus', acceleratorCount: 8, sourcePrice: 29.6, sourceUnit: 'instance_hour',
    sourceUrl: 'https://azure.microsoft.com/' }),
  quote({ id: 'aws:H100:SXM:on_demand:us-east-1', value: 7.40, source: 'aws', kind: 'hyperscaler', pricingModel: 'on_demand',
    label: 'AWS p5 H100', region: 'us-east-1', acceleratorCount: 8, sourcePrice: 59.2, sourceUnit: 'instance_hour',
    sourceUrl: 'https://aws.amazon.com/ec2/pricing/' }),
  quote({ id: 'vast:H200:SXM:spot:-', value: 3.20, model: 'H200', label: 'vast.ai H200 现货中位', n: 33 }),
  quote({ id: 'vast:B200:SXM:spot:-', value: 4.80, model: 'B200', label: 'vast.ai B200 现货中位', n: 21 }),
  quote({ id: 'aws:B300:SXM:on_demand:us-east-1', value: 10.10, model: 'B300', source: 'aws', kind: 'hyperscaler',
    pricingModel: 'on_demand', label: 'AWS p6 B300', region: 'us-east-1', sourceUrl: 'https://aws.amazon.com/ec2/pricing/' }),
  quote({ id: 'gcp-tpu:TPU_v7:-:on_demand:us-central1', value: 9.30, variant: null, model: 'TPU_v7', source: 'gcp-tpu',
    kind: 'tpu', pricingModel: 'on_demand', unit: 'chip_hour', sourceUnit: 'chip_hour', label: 'Google Cloud TPU v7',
    region: 'us-central1', sourceUrl: 'https://cloud.google.com/tpu/pricing' }),
]

const index = quote({ id: 'index:H100:-:semianalysis:-', source: 'index', kind: 'index', pricingModel: 'semianalysis',
  value: 2.10, variant: null, label: 'SemiAnalysis H100 综合指数', sourceUrl: 'https://newsletter.semianalysis.com/' })

const archiveRunPod = {
  ...series[1],
  archive: { from: '2024-08-15', until: '2026-10-15', points: 5 },
}
const archiveVast = {
  ...series[0],
  id: 'vast-archive:H100:SXM:range_low:-',
  source: 'vast-archive',
  label: 'vast.ai H100 存档报价下限',
  pricingModel: 'range_low',
  archive: { from: '2025-09-15', until: '2025-11-15', points: 3 },
}

export const latestFixture: Latest = {
  schemaVersion: 1, asOf: '2026-12-07', generatedAt: '2026-12-07T12:00:00Z', series,
  sources: {
    vast: { label: 'vast.ai', kind: 'market', status: 'stale', url: 'https://vast.ai/', fetchedAt: series[0].observedAt },
    runpod: { label: 'RunPod', kind: 'neocloud', status: 'ok', url: 'https://www.runpod.io/pricing', fetchedAt: series[1].observedAt },
    azure: { label: 'Azure', kind: 'hyperscaler', status: 'ok', url: 'https://azure.microsoft.com/', fetchedAt: series[2].observedAt },
    aws: { label: 'AWS', kind: 'hyperscaler', status: 'ok', url: 'https://aws.amazon.com/ec2/pricing/', fetchedAt: series[4].observedAt },
    'gcp-tpu': { label: 'Google Cloud TPU', kind: 'tpu', status: 'ok', url: 'https://cloud.google.com/tpu/pricing', fetchedAt: series[8].observedAt },
  },
}

const day = 86_400_000
const recent: HistoryRow[] = Array.from({ length: 37 }, (_, offset) => {
  const t = new Date(Date.parse(latestFixture.asOf!) - offset * day).toISOString().slice(0, 10)
  return series.slice(0, 5).map((item, i): HistoryRow =>
    [t, item.id, i === 0 ? Number((item.value - offset * .02 + .08 * Math.sin(offset)).toFixed(2)) : item.value, item.n ?? null])
}).flat()

export const historyFixture: History = {
  schemaVersion: 1,
  series: Object.fromEntries([...series, index, archiveRunPod, archiveVast].map(item => [item.id, item])),
  rows: [
    ['2024-08-15', archiveRunPod.id, 3.29, null], ['2024-09-15', archiveRunPod.id, 3.19, null],
    ['2025-12-15', archiveRunPod.id, 2.90, null], ['2026-06-15', archiveRunPod.id, 2.69, null],
    ['2026-10-15', archiveRunPod.id, 2.99, null],
    ['2025-09-15', archiveVast.id, 1.90, null], ['2025-10-15', archiveVast.id, 1.73, null],
    ['2025-11-15', archiveVast.id, 1.80, null],
    ['2023-04-01', index.id, 6.90, null], ['2024-01-01', index.id, 5.10, null],
    ['2024-10-01', index.id, 3.80, null], ['2025-06-01', index.id, 2.20, null],
    ['2026-01-01', index.id, 1.90, null], ['2026-10-01', index.id, 2.10, null],
    ...recent,
    ['2026-11-25', series[5].id, 3.10, 31],
  ],
}
