import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { PRICE_HISTORY_START, assessSeries, buildSeries, crossCheck, dividendState, fetchTencentCloses, fetchTencentWithFallback, fillSessions, mergeIndex, missingSessions, shouldDropClose, tencentLastClose, tencentPrevClose, tencentRows, usCloseBefore } from './portfolio-prices.mjs'

test('crossCheck 通过：最近 2 年日期一致且收盘差异 ≤0.5%', () => {
  const rows = [['2025-01-02', 100, 100], ['2025-01-03', 101, 101]]
  assert.deepEqual(crossCheck(rows, rows, { asOf: '2025-01-03' }), { ok: true, mismatches: 0, reason: null })
})

test('crossCheck 失败：某日差 1%', () => {
  const actual = crossCheck([['2025-01-02', 100, 100]], [['2025-01-02', 101, 101]], { asOf: '2025-01-02' })
  assert.equal(actual.ok, false)
  assert.ok(actual.mismatches >= 1)
})

test('crossCheck 拆股感知：一拆十前后腾讯原价经调整后与 Yahoo 一致', () => {
  const splits = [['2025-06-01', 10]]
  const yahoo = [['2025-05-30', 100, 100], ['2025-06-02', 101, 101]]
  const tencent = [['2025-05-30', 1000], ['2025-06-02', 101]]
  assert.deepEqual(crossCheck(yahoo, tencent, { asOf: '2025-06-02', splits }), { ok: true, mismatches: 0, reason: null })
})

test('crossCheck 不传 splits 时行为不变：拆股前原价直接比会失败', () => {
  const yahoo = [['2025-05-30', 100, 100], ['2025-06-02', 101, 101]]
  const tencent = [['2025-05-30', 1000], ['2025-06-02', 101]]
  const actual = crossCheck(yahoo, tencent, { asOf: '2025-06-02' })
  assert.equal(actual.ok, false)
  assert.ok(actual.mismatches >= 1)
})

test('buildSeries 按 validFrom 截断并升序', () => {
  const series = buildSeries([['2021-08-26', 11, 11], ['2021-08-24', 9, 9], ['2021-08-25', 10, 10]], { validFrom: '2021-08-25' })
  assert.equal(series.dates[0], '2021-08-25')
  assert.deepEqual(series.dates, ['2021-08-25', '2021-08-26'])
})

test('buildSeries 的 before：加密资产丢掉当天还没收完的那根日线，周末日线照原样保留', () => {
  const rows = [['2026-11-28', 96000, 96000], ['2026-11-29', 97000, 97000], ['2026-11-30', 98000, 98000], ['2026-12-01', 99000, 99000]]
  assert.deepEqual(buildSeries(rows, { before: '2026-12-01' }).dates, ['2026-11-28', '2026-11-29', '2026-11-30'])
  assert.equal(buildSeries(rows).dates.length, 4)
})

test('universe：每只都有分组；没有腾讯代码的只能是加密资产（不做交叉核对）', async () => {
  const universe = JSON.parse(await readFile(new URL('./portfolio-prices/universe.json', import.meta.url), 'utf8'))
  for (const item of universe) {
    assert.ok(['growth', 'highVol', 'stable', 'benchmark'].includes(item.group), item.symbol)
    if (!item.tencent) assert.equal(item.type, 'crypto', item.symbol)
  }
  for (const s of ['QQQ', 'SPY', 'BTC-USD']) assert.ok(universe.some(item => item.symbol === s), s)
})

test('单日复权收益超过 ±50% 且不在 knownEvents 中则标记 stale', () => {
  assert.equal(assessSeries({ dates: ['2022-01-01', '2022-01-02'], adjClose: [100, 160] }).status, 'stale')
})

