// 公司库列表精简载荷落盘（vite-plugins/companyList.mjs 的 writeBundle 同一函数）
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LIST_MARKETS, listRelativePath, writeAllCompanyLists } from '../vite-plugins/companyList.mjs'

test('为每个市场写出有效载荷，不带详情字段，且远小于全量 JSON', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'company-list-test-'))
  try {
    const stats = await writeAllCompanyLists(tmp)
    assert.equal(stats.files, LIST_MARKETS.length)
    for (const market of LIST_MARKETS) {
      const payload = JSON.parse(fs.readFileSync(path.join(tmp, listRelativePath(market)), 'utf8'))
      assert.equal(payload.schemaVersion, 1)
      assert.equal(payload.market, market)
      assert.ok(payload.companies.length > 0)
      for (const c of payload.companies) {
        assert.equal(typeof c.code, 'string')
        assert.equal(c.metrics, undefined)
        assert.equal(c.thesis, undefined)
      }
    }
    const cnFull = fs.statSync(new URL('../public/data/cn.json', import.meta.url)).size
    assert.ok(stats.byMarket.cn < cnFull / 3, `cn 列表 ${stats.byMarket.cn} 应远小于 cn.json ${cnFull}`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
