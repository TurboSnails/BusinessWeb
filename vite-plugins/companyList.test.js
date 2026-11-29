import { describe, expect, it } from 'vitest'
import { matchListRequest } from './companyList.mjs'

// 落盘（esbuild 打包 + 执行）在 scripts/company-list.test.mjs 用 node:test 跑：jsdom 环境下 esbuild 无法启动
describe('companyList 插件', () => {
  it('matchListRequest 识别路径并忽略 SPA 前缀与查询串', () => {
    expect(matchListRequest('/data/list/cn.json')).toEqual({ market: 'cn' })
    expect(matchListRequest('/BusinessWeb/data/list/ndx.json?t=1')).toEqual({ market: 'ndx' })
    expect(matchListRequest('/data/list/xx.json')).toBeNull()
    expect(matchListRequest('/data/cn.json')).toBeNull()
    expect(matchListRequest('/data/company/cn/600519.json')).toBeNull()
  })
})