test('核对失败的代码保留上次文件，index 标 stale 并写原因', () => {
  const index = mergeIndex({ schemaVersion: 1, items: [{ symbol: 'AVGO', name: '博通', group: 'growth', first: '2020-01-01', last: '2025-01-01', asOf: '2025-01-01', status: 'ok', dividendStatus: 'ok' }] }, [{ symbol: 'AVGO', name: '博通', group: 'growth', status: 'stale', statusNote: '交叉核对：差异' }])
  assert.equal(index.items[0].status, 'stale')
  assert.match(index.items[0].statusNote, /交叉核对/)
})

test('mergeIndex 透传 holders：有则写、无则不写；失败也带当前 universe holders', () => {
  const holders = [{ who: '巴菲特（伯克希尔）', weight: 0.25, asOf: '2026-09-30' }]
  const withHolders = mergeIndex({ schemaVersion: 1, items: [] }, [{ symbol: 'AAPL', name: '苹果', group: 'growth', first: '2020-01-01', last: '2026-01-01', asOf: '2026-01-01', status: 'ok', dividendStatus: 'none', holders }])
  assert.deepEqual(withHolders.items[0].holders, holders)
  const without = mergeIndex({ schemaVersion: 1, items: [{ symbol: 'AVGO', name: '博通', group: 'growth', first: '2020-01-01', last: '2025-01-01', asOf: '2025-01-01', status: 'ok', dividendStatus: 'ok', holders }] }, [{ symbol: 'AVGO', name: '博通', group: 'growth', status: 'ok', dividendStatus: 'ok' }])
  assert.equal(Object.hasOwn(without.items[0], 'holders'), false)
  const stale = mergeIndex({ schemaVersion: 1, items: [{ symbol: 'AAPL', name: '苹果', group: 'growth', first: '2020-01-01', last: '2025-01-01', asOf: '2025-01-01', status: 'ok', dividendStatus: 'none' }] }, [{ symbol: 'AAPL', name: '苹果', group: 'growth', status: 'stale', statusNote: '交叉核对：差异', holders }])
  assert.deepEqual(stale.items[0].holders, holders)
})

test('mergeIndex 新代码首次 stale 且无旧条目则不写入 index', () => {
  const warns = []
  const original = console.warn
  console.warn = line => warns.push(line)
  try {
    const index = mergeIndex({ schemaVersion: 1, items: [{ symbol: 'AVGO', name: '博通', group: 'growth', first: '2020-01-01', last: '2025-01-01', asOf: '2025-01-01', status: 'ok', dividendStatus: 'ok' }] }, [
      { symbol: 'AAPL', name: '苹果', group: 'growth', status: 'stale', statusNote: '交叉核对：差异' },
      { symbol: 'AVGO', name: '博通', group: 'growth', status: 'stale', statusNote: '交叉核对：差异' },
    ])
    assert.equal(index.items.some(item => item.symbol === 'AAPL'), false)
    assert.equal(index.items.find(item => item.symbol === 'AVGO')?.status, 'stale')
    assert.match(warns.join('\n'), /AAPL.*首次采集失败/)
  } finally {
    console.warn = original
  }
})

test('分红：历史有分红但本次未返回 → missing；从未分红 → none', () => {
  assert.equal(dividendState({ dividends: [['2024-01-01', 1]] }, []), 'missing')
  assert.equal(dividendState(null, []), 'none')
})

test('Tencent 的非 JSON 响应重试两次后成功', async () => {
  let calls = 0
  const sleeps = []
  let clock = 0
  const fetchImpl = async () => {
    calls++
    if (calls < 3) return { ok: true, status: 200, text: async () => '<html>not JSON</html>' }
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { 'usAVGO.OQ': { day: [['2026-01-02', '1', '100', '101', '99', '5']] } } }) }
  }
  const rows = await tencentRows('usAVGO.OQ', '2026-01-01', '2026-01-03', { fetchImpl, sleep: async ms => { sleeps.push(ms); clock += ms }, now: () => clock, warn: () => {} })
  assert.deepEqual(rows, [['2026-01-02', 100]])
  assert.equal(calls, 3)
  assert.deepEqual(sleeps, [3000, 3000])
})

