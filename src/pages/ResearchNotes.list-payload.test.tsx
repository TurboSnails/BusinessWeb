// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCompanyListPayload, LIST_MARKETS } from '../data/companyListBuild'
import type { CompanyListPayload } from '../data/companyList'
import type { Market } from '../data/companies'
// @ts-ignore 构建插件是 .mjs
import { buildCompanyShard, indexCompanySources, matchShardRequest } from '../../vite-plugins/companyShards.mjs'
// @ts-ignore 构建插件是 .mjs
import { PUBLIC_SLICES } from '../../vite-plugins/publicSlices.mjs'
import { asEarningsCalendar } from '../features/earnings/model'
import { parseEarningsTrack } from '../features/research-hub/earningsTrack'
import { reportDateRows } from '../features/signals/reportFreshness'
import { datasetPayload } from '../utils/datasetEnvelope'

// 公司库列表改读精简载荷（data/list/{market}.json）后，页面文字（列表行、计数、筛选芯片、覆盖说明、行情日期）
// 必须与回退到全量 public/data/{market}.json 时逐字一致；详情页仍读完整数据。

const readJson = (rel: string): unknown => {
  try { return JSON.parse(readFileSync(resolve('public/data', rel), 'utf8')) } catch { return undefined }
}
const json = (data: unknown): Response => {
  const text = JSON.stringify(data)
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => JSON.parse(text), text: async () => text } as unknown as Response
}
const notFound = (): Response => ({ ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({}), text: async () => '{}' }) as unknown as Response

const payloads: Partial<Record<Market, CompanyListPayload>> = {}
const slices = new Map<string, unknown>()
let shardIndex: unknown
let mode: 'slim' | 'full' = 'slim'
let requested: string[] = []

