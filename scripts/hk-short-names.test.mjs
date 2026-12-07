import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ahHCodes, mergeHkNames, parseHkNames } from './lib/hk-short-names.mjs'

test('港股简称：解析腾讯行情第 2 项，代码对不上或名称空的跳过', () => {
  const text = 'v_r_hk00177="100~江苏宁沪高速公路~00177~10.730~";\nv_r_hk02202="100~万科企业~02202~1.885~";\nv_r_hk09999="100~~09999~";\nv_r_hk01111="100~错位~02222~";'
  assert.deepEqual([...parseHkNames(text)], [['00177', '江苏宁沪高速公路'], ['02202', '万科企业']])
})

test('港股简称：H 股代码去重排序，非五位代码丢弃', () => {
  assert.deepEqual(ahHCodes({ ah: { rows: [{ hCode: '02202' }, { hCode: '00177' }, { hCode: '00177' }, { hCode: '123' }] } }), ['00177', '02202'])
  assert.deepEqual(ahHCodes({}), [])
})

test('港股简称：合并时名称变了才更新 fetchedAt，未抓到的保留', () => {
  const prev = { '00177': { name: '江苏宁沪高速公路', fetchedAt: 't0' }, '00168': { name: '青岛啤酒股份', fetchedAt: 't0' } }
  const same = mergeHkNames(prev, new Map([['00177', '江苏宁沪高速公路']]), 't1')
  assert.equal(same.changed, false)
  assert.equal(same.names['00177'].fetchedAt, 't0')
  const renamed = mergeHkNames(prev, new Map([['00177', '宁沪高速公路'], ['02202', '万科企业']]), 't1')
  assert.equal(renamed.changed, true)
  assert.deepEqual(Object.keys(renamed.names), ['00168', '00177', '02202'])
  assert.deepEqual(renamed.names['00177'], { name: '宁沪高速公路', fetchedAt: 't1' })
  assert.equal(renamed.names['00168'].fetchedAt, 't0')
})
