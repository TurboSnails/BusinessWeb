import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCatalog, SUM_SLACK } from './catalog'

const etf = JSON.parse(readFileSync(resolve('public/data/tech-etf-compare.json'), 'utf8'))
const companies = JSON.parse(readFileSync(resolve('public/data/company-index.json'), 'utf8'))

const companiesMini = {
  asOf: '2026-01-15',
  items: [
    { c: 'AAPL', n: '苹果', m: 'us', s: '信息技术' },
    { c: 'GOOGL', n: '谷歌-A', m: 'us', s: '通信服务' },
    { c: 'GOOG', n: '谷歌-C', m: 'us', s: '通信服务' },
    { c: 'TSM', n: '台积电', m: 'adr', s: '信息技术' },
    { c: 'ALNY', n: 'Alnylam', m: 'ndx', s: '医疗保健' },
    { c: '00700', n: '腾讯', m: 'hk', s: '软件服务' },
    { c: '600519', n: '茅台', m: 'cn', s: '主要消费' },
    { c: 'NOSEC', n: '无行业', m: 'us' },
  ],
}

describe('buildCatalog 稳健性', () => {
  it('非法输入得到空目录', () => {
    const empty = buildCatalog(null, null)
    expect(empty.funds.size).toBe(0)
    expect(empty.sectorAsOf).toBeNull()
    expect(empty.security('AAPL', 'USD')).toBeUndefined()
    expect(buildCatalog({}, {}).funds.size).toBe(0)
    expect(buildCatalog({ holdings: null }, { items: 'x' }).funds.size).toBe(0)
  })

  it('公司：USD 合 us/ndx/adr + issuerKey；HKD 五码；CNY 六码；市场隔离', () => {
    const cat = buildCatalog({ holdings: {} }, companiesMini)
    expect(cat.sectorAsOf).toBe('2026-01-15')
    expect(cat.security('AAPL', 'USD')).toMatchObject({ key: 'us:AAPL', symbol: 'AAPL', name: '苹果', sector: '信息技术' })
    expect(cat.security('GOOG', 'USD')?.key).toBe('us:GOOGL')
    expect(cat.security('GOOGL', 'USD')?.key).toBe('us:GOOGL')
    expect(cat.security('TSM', 'USD')?.name).toBe('台积电')
    expect(cat.security('ALNY', 'USD')?.sector).toBe('医疗保健')
    expect(cat.security('700', 'HKD')).toMatchObject({ key: 'hk:00700', symbol: '00700', name: '腾讯' })
    expect(cat.security('00700', 'HKD')?.key).toBe('hk:00700')
    expect(cat.security('700.HK', 'HKD')?.name).toBe('腾讯')
    expect(cat.security('600519', 'CNY')).toMatchObject({ key: 'cn:600519', symbol: '600519', name: '茅台' })
    expect(cat.security('600519.SS', 'CNY')?.name).toBe('茅台')
    expect(cat.security('600519.SZ', 'CNY')).toBeUndefined()
    expect(cat.security('600519.SH', 'CNY')?.name).toBe('茅台')
    // 市场隔离：港股代码不当成美股，美股不当成 A 股
    expect(cat.security('00700', 'USD')).toBeUndefined()
    expect(cat.security('AAPL', 'HKD')).toBeUndefined()
    expect(cat.security('600519', 'USD')).toBeUndefined()
    expect(cat.security('NOSEC', 'USD')?.sector).toBeNull()
  })

  it('错码：不剥离杂字符误绑；短 A 股不补；冲突后缀拒绝', () => {
    const cat = buildCatalog({ holdings: {} }, companiesMini)
    // 禁止去掉非数字字符误绑
    expect(cat.security('70A0', 'HKD')).toBeUndefined()
    expect(cat.security('70-0', 'HKD')).toBeUndefined()
    expect(cat.security('hk700', 'HKD')).toBeUndefined()
    expect(cat.security('60A519', 'CNY')).toBeUndefined()
    expect(cat.security('600,519', 'CNY')).toBeUndefined()
    expect(cat.security('600-519', 'CNY')).toBeUndefined()
    // A 股只认恰好六位，短码不补成 600519
    expect(cat.security('519', 'CNY')).toBeUndefined()
    expect(cat.security('0519', 'CNY')).toBeUndefined()
    expect(cat.security('000519', 'CNY')).toBeUndefined()
    // 港股超过 5 位数字拒绝
    expect(cat.security('000700', 'HKD')).toBeUndefined()
    // 冲突市场后缀
    expect(cat.security('700.SS', 'HKD')).toBeUndefined()
    expect(cat.security('700.SZ', 'HKD')).toBeUndefined()
    expect(cat.security('00700.SH', 'HKD')).toBeUndefined()
    expect(cat.security('600519.HK', 'CNY')).toBeUndefined()
    expect(cat.security('00700.HK', 'CNY')).toBeUndefined()
  })

  it('基金：all 优先于 top；只要原始代码；不补未披露权重；类别股合并', () => {
    const cat = buildCatalog(
      {
        holdings: {
          QQQ: {
            asOf: '2026-01-10',
            top: [
              { ticker: 'AAPL', name: 'Apple', weight: 0.1 },
              { ticker: 'GOOGL', name: 'Alphabet A', weight: 0.05 },
            ],
            all: [
              ['AAPL', 0.4],
              ['GOOGL', 0.1],
              ['GOOG', 0.1],
              ['ZZZZ', 0.05],
            ],
          },
          QQQM: {
            asOf: '2026-01-10',
            top: [{ ticker: 'AAPL', name: 'Apple', weight: 0.2 }],
          },
        },
      },
      companiesMini,
    )
    expect([...cat.funds.keys()].sort()).toEqual(['QQQ', 'QQQM'])
    const qqq = cat.funds.get('QQQ')!
    expect(qqq.full).toBe(true)
    expect(qqq.asOf).toBe('2026-01-10')
    const goog = qqq.members.find(m => m.security.key === 'us:GOOGL')!
    expect(goog.weight).toBeCloseTo(0.2, 12)
    expect(qqq.members.find(m => m.security.symbol === 'AAPL')!.weight).toBeCloseTo(0.4, 12)
    // ZZZZ 不在指数：按持仓身份收录，行业 null
    expect(qqq.members.find(m => m.security.symbol === 'ZZZZ')).toMatchObject({
      weight: 0.05,
      security: { key: 'us:ZZZZ', sector: null },
    })
    // 不把权重补到 1
    expect(qqq.members.reduce((s, m) => s + m.weight, 0)).toBeCloseTo(0.65, 12)
    expect(cat.funds.get('QQQM')!.full).toBe(false)
    // 不注册同指数替代（无 VOO/IVV）
    expect(cat.funds.has('VOO')).toBe(false)
  })

  it('拒绝坏日期、重复代码、单笔异常、合计明显超额；舍入超额归一', () => {
    const base = {
      BADDATE: { asOf: '2026-13-40', top: [{ ticker: 'AAPL', name: 'A', weight: 0.1 }] },
      DUP: {
        asOf: '2026-01-01',
        top: [
          { ticker: 'AAPL', name: 'A', weight: 0.1 },
          { ticker: 'aapl', name: 'A2', weight: 0.1 },
        ],
      },
      OVER: {
        asOf: '2026-01-01',
        top: [
          { ticker: 'AAPL', name: 'A', weight: 0.6 },
          { ticker: 'TSM', name: 'T', weight: 0.5 },
        ],
      },
      SLACK: {
        asOf: '2026-01-01',
        // 1.004 超出取整能解释的范围，拒绝
        all: [
          ['AAPL', 0.502],
          ['TSM', 0.502],
        ],
      },
      BADW: { asOf: '2026-01-01', top: [{ ticker: 'AAPL', name: 'A', weight: 1.5 }] },
      QQQ: {
        asOf: '2026-01-01',
        // 1.000004 属于取整误差 → 归一
        all: [
          ['AAPL', 0.500002],
          ['TSM', 0.500002],
        ],
      },
    }
    const cat = buildCatalog({ holdings: base }, companiesMini)
    expect(cat.funds.has('BADDATE')).toBe(false)
    expect(cat.funds.has('DUP')).toBe(false)
    expect(cat.funds.has('OVER')).toBe(false)
    expect(cat.funds.has('SLACK')).toBe(false)
    expect(cat.funds.has('BADW')).toBe(false)
    expect(Object.fromEntries(cat.rejected!)).toEqual({
      'USD:BADDATE': '持仓日期无效', 'USD:DUP': '成分代码重复', 'USD:OVER': '权重合计 110.00%，超过 100%',
      'USD:SLACK': '权重合计 100.40%，超过 100%', 'USD:BADW': '成分权重无效',
    })
    const qqq = cat.funds.get('QQQ')!
    expect(qqq.members.reduce((s, m) => s + m.weight, 0)).toBeCloseTo(1, 10)
    expect(qqq.members.find(m => m.security.symbol === 'AAPL')!.weight).toBeCloseTo(0.5, 5)
  })

  it('外地数字代码/现金/衍生品保留未知，不跨市场混同', () => {
    const cat = buildCatalog(
      {
        holdings: {
          IXN: {
            asOf: '2026-01-01',
            top: [
              { ticker: 'AAPL', name: 'Apple', weight: 0.2 },
              { ticker: '2330', name: 'TSMC TW', weight: 0.1 },
              { ticker: '005930', name: 'Samsung', weight: 0.05 },
              { ticker: '00700', name: 'Tencent lookalike', weight: 0.03 },
              { ticker: 'CASH', name: 'Cash', weight: 0.02 },
              { ticker: 'USD', name: 'Dollar', weight: 0.01 },
            ],
          },
        },
      },
      companiesMini,
    )
    const ixn = cat.funds.get('IXN')!
    expect(ixn.members.map(m => m.security.symbol)).toEqual(['AAPL'])
    expect(ixn.members[0].weight).toBeCloseTo(0.2, 12)
    expect(cat.security('2330', 'USD')).toBeUndefined()
    expect(cat.security('00700', 'USD')).toBeUndefined()
    // 数字码只在港股五码命中，不因 ETF 行混进美股
    expect(cat.security('700', 'HKD')?.name).toBe('腾讯')
  })
})

