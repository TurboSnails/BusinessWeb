// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company, Market } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { resolveMarket } from './companyCore'
import { normalizeScenarioList } from './scenarioPrice'
// @ts-ignore 构建插件是 .mjs
import { codesForMarket, indexCompanySources, SHARD_MARKETS } from '../../vite-plugins/companyShards.mjs'

// 详情分片里的 resolved 是构建期整市场一次合并的结果；详情页原来的运行时路径是
// resolveMarket(market, { codes: [code] }).merge([分片 company])（只拉该代码所属的分册）。
// 两条路径对每一家公司必须逐字段一致，否则详情页换成读 resolved 后内容会变。

const readJson = async (rel: string): Promise<unknown> => {
  try { return JSON.parse(readFileSync(resolve('public/data', rel), 'utf8')) } catch { return undefined }
}
type ShardIndex = { companies: Map<string, Company> }
const runtimeRow = (row: Company | undefined, market: Market): Company[] => {
  if (!row) return []
  return [row.scenarios?.some(s => typeof s.price === 'string') ? { ...row, scenarios: normalizeScenarioList(row.scenarios, market) } : row]
}

describe('详情分片 resolved 与运行时详情页合并逐字段一致', () => {
  let index: ShardIndex
  const full: Partial<Record<Market, Map<string, Company>>> = {}
  beforeAll(async () => {
    index = indexCompanySources() as ShardIndex
    for (const m of SHARD_MARKETS as Market[]) full[m] = await buildResolvedCompanies(m, readJson)
  }, 60_000)

  // 美股每家都要重新解析约 9 份详情文本（单家 resolveMarket 不缓存），全量约 13s；codes 只影响 A 股分册与 A 股基础行，
  // 美股按代码顺序每 3 家取 1 家（约 170 家）。其余市场仍逐家全量。
  const STRIDE: Partial<Record<Market, number>> = { us: 3 }
  it.each(SHARD_MARKETS as Market[])('%s：逐家（美股抽样）', async market => {
    const resolved = full[market]!
    expect(resolved.size).toBeGreaterThan(5)
    const stride = STRIDE[market] ?? 1
    const codes: string[] = codesForMarket(index, market, resolved.keys()).filter((_: string, i: number) => i % stride === 0)
    let compared = 0
    for (const code of codes) {
      const core = await resolveMarket(market, { codes: [code] })
      const runtime = core.merge(runtimeRow(index.companies.get(`${market}:${code}`), market)).find(c => c.code === code)
      expect(JSON.stringify(resolved.get(code) ?? null), `${market}:${code}`).toBe(JSON.stringify(runtime ?? null))
      compared += 1
    }
    expect(compared).toBe(codes.length)
  }, 60_000)

  it('只有手工研究页的公司（不在补全 JSON 里）也有 resolved：如 us:MSFT、ndx 新增', () => {
    expect(index.companies.has('us:MSFT')).toBe(false)
    expect(full.us!.get('MSFT')?.name).toBe('微软')
    expect(full.ndx!.size).toBeGreaterThan(0)
  })

  it('传 codes 只算这些代码，结果与整市场一致（dev 中间件走这条）', async () => {
    const one = await buildResolvedCompanies('cn', readJson, ['000001'])
    expect([...one.keys()]).toEqual(['000001'])
    expect(JSON.stringify(one.get('000001'))).toBe(JSON.stringify(full.cn!.get('000001')))
    expect(one.get('000001')?.researchReport).toMatch(/^research\/cn-finance-property-industrial-/)
  })
})
