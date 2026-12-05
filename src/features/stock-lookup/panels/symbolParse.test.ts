// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// 个股查询页「本站研究页」链接：改读 ⌘K 搜索索引（company-index.json），不再整套加载公司库
const index = JSON.parse(readFileSync(resolve('public/data/company-index.json'), 'utf8'))

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const text = String(url).endsWith('company-index.json') ? JSON.stringify(index) : '{}'
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => JSON.parse(text), text: async () => text } as unknown as Response
  }))
})

describe('findResearchPath', () => {
  it('美股按 us → adr → ndx 找；港股忽略前导零；沪深精确；找不到为 null', async () => {
    const { findResearchPath } = await import('./symbolParse')
    const pick = (m: string) => (index.items as { c: string; m: string }[]).find(x => x.m === m)!
    const us = pick('us'), adr = pick('adr'), hk = pick('hk'), cn = pick('cn'), ndx = pick('ndx')
    expect(await findResearchPath(us.c)).toMatch(new RegExp(`/us/${us.c}$`))
    expect(await findResearchPath(adr.c)).toMatch(new RegExp(`/adr/${adr.c}$`))
    expect(await findResearchPath(ndx.c)).toMatch(new RegExp(`/ndx/${ndx.c}$`))
    expect(await findResearchPath(`hk${Number(hk.c)}`)).toMatch(new RegExp(`/hk/${hk.c}$`))
    expect(await findResearchPath(`${cn.c.startsWith('6') ? 'sh' : 'sz'}${cn.c}`)).toMatch(new RegExp(`/cn/${cn.c}$`))
    expect(await findResearchPath('ZZZZZ')).toBeNull()
    expect(await findResearchPath('not a symbol')).toBeNull()
    // 只请求搜索索引，不请求全量公司库
    const urls = vi.mocked(fetch).mock.calls.map(([u]) => String(u))
    expect(urls.every(u => u.endsWith('company-index.json'))).toBe(true)
  })
})
