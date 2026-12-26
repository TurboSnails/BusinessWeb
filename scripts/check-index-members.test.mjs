import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { membershipAlert, publishedCodes, reviewDay } from './check-index-members.mjs'
import { parseNdxCodes } from './lib/finra-universe.mjs'
import { NDX_MEMBERS, SPX_MEMBERS, aggregateMembers } from '../server/indexes.mjs'
import { parseCsv } from './refresh-sp500-membership.mjs'
import cn from '../src/data/csi-members.json' with { type: 'json' }

test('检查换入换出、来源中断和季度生效日', () => {
  assert.equal(reviewDay('2026-12-18', 'us'), '2026-09-21')
  assert.equal(reviewDay('2026-12-22', 'us'), '2026-12-21')
  assert.equal(reviewDay('2026-12-22', 'cn'), '2026-12-14')
  assert.equal(reviewDay('2026-12-22', 'hk'), '2026-12-07')
  assert.match(membershipAlert('指数', ['A'], ['B'], '2026-12-24', '2026-12-21'), /缺少 B。多出 A/)
  assert.ok(membershipAlert('指数', ['A'], null, '2026-12-08', '2026-12-21'))
  assert.equal(membershipAlert('指数', ['A'], null, '2026-12-24', '2026-12-21'), null)
})

test('研究页、扫描、估值读取同一份证券名单，双股类只算一次市值', () => {
  const file = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  assert.deepEqual(parseNdxCodes(file('src/data/ndx100.ts')), NDX_MEMBERS)
  assert.deepEqual(JSON.parse(file('public/data/sp500-members.json')).symbols, SPX_MEMBERS)
  const { indexes } = JSON.parse(file('public/data/index-history.json'))
  assert.deepEqual(publishedCodes(indexes.spx).sort(), [...SPX_MEMBERS].sort())
  assert.deepEqual(publishedCodes(indexes.ndx).sort(), [...NDX_MEMBERS].sort())
  for (const key of ['csi300', 'csi500']) {
    assert.deepEqual(publishedCodes(indexes[key]).map(s => s.split('.')[0]).sort(), cn[key].rows.map(([code]) => code).sort())
  }
  assert.equal(cn.csi300.rows.length, 300)
  assert.equal(cn.csi500.rows.length, 500)
  const quotes = new Map(['GOOG', 'GOOGL'].map(code => [code, { code, mcap: 100, fwd: 10, ttm: 20 }]))
  const { agg } = aggregateMembers('ndx', quotes, '2026-12-24')
  assert.equal(agg.total, 101)
  assert.equal(agg.quoted, 2)
  assert.equal(agg.fwdCount, 1)
  assert.ok(agg.membership.source.startsWith('https://'))
})

test('DCF 预填库中已有报价的公司使用当期分组', async () => {
  const { loadUniverse } = await import('./dcf-prefill.mjs')
  const current = new Map((await loadUniverse()).map(r => [r.market + ':' + r.code, r.groups]))
  const published = JSON.parse(readFileSync(new URL('../public/data/dcf-prefill.json', import.meta.url)))
  for (const r of published.items.filter(r => r.m === 'us')) {
    assert.equal(r.g.includes('纳指100'), current.get('us:' + r.c)?.includes('纳指100') ?? false, r.c)
  }
})

test('标普股份类别分开列，同一发行人只算一家公司', () => {
  const rows = parseCsv('Symbol,Security,CIK\nGOOG,Alphabet,1652044\nGOOGL,Alphabet,1652044\nGM,General Motors,1467858')
  assert.equal(rows.length, 3)
  assert.equal(new Set(rows.map(row => row.issuer)).size, 2)
})
