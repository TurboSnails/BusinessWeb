// 统一汇率表：中间价解析、来源优先级与兜底、交叉汇率、历史合并、生产脚本端到端（假 fetch）。
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildFxPayload, cfetsHeadToCny, cnyPer, fxRate, fxRateOn, mergeHistory, parseCfetsHistory, parseEcb, parseYahooFx } from './lib/fx-core.mjs'
import { readFxTable } from './lib/fx.mjs'
import { run } from './fx-rates.mjs'

const cfetsBody = (records, searchlist = ['USD/CNY', 'HKD/CNY', '100JPY/CNY', 'CNY/RUB']) => ({
  data: { head: ['USD/CNY', 'EUR/CNY', '100JPY/CNY', 'HKD/CNY'], searchlist, pageTotal: 1 },
  records,
})
const ecbBody = { amount: 1, base: 'USD', date: '2026-11-30', rates: { CNY: 6.6525, HKD: 7.8324, EUR: 0.91794, INR: 92.31, BRL: 5.5593 } }
const yahooBody = (close, ts = 1796000000) => ({ chart: { result: [{ meta: {}, timestamp: [ts - 86400, ts], indicators: { quote: [{ close: [close * 1.01, close] }] } }] } })

test('中间价表头换算：正向、100 日元、反向报价', () => {
  assert.deepEqual(cfetsHeadToCny('USD/CNY', '6.7080'), { currency: 'USD', cny: 6.708 })
  assert.equal(cfetsHeadToCny('100JPY/CNY', '4.1934').cny, 0.041934)
  assert.equal(cfetsHeadToCny('CNY/RUB', '12.5').cny, 0.08)
  assert.equal(cfetsHeadToCny('CNY/RUB', '---'), null)
  assert.equal(cfetsHeadToCny('XYZ', '1'), null)
})

test('中间价历史按 searchlist 对位、日期升序', () => {
  const rows = parseCfetsHistory(cfetsBody([
    { date: '2026-11-30', values: ['6.7080', '0.85656', '4.1934', '12.3394'] },
    { date: '2026-11-27', values: ['6.7075', '0.85580', '4.2000', '12.3214'] },
  ]))
  assert.deepEqual(rows.map(r => r.date), ['2026-11-27', '2026-11-30'])
  assert.equal(rows[1].rates.HKD, 0.85656)
  assert.equal(rows[1].rates.JPY, 0.041934)
  assert.equal(rows[1].rates.RUB, Number((1 / 12.3394).toPrecision(8)))
  assert.throws(() => parseCfetsHistory({}), /格式不对/)
})

test('欧洲央行与 Yahoo 解析', () => {
  assert.equal(parseEcb(ecbBody).perUsd.INR, 92.31)
  assert.throws(() => parseEcb({ base: 'EUR', date: '2026-11-30', rates: {} }), /格式不对/)
  const y = parseYahooFx(yahooBody(32.85), 'TWD')
  assert.equal(y.perUsd, 32.85)
  assert.match(y.date, /^\d{4}-\d{2}-\d{2}$/)
})