test('Tencent 代码配置失败时按 .OQ、.N、.AM 回退并记录成功后缀', async () => {
  const requested = []
  const logs = []
  const fetchImpl = async url => {
    const code = new URL(url).searchParams.get('param').split(',')[0]
    requested.push(code)
    if (code !== 'usPLTR.OQ') throw new Error('no data')
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [code]: { day: [['2026-01-02', '1', '100', '101', '99', '5']] } } }) }
  }
  let clock = 0
  const { symbol } = await fetchTencentWithFallback('usPLTR.N', '2026-01-01', '2026-01-03', { fetchImpl, sleep: async ms => { clock += ms }, now: () => clock, log: line => logs.push(line), warn: () => {} })
  assert.equal(symbol, 'usPLTR.OQ')
  assert.deepEqual(requested, ['usPLTR.N', 'usPLTR.N', 'usPLTR.N', 'usPLTR.OQ'])
  assert.match(logs[0], /usPLTR.N → usPLTR.OQ/)
})

test('腾讯代码回退支持带点代码（usBRK.B.N），只替换末尾交易所后缀', async () => {
  const requested = []
  const logs = []
  const fetchImpl = async url => {
    const code = new URL(url).searchParams.get('param').split(',')[0]
    requested.push(code)
    if (code !== 'usBRK.B.OQ') throw new Error('no data')
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [code]: { day: [['2026-01-02', '1', '100', '101', '99', '5']] } } }) }
  }
  let clock = 0
  const { symbol } = await fetchTencentWithFallback('usBRK.B.N', '2026-01-01', '2026-01-03', { fetchImpl, sleep: async ms => { clock += ms }, now: () => clock, log: line => logs.push(line), warn: () => {} })
  assert.equal(symbol, 'usBRK.B.OQ')
  assert.equal(requested[0], 'usBRK.B.N')
  assert.ok(requested.includes('usBRK.B.OQ'))
  assert.ok(!requested.some(code => code === 'usBRK.OQ' || code === 'usBRK.N'))
  assert.match(logs[0], /usBRK\.B\.N → usBRK\.B\.OQ/)
})

test('腾讯不可用时仍写入 Yahoo 数据并标记 crossCheck unavailable', async () => {
  const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-no-tencent-'))
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  process.env.PORTFOLIO_YF_CMD = 'node scripts/fixtures/fake-yf.mjs'
  try {
    const fetchImpl = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: {} }) })
    await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {} })
    const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
    assert.deepEqual(index.items.map(i => i.crossCheck), ['unavailable', 'unavailable', 'unavailable'])
    assert.ok(index.items.every(i => i.status === 'ok'))
    const body = JSON.parse(await readFile(join(out, 'AVGO.json'), 'utf8'))
    assert.equal(body.sourceDetail.crossCheck, '交叉核对暂不可用（腾讯无响应），仅 Yahoo')
  } finally {
    if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
    else process.env.PORTFOLIO_YF_CMD = oldCommand
    await rm(out, { recursive: true, force: true })
  }
})

