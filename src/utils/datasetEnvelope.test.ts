// @ts-ignore 测试环境在 Node 中运行
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { datasetFreshness, datasetMetaSchema, datasetPayload, DatasetShapeError, looksLikeEnvelope, unwrapDataset, type DatasetMeta } from './datasetEnvelope'
// 生产脚本侧的同名工具：两边识别规则与校验口径必须一致
import { isDatasetEnvelope, marketIsoDates, metaProblems, pickMeta, unwrapDataset as unwrapMjs, wrapDataset } from '../../scripts/lib/dataset-envelope.mjs'
import { specFor } from '../../scripts/lib/dataset-specs.mjs'

const meta = (over: Partial<DatasetMeta> = {}): DatasetMeta => ({
  schemaVersion: 2, source: [{ id: 'tencent-quotes', url: 'research/x.json', fetchedAt: '2026-11-27T22:00:00Z' }],
  asOf: '2026-11-27', generatedAt: '2026-11-27T22:10:00.000Z', frequency: 'daily', expectedLagDays: 3, calendar: 'us',
  units: { 'data[].price': 'USD' }, currency: 'USD', status: 'complete', ...over,
})

describe('unwrapDataset', () => {
  it('数组 / 映射载荷在 data 里；对象载荷与外壳并列；旧文件原样返回、meta 为 null', () => {
    expect(unwrapDataset({ ...meta(), data: [{ code: 'AAA' }] })).toEqual({ meta: meta(), data: [{ code: 'AAA' }] })
    const inline = { ...meta({ schemaVersion: 1 }), snapshots: [1] }
    expect(unwrapDataset(inline).data).toBe(inline)
    expect(unwrapDataset([1, 2])).toEqual({ meta: null, data: [1, 2] })
    // 只有 schemaVersion / generatedAt 的旧文件不算外壳
    expect(unwrapDataset({ schemaVersion: 1, generatedAt: 'x', items: [] }).meta).toBeNull()
    expect(datasetPayload<number[]>({ ...meta(), data: [3] })).toEqual([3])
  })

  it('看起来带外壳但字段不合规时抛 DatasetShapeError', () => {
    expect(() => unwrapDataset({ ...meta({ asOf: '2026/11/27' }), data: [] })).toThrow(DatasetShapeError)
    expect(() => unwrapDataset({ ...meta({ status: 'done' as never }), data: [] })).toThrow(/status/)
    expect(() => unwrapDataset({ ...meta({ generatedAt: '2026-11-27 22:00' }), data: [] })).toThrow(/generatedAt/)
  })

  it('asOf 与 asOfByMarket 校验真实日历日期，旧文件可以没有 asOfByMarket', () => {
    for (const asOf of ['2026-02-30', '2025-99-99', '2027-02-29']) {
      expect(datasetMetaSchema.safeParse({ ...meta(), asOf }).success).toBe(false)
      expect(metaProblems(pickMeta({ ...meta(), asOf })).join()).toMatch(/asOf/)
    }
    expect(datasetMetaSchema.safeParse({ ...meta(), asOf: '2028-02-29' }).success).toBe(true)
    const byMarket = { cn: '2026-11-30', hk: '2026-11-27', us: null }
    expect(unwrapDataset({ ...meta(), asOfByMarket: byMarket }).meta?.asOfByMarket).toEqual(byMarket)
    expect(datasetMetaSchema.safeParse({ ...meta(), asOfByMarket: { cn: '2026-02-30' } }).success).toBe(false)
    expect(metaProblems(pickMeta({ ...meta(), asOfByMarket: { moon: '2026-11-30' } })).join()).toMatch(/asOfByMarket/)
    expect(datasetMetaSchema.safeParse(meta()).success).toBe(true)
  })

  it('与脚本侧 dataset-envelope.mjs 的识别与校验一致', () => {
    const cases: unknown[] = [
      { ...meta(), data: [] }, { ...meta({ calendar: 'days' }), rows: [] }, { ...meta({ currency: 'usd' }), data: [] },
      { ...meta({ expectedLagDays: -1 }), data: [] }, { ...meta({ asOf: '2026-02-30' }), data: [] },
      { ...meta({ asOfByMarket: { cn: '2026-11-30', us: null } }), data: [] }, { ...meta({ asOfByMarket: { hk: '2025-99-99' } }), data: [] },
      { schemaVersion: 1, snapshots: [] }, [1], null,
    ]
    for (const value of cases) {
      expect(isDatasetEnvelope(value)).toBe(looksLikeEnvelope(value))
      if (!looksLikeEnvelope(value)) continue
      const zodOk = datasetMetaSchema.safeParse(value).success
      expect(metaProblems(pickMeta(value)).length === 0).toBe(zodOk)
      if (zodOk) expect(unwrapMjs(value).data).toEqual(unwrapDataset(value).data)
    }
  })

  it('wrapDataset：inline 载荷里的同名外壳字段以外壳为准，data 键拒绝', () => {
    expect(wrapDataset(meta(), { asOf: 'old', rows: [] }, 'inline')).toMatchObject({ asOf: '2026-11-27', rows: [] })
    expect(() => wrapDataset(meta(), { data: [] }, 'inline')).toThrow(/data/)
    expect(() => wrapDataset(meta({ frequency: 'hourly' as never }), [], 'wrapped')).toThrow(/frequency/)
  })

  it('混合市场日期按市场取最大值，ADR / NDX 并入美股，缺日期不静默省略', () => {
    const rows = [
      { m: 'cn', date: '2026-11-27' }, { m: 'cn', date: null },
      { m: 'us', date: '2026-11-26' }, { m: 'adr', date: '2026-11-27' }, { m: 'ndx', date: null },
      { m: 'hk', date: null }, { m: 'other', date: '2026-12-01' },
    ]
    expect(marketIsoDates(rows, (row: { m: string }) => row.m, (row: { date: string | null }) => row.date)).toEqual({ cn: '2026-11-27', hk: null, us: '2026-11-27' })
  })
})