test('来源优先级：中间价有的币种用中间价，其余欧洲央行、再其余 Yahoo，都经美元交叉', () => {
  const cfets = parseCfetsHistory(cfetsBody([{ date: '2026-11-30', values: ['6.7080', '0.85656', '4.1934', '12.3394'] }]))
  const { payload, problems } = buildFxPayload({ cfets, ecb: parseEcb(ecbBody), yahoo: { TWD: { perUsd: 32.85, date: '2026-11-30' } } })
  assert.equal(payload.rates.USD.source, 'cfets-ccpr')
  assert.equal(payload.rates.HKD.source, 'cfets-ccpr')
  assert.equal(payload.rates.INR.source, 'ecb')
  assert.equal(payload.rates.INR.cny, Number((6.708 / 92.31).toPrecision(8)))
  assert.equal(payload.rates.TWD.source, 'yahoo')
  // 经美元交叉的币种换回美元正好是原报价
  assert.ok(Math.abs(fxRate(payload, 'USD', 'TWD').rate - 32.85) < 1e-5)
  assert.ok(Math.abs(fxRate(payload, 'USD', 'INR').rate - 92.31) < 1e-5)
  // 中间价与欧洲央行的 USD/CNY 差 0.8%，在 2% 以内
  assert.equal(payload.checks[0].pair, 'USD/CNY')
  assert.ok(Math.abs(payload.checks[0].diff + 0.00827) < 1e-4)
  // 夹具里中间价只有 4 个币种：EUR 由欧洲央行补上，GBP 三处都没有
  assert.equal(payload.rates.EUR.source, 'ecb')
  assert.deepEqual(problems, ['缺 GBP 汇率'])
  assert.equal(payload.pairs['USD/HKD'].rate, Number((6.708 / 0.85656).toPrecision(8)))
  assert.equal(payload.pairs['RUB/USD'].source, 'cfets-ccpr')
})

test('中间价取不到：人民币汇率退到欧洲央行交叉并报问题；三处都没有美元时不出表', () => {
  const { payload, problems } = buildFxPayload({ cfets: [], ecb: parseEcb(ecbBody) })
  assert.equal(payload.rates.USD.source, 'ecb')
  assert.equal(payload.rates.USD.cny, 6.6525)
  assert.equal(payload.rates.HKD.source, 'ecb')
  assert.ok(Math.abs(payload.rates.HKD.cny - 6.6525 / 7.8324) < 1e-7)
  assert.match(problems[0], /中间价取不到/)
  const none = buildFxPayload({ cfets: [], ecb: null, yahoo: {} })
  assert.equal(none.payload, null)
})

test('中间价这次取不到、其他来源也没有的币种：沿用中间价历史最近值（保留原日期），超过 14 天不沿用', () => {
  const previousHistory = { dates: ['2026-11-26', '2026-11-27', '2026-11-30'], series: { USD: [6.7, 6.71, 6.72], RUB: [0.081, 0.0805, null], AED: [1.9, null, null] } }
  const { payload, problems } = buildFxPayload({ cfets: [], ecb: parseEcb(ecbBody), previousHistory })
  // 欧洲央行有的币种不沿用历史
  assert.equal(payload.rates.USD.source, 'ecb')
  assert.deepEqual(payload.rates.RUB, { cny: 0.0805, date: '2026-11-27', source: 'cfets-ccpr' })
  assert.deepEqual(payload.rates.AED, { cny: 1.9, date: '2026-11-26', source: 'cfets-ccpr' })
  assert.ok(!problems.includes('缺 RUB 汇率'))
  assert.ok(problems.some(p => p === '这次没取到、沿用中间价历史最近值：AED 2026-11-26、RUB 2026-11-27'), problems.join(' | '))
  // 历史最近值比本表日期早 14 天以上：不沿用，照常报缺
  const old = { dates: ['2026-11-01'], series: { RUB: [0.08] } }
  const stale = buildFxPayload({ cfets: [], ecb: parseEcb(ecbBody), previousHistory: old })
  assert.equal(stale.payload.rates.RUB, undefined)
  assert.ok(stale.problems.includes('缺 RUB 汇率'))
})

test('交叉核对偏差超过 2% 报问题', () => {
  const cfets = [{ date: '2026-11-30', rates: { USD: 7.2, HKD: 0.92 } }]
  const { problems } = buildFxPayload({ cfets, ecb: parseEcb(ecbBody) })
  assert.ok(problems.some(p => /USD\/CNY 中间价 7.2 与欧洲央行/.test(p)))
})

