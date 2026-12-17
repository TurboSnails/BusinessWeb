import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUNDLE, PUBLIC_DIR, validateBundle } from '../scripts/index-panorama-sync.mjs'
import {
  RETURN_BENCHMARK_IDS,
  RETURN_BENCHMARK_SPECS,
  buildAllReturnBenchmarks,
  buildReturnBenchmarkPayload,
  defaultBundlePath,
  extractClosePrices,
  matchReturnBenchmarkRequest,
  pickIndexByCodeAndName,
  readablePriceSource,
  returnBenchmarkFileName,
  returnBenchmarkRelativePath,
  returnBenchmarksPlugin,
  writeAllReturnBenchmarks,
} from './returnBenchmarks.mjs'

const bundleText = fs.readFileSync(defaultBundlePath, 'utf8')

describe('白名单与路径', () => {
  it('五个基准 id 固定，文件名不允许任意拼接', () => {
    expect(RETURN_BENCHMARK_IDS).toEqual(['csi300', 'csi500', 'chinext', 'spx', 'ixic'])
    expect(returnBenchmarkFileName('csi300')).toBe('return-benchmark-csi300.json')
    expect(returnBenchmarkRelativePath('spx')).toBe('data/return-benchmark-spx.json')
    expect(() => returnBenchmarkFileName('sse')).toThrow(/未知/)
    expect(() => returnBenchmarkFileName('../x')).toThrow(/未知/)
  })

  it('matchReturnBenchmarkRequest 认根路径与 Pages base，拒非白名单', () => {
    expect(matchReturnBenchmarkRequest('/data/return-benchmark-csi300.json')).toEqual({ id: 'csi300' })
    expect(matchReturnBenchmarkRequest('/BusinessWeb/data/return-benchmark-ixic.json?x=1')).toEqual({ id: 'ixic' })
    expect(matchReturnBenchmarkRequest('/data/return-benchmark-nope.json')).toBeNull()
    expect(matchReturnBenchmarkRequest('/data/fx.json')).toBeNull()
    expect(matchReturnBenchmarkRequest('/data/return-benchmark-csi300.txt')).toBeNull()
  })
})

describe('抽取与错配防护', () => {
  it('extractClosePrices 跳过空值，拒坏价/乱序/长度错', () => {
    const ok = extractClosePrices({
      d: ['2020-01-10', '2020-01-11', '2020-01-13'],
      price: [100, null, 102],
    })
    expect(ok).toEqual({
      prices: [['2020-01-10', 100], ['2020-01-13', 102]],
      skipped: 1,
    })
    expect(() => extractClosePrices({ d: ['2020-01-10'], price: [0] })).toThrow(/价格无效/)
    expect(() => extractClosePrices({ d: ['2020-01-11', '2020-01-10'], price: [1, 2] })).toThrow(/升序/)
    expect(() => extractClosePrices({ d: ['2020-01-10'], price: [1, 2] })).toThrow(/长度/)
  })

  it('pickIndexByCodeAndName 必须代码与名称同时命中', () => {
    const indices = [
      { code: '000300.SH', name: '沪深300', d: ['2020-01-10'], price: [1] },
      { code: '000300.SH', name: '假名', d: ['2020-01-10'], price: [2] },
    ]
    expect(pickIndexByCodeAndName(indices, '000300.SH', '沪深300').name).toBe('沪深300')
    expect(() => pickIndexByCodeAndName(indices, '000300.SH', '中证500')).toThrow(/找不到/)
    expect(() => pickIndexByCodeAndName(indices, '000905.SH', '沪深300')).toThrow(/找不到/)
  })
})

describe('真实 data-bundle', () => {
  it('validateBundle 可解且五只基准非空点位齐全', () => {
    const { data, errors } = validateBundle(bundleText)
    expect(errors).toEqual([])
    expect(data.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    const all = buildAllReturnBenchmarks(bundleText)
    for (const spec of RETURN_BENCHMARK_SPECS) {
      const payload = all[spec.id]
      expect(payload.id).toBe(spec.id)
      expect(payload.code).toBe(spec.code)
      expect(payload.name).toBe(spec.name)
      expect(payload.currency).toBe(spec.currency)
      expect(payload.prices.length).toBeGreaterThan(1000)
      expect(payload.prices[0][0] <= payload.prices.at(-1)[0]).toBe(true)
      expect(payload.source).toMatch(/未标注|未验证|腾讯/)
      expect(payload.asOf).toBe(data.asOf)
    }

    // 沪深300：2020-01-11 等周六空点被剔除
    const csi = all.csi300
    expect(csi.prices.some(([d]) => d === '2020-01-11')).toBe(false)
    const raw = data.indices.find(i => i.code === '000300.SH')
    expect(csi.skipped + csi.prices.length).toBe(raw.d.length)
    expect(csi.prices[0]).toEqual(['2005-01-04', 982.794])
    expect(csi.prices.at(-1)?.[0] <= data.asOf).toBe(true)
    expect(csi.prices.length).toBeGreaterThan(5000)

    expect(all.spx.currency).toBe('USD')
    expect(all.ixic.name).toBe('纳斯达克综指')
  })

  it('错名不生成载荷', () => {
    const { data } = validateBundle(bundleText)
    expect(() => buildReturnBenchmarkPayload(data, { id: 'csi300', code: '000300.SH', name: '上证指数', currency: 'CNY' }))
      .toThrow(/找不到/)
  })

  it('readablePriceSource 保留未核字样', () => {
    const { data } = validateBundle(bundleText)
    const series = pickIndexByCodeAndName(data.indices, '000300.SH', '沪深300')
    expect(readablePriceSource(series)).toMatch(/未标注|未验证/)
  })
})

describe('落盘与插件', () => {
  let tmp
  afterEach(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('writeAllReturnBenchmarks 只写白名单文件', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'return-bench-'))
    const stats = writeAllReturnBenchmarks(tmp)
    expect(stats.files.sort()).toEqual(RETURN_BENCHMARK_IDS.map(id => `data/return-benchmark-${id}.json`).sort())
    const csi = JSON.parse(fs.readFileSync(path.join(tmp, 'data/return-benchmark-csi300.json'), 'utf8'))
    expect(csi.id).toBe('csi300')
    expect(csi.prices.length).toBeGreaterThan(5000)
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'data'))).toBe(false)
  })

  it('插件中间件：白名单 200，任意名不拦截', () => {
    const plugin = returnBenchmarksPlugin({ bundlePath: path.join(PUBLIC_DIR, BUNDLE) })
    let handler
    plugin.configureServer({
      middlewares: { use: fn => { handler = fn } },
      config: { logger: { error: () => {} } },
    })
    const run = (url) => new Promise(resolve => {
      const res = {
        statusCode: 0,
        headers: {},
        setHeader(k, v) { this.headers[k] = v },
        end(body) { resolve({ status: this.statusCode, body }) },
      }
      handler({ url }, res, () => resolve({ status: 'next' }))
    })
    return Promise.all([
      run('/data/return-benchmark-csi300.json').then(r => {
        expect(r.status).toBe(200)
        const body = JSON.parse(r.body)
        expect(body.id).toBe('csi300')
        expect(body.prices.length).toBeGreaterThan(5000)
      }),
      run('/BusinessWeb/data/return-benchmark-spx.json').then(r => {
        expect(r.status).toBe(200)
        expect(JSON.parse(r.body).code).toBe('SPX.US')
      }),
      run('/data/return-benchmark-evil.json').then(r => {
        expect(r).toEqual({ status: 'next' })
      }),
    ])
  })
})
