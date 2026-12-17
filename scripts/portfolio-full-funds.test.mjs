// 完整中报/年报持仓：表头列序取权重、序号连续、身份校验、部分表、三星A股保留。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  FULL_PERIOD,
  JJCC_FULL_URL,
  KOREA_STOCK_RE,
  MIN_FULL_ROWS,
  WEIGHT_SUM_EPS,
  fullFetchPlan,
  loadDomesticUniverse,
  mergeFullFunds,
  parseFullFundArchivesHtml,
  parseFullHoldingRow,
  parseSeqNumber,
  parseTheadColumns,
  run,
} from './portfolio-full-funds.mjs'
import { mergeFundEntry } from './portfolio-cn-funds.mjs'

function box({
  title,
  asOf,
  symbol = '510300',
  name = '沪深300ETF华泰柏瑞',
  rowsHtml,
  priced = false,
}) {
  const head = priced
    ? `<th>序号</th><th>股票代码</th><th>股票名称</th><th>最新价</th><th>涨跌幅</th><th>相关资讯</th><th>占净值<br />比例</th><th>持股数</th><th>持仓市值</th>`
    : `<th>序号</th><th>股票代码</th><th>股票名称</th><th>占净值<br />比例</th><th>持股数</th><th>持仓市值</th>`
  return `<div class='box'><div class='boxitem w790'><h4 class='t'><label class='left'><a title='${name}' href='http://fund.eastmoney.com/${symbol}.html'>${name}</a>&nbsp;&nbsp;${title}</label><label class='right'>截止至：<font class='px12'>${asOf}</font></label></h4><table><thead><tr>${head}</tr></thead><tbody>${rowsHtml}</tbody></table></div></div>`
}

function stockRow({ n, market, code, name, weight, chg = null, priced = false }) {
  const codeCell =
    market == null
      ? `<td class='toc'><span data-texch=''>${code}</span></td>`
      : `<td><a href='//quote.eastmoney.com/unify/r/${market}.${code}'>${code}</a></td>`
  const nameCell =
    market == null
      ? `<td class='toc'><span>${name}</span></td>`
      : `<td class='tol'><a href='//quote.eastmoney.com/unify/r/${market}.${code}'>${name}</a></td>`
  if (priced) {
    const chgText = chg == null ? '' : chg
    return `<tr><td>${n}</td>${codeCell}${nameCell}<td></td><td class='tor'>${chgText}</td><td>股吧</td><td class='tor'>${weight}</td><td>1</td><td>1</td></tr>`
  }
  return `<tr><td>${n}</td>${codeCell}${nameCell}<td class='tor'>${weight}</td><td>1</td><td>1</td></tr>`
}

function sampleFullHtml({
  symbol = '510300',
  name = '沪深300ETF华泰柏瑞',
  asOf = '2026-06-30',
  title = '2026年2季度股票投资明细',
  extraQuarter = true,
  priced = false,
  chgTrap = false,
} = {}) {
  const rows = []
  for (let i = 1; i <= 10; i++) {
    rows.push(
      stockRow({
        n: i,
        market: i % 2 ? '0' : '1',
        code: String(300000 + i),
        name: i === 1 ? '三星电气' : `股票${i}`,
        weight: `${(1.5 - i * 0.05).toFixed(2)}%`,
        priced,
        chg: chgTrap ? '9.99%' : null,
      }),
    )
  }
  rows.push(
    stockRow({
      n: 11,
      market: '0',
      code: '300311',
      name: '尾股零',
      weight: '0.00%',
      priced,
      chg: chgTrap ? '-1.00%' : null,
    }),
  )
  rows.push(
    stockRow({
      n: 12,
      market: null,
      code: '400174',
      name: '中天3',
      weight: '0.01%',
      priced,
      chg: chgTrap ? '3.00%' : null,
    }),
  )
  const full = box({ title, asOf, symbol, name, rowsHtml: rows.join(''), priced })
  const q3rows = Array.from({ length: 10 }, (_, i) =>
    stockRow({
      n: i + 1,
      market: '0',
      code: String(301000 + i),
      name: `季报${i}`,
      weight: '2.00%',
      priced,
    }),
  ).join('')
  const q3 = extraQuarter
    ? box({
        title: '2026年3季度股票投资明细',
        asOf: '2026-09-30',
        symbol,
        name,
        rowsHtml: q3rows,
        priced,
      })
    : ''
  return `var apidata={ content:"${q3}${full}",arryear:[2026],curyear:2026};`
}