test('历史合并：新值覆盖同日、按自然日滚动保留；按日期查汇率取不晚于该日的最近一天', () => {
  const prev = { dates: ['2025-01-02', '2026-11-26', '2026-11-27'], series: { USD: [7.3, 6.7096, 6.7075], HKD: [0.94, 0.85582, null] } }
  const merged = mergeHistory(prev, [{ date: '2026-11-27', rates: { HKD: 0.8558 } }, { date: '2026-11-30', rates: { USD: 6.708, HKD: 0.85656 } }], 400)
  assert.deepEqual(merged.dates, ['2026-11-26', '2026-11-27', '2026-11-30'])
  assert.deepEqual(merged.series.HKD, [0.85582, 0.8558, 0.85656])
  assert.deepEqual(merged.series.USD, [6.7096, 6.7075, 6.708])
  const table = { date: '2026-11-30', rates: { USD: { cny: 6.708, date: '2026-11-30', source: 'cfets-ccpr' }, HKD: { cny: 0.85656, date: '2026-11-30', source: 'cfets-ccpr' }, INR: { cny: 0.0727, date: '2026-11-30', source: 'ecb' } }, history: merged }
  assert.deepEqual(cnyPer(table, 'HKD', '2026-11-28'), {
    cny: 0.8558, date: '2026-11-27', source: 'cfets-ccpr', exact: false, match: 'prior-session',
  })
  assert.deepEqual(cnyPer(table, 'HKD', '2026-11-27'), {
    cny: 0.8558, date: '2026-11-27', source: 'cfets-ccpr', exact: true, match: 'exact',
  })
  // 请求日早于历史首日 / 无该币种历史 → 不可用（绝不拿最新价冒充）
  assert.equal(cnyPer(table, 'HKD', '2026-11-01'), null)
  assert.equal(cnyPer(table, 'INR', '2026-11-27'), null)
  // 未来日期：仍可取到不晚于该日的最近观测（表内最新日）
  assert.equal(cnyPer(table, 'USD', '2099-01-01').date, '2026-11-30')
  assert.equal(cnyPer(table, 'USD', '2099-01-01').match, 'prior-session')
  assert.equal(fxRate(table, 'CNY', 'CNY').rate, 1)
  assert.equal(fxRate(table, 'XYZ', 'CNY'), null)
  assert.ok(Math.abs(fxRate(table, 'USD', 'HKD', { date: '2026-11-26' }).rate - 6.7096 / 0.85582) < 1e-9)
})

test('fxRateOn：有历史的币种按日期取（exact / prior-session / 覆盖不到为 null）；无历史的币种只在最新值不晚于该日时可用', () => {
  const history = { dates: ['2026-11-26', '2026-11-27', '2026-11-30'], series: { USD: [6.7096, 6.7075, 6.708], RUB: [0.0805, 0.0808, 0.081041218] } }
  const table = {
    date: '2026-11-30', history,
    rates: { USD: { cny: 6.708, date: '2026-11-30', source: 'cfets-ccpr' }, RUB: { cny: 0.081041218, date: '2026-11-30', source: 'cfets-ccpr' }, TWD: { cny: 0.2043, date: '2026-11-30', source: 'yahoo', via: 'USD' } },
  }
  const rub = fxRateOn(table, 'RUB', 'USD', '2026-11-30')
  assert.ok(Math.abs(rub.rate - 0.081041218 / 6.708) < 1e-12)
  assert.deepEqual({ ...rub, rate: undefined }, { rate: undefined, date: '2026-11-30', sources: ['cfets-ccpr'], exact: true, match: 'exact', basis: 'history' })
  // 周末：取周五（上一期），match prior-session
  assert.deepEqual(fxRateOn(table, 'RUB', 'USD', '2026-11-29').date, '2026-11-27')
  assert.equal(fxRateOn(table, 'RUB', 'USD', '2026-11-29').match, 'prior-session')
  // 历史覆盖不到请求日 → 不可用
  assert.equal(fxRateOn(table, 'USD', 'CNY', '2026-11-01'), null)
  // 无历史币种（Yahoo 补的 TWD）：最新值日期不晚于请求日 → 可用（basis latest / mixed）；早于最新值日期 → 不可用，不拿未来冒充
  assert.equal(fxRateOn(table, 'TWD', 'CNY', '2026-12-01').basis, 'latest')
  assert.equal(fxRateOn(table, 'TWD', 'CNY', '2026-12-01').match, 'prior-session')
  assert.equal(fxRateOn(table, 'TWD', 'USD', '2026-11-30').basis, 'mixed')
  assert.equal(fxRateOn(table, 'TWD', 'USD', '2026-11-30').exact, true)
  assert.equal(fxRateOn(table, 'TWD', 'USD', '2026-11-27'), null)
  // 表里根本没有的币种
  assert.equal(fxRateOn(table, 'XYZ', 'USD', '2026-11-30'), null)
  assert.equal(fxRateOn(table, 'CNY', 'CNY', '2026-11-30').rate, 1)
  assert.throws(() => fxRateOn(table, 'USD', 'CNY', '2026/11/30'), /YYYY-MM-DD/)
})

