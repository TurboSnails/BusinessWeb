import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toHalfWidth, normalizeAlias, issuerKey, normalizeHkCode, normalizeUsTicker, legacyUsCode, cnExchangeOf, cnIndexExchangeOf, cnAssetTypeOf,
  securityId, parseSecurityId, isSecurityId, fromLegacyKey, toVenueKey,
  toEastmoneySecid, toTencentSymbol, toSinaSymbol, toYahooSymbol, vendorIds, fromVendorSymbol,
} from './lib/security-id.mjs'

test('主键：TODO 3.1 列出的五种写法', () => {
  assert.equal(securityId({ market: 'cn', code: '600519' }), 'CN.SH.600519')
  assert.equal(securityId({ market: 'cn', code: '000001' }), 'CN.SZ.000001')
  assert.equal(securityId({ market: 'cn', code: '000001', assetType: 'index' }), 'CN.IDX.SH000001')
  assert.equal(securityId({ market: 'hk', code: '700' }), 'HK.00700')
  assert.equal(securityId({ market: 'us', code: 'BRK.B' }), 'US.BRK-B')
})

test('指数 000001（上证指数）与平安银行 000001 永不撞号', () => {
  const index = securityId({ market: 'CN', code: '000001', assetType: 'index' })
  const stock = securityId({ market: 'CN', code: '000001' })
  assert.notEqual(index, stock)
  assert.equal(parseSecurityId(index).assetType, 'index')
  assert.equal(parseSecurityId(stock).assetType, 'stock')
  // 各数据源写法也分得开
  assert.equal(toEastmoneySecid(index), '1.000001')
  assert.equal(toEastmoneySecid(stock), '0.000001')
  assert.equal(toTencentSymbol(index), 'sh000001')
  assert.equal(toTencentSymbol(stock), 'sz000001')
  assert.equal(toYahooSymbol(index), '000001.SS')
  assert.equal(toYahooSymbol(stock), '000001.SZ')
  assert.equal(fromVendorSymbol('sh000001'), index)
  assert.equal(fromVendorSymbol('sz000001'), stock)
  assert.equal(fromVendorSymbol('1.000001'), index)
  assert.equal(fromVendorSymbol('0.000001'), stock)
  assert.equal(fromVendorSymbol('000001.SS'), index)
  assert.equal(fromVendorSymbol('000001.SZ'), stock)
})

test('A 股交易所归属：主板、科创、创业、北交所、B 股、基金、可转债', () => {
  const cases = { '600519': 'SH', '688981': 'SH', '900901': 'SH', '510300': 'SH', '113050': 'SH', '000001': 'SZ', '300750': 'SZ', '200002': 'SZ', '159915': 'SZ', '123001': 'SZ', '920001': 'BJ', '830799': 'BJ', '430047': 'BJ' }
  for (const [code, ex] of Object.entries(cases)) assert.equal(cnExchangeOf(code), ex, code)
  assert.equal(cnExchangeOf('60051'), null)
  assert.equal(cnExchangeOf('ABCDEF'), null)
  assert.equal(cnIndexExchangeOf('000300'), 'SH')
  assert.equal(cnIndexExchangeOf('399006'), 'SZ')
  assert.equal(cnIndexExchangeOf('930955'), 'CSI')
  assert.equal(cnIndexExchangeOf('H30184'), 'CSI')
  assert.equal(cnIndexExchangeOf('600519'), null)
  assert.equal(cnAssetTypeOf('510300'), 'fund')
  assert.equal(cnAssetTypeOf('123001'), 'bond')
  assert.equal(cnAssetTypeOf('600519'), 'stock')
})