beforeAll(async () => {
  for (const m of LIST_MARKETS) payloads[m] = await buildCompanyListPayload(m, async rel => readJson(rel))
  const read = (file: string) => readJson(file.replace(/^data\//, ''))
  for (const file of ['company-gates.json', 'report-dates.json']) {
    const slice = PUBLIC_SLICES.find((s: { to: string }) => s.to === `data/${file}`)
    slices.set(file, slice.pick(read(slice.from), read, {
      parse: parseEarningsTrack, payload: datasetPayload, calendar: asEarningsCalendar, dates: reportDateRows,
    }))
  }
  shardIndex = indexCompanySources()
}, 60_000)

beforeEach(() => {
  vi.resetModules()
  sessionStorage.clear()
  localStorage.clear()
  requested = []
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const u = String(url)
    requested.push(u)
    const file = u.split('/').at(-1)!
    if (slices.has(file)) return mode === 'slim' ? json(slices.get(file)) : notFound()
    const list = u.match(/data\/list\/([a-z]+)\.json$/)
    if (list) return mode === 'slim' && payloads[list[1] as Market] ? json(payloads[list[1] as Market]) : notFound()
    const shard = matchShardRequest(u)
    if (shard) return json(buildCompanyShard(shardIndex, shard.market, shard.code))
    const data = readJson(u.replace(/^.*?data\//, ''))
    return data === undefined ? notFound() : json(data)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function mount(path: string) {
  const { default: ResearchNotes } = await import('./ResearchNotes')
  const { default: CompanyDetail } = await import('./CompanyDetail')
  const router = createMemoryRouter([
    { path: '/research-notes', element: <ResearchNotes /> },
    { path: '/research-notes/:market/:code', element: <CompanyDetail /> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

/** 加载完成后整页文字（含收起的「更多筛选」芯片计数与覆盖说明） */
async function pageText(path: string, which: 'slim' | 'full', ready: RegExp = /^显示(?:全部 [1-9]\d* 家| \d+ 家，(?:共|已加载) [1-9]\d* 家)/): Promise<string> {
  mode = which
  vi.resetModules()
  await mount(path)
  await waitFor(() => {
    expect(document.querySelector('.rn-list-skel')).toBeNull()
    expect(screen.getAllByText(ready).length).toBeGreaterThan(0)
    // 便宜价卡片最后一句要等小表到了才出；等齐再比，否则比的是快慢
    expect(document.querySelector('.plain-card.hold-height')).toBeNull()
    if (document.querySelector('[data-testid="near-cheap"]')) expect(document.querySelector('[data-testid="near-cheap"]')!.textContent).toMatch(/等得到吗|到价了/)
  }, { timeout: 15_000 })
  const text = document.querySelector('.rn-page')?.textContent ?? ''
  cleanup()
  return text
}

const FULL_FILES = /data\/(us|cn|hk|adr|company-refs|earnings-track|earnings-calendar)\.json$|company-valuations\/|lynch\.json$/

describe('公司库列表：精简载荷与全量回退渲染一致', () => {
  it.each([
    ['沪深默认列表', '/research-notes?tab=companies&m=cn'],
    ['沪深：回避 + 事实已复核', '/research-notes?tab=companies&m=cn&rating=%E5%9B%9E%E9%81%BF&stage=verified'],
    ['标普：低于情景区间', '/research-notes?tab=companies&m=us&vf=below'],
    ['标普：估值待核 + 搜索', '/research-notes?tab=companies&m=us&vf=unreliable&q=a'],
    ['港股：未估值', '/research-notes?tab=companies&m=hk&rating=%E6%9C%AA%E4%BC%B0%E5%80%BC'],
    ['美股非标普：地区分组', '/research-notes?tab=companies&m=adr&grp=%E4%B8%AD%E6%A6%82'],
    ['纳指100（标普 + 非标普 + 纳指新增拼接）', '/research-notes?tab=companies&m=ndx'],
    ['标普覆盖与进度', '/research-notes?tab=companies&m=us&v=overview', /^已有公司研究记录（[1-9]\d* 条）$/],
  ] as [string, string, RegExp?][])('%s', async (_label, path, ready) => {
    const slim = await pageText(path, 'slim', ready)
    const slimRequests = requested
    requested = []
    const full = await pageText(path, 'full', ready)
    expect(slim.length).toBeGreaterThan(500)
    expect(slim).toBe(full)
    // 精简路径不下载全量公司、全量估值和林奇数据
    expect(slimRequests.filter(u => FULL_FILES.test(u))).toEqual([])
    expect(slimRequests.some(u => u.includes('data/list/'))).toBe(true)
    if (!path.includes('v=overview')) {
      for (const file of slices.keys()) expect(slimRequests.filter(u => u.endsWith(file))).toHaveLength(1)
    }
  }, 60_000)

  it('林奇分类视图按需加载林奇数据，其它字段仍来自精简载荷', async () => {
    mode = 'slim'
    await mount('/research-notes?tab=companies&m=cn&v=lynch')
    await waitFor(() => expect(screen.getAllByText('快速增长型').length).toBeGreaterThan(1), { timeout: 15_000 })
    expect(requested.some(u => u.endsWith('data/lynch.json'))).toBe(true)
    expect(requested.filter(u => /data\/cn\.json$|company-valuations\//.test(u))).toEqual([])
  }, 30_000)

  it('导出 JSON 的「综合估值」仍是完整记录：点击时才按市场加载完整估值表', async () => {
    mode = 'slim'
    await mount('/research-notes?tab=companies&m=hk')
    await waitFor(() => expect(screen.getAllByText(/^显示(?:全部 [1-9]\d* 家| \d+ 家，(?:共|已加载) [1-9]\d* 家)/).length).toBeGreaterThan(0), { timeout: 15_000 })
    expect(requested.some(u => u.includes('company-valuations/'))).toBe(false)
    const blobs: Blob[] = []
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x' }, revokeObjectURL: () => {} }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    screen.getByText('导出名单').click()
    screen.getByRole('button', { name: /导出该市场全部/ }).click()
    await waitFor(() => expect(blobs).toHaveLength(1))
    expect(requested.filter(u => u.includes('company-valuations/'))).toEqual(['/data/company-valuations/hk.json'])
    const rows = JSON.parse(await blobs[0].text()) as { 代码: string; 综合估值: Record<string, unknown> | null }[]
    const full = (readJson('company-valuations/hk.json') as { records: Record<string, unknown>[] }).records
    const withValuation = rows.filter(r => r.综合估值)
    expect(withValuation.length).toBeGreaterThan(50)
    for (const r of withValuation) expect(r.综合估值).toEqual(full.find(x => x.code === r.代码))
  }, 30_000)

  it('从精简列表进入详情页，详情仍读完整公司数据（分片）', async () => {
    mode = 'slim'
    const router = await mount('/research-notes?tab=companies&m=us&q=DUK')
    await waitFor(() => expect(screen.getAllByText(/杜克能源/).length).toBeGreaterThan(0), { timeout: 15_000 })
    requested = []
    await router.navigate('/research-notes/us/DUK')
    await waitFor(() => expect(screen.getAllByText('程序化研究页').length).toBeGreaterThan(0), { timeout: 15_000 })
    expect(screen.getAllByText(/Bear/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0)
    expect(requested.some(u => u.endsWith('data/company/us/DUK.json'))).toBe(true)
    expect(requested.some(u => u.includes('data/list/'))).toBe(false)
  }, 30_000)
})
