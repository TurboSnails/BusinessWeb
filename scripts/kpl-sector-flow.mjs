// 板块资金流数据：每个交易日收盘后运行（.github/workflows/kpl-tabs.yml），生成 public/data/kpl-sector-flow.json，
// 供「A 股板块轮动 · 资金流向」页签（/sector-rotation#sector-flow）使用。口径与计算见 scripts/kpl-sector-flow-lib.mjs。
// 每次都从新浪重取全部板块最近 DAYS 个交易日的历史（每类一次列表 + 每板块一次历史），不依赖本地累积，漏跑的日子下次自动补上。
// 环境变量：FORCE=1 不论日期与是否已是最新都重取；WRITE=0 只打印摘要不写文件。
import fs from 'node:fs'
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import {
  DAYS, KINDS, MIN_ACTIVE, MIN_TREND_SHARE, buildKind, coverage, latestDate, nodeNames, parseBoardList, parseTrend, recentDates, snapshotMatches,
} from './kpl-sector-flow-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const OUT = 'public/data/kpl-sector-flow.json'
const API = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const FORCE = process.env.FORCE === '1'
const WRITE = process.env.WRITE !== '0'
const CONCURRENCY = 4

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://finance.sina.com.cn/' }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = new TextDecoder('gb18030').decode(await res.arrayBuffer()).trim()
      return text === 'null' || text === '' ? [] : JSON.parse(text)
    } catch (e) {
      if (attempt >= 2) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}

const bj = new Date(Date.now() + 8 * 3600_000)
const today = bj.toISOString().slice(0, 10)
const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes()
const closed = minutes >= 15 * 60 + 5
// 应已落地的最近交易日；当天未收盘时，当天的行（盘中数据）一律丢弃
const expected = isTradingDay(today) && closed ? today : prevTradingDay(today)
const before = isTradingDay(today) && !closed ? today : null

let prev = null
try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { prev = null }
if (!FORCE && prev?.asOf && prev.asOf >= expected) {
  console.log(`已是最新（${prev.asOf}），跳过`)
  process.exit(0)
}

const names = nodeNames(await get(`${API}Market_Center.getHQNodes`).catch(() => []))
const lists = {}
const trends = {}
for (const [kind, fenlei] of Object.entries(KINDS)) {
  lists[kind] = parseBoardList(await get(`${API}MoneyFlow.ssl_bkzj_bk?page=1&num=1000&sort=netamount&asc=0&fenlei=${fenlei}`), kind)
  trends[kind] = new Map()
  let cursor = 0, failed = 0
  const rows = lists[kind]
  const worker = async () => {
    while (cursor < rows.length) {
      const r = rows[cursor++]
      try {
        const body = await get(`${API}MoneyFlow.ssl_bkzj_zjlrqs?page=1&num=${DAYS + 5}&sort=opendate&asc=0&bankuai=${encodeURIComponent(r.code)}`)
        const days = parseTrend(body, { before })
        if (days.length) trends[kind].set(r.code, days)
      } catch { failed++ }
      await sleep(80)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  console.log(`${kind}：${rows.length} 个板块，取到历史 ${trends[kind].size}，失败 ${failed}`)
}

const asOf = latestDate(new Map([...trends.industry, ...trends.concept]))
if (!asOf) throw new Error('没有取到任何板块历史')
for (const kind of Object.keys(KINDS)) {
  const { active, upToDate } = coverage(trends[kind], asOf)
  if (active < MIN_ACTIVE[kind]) throw new Error(`${kind} 在用板块只有 ${active} 个`)
  if (upToDate < active * MIN_TREND_SHARE) throw new Error(`${kind} 只有 ${upToDate}/${active} 个在用板块取到 ${asOf} 的历史`)
  console.log(`${kind}：在用 ${active}，到 ${asOf} 的 ${upToDate}`)
}
if (asOf < expected) console.warn(`::warning::新浪板块资金最新只到 ${asOf}，应为 ${expected}；仍写入已有数据`)
if (prev?.asOf && asOf < prev.asOf) { console.log(`新数据 ${asOf} 早于已有 ${prev.asOf}，不覆盖`); process.exit(0) }

const dates = recentDates([trends.industry, trends.concept], asOf)
const out = {
  version: 1, generatedAt: new Date().toISOString(), asOf, dates,
  note: '新浪财经板块资金流向，盘后统计，不是买卖建议。净流入 = 流入资金 − 流出资金；净流入占比 = 净流入 ÷ 板块成交额（新浪「净流入率」）。行业为证监会行业分类，概念为新浪概念。涨跌幅为成分股等权平均。',
  industry: [], concept: [],
  sources: [
    { id: 'sina-bkzj', label: '新浪财经 · 板块资金流向', url: 'https://vip.stock.finance.sina.com.cn/moneyflow/#sczjlx' },
    { id: 'sina-bkzj-history', label: '新浪财经 · 板块资金流入趋势', url: 'https://vip.stock.finance.sina.com.cn/moneyflow/#hyzjl' },
  ],
}
for (const kind of Object.keys(KINDS)) {
  const same = snapshotMatches(lists[kind], trends[kind], asOf)
  if (!same) console.warn(`::warning::${kind} 当日列表与 ${asOf} 历史对不上，流入 / 流出 / 领涨股留空`)
  out[kind] = buildKind(lists[kind], trends[kind], names, dates, asOf, same)
}

const summary = { asOf, dates: dates.length, from: dates[0], industry: out.industry.length, concept: out.concept.length, topIn: out.industry.slice(0, 3).map(b => `${b.name}:${b.net.at(-1)}`), topOut: out.industry.slice(-3).map(b => `${b.name}:${b.net.at(-1)}`) }
if (!WRITE) console.log('WRITE=0，只打印摘要')
else writeDatasetFile(OUT, out) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
console.log(JSON.stringify(summary))