test('周期与 URL、domestic 宇宙', () => {
  assert.equal(FULL_PERIOD.test('2026-06-30'), true)
  assert.equal(FULL_PERIOD.test('2026-09-30'), false)
  assert.ok(MIN_FULL_ROWS > 10)
  assert.ok(WEIGHT_SUM_EPS < 1e-6)
  assert.match(JJCC_FULL_URL('510300', 2026, 6), /topline=10000.*year=2026.*month=6/)
  const plan = fullFetchPlan(new Date('2026-12-18T00:00:00Z'))
  assert.deepEqual(plan[0], { year: 2026, month: 6 })
  const u = loadDomesticUniverse()
  assert.equal(u.length, 50)
})

test('表头列序：涨跌幅百分号不抢占净值列', () => {
  const pricedHead =
    '<th>序号</th><th>股票代码</th><th>股票名称</th><th>最新价</th><th>涨跌幅</th><th>相关资讯</th><th>占净值<br />比例</th>'
  const cols = parseTheadColumns(pricedHead)
  assert.equal(cols.weight, 6)
  assert.equal(cols.seq, 0)
  const row = stockRow({
    n: 1,
    market: '1',
    code: '601567',
    name: '三星电气',
    weight: '0.10%',
    priced: true,
    chg: '5.00%',
  })
  const parsed = parseFullHoldingRow(row, { cols })
  assert.equal(parsed.weight, 0.001)
  assert.equal(parsed.symbol, '601567')
  assert.equal(parsed.name, '三星电气')
})

test('三星电气/医疗有明确市场则保留；真韩股名才排除', () => {
  assert.equal(KOREA_STOCK_RE.test('三星电气'), false)
  assert.equal(KOREA_STOCK_RE.test('三星医疗'), false)
  assert.equal(KOREA_STOCK_RE.test('SK海力士'), true)
  const cols = parseTheadColumns(
    '<th>序号</th><th>股票代码</th><th>股票名称</th><th>占净值比例</th>',
  )
  const keep = parseFullHoldingRow(
    stockRow({ n: 1, market: '1', code: '601567', name: '三星电气', weight: '0.73%' }),
    { cols },
  )
  assert.equal(keep.skip, undefined)
  assert.equal(keep.currency, 'CNY')
  const kr = parseFullHoldingRow(
    stockRow({ n: 2, market: '0', code: '000660', name: 'SK海力士', weight: '1.00%' }),
    { cols },
  )
  assert.equal(kr.skip, true)
  assert.equal(kr.reason, 'korea-name')
})

test('行解析：无市场号未解析；0.00% 合法', () => {
  const cols = parseTheadColumns(
    '<th>序号</th><th>股票代码</th><th>股票名称</th><th>占净值比例</th><th>持股数</th><th>持仓市值</th>',
  )
  const zero = parseFullHoldingRow(
    stockRow({ n: 2, market: '1', code: '600000', name: '尾', weight: '0.00%' }),
    { cols },
  )
  assert.equal(zero.weight, 0)
  const noMkt = parseFullHoldingRow(
    stockRow({ n: 3, market: null, code: '400174', name: '中天3', weight: '0.01%' }),
    { cols },
  )
  assert.equal(noMkt.skip, true)
  assert.equal(noMkt.reason, 'no-market')
})