test('代码规范化：港股补零、美股类别股分隔符、全角', () => {
  for (const s of ['700', '0700', '00700', '0700.HK', 'hk00700', 'HK700', '０７００']) assert.equal(normalizeHkCode(s), '00700', s)
  assert.equal(normalizeHkCode('AAPL'), null)
  for (const s of ['BRK.B', 'brk-b', 'BRK/B', 'BRK_B', 'ＢＲＫ．Ｂ']) assert.equal(normalizeUsTicker(s), 'BRK-B', s)
  assert.equal(normalizeUsTicker('BRK.'), null)
  assert.equal(normalizeUsTicker('1ABC'), null)
  assert.equal(legacyUsCode('BRK-B'), 'BRK.B')
})

test('主键解析与校验', () => {
  assert.deepEqual(parseSecurityId('CN.SH.600519'), { id: 'CN.SH.600519', market: 'CN', assetType: 'stock', exchange: 'SH', code: '600519' })
  assert.deepEqual(parseSecurityId('CN.IDX.CSI930955'), { id: 'CN.IDX.CSI930955', market: 'CN', assetType: 'index', exchange: 'CSI', code: '930955' })
  assert.deepEqual(parseSecurityId('US.IDX.NDX'), { id: 'US.IDX.NDX', market: 'US', assetType: 'index', exchange: null, code: 'NDX' })
  assert.deepEqual(parseSecurityId('US.IDX'), { id: 'US.IDX', market: 'US', assetType: 'stock', exchange: null, code: 'IDX' })
  assert.equal(parseSecurityId('CN.SH.000001'), null, '交易所与代码不符')
  assert.equal(parseSecurityId('CN.IDX.SZ000001'), null)
  assert.equal(parseSecurityId('US.BRK.B'), null, '美股主键不含点号')
  assert.equal(parseSecurityId('HK.700'), null)
  assert.equal(isSecurityId('HK.00700'), true)
  assert.equal(securityId({ market: 'jp', code: '7203' }), null)
  assert.equal(securityId({ market: 'cn', code: '600519', assetType: 'index' }), null)
})

test('旧键：ndx 只是纳指成分，不是市场；us / ndx / adr 同一代码落到同一主键', () => {
  assert.deepEqual(fromLegacyKey('ndx:HONA'), { id: 'US.HONA', legacyMarket: 'ndx', memberships: ['US.IDX.NDX'] })
  assert.equal(fromLegacyKey('us:HONA').id, fromLegacyKey('ndx:HONA').id)
  assert.equal(fromLegacyKey('adr:TSM').id, 'US.TSM')
  assert.equal(fromLegacyKey('us:TSM').id, 'US.TSM')
  assert.equal(fromLegacyKey('us:BRK.B').id, 'US.BRK-B')
  assert.equal(fromLegacyKey('hk:700').id, 'HK.00700')
  assert.equal(fromLegacyKey('cn:000001').id, 'CN.SZ.000001')
  assert.equal(fromLegacyKey('xx:1'), null)
  assert.equal(fromLegacyKey('cn:12345'), null)
  assert.equal(toVenueKey('US.BRK-B'), 'us:BRK.B')
  assert.equal(toVenueKey('HK.00700'), 'hk:00700')
  assert.equal(toVenueKey('CN.IDX.SH000001'), null)
})

test('各数据源代码：个股', () => {
  assert.deepEqual(vendorIds('CN.SH.600519'), { em: '1.600519', tencent: 'sh600519', sina: 'sh600519', yahoo: '600519.SS' })
  assert.deepEqual(vendorIds('CN.BJ.920001'), { em: '0.920001', tencent: 'bj920001', sina: 'bj920001', yahoo: '920001.BJ' })
  assert.deepEqual(vendorIds('HK.00700'), { em: '116.00700', tencent: 'hk00700', sina: 'hk00700', yahoo: '0700.HK' })
  assert.equal(toYahooSymbol('HK.09988'), '9988.HK')
  assert.equal(toYahooSymbol('HK.00001'), '0001.HK')
  assert.deepEqual(vendorIds('US.BRK-B', { usExchange: 'NYSE' }), { em: '106.BRK_B', tencent: 'usBRK.B', sina: 'gb_brk.b', yahoo: 'BRK-B' })
  assert.equal(toEastmoneySecid('US.AAPL', { usExchange: 'NASDAQ' }), '105.AAPL')
  assert.equal(toEastmoneySecid('US.AAPL'), null, '交易所未知时不猜')
  // 旧键与对象写法同样可用
  assert.equal(toTencentSymbol('cn:600519'), 'sh600519')
  assert.equal(toYahooSymbol({ market: 'hk', code: '700' }), '0700.HK')
  assert.equal(toTencentSymbol('not-a-code!'), null)
  assert.equal(toSinaSymbol('US.BF-B'), 'gb_bf.b')
})

