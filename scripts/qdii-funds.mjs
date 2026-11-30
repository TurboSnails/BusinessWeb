// QDII / 跨境基金日更 public/data/qdii-funds.json（TODO 3.7，L-112 要用）：场内收盘、收盘时 IOPV、单位净值、同日溢价、申购状态。
// 口径、名单与来源风险见 scripts/lib/qdii-funds.mjs 文件头。
// 运行：node scripts/qdii-funds.mjs [--out public/data/qdii-funds.json]
// 每个工作日由 company-refresh.yml（UTC 22:00，北京次日 06:00）跑一次：腾讯行情最后一笔就是前一交易日收盘与收盘 IOPV，
// QDII 的 T−1 净值当晚已公布。某只基金失败时保留它上一份条目并标 partial；全部失败不写文件、退出码 1。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { QDII_UNIVERSE, buildFundEntry, parseEastmoneyNav, parseTencentKline } from './lib/qdii-funds.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/qdii-funds.json')
const KLINE = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'
const LSJZ = 'https://api.fund.eastmoney.com/f10/lsjz'

async function getJson(fetchImpl, url, headers = {}, { tries = 3, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0', ...headers }, signal: AbortSignal.timeout(20_000) })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return JSON.parse(text)
    } catch (e) {
      last = e
      if (i < tries - 1) await sleep(1000 * (i + 1))
    }
  }
  throw last
}

/** 净值：首次（或历史不足）取 4 页 = 80 个估值日，之后只取第 1 页（20 个）与已有历史合并 */
async function fetchNavs(fetchImpl, code, pages, sleep) {
  const out = []
  for (let p = 1; p <= pages; p++) {
    const body = await getJson(fetchImpl, `${LSJZ}?fundCode=${code}&pageIndex=${p}&pageSize=20`, { Referer: 'https://fundf10.eastmoney.com/' }, { sleep })
    out.push(...parseEastmoneyNav(body))
    if ((body?.Data?.LSJZList ?? []).length < 20) break
    await sleep(350)
  }
  return [...new Map(out.map(n => [n.date, n])).values()].sort((a, b) => a.date.localeCompare(b.date))
}

export async function run({ fetchImpl = fetch, out = DEFAULT_OUT, log = console.log, sleep = ms => new Promise(r => setTimeout(r, ms)), universe = QDII_UNIVERSE } = {}) {
  let previous = null
  try { previous = readDataset(out, null).data } catch (e) { log(`旧文件读不了，按首跑处理：${e.message}`) }
  const prevByCode = new Map((previous?.funds ?? []).map(f => [f.code, f]))
  const funds = []
  const failures = []
  let klineAt = null
  let navAt = null
  for (const spec of universe) {
    const prev = prevByCode.get(spec.code) ?? null
    try {
      let daily = []
      let quote = null
      if (spec.kind !== 'otc') {
        const symbol = `${spec.exchange}${spec.code}`
        try {
          const parsed = parseTencentKline(await getJson(fetchImpl, `${KLINE}?param=${symbol},day,,,80,`, {}, { sleep }), symbol)
          daily = parsed.daily
          quote = parsed.quote
          klineAt = new Date().toISOString()
        } catch (e) {
          // LOF 没有场内行情是常态（160213），只记净值；ETF 取不到行情算失败
          if (spec.kind === 'etf') throw new Error(`腾讯行情：${e.message}`)
        }
        if (spec.kind === 'etf' && !daily.length) throw new Error('腾讯日线为空')
        await sleep(300)
      }
      const navs = await fetchNavs(fetchImpl, spec.code, (prev?.history?.length ?? 0) >= 40 ? 1 : 4, sleep)
      if (!navs.length) throw new Error('天天基金没有净值')
      navAt = new Date().toISOString()
      // 先推一遍拿 asOf 候选；整份 expectedAsOf 在循环后取全体最新收盘日
      const entry = buildFundEntry(spec, { daily, navs, quote, previous: prev })
      funds.push(entry)
      const l = entry.latest
      log(`${spec.code} ${entry.name ?? ''}：${l.close != null ? `收盘 ${l.close}（${l.date}），IOPV ${l.iopv ?? '—'}，同日溢价 ${l.premium != null ? (l.premium * 100).toFixed(2) + '%' : '—'}（${l.premiumDate ?? '—'}），` : ''}净值 ${l.nav}（${l.navDate}），${l.purchase ?? ''}`)
    } catch (e) {
      failures.push(`${spec.code}：${e.message}`)
      if (prev) funds.push(prev)
      log(`${spec.code} 失败，${prev ? '保留上一份' : '无旧条目'}：${e.message}`)
    }
    await sleep(300)
  }
  if (failures.length === universe.length) {
    log('全部基金失败，不写文件（保留上一份）')
    return { ok: false, written: false, failures }
  }
  const payload = {
    definitions: {
      premium: '场内收盘 ÷ 同一估值日单位净值 − 1（L-112 口径；QDII 净值晚 1–2 个交易日公布，最近几天为空，下次运行补上）',
      premiumIopv: '场内收盘 ÷ 收盘时 IOPV − 1（腾讯行情最后一笔）',
      navPremium: '场内收盘 ÷ 最新已公布净值 − 1（净值日早于收盘日，只作参考）',
      history: '[估值日, 场内收盘, 单位净值, 同日溢价, 收盘 IOPV]，最近 60 行；IOPV 只能逐日积累',
    },
    failures,
    funds,
  }
  const asOf = funds.map(f => f.latest?.date).filter(Boolean).sort().at(-1) ?? null
  // 按应到交易日（本批最新收盘日）给落后单只标 stale，并重算条目
  const stamped = funds.map(f => {
    if (!asOf || !f.latest?.date || f.latest.date >= asOf || f.kind === 'otc') return f
    return { ...f, stale: true }
  })
  payload.funds = stamped
  const source = [
    { id: 'tencent-quote', url: `${KLINE}?param={sh|sz}{code},day,,,80,`, fetchedAt: klineAt },
    { id: 'eastmoney-fund-nav', url: `${LSJZ}?fundCode={code}`, fetchedAt: navAt },
  ]
  const staleCount = stamped.filter(f => f.stale).length
  const status = failures.length || staleCount ? 'partial' : 'complete'
  const written = writeDatasetFile(out, payload, { asOf, source, status })
  log(`${written ? '已写入' : '内容未变'} ${out}：${stamped.length} 只，失败 ${failures.length}，stale ${staleCount}，asOf ${asOf}，status=${status}`)
  return { ok: true, written, status, failures, staleCount }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const i = args.indexOf('--out')
  const result = await run({ out: i >= 0 ? resolve(args[i + 1]) : DEFAULT_OUT })
  if (!result.ok) process.exitCode = 1
}
