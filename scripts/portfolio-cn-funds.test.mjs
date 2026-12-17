// 境内 ETF 季报前十大：解析、货币、合并不降级、离线本地回退、假 fetch 端到端。
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  CORE_FUNDS,
  JJCC_URL,
  buildUniverse,
  currencyFromMarket,
  inferCurrency,
  mergeFundEntry,
  mergeFunds,
  parseFundArchivesHtml,
  parseLocalFundHoldings,
  parseWeightPct,
  run,
} from './portfolio-cn-funds.mjs'

const SAMPLE_JJCC = `var apidata={ content:"<div class='box'><div class='boxitem w790'><h4 class='t'><label class='left'><a title='沪深300ETF华泰柏瑞' href='http://fund.eastmoney.com/510300.html'>沪深300ETF华泰柏瑞</a>&nbsp;&nbsp;2026年3季度股票投资明细</label><label class='right lab2 xq505'>&nbsp;&nbsp;&nbsp;&nbsp;来源：天天基金&nbsp;&nbsp;&nbsp;&nbsp;截止至：<font class='px12'>2026-09-30</font></label></h4><table><thead><tr><th>序号</th></tr></thead><tbody><tr><td>1</td><td><a href='//quote.eastmoney.com/unify/r/0.300308'>300308</a></td><td class='tol'><a href='//quote.eastmoney.com/unify/r/0.300308'>中际旭创</a></td><td class='tor'>3.56%</td></tr><tr><td>2</td><td><a href='//quote.eastmoney.com/unify/r/1.600519'>600519</a></td><td class='tol'><a href='//quote.eastmoney.com/unify/r/1.600519'>贵州茅台</a></td><td class='tor'>3.09%</td></tr><tr><td>3</td><td class='toc'><span data-texch=''>000660</span></td><td class='toc'><span>SK海力士</span></td><td class='toc'>14.85%</td></tr></tbody></table></div></div>",arryear:[2026],curyear:2026};`

test('权重与市场货币；未知市场号不回退数字码', () => {
  assert.equal(parseWeightPct('3.56%'), 0.0356)
  assert.equal(parseWeightPct('100%'), 1)
  assert.equal(parseWeightPct('坏'), null)
  assert.equal(currencyFromMarket('0'), 'CNY')
  assert.equal(currencyFromMarket('116'), 'HKD')
  assert.equal(currencyFromMarket('105'), 'USD')
  assert.equal(currencyFromMarket('999'), null)
  assert.equal(inferCurrency('AAPL', {}), 'USD')
  assert.equal(inferCurrency('00700', {}), 'HKD')
  assert.equal(inferCurrency('600519', {}), 'CNY')
  assert.equal(inferCurrency('600519', { market: '999' }), null)
  assert.equal(inferCurrency('000660', { name: 'SK海力士', fundName: '中韩半导体ETF' }), null)
})

test('解析东财 jjcc：截止日、前十大、跳过无市场号韩股', () => {
  const f = parseFundArchivesHtml(SAMPLE_JJCC, { symbol: '510300', sourceUrl: JJCC_URL('510300') })
  assert.equal(f.symbol, '510300')
  assert.equal(f.name, '沪深300ETF华泰柏瑞')
  assert.equal(f.asOf, '2026-09-30')
  assert.equal(f.members.length, 2)
  assert.deepEqual(f.members[0], { symbol: '300308', currency: 'CNY', name: '中际旭创', weight: 0.0356 })
  assert.equal(f.skipped.length, 1)
  assert.equal(f.skipped[0].symbol, '000660')
  assert.match(f.source, /FundArchivesDatas/)
})

test('东财中韩基金整只排除', () => {
  const html = SAMPLE_JJCC.replace(/沪深300ETF华泰柏瑞/g, '中韩半导体ETF华泰柏瑞').replace(/510300/g, '513310')
  const f = parseFundArchivesHtml(html, { symbol: '513310' })
  assert.equal(f.skip, true)
  assert.equal(f.reason, 'korea-fund')
})