describe('权重合计容差', () => {
  // 503 只等权清单，合计恰为 total
  const list = (total: number) => Array.from({ length: 503 }, (_, i) =>
    ['A' + String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)), total / 503])
  const build = (total: number) => buildCatalog({ holdings: { BIG: { asOf: '2026-01-01', all: list(total) } } }, companiesMini)

  it.each([1.000147, 1.0005, 1 + SUM_SLACK - 1e-9])('合计 %f 属于取整误差：按合计归一后穿透', total => {
    const cat = build(total)
    expect(cat.rejected!.size).toBe(0)
    expect(cat.funds.get('BIG')!.members).toHaveLength(503)
    expect(cat.funds.get('BIG')!.members.reduce((a, m) => a + m.weight, 0)).toBeCloseTo(1, 10)
  })

  it.each([1 + SUM_SLACK + 1e-6, 1.01, 1.05])('合计 %f 是错误清单：拒绝并写明原因', total => {
    const cat = build(total)
    expect(cat.funds.has('BIG')).toBe(false)
    expect(cat.rejected!.get('USD:BIG')).toMatch(/^权重合计 10\d\.\d\d%，超过 100%$/)
  })

  it('容差盖得住 504 只的取整，又远小于明显错误', () => {
    expect(SUM_SLACK).toBeGreaterThan(504 * 0.5e-6)
    expect(SUM_SLACK).toBeLessThan(0.01)
  })

  it('没有取到清单的基金是缺资料，不算数据异常', () => {
    expect(buildCatalog({ holdings: { NONE: null, EMPTY: { asOf: '2026-01-01', top: [] } } }, companiesMini).rejected!.size).toBe(0)
  })
})