test('各数据源代码：指数', () => {
  assert.deepEqual(vendorIds('CN.IDX.SZ399006'), { em: '0.399006', tencent: 'sz399006', sina: 'sz399006', yahoo: '399006.SZ' })
  assert.deepEqual(vendorIds('CN.IDX.CSI930955'), { em: '2.930955', tencent: null, sina: null, yahoo: null })
  assert.deepEqual(vendorIds('HK.IDX.HSI'), { em: '100.HSI', tencent: 'hkHSI', sina: 'hkHSI', yahoo: '^HSI' })
  assert.equal(toYahooSymbol('US.IDX.SPX'), '^GSPC')
  assert.equal(toYahooSymbol('US.IDX.UNKNOWN'), null)
})

test('数据源代码 → 主键：往返一致', () => {
  const ids = ['CN.SH.600519', 'CN.SZ.000001', 'CN.BJ.920001', 'CN.SH.510300', 'CN.IDX.SH000300', 'CN.IDX.SZ399001', 'HK.00700', 'HK.IDX.HSI', 'US.IDX.NDX']
  for (const id of ids) for (const [vendor, sym] of Object.entries(vendorIds(id))) if (sym) assert.equal(fromVendorSymbol(sym), id, `${vendor} ${sym}`)
  for (const sym of ['106.BRK_B', 'usBRK.B', 'gb_brk.b', 'BRK-B', 'BRK.B']) assert.equal(fromVendorSymbol(sym), 'US.BRK-B', sym)
  assert.equal(fromVendorSymbol('2.930955'), 'CN.IDX.CSI930955')
  assert.equal(fromVendorSymbol('rt_hk00700'), 'HK.00700')
  assert.equal(fromVendorSymbol('600519.SH'), 'CN.SH.600519')
  assert.equal(fromVendorSymbol('SH600519'), 'CN.SH.600519')
  assert.equal(fromVendorSymbol('600519'), 'CN.SH.600519')
  assert.equal(fromVendorSymbol('700'), 'HK.00700')
  assert.equal(fromVendorSymbol('CN.SZ.000001'), 'CN.SZ.000001')
  assert.equal(fromVendorSymbol('1.300750'), null, '东财市场号与代码交易所不符')
  assert.equal(fromVendorSymbol('sh000002x'), null)
  assert.equal(fromVendorSymbol('^XYZ'), null)
  assert.equal(fromVendorSymbol(''), null)
})

test('别名与发行人归并键', () => {
  assert.equal(toHalfWidth('ＡＢＣ１２３　（Ｗ）'), 'ABC123 (W)')
  assert.equal(normalizeAlias('  alibaba   group '), 'ALIBABA GROUP')
  assert.equal(issuerKey('阿里巴巴-W'), issuerKey('阿里巴巴'))
  assert.equal(issuerKey('百度集团-SW'), '百度集团')
  assert.equal(issuerKey('紫金矿业(五百)'), '紫金矿业')
  assert.equal(issuerKey('谷歌-A'), issuerKey('谷歌-C'))
  assert.equal(issuerKey('*ST 某某股份有限公司'), '某某')
  assert.equal(issuerKey('中芯国际-U'), '中芯国际')
  assert.equal(issuerKey('ＷＥＲＩＤＥ－Ｗ'), 'WERIDE')
})