test('腾讯数据不一致时不写入并将 index 标 stale', async () => {
  const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-mismatch-'))
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  const oldExitCode = process.exitCode
  process.env.PORTFOLIO_YF_CMD = 'node scripts/fixtures/fake-yf.mjs'
  try {
    const indexItems = ['AVGO', 'META', 'MSFT'].map(symbol => ({ symbol, name: symbol, group: 'growth', first: '2020-01-01', last: '2025-01-01', asOf: '2025-01-01', status: 'ok', dividendStatus: 'none' }))
    await import('node:fs/promises').then(({ writeFile }) => writeFile(join(out, 'index.json'), JSON.stringify({ schemaVersion: 1, items: indexItems })))
    await import('node:fs/promises').then(({ writeFile }) => writeFile(join(out, 'AVGO.json'), '{"symbol":"AVGO","sentinel":"keep"}'))
    const fetchImpl = async url => {
      const [symbol] = new URL(url).searchParams.get('param').split(',')
      const closes = symbol === 'usAVGO.OQ' ? [101, 101, 102] : [100, 101, 102]
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [symbol]: { day: [['2024-01-02', '1', String(closes[0])], ['2024-01-03', '1', String(closes[1])], ['2024-01-04', '1', String(closes[2])]] } } }) }
    }
    await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {} })
    const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
    assert.equal(index.items.find(i => i.symbol === 'AVGO').status, 'stale')
    assert.match(index.items.find(i => i.symbol === 'AVGO').statusNote, /交叉核对/)
    assert.equal(await readFile(join(out, 'AVGO.json'), 'utf8'), '{"symbol":"AVGO","sentinel":"keep"}')
    assert.equal(index.items.find(i => i.symbol === 'META').crossCheck, 'ok')
  } finally {
    if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
    else process.env.PORTFOLIO_YF_CMD = oldCommand
    process.exitCode = oldExitCode
    await rm(out, { recursive: true, force: true })
  }
})

test('腾讯结束日不含最新一根时多查一天：收盘当晚就能核对通过，查到 Yahoo 之后的行也不算不一致', async () => {
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  const oldExitCode = process.exitCode
  process.env.PORTFOLIO_YF_CMD = 'node scripts/fixtures/fake-yf.mjs'
  const bars = [['2024-01-02', '1', '100'], ['2024-01-03', '1', '101'], ['2024-01-04', '1', '102'], ['2024-01-05', '1', '103']]
  // exclusive：只返回早于结束日的行（腾讯收盘当晚的表现）；inclusive：连 Yahoo 还没有的 01-05 也返回
  for (const mode of ['exclusive', 'inclusive']) {
    const out = await mkdtemp(join(tmpdir(), `portfolio-prices-end-${mode}-`))
    try {
      const fetchImpl = async url => {
        const [symbol, , , end] = new URL(url).searchParams.get('param').split(',')
        // 前面几段年度请求只回第一根（空响应会被当成腾讯不可用）；只有结束日落在最新几天的最后一段体现两种结束日行为
        const day = end < '2024-01-04' ? bars.slice(0, 1) : bars.filter(([d]) => (mode === 'exclusive' ? d < end : d <= end))
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [symbol]: { day } } }) }
      }
      await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {} })
      const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
      assert.deepEqual(index.items.map(i => [i.status, i.crossCheck, i.asOf]), Array(3).fill(['ok', 'ok', '2024-01-04']), mode)
    } finally {
      await rm(out, { recursive: true, force: true })
    }
  }
  if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
  else process.env.PORTFOLIO_YF_CMD = oldCommand
  process.exitCode = oldExitCode
})

test('腾讯参数包含末尾逗号且不复权参数位留空', async () => {
  let param
  const fetchImpl = async url => {
    param = new URL(url).searchParams.get('param')
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { 'usQQQ.OQ': { day: [['2026-01-02', '1', '100']] } } }) }
  }
  await tencentRows('usQQQ.OQ', '2026-01-01', '2026-01-03', { fetchImpl, sleep: async () => {}, warn: () => {} })
  assert.equal(param, 'usQQQ.OQ,day,2026-01-01,2026-01-03,2000,')
})