describe('datasetFreshness', () => {
  // 2026-12-01 周二 02:00 北京时间 = 11-30 周一 13:00 纽约：美股应到交易日是 11-27（周五；11-30 收盘前）
  const now = new Date('2026-11-30T18:00:00Z')
  it('交易日历：按应已落地的最近交易日计滞后，超过 expectedLagDays 算过期', () => {
    expect(datasetFreshness(meta({ asOf: '2026-11-27' }), now)).toMatchObject({ lag: 0, stale: false, unit: 'trading', expected: '2026-11-27' })
    // 11-26 感恩节休市：11-24 → 11-27 只隔 11-25、11-27 两个交易日
    expect(datasetFreshness(meta({ asOf: '2026-11-24' }), now)).toMatchObject({ lag: 2, stale: false })
    expect(datasetFreshness(meta({ asOf: '2026-11-20', expectedLagDays: 3 }), now)).toMatchObject({ lag: 4, stale: true })
  })
  it('自然日历按今天计；缺数据日或日期在未来都算过期', () => {
    expect(datasetFreshness(meta({ calendar: 'days', asOf: '2026-11-20', expectedLagDays: 10 }), now)).toMatchObject({ lag: 10, stale: false, unit: 'days' })
    expect(datasetFreshness(meta({ calendar: 'days', asOf: '2026-11-19', expectedLagDays: 10 }), now)).toMatchObject({ lag: 11, stale: true })
    expect(datasetFreshness(meta({ asOf: null }), now)).toMatchObject({ stale: true, detail: '文件没有写数据日期' })
    expect(datasetFreshness(meta({ asOf: '2026-12-20' }), now)).toMatchObject({ stale: true, lag: null })
  })
  it('冻结研究快照（static）不算过期', () => {
    expect(datasetFreshness({ ...meta({ asOf: '2026-10-13', calendar: 'days', expectedLagDays: 0 }), frequency: 'static' }, now)).toMatchObject({ stale: false, lag: null })
  })
  it('非法日历日期不抛异常，也不产生错误的「未过期」结论', () => {
    for (const asOf of ['2026-02-30', '2025-99-99', '2027-02-29']) {
      expect(() => datasetFreshness(meta({ asOf }), now)).not.toThrow()
      expect(datasetFreshness(meta({ asOf }), now)).toMatchObject({ asOf: null, lag: null, stale: true })
    }
  })
  it('混合市场逐市场判断：美股最新不能掩盖 A 股过期', () => {
    const freshness = datasetFreshness(meta({ asOfByMarket: { us: '2026-11-27', cn: '2026-11-20', hk: '2026-11-27' } }), now)
    expect(freshness).toMatchObject({ asOf: '2026-11-27', stale: true, partial: true })
    expect(freshness.byMarket?.us).toMatchObject({ stale: false, lag: 0 })
    expect(freshness.byMarket?.cn).toMatchObject({ stale: true, expected: '2026-11-30' })
    expect(freshness.byMarket?.hk).toMatchObject({ stale: false })
    expect(freshness.detail).toContain('部分数据未更新')
    expect(freshness.detail).toContain('A 股：')
  })
  it('status=partial 即使全局日期最新也明确标出部分未更新', () => {
    expect(datasetFreshness(meta({ status: 'partial' }), now)).toMatchObject({ stale: false, partial: true })
    expect(datasetFreshness(meta({ status: 'partial' }), now).detail).toContain('部分数据未更新')
  })
})

describe('public/data 已登记外壳的文件', () => {
  const dir = 'public/data'
  // 含子目录（company-valuations/、national-team/、各前推记录目录等）
  const names = (readdirSync(dir, { recursive: true }) as string[]).map(f => f.replace(/\\/g, '/')).filter(f => f.endsWith('.json') && specFor(f)).sort()
  it('至少覆盖 3.2 列出的核心文件', () => {
    for (const f of ['cn.json', 'hk.json', 'us.json', 'adr.json', 'lynch.json', 'company-index.json', 'daily-analysis.json', 'daily-analysis-latest.json',
      'signal-ledger-2026.json', 'kpl-stock.json', 'kpl-stock-600.json', 'us-market-data.json']) expect(names).toContain(f)
  })
  // 数据日按交易所本地日期、生成时间按 UTC：允许数据日比生成时间的 UTC 日期晚一天
  const nextDay = (iso: string) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  it.each(names)('%s 带合规外壳，数据日不晚于生成日', name => {
    const body = JSON.parse(readFileSync(`${dir}/${name}`, 'utf8'))
    const { meta: m, data } = unwrapDataset(body)
    expect(m, name).not.toBeNull()
    expect(m!.asOf, name).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(m!.asOf! <= nextDay(m!.generatedAt), name).toBe(true)
    expect(data, name).toBeTruthy()
  })
  it.each(['lynch.json', 'dcf-prefill.json', 'dcf-auto.json', 'company-index.json', 'company-refs.json'])('%s 分别记录 CN / HK / US 数据日', name => {
    const { meta: m } = unwrapDataset(JSON.parse(readFileSync(`${dir}/${name}`, 'utf8')))
    expect(Object.keys(m?.asOfByMarket ?? {}).sort()).toEqual(['cn', 'hk', 'us'])
  })
})