test('fxLagSessions：按 A 股交易日数落后天数；周末、假日不算落后；读不到文件返回 null', async () => {
  const { fxLagSessions, readFxTableIfPresent } = await import('./lib/fx.mjs')
  assert.equal(fxLagSessions('2026-11-30', '2026-11-30'), 0)
  assert.equal(fxLagSessions('2026-11-27', '2026-11-29'), 0) // 周五 → 周日
  assert.equal(fxLagSessions('2026-11-27', '2026-11-30'), 1) // 周一已有新中间价
  assert.equal(fxLagSessions('2026-09-30', '2026-10-07'), 0) // 国庆休市
  assert.equal(readFxTableIfPresent(join(tmpdir(), 'no-such-dir-fx', 'fx.json')), null)
})

function fakeFetch({ cfetsFails = false } = {}) {
  return async (url) => {
    const u = String(url)
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
    if (u.includes('chinamoney')) {
      if (cfetsFails) return { ok: false, status: 403, text: async () => '<!DOCTYPE html>' }
      return json({
        data: { head: [], searchlist: ['USD/CNY', 'EUR/CNY', '100JPY/CNY', 'HKD/CNY', 'GBP/CNY', 'CNY/RUB'], pageTotal: 1 },
        records: [{ date: '2026-11-30', values: ['6.7080', '7.3060', '4.1934', '0.85656', '8.7525', '12.3394'] }],
      })
    }
    if (u.includes('frankfurter')) return json(ecbBody)
    if (u.includes('yahoo')) return json(yahooBody(32.85))
    throw new Error(`unexpected ${u}`)
  }
}

test('生产脚本：写带外壳的 fx.json，读取器能读；中间价失败时标 partial 且仍可用', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fx-'))
  try {
    const out = join(dir, 'fx.json')
    const r = await run({ fetchImpl: fakeFetch(), now: new Date('2026-12-01T00:00:00Z'), out, log: () => {}, sleep: async () => {} })
    assert.equal(r.ok, true)
    assert.equal(r.status, 'complete')
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual([env.asOf, env.calendar, env.currency, env.frequency], ['2026-11-30', 'cn', 'CNY', 'daily'])
    assert.deepEqual(env.source.map(s => s.id), ['cfets-ccpr', 'ecb', 'yahoo'])
    const fx = readFxTable(out)
    assert.equal(fx.meta.status, 'complete')
    assert.equal(fxRate(fx, 'HKD', 'CNY').rate, 0.85656)
    assert.equal(fx.history.dates.at(-1), '2026-11-30')

    const p = await run({ fetchImpl: fakeFetch({ cfetsFails: true }), now: new Date('2026-12-01T00:00:00Z'), out, log: () => {}, sleep: async () => {} })
    assert.equal(p.status, 'partial')
    const fx2 = readFxTable(out)
    assert.equal(fx2.rates.USD.source, 'ecb')
    // 中间价历史保留上一份
    assert.equal(fx2.history.series.USD.at(-1), 6.708)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