test('假采集命令只写入三个代码文件和 index.json', async () => {
  const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-'))
  try {
    const result = spawnSync(process.execPath, ['scripts/portfolio-prices.mjs', '--out', out], { env: { ...process.env, PORTFOLIO_YF_CMD: 'node scripts/fixtures/fake-yf.mjs' }, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
    assert.deepEqual(index.items.map(i => i.symbol), ['AVGO', 'META', 'MSFT'])
    for (const symbol of ['AVGO', 'META', 'MSFT']) {
      const body = JSON.parse(await readFile(join(out, `${symbol}.json`), 'utf8'))
      assert.equal(body.schemaVersion, 1)
      assert.equal(body.symbol, symbol)
      assert.equal(body.dates.length, body.adjClose.length)
    }
  } finally { await rm(out, { recursive: true, force: true }) }
})

test('knownEvents 登记 PDD 2022-03-16 单日 +56% 后不标记 stale', async () => {
  const { knownEvents: events, assessSeries: assess } = await import('./portfolio-prices.mjs')
  const series = { dates: ['2022-03-15', '2022-03-16'], adjClose: [27.31, 42.62] }
  assert.equal(assess(series, events.PDD).status, 'ok')
  assert.equal(assess(series, []).status, 'stale')
})

test('价格起点早于所有压力测试窗口（个股才能按自己的价格放回 2008 等危机）', async () => {
  const text = await readFile(new URL('../src/data/stressScenarios.ts', import.meta.url), 'utf8')
  const starts = [...text.matchAll(/"start": "(\d{4}-\d{2}-\d{2})"/g)].map(m => m[1])
  assert.ok(starts.length >= 5)
  for (const start of starts) assert.ok(PRICE_HISTORY_START < start, `${PRICE_HISTORY_START} 应早于 ${start}`)
})


test('超过 150KB 时 SPY 与 QQQ 保留不复权 close（QQQ 均线要用），其他品种照旧删除', () => {
  for (const symbol of ['SPY', 'QQQ']) assert.equal(shouldDropClose(symbol, 400_000), false, symbol)
  for (const symbol of ['VOO', 'TLT', 'BTC-USD']) assert.equal(shouldDropClose(symbol, 400_000), true, symbol)
  assert.equal(shouldDropClose('VOO', 150_000), false)
  assert.equal(shouldDropClose('VOO', 150_001), true)
})

test('美股盘中跑到时不收当天那根：收盘后半小时才算数，周末与休市日取上一个交易日', () => {
  assert.equal(usCloseBefore(new Date('2026-12-23T17:07:00Z')), '2026-12-23') // 美东 12:07，盘中
  assert.equal(usCloseBefore(new Date('2026-12-23T21:35:00Z')), '2026-12-24') // 美东 16:35，已收盘
  assert.equal(usCloseBefore(new Date('2026-12-23T03:00:00Z')), '2026-12-23') // 美东 22 日 22:00
  assert.equal(usCloseBefore(new Date('2026-12-26T12:00:00Z')), '2026-12-25') // 周六；25 日休市，最近收盘是 24 日
})

test('盘中采集：当天的变动价不写入，也不会让两家核对失败', async () => {
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  const oldExitCode = process.exitCode
  process.env.PORTFOLIO_YF_CMD = 'node scripts/fixtures/fake-yf.mjs'
  const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-intraday-'))
  try {
    // 2024-01-04 盘中价：Yahoo 样例给 102，腾讯给 110
    const day = [['2024-01-02', '1', '100'], ['2024-01-03', '1', '101'], ['2024-01-04', '1', '110']]
    const fetchImpl = async url => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: { [new URL(url).searchParams.get('param').split(',')[0]]: { day } } }) })
    await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {}, now: new Date('2024-01-04T17:00:00Z') })
    const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
    assert.deepEqual(index.items.map(i => [i.status, i.asOf]), Array(3).fill(['ok', '2024-01-03']))
  } finally {
    if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
    else process.env.PORTFOLIO_YF_CMD = oldCommand
    process.exitCode = oldExitCode
    await rm(out, { recursive: true, force: true })
  }
})

test('Yahoo 个别交易日缺收盘：找得出缺哪天，缺得多时不逐日补', () => {
  const rows = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-23'].map(d => [d, 100, 100])
  assert.deepEqual(missingSessions(rows, '2026-12-23', { lookback: 5 }), ['2026-12-22'])
  assert.deepEqual(missingSessions(rows.slice(0, 1), '2026-12-23', { lookback: 5 }), []) // 缺 4 天：Yahoo 整体有问题
  assert.deepEqual(missingSessions(rows, '2026-12-23', { lookback: 30 }), ['2026-12-22']) // 上市前的日子不算缺
})

