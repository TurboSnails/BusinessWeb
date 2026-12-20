// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Company, Market } from '../data/companies'
import { buildResolvedCompanies } from '../data/companyShardBuild'
// @ts-ignore 构建插件是 .mjs
import { buildCompanyShard, indexCompanySources, matchShardRequest } from '../../vite-plugins/companyShards.mjs'

// 详情页读构建期合并好的分片（resolved）后，整页文字必须与运行时用 companyCore 合并逐字一致，
// 且这条路径不加载 companyCore（companyCore 一被加载就抛错）。

const readJson = (rel: string): unknown => {
  try { return JSON.parse(readFileSync(resolve('public/data', rel), 'utf8')) } catch { return undefined }
}
const json = (data: unknown): Response => {
  const text = JSON.stringify(data)
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => JSON.parse(text), text: async () => text } as unknown as Response
}
const notFound = (): Response => ({ ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({}), text: async () => '{}' }) as unknown as Response

const CASES: [string, Market, string][] = [
  ['A 股金融分册', 'cn', '000001'],
  ['A 股补全公司', 'cn', '600519'],
  ['标普手工研究页（不在补全 JSON）', 'us', 'MSFT'],
  ['标普补全公司', 'us', 'ACN'],
  ['港股', 'hk', '00700'],
  ['美股非标普', 'adr', 'TSM'],
  ['纳指新增', 'ndx', 'ALNY'],
]

let shardIndex: unknown
const resolvedBy: Partial<Record<Market, Map<string, Company>>> = {}
let withResolved = true
let requested: string[] = []

beforeAll(async () => {
  shardIndex = indexCompanySources()
  for (const m of new Set(CASES.map(c => c[1]))) resolvedBy[m] = await buildResolvedCompanies(m, async rel => readJson(rel))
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
    const shard = matchShardRequest(u)
    if (shard) {
      const resolved = withResolved ? resolvedBy[shard.market as Market]?.get(shard.code) ?? null : null
      const payload = buildCompanyShard(shardIndex, shard.market, shard.code, resolved)
      return json(withResolved ? payload : { ...payload, resolved: undefined })
    }
    const data = readJson(u.replace(/^.*?data\//, ''))
    return data === undefined ? notFound() : json(data)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.doUnmock('../data/companyCore') })

async function detailText(market: Market, code: string, resolvedMode: boolean): Promise<string> {
  withResolved = resolvedMode
  vi.resetModules()
  if (resolvedMode) vi.doMock('../data/companyCore', () => { throw new Error('resolved 分片路径不应加载 companyCore') })
  else vi.doUnmock('../data/companyCore')
  const { default: CompanyDetail } = await import('./CompanyDetail')
  const router = createMemoryRouter([{ path: '/research-notes/:market/:code', element: <CompanyDetail /> }], { initialEntries: [`/research-notes/${market}/${code}`] })
  render(<RouterProvider router={router} />)
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0), { timeout: 15_000 })
  // 估值在下一微任务挂上；等页面文字稳定，且没有区块仍在加载。
  // 财报预期等区块各自异步读数据，取数加校验可能超过一个轮询间隔（companyCore 路径实测约 320ms），
  // 只看「两次轮询文字相同」会在「加载中…」时提前截取。
  let text = ''
  await waitFor(() => {
    const next = document.body.textContent ?? ''
    const stable = next.length > 300 && next === text && !next.includes('加载中')
    text = next
    expect(stable).toBe(true)
  }, { timeout: 15_000, interval: 300 })
  cleanup()
  return text
}

describe('详情页：resolved 分片与 companyCore 运行时合并渲染一致', () => {
  it.each(CASES)('%s（%s:%s）', async (_label, market, code) => {
    expect(resolvedBy[market]!.get(code), `${market}:${code} 应有 resolved`).toBeTruthy()
    const fast = await detailText(market, code, true)
    const fastRequests = requested
    requested = []
    const slow = await detailText(market, code, false)
    expect(fast).toContain(resolvedBy[market]!.get(code)!.name)
    expect(fast).toBe(slow)
    // resolved 路径不下载全市场补全 JSON
    expect(fastRequests.filter(u => /data\/(us|cn|hk|adr)\.json$/.test(u))).toEqual([])
  }, 60_000)
})