it('真股票代码可以与资产类别同名，但基金的现金行不能误绑', () => {
  const symbols = ['FUTU', 'BILL', 'NOTE', 'CASH', 'EURN']
  const items = symbols.map(c => ({ c, m: 'us', n: c + ' Inc' }))
  const top = [{ticker:'FUTU',name:'Futu Holdings',weight:0.2},{ticker:'CASH',name:'Cash',weight:0.1}]
  const cat = buildCatalog({ holdings: { ETF: { asOf:'2026-01-15', top } } }, { items })
  for (const symbol of symbols) expect(cat.security(symbol, 'USD')?.symbol).toBe(symbol)
  expect(cat.funds.get('ETF')?.members.map(m => m.security.symbol)).toEqual(['FUTU'])
})

it('站内每份清单都可读取，按实际成分范围标注，不造同指数替代', () => {
  const cat = buildCatalog(etf, companies)
  expect(cat.sectorAsOf).toBe(companies.asOf)
  expect(Object.fromEntries(cat.rejected!)).toEqual({})
  expect([...cat.funds.keys()].sort()).toEqual(Object.keys(etf.holdings).sort())
  expect(cat.funds.size).toBeGreaterThan(0)
  for (const [symbol, f] of cat.funds) {
    const raw = etf.holdings[symbol]
    expect(f.asOf).toEqual(raw.asOf)
    expect(f.full).toBe(Boolean(raw.all?.length))
    expect(f.members.length).toBeGreaterThan(0)
    expect(f.members.every(m => !/^\d+$/.test(m.security.symbol))).toBe(true)
    expect(f.members.reduce((a, m) => a + m.weight, 0)).toBeLessThanOrEqual(1 + 1e-9)
  }
})