test('腾讯实时行情的昨收归到上一交易日；现价等于昨收时分不清，不用', () => {
  const quote = (at, price, prev) => Object.assign([], { 3: price, 4: prev, 30: at })
  assert.deepEqual(tencentPrevClose(quote('2026-12-23 14:43:10', '732.98', '728.70')), ['2026-12-22', 728.7])
  assert.deepEqual(tencentPrevClose(quote('2026-12-28 10:00:00', '732.98', '728.70')), ['2026-12-24', 728.7])
  assert.equal(tencentPrevClose(quote('2026-12-23 16:00:00', '728.70', '728.70')), null)
  assert.equal(tencentPrevClose(undefined), null)
})

test('收盘后行情里的现价就是当天收盘；盘中、没到收盘时间、旧行情都不用', () => {
  const quote = (at, price) => Object.assign([], { 3: price, 4: '669.19', 30: at })
  const evening = new Date('2026-12-24T02:00:00Z')
  assert.deepEqual(tencentLastClose(quote('2026-12-23 16:00:01', '677.26'), evening), ['2026-12-23', 677.26])
  assert.equal(tencentLastClose(quote('2026-12-23 15:20:00', '675.00'), evening), null)
  assert.equal(tencentLastClose(quote('2026-12-22 16:00:01', '669.19'), evening), null)
  assert.equal(tencentLastClose(quote('2026-12-23 14:43:10', '675.00'), new Date('2026-12-23T19:44:00Z')), null)
  // 12 月 24 日 13:00 提前收盘
  assert.deepEqual(tencentLastClose(quote('2026-12-24 13:00:01', '680.00'), new Date('2026-12-24T23:00:00Z')), ['2026-12-24', 680])
})

test('批量行情一次取全部昨收，代码带交易所后缀对上；接口失败时返回空表不影响采集', async () => {
  const line = (code, price, prev) => `v_us${code.replace(/\.[A-Z]+$/, '')}="200~X~${code}~${price}~${prev}~${Array(25).fill('0').join('~')}~2026-12-23 15:24:20~0";`
  let url
  const fetchImpl = async u => { url = u; return { ok: true, status: 200, text: async () => line('SPY.AM', '733.18', '728.70') + '\n' + line('BRK.B.N', '586.03', '584.17') } }
  const got = await fetchTencentCloses(['usSPY.AM', 'usBRK.B.N'], { fetchImpl, now: new Date('2026-12-23T20:25:00Z') })
  assert.equal(url, 'https://qt.gtimg.cn/q=usSPY,usBRK.B')
  assert.deepEqual([...got], [['usSPY.AM', [['2026-12-22', 728.7]]], ['usBRK.B.N', [['2026-12-22', 584.17]]]])
  assert.equal((await fetchTencentCloses(['usSPY.AM'], { fetchImpl: async () => ({ ok: false, status: 501 }), warn: () => {} })).size, 0)
})

test('补缺的收盘：按后一天的复权比例推，后一天除息时与 Yahoo 算法一致，拆股前原价先折算', () => {
  const rows = [['2026-12-21', 100, 98], ['2026-12-23', 100, 100]]
  const { rows: out, filled } = fillSessions(rows, ['2026-12-22'], new Map([['2026-12-22', 200]]), { splits: [['2026-12-23', 2]], dividends: [['2026-12-23', 2]] })
  assert.deepEqual(out[1], ['2026-12-22', 100, 98])
  assert.deepEqual(filled, [['2026-12-22', 200]])
  assert.deepEqual(fillSessions(rows, ['2026-12-24'], new Map([['2026-12-24', 101]])).rows.at(-1), ['2026-12-24', 101, 101])
  assert.deepEqual(fillSessions(rows, ['2026-12-22'], new Map()).filled, [])
})