test('本地 fundHoldings：真实截止日；中韩基金整只跳过', () => {
  const ok = parseLocalFundHoldings({
    code: '515790',
    name: '光伏ETF华泰柏瑞',
    fundHoldings: {
      heading: '光伏ETF华泰柏瑞 2026年2季度股票投资明细 来源：天天基金    截止至： 2026-06-30',
      rows: [
        ['1', '300274', '阳光电源', '', '', '', '10.09%', '1', '1'],
        ['2', '600089', '特变电工', '', '', '', '8.75%', '1', '1'],
      ],
    },
  }, { sourcePath: 'public/data/industry-etf-analysis-2026-10-13.json' })
  assert.equal(ok.asOf, '2026-06-30')
  assert.equal(ok.members[0].weight, 0.1009)
  assert.equal(ok.source, 'public/data/industry-etf-analysis-2026-10-13.json')

  const kr = parseLocalFundHoldings({
    code: '513310',
    name: '中韩半导体ETF华泰柏瑞',
    fundHoldings: {
      heading: '截止至： 2026-06-30',
      rows: [['1', '000660', 'SK海力士', '', '', '', '15.82%', '1', '1']],
    },
  })
  assert.equal(kr.skip, true)
})

test('合并：旧 asOf 不能覆盖新 asOf；同日保留已有', () => {
  const newer = { symbol: '510300', name: 'A', asOf: '2026-09-30', source: 'x', members: [{ symbol: '1', currency: 'CNY', name: 'a', weight: 0.1 }] }
  const older = { symbol: '510300', name: 'B', asOf: '2026-06-30', source: 'y', members: [{ symbol: '2', currency: 'CNY', name: 'b', weight: 0.2 }] }
  assert.equal(mergeFundEntry(newer, older).asOf, '2026-09-30')
  assert.equal(mergeFundEntry(older, newer).asOf, '2026-09-30')
  assert.equal(mergeFundEntry(newer, { ...newer, name: '改' }).name, 'A')
  const merged = mergeFunds([newer], [older, { symbol: '159915', name: 'C', asOf: '2026-09-30', source: 'z', members: newer.members }])
  assert.equal(merged.find((f) => f.symbol === '510300').asOf, '2026-09-30')
  assert.ok(merged.find((f) => f.symbol === '159915'))
})

test('universe 含主流六只且代码六位', () => {
  assert.equal(CORE_FUNDS.length, 6)
  for (const f of CORE_FUNDS) assert.match(f.symbol, /^\d{6}$/)
  const u = buildUniverse({ localPath: join(import.meta.dirname, '../public/data/industry-etf-analysis-2026-10-13.json') })
  assert.ok(u.length >= 6)
  assert.ok(u.some((x) => x.symbol === '515790'))
})

test('run 假 fetch：写入产物且复跑不降级', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cn-funds-'))
  const out = join(dir, 'dom.json')
  mkdirSync(dir, { recursive: true })
  const fetchImpl = async (url) => {
    assert.match(String(url), /code=510300/)
    return {
      ok: true,
      status: 200,
      text: async () => SAMPLE_JJCC,
      arrayBuffer: async () => Buffer.from(SAMPLE_JJCC),
    }
  }
  const first = await run({
    fetchImpl,
    out,
    universe: [{ symbol: '510300', name: '沪深300ETF华泰柏瑞' }],
    sleep: async () => {},
    log: () => {},
  })
  assert.equal(first.funds[0].asOf, '2026-09-30')
  assert.equal(first.funds[0].members.length, 2)

  // 复跑塞一份更旧的本地结果：不应覆盖
  writeFileSync(out, JSON.stringify({
    funds: [{
      symbol: '510300',
      name: '旧',
      asOf: '2026-12-31',
      source: 'keep',
      members: [{ symbol: '999999', currency: 'CNY', name: '占位', weight: 0.5 }],
    }],
  }))
  const second = await run({
    fetchImpl,
    out,
    universe: [{ symbol: '510300', name: '沪深300ETF华泰柏瑞' }],
    sleep: async () => {},
    log: () => {},
  })
  assert.equal(second.funds[0].asOf, '2026-12-31')
  assert.equal(second.funds[0].source, 'keep')
  const disk = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(disk.funds[0].asOf, '2026-12-31')
  rmSync(dir, { recursive: true, force: true })
})

test('拒绝错基金、非季末、重复持仓和权重溢出，避免被错误响应污染',()=>{
  const parse = html => parseFundArchivesHtml(html,{symbol:'510300'})
  assert.throws(()=>parse(SAMPLE_JJCC.replace('510300.html','510500.html')))
  assert.throws(()=>parse(SAMPLE_JJCC.replace('2026-09-30','2026-09-31')))
  assert.throws(()=>parse(SAMPLE_JJCC.replaceAll('1.600519','0.300308')))
  assert.throws(()=>parse(SAMPLE_JJCC.replace('3.56%','99%')))
})