test('解析完整中报：季报前十跳过；部分表 complete=false；保留三星电气', () => {
  const html = sampleFullHtml({ priced: true, chgTrap: true })
  const f = parseFullFundArchivesHtml(html, {
    symbol: '510300',
    sourceUrl: JJCC_FULL_URL('510300', 2026, 6),
  })
  assert.equal(f.asOf, '2026-06-30')
  assert.equal(f.reportedCount, 12)
  assert.equal(f.unparsedCount, 1)
  assert.equal(f.complete, false)
  assert.equal(f.members.length, 11)
  assert.equal(f.members[0].name, '三星电气')
  assert.equal(f.members[0].weight, 0.0145)
  assert.ok(f.members.some((m) => m.weight === 0))
  assert.equal(f.skipped[0].symbol, '400174')
  assert.ok(!f.members.some((m) => m.symbol.startsWith('301')))
})

test('只有季报前十或行数≤10 的 06-30 → skip', () => {
  const ten = Array.from({ length: 10 }, (_, i) =>
    stockRow({ n: i + 1, market: '0', code: String(300100 + i), name: `A${i}`, weight: '1.00%' }),
  ).join('')
  const html = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: ten,
  })}",arryear:[2026],curyear:2026};`
  const f = parseFullFundArchivesHtml(html, { symbol: '510300' })
  assert.equal(f.skip, true)
  assert.equal(f.reason, 'no-complete-mid-or-annual')
})

test('市场全不明且无可用成员 → skip；有可用成员则保留部分表', () => {
  const allBad = Array.from({ length: 12 }, (_, i) =>
    stockRow({ n: i + 1, market: null, code: String(400000 + i), name: `债${i}`, weight: '0.50%' }),
  ).join('')
  const badHtml = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: allBad,
  })}"};`
  const bad = parseFullFundArchivesHtml(badHtml, { symbol: '510300' })
  assert.equal(bad.skip, true)
  assert.equal(bad.reason, 'market-unclear-table')

  const mixed = [
    ...Array.from({ length: 11 }, (_, i) =>
      stockRow({
        n: i + 1,
        market: '0',
        code: String(300200 + i),
        name: `好${i}`,
        weight: '1.00%',
      }),
    ),
    stockRow({ n: 12, market: null, code: '400174', name: '中天3', weight: '0.01%' }),
  ].join('')
  const mixHtml = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: mixed,
  })}"};`
  const mix = parseFullFundArchivesHtml(mixHtml, { symbol: '510300' })
  assert.equal(mix.skip, undefined)
  assert.equal(mix.complete, false)
  assert.equal(mix.reportedCount, 12)
  assert.equal(mix.unparsedCount, 1)
  assert.equal(mix.members.length, 11)
})