test('Yahoo 漏掉中间一天：腾讯日线补上且核对通过；下次腾讯取不到日线也不丢', async () => {
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  const oldExitCode = process.exitCode
  // 样例里 2024-01-03 缺收盘
  process.env.PORTFOLIO_YF_CMD = `node -e 'const r=[["2024-01-02",100,100],["2024-01-04",102,102]];console.log(JSON.stringify(Object.fromEntries(["AVGO","META","MSFT"].map(s=>[s,{rows:r,dividends:[],splits:[],error:null}]))))'`
  const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-gap-'))
  try {
    const day = [['2024-01-02', '1', '100'], ['2024-01-03', '1', '101'], ['2024-01-04', '1', '102']]
    for (const rows of [day, []]) {
      const fetchImpl = async url => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: { [new URL(url).searchParams.get('param').split(',')[0]]: { day: rows } } }) })
      await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {} })
      const body = JSON.parse(await readFile(join(out, 'AVGO.json'), 'utf8'))
      assert.deepEqual(body.dates, ['2024-01-02', '2024-01-03', '2024-01-04'])
      assert.deepEqual(body.adjClose, [100, 101, 102])
      assert.match(body.sourceDetail.crossCheck, /Yahoo 缺 2024-01-03 收盘/)
      const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
      assert.ok(index.items.every(i => i.status === 'ok'))
    }
  } finally {
    if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
    else process.env.PORTFOLIO_YF_CMD = oldCommand
    process.exitCode = oldExitCode
    await rm(out, { recursive: true, force: true })
  }
})

test('腾讯日线还没补上最新一天：用同一份响应或批量行情里的收盘核对；两家价格真对不上时照样拦下', async () => {
  const oldCommand = process.env.PORTFOLIO_YF_CMD
  const oldExitCode = process.exitCode
  process.env.PORTFOLIO_YF_CMD = `node -e 'const r=[["2024-01-02",100,100],["2024-01-03",101,101],["2024-01-04",102,102]];console.log(JSON.stringify(Object.fromEntries(["AVGO","META","MSFT"].map(s=>[s,{rows:r,dividends:[],splits:[],error:null}]))))'`
  try {
    // inline：日线响应里带不带行情；不带时（2026-12-24 TCEHY）要再查批量行情
    for (const [last, status, inline] of [['102', 'ok', true], ['110', 'stale', true], ['102', 'ok', false], ['110', 'stale', false]]) {
      const out = await mkdtemp(join(tmpdir(), 'portfolio-prices-lag-'))
      const fetchImpl = async url => {
        const full = Object.assign(Array(31).fill('0'), { 3: last, 4: '101', 30: '2024-01-04 16:00:01' })
        if (String(url).startsWith('https://qt.gtimg.cn/')) {
          const text = ['AVGO.OQ', 'META.OQ', 'MSFT.OQ'].map(s => `v_us${s.split('.')[0]}="${Object.assign([...full], { 2: s }).join('~')}";`).join('\n')
          return { ok: true, status: 200, text: async () => text }
        }
        const symbol = new URL(url).searchParams.get('param').split(',')[0]
        const quote = inline ? full : []
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [symbol]: { day: [['2024-01-02', '1', '100'], ['2024-01-03', '1', '101']], qt: { [symbol]: quote } } } }) }
      }
      try {
        await (await import('./portfolio-prices.mjs')).main(['--out', out], { fetchImpl, sleep: async () => {}, warn: () => {}, now: new Date('2024-01-05T02:00:00Z') })
        const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8')).items
        // 首次采集就失败的不写进目录
        if (status === 'ok') assert.deepEqual(index.map(i => [i.status, i.asOf]), Array(3).fill(['ok', '2024-01-04']))
        else assert.deepEqual(index, [])
      } finally { await rm(out, { recursive: true, force: true }) }
    }
  } finally {
    if (oldCommand === undefined) delete process.env.PORTFOLIO_YF_CMD
    else process.env.PORTFOLIO_YF_CMD = oldCommand
    process.exitCode = oldExitCode
  }
})
