import { test } from 'node:test'
import assert from 'node:assert/strict'
import { namePinyin, toIndex, toRefs, serialize } from './build-company-index.mjs'

test('namePinyin：首字母与无声调全拼', () => {
  assert.deepEqual(namePinyin('腾讯控股'), { p: 'txkg', q: 'tengxunkonggu' })
  assert.deepEqual(namePinyin('贵州茅台'), { p: 'gzmt', q: 'guizhoumaotai' })
})

test('namePinyin：常见金融公司名的多音字', () => {
  assert.deepEqual(namePinyin('招商银行'), { p: 'zsyh', q: 'zhaoshangyinhang' })
  assert.deepEqual(namePinyin('重庆啤酒'), { p: 'cqpj', q: 'chongqingpijiu' })
  assert.deepEqual(namePinyin('长江电力'), { p: 'cjdl', q: 'changjiangdianli' })
  assert.deepEqual(namePinyin('中国平安'), { p: 'zgpa', q: 'zhongguopingan' })
  assert.equal(namePinyin('三一重工').q, 'sanyizhonggong')
  assert.equal(namePinyin('成都银行').p, 'cdyh')
  assert.equal(namePinyin('都福').q, 'dufu')
  assert.equal(namePinyin('厦钨新能').p, 'xwxn')
  assert.equal(namePinyin('藏格矿业').p, 'zgky')
})

test('namePinyin：保留英文字母数字，去掉 *ST 与符号；无汉字返回 null', () => {
  assert.deepEqual(namePinyin('万科A'), { p: 'wka', q: 'wankea' })
  assert.deepEqual(namePinyin('阿里巴巴-W'), { p: 'albbw', q: 'alibabaw' })
  assert.deepEqual(namePinyin('*ST华微'), { p: 'hw', q: 'huawei' })
  assert.equal(namePinyin('Arista Networks'), null)
  assert.equal(namePinyin(''), null)
})

test('toIndex 只给含汉字的名称加 p/q，输出字节稳定', () => {
  const rows = [
    { c: '00700', n: '腾讯控股', m: 'hk', s: '软件服务' },
    { c: 'ANET', n: 'Arista Networks', m: 'us', s: '信息技术' },
  ]
  const items = toIndex(rows)
  assert.deepEqual(items, [
    { c: '00700', n: '腾讯控股', m: 'hk', s: '软件服务', p: 'txkg', q: 'tengxunkonggu' },
    { c: 'ANET', n: 'Arista Networks', m: 'us', s: '信息技术' },
  ])
  assert.equal(serialize(items), serialize(toIndex(rows)))
})

test('toRefs 写出复核日期和便宜价；情景不全就不写', () => {
  const refs = toRefs([
    { c: '601899', n: '紫金矿业', m: 'cn', w: { d: '2026-12-24', low: 18.7, base: 33.6 } },
    { c: 'A', n: '缺基准', m: 'us', w: { d: '2026-12-24', low: 10 } },
    { c: 'B', n: '没有日期', m: 'us', w: { low: 10, base: 20 } },
  ])
  assert.deepEqual(refs['cn:601899'].w, { d: '2026-12-24', g: 23.67 })
  assert.equal('w' in refs['us:A'], false)
  assert.equal('w' in refs['us:B'], false)
})

test('toRefs 保留可靠性布尔值，省略未知值', () => {
  assert.deepEqual(toRefs([
    { c: 'NVDA', n: '英伟达', m: 'us', v: false },
    { c: 'AAPL', n: '苹果', m: 'us', v: true },
    { c: 'OLD', n: '旧记录', m: 'us' },
    { c: 'OTHER', n: '非布尔值', m: 'us', v: 'false' },
  ]), {
    'us:NVDA': { n: '英伟达', v: false },
    'us:AAPL': { n: '苹果', v: true },
    'us:OLD': { n: '旧记录' },
    'us:OTHER': { n: '非布尔值' },
  })
})