test('身份错码、序号不连续、权重合计>1+eps、涨跌幅陷阱', () => {
  assert.equal(parseSeqNumber('83*'), 83)
  assert.equal(parseSeqNumber('12'), 12)
  const base = sampleFullHtml({ extraQuarter: false })
  assert.throws(
    () => parseFullFundArchivesHtml(base.replace(/510300/g, '510500'), { symbol: '510300' }),
    /不一致/,
  )

  const brokenSeq = Array.from({ length: 12 }, (_, i) =>
    stockRow({
      n: i === 5 ? 99 : i + 1,
      market: '0',
      code: String(300400 + i),
      name: `S${i}`,
      weight: '1.00%',
    }),
  ).join('')
  const seqHtml = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: brokenSeq,
  })}"};`
  assert.throws(() => parseFullFundArchivesHtml(seqHtml, { symbol: '510300' }), /序号不连续/)

  const starred = Array.from({ length: 12 }, (_, i) =>
    stockRow({
      n: i === 11 ? '12*' : i + 1,
      market: '0',
      code: String(300450 + i),
      name: `T${i}`,
      weight: '1.00%',
    }),
  ).join('')
  const starHtml = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: starred,
  })}"};`
  const starredFund = parseFullFundArchivesHtml(starHtml, { symbol: '510300' })
  assert.equal(starredFund.reportedCount, 12)

  const over = Array.from({ length: 12 }, (_, i) =>
    stockRow({
      n: i + 1,
      market: '0',
      code: String(300500 + i),
      name: `O${i}`,
      weight: i === 0 ? '1.0000001%' : '0.00%',
    }),
  ).join('')
  // 单只 >1 已 bad-weight；用多只合计略超 1
  const overRows = Array.from({ length: 12 }, (_, i) =>
    stockRow({
      n: i + 1,
      market: '0',
      code: String(300600 + i),
      name: `W${i}`,
      weight: i < 10 ? '10.00%' : '0.01%',
    }),
  ).join('')
  const overHtml = `var apidata={ content:"${box({
    title: '2026年2季度股票投资明细',
    asOf: '2026-06-30',
    rowsHtml: overRows,
  })}"};`
  assert.throws(() => parseFullFundArchivesHtml(overHtml, { symbol: '510300' }), /权重总和异常/)

  const trap = sampleFullHtml({
    extraQuarter: false,
    priced: true,
    chgTrap: true,
  })
  const f = parseFullFundArchivesHtml(trap, { symbol: '510300' })
  // 若误读涨跌幅 9.99%，首仓会变成 0.0999
  assert.equal(f.members[0].weight, 0.0145)
  assert.notEqual(f.members[0].weight, 0.0999)
  void over
})

test('合并：旧 asOf 不能覆盖新 asOf', () => {
  const newer = {
    symbol: '510300',
    name: 'A',
    asOf: '2026-06-30',
    source: 'x',
    reportedCount: 12,
    unparsedCount: 0,
    tailRoundedCount: 0,
    complete: true,
    members: [{ symbol: '1', currency: 'CNY', name: 'a', weight: 0.1 }],
  }
  const older = {
    ...newer,
    asOf: '2025-12-31',
    name: 'B',
    members: [{ symbol: '2', currency: 'CNY', name: 'b', weight: 0.2 }],
  }
  assert.equal(mergeFundEntry(newer, older).asOf, '2026-06-30')
  const merged = mergeFullFunds([newer], [older])
  assert.equal(merged[0].asOf, '2026-06-30')
  assert.equal(merged[0].complete, true)
})

test('run 离线重播与假 fetch；复跑不降级', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'full-funds-'))
  const out = join(dir, 'full.json')
  const sourcesDir = join(dir, 'sources')
  mkdirSync(sourcesDir, { recursive: true })
  const fullHtml = sampleFullHtml({ priced: true, chgTrap: true })
  writeFileSync(join(sourcesDir, '510300-2026-06.html'), fullHtml)

  const offline = await run({
    out,
    universe: [{ symbol: '510300', name: '沪深300ETF华泰柏瑞' }],
    sleep: async () => {},
    log: () => {},
    sourcesDir,
    offline: true,
    fetchImpl: async () => {
      throw new Error('offline 不应联网')
    },
  })
  assert.equal(offline.funds[0].asOf, '2026-06-30')
  assert.equal(offline.funds[0].complete, false)
  assert.equal(offline.funds[0].members[0].name, '三星电气')

  writeFileSync(
    out,
    JSON.stringify({
      funds: [
        {
          symbol: '510300',
          name: '旧保',
          asOf: '2026-12-31',
          source: 'keep',
          reportedCount: 99,
          unparsedCount: 0,
          tailRoundedCount: 0,
          complete: true,
          members: [{ symbol: '999999', currency: 'CNY', name: '占位', weight: 0.5 }],
        },
      ],
    }),
  )
  const second = await run({
    out,
    universe: [{ symbol: '510300', name: '沪深300ETF华泰柏瑞' }],
    sleep: async () => {},
    log: () => {},
    sourcesDir,
    offline: true,
  })
  assert.equal(second.funds[0].asOf, '2026-12-31')
  assert.equal(second.funds[0].source, 'keep')
  rmSync(dir, { recursive: true, force: true })
})
