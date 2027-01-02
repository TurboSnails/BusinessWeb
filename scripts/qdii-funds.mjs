// QDII / 跨境基金日更 public/data/qdii-funds.json（TODO 3.7，L-112 要用）：场内收盘、收盘时 IOPV、单位净值、同日溢价、申购状态。
// 口径、名单与来源风险见 scripts/lib/qdii-funds.mjs 文件头。
// 运行：node scripts/qdii-funds.mjs [--out public/data/qdii-funds.json]
// 每个工作日由 company-refresh.yml（UTC 22:00，北京次日 06:00）跑一次：腾讯行情最后一笔就是前一交易日收盘与收盘 IOPV，
// QDII 的 T−1 净值当晚已公布。某只基金失败时保留它上一份条目并标 partial；全部失败不写文件、退出码 1。
// 第二读数：腾讯日线取不到或为空时改用新浪日线（条目标 closeSource: 'sina'，当天没有 IOPV）；
// 每只基金再取一次新浪基金净值核对天天基金，不一致写进 navCheck 并打 GitHub 警告，不改净值、不改 status。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { fetchJson } from './lib/http.mjs'
import { QDII_UNIVERSE, buildFundEntry, crossCheckNavs, dropUnsettledBar, parseEastmoneyNav, parseSinaKline, parseSinaNav, parseTencentKline } from './lib/qdii-funds.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/qdii-funds.json')
const KLINE = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'
const LSJZ = 'https://api.fund.eastmoney.com/f10/lsjz'
const SINA_KLINE = 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
const SINA_NAV = 'https://stock.finance.sina.com.cn/fundInfo/api/openapi.php/CaihuiFundInfoService.getNav'

// 原实现：最多 tries 次（默认 3），不论错误类型都重试，第 i 次失败后等 1000*(i+1) ms（最后一次不等）；
// 单次超时 20s；UA 'Mozilla/5.0'（可被 headers 覆盖）；先 text() 再 !ok 判断、JSON.parse。
// 错误信息保持原样：HTTP 错误为 `HTTP <status>`（不带 URL），解析/网络错误还原为底层异常（unwrapHttpError）。
// 对应 lib/http.mjs：retries = tries - 1、retryOn 恒真、retryDelayMs(n) = 1000*(n+1)、sleepImpl 注入原 sleep
const unwrapHttpError = (e) => { throw e.kind === 'http' ? new Error(`HTTP ${e.status}`) : (e.cause ?? e) }
const getJson = (fetchImpl, url, headers = {}, { tries = 3, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) =>
  fetchJson(url, {
    fetchImpl,
    headers,
    userAgent: 'Mozilla/5.0',
    timeoutMs: 20_000,
    retries: tries - 1,
    retryOn: () => true,
    retryDelayMs: (n) => 1000 * (n + 1),
    sleepImpl: sleep,
  }).catch(unwrapHttpError)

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

export async function run({ fetchImpl = fetch, out = DEFAULT_OUT, log = console.log, sleep = ms => new Promise(r => setTimeout(r, ms)), universe = QDII_UNIVERSE, now = () => new Date() } = {}) {
  // 整批按采集开始时能确认的收盘日取值。即使抓取跨过 15:00，也不能补认盘中的日线。
  const started = now()
  let previous = null
  try { previous = readDataset(out, null).data } catch (e) { log(`旧文件读不了，按首跑处理：${e.message}`) }
  const prevByCode = new Map((previous?.funds ?? []).map(f => [f.code, f]))
  const funds = []
  const failures = []
  let klineAt = null
  let navAt = null
  let sinaKlineAt = null
  let sinaNavAt = null
  const navCheck = { checkedFunds: 0, mismatches: [], unavailable: [] }
  for (const spec of universe) {
    const prev = prevByCode.get(spec.code) ?? null
    try {
      let daily = []
      let quote = null
      let closeSource = null
      if (spec.kind !== 'otc') {
        const symbol = `${spec.exchange}${spec.code}`
        let tencentError = null
        try {
          const parsed = parseTencentKline(await getJson(fetchImpl, `${KLINE}?param=${symbol},day,,,80,`, {}, { sleep }), symbol)
          daily = dropUnsettledBar(parsed.daily, started)
          quote = parsed.quote
          klineAt = new Date().toISOString()
          if (!daily.length) tencentError = new Error('腾讯日线为空')
        } catch (e) {
          tencentError = new Error(`腾讯行情：${e.message}`)
        }
        await sleep(300)
        if (tencentError) {
          // 备用：新浪日线（没有 IOPV，quote 置空，收盘取日线）
          try {
            const bars = dropUnsettledBar(parseSinaKline(await getJson(fetchImpl, `${SINA_KLINE}?symbol=${symbol}&scale=240&ma=no&datalen=80`, {}, { sleep })), started)
            if (!bars.length) throw new Error('新浪日线为空')
            daily = bars
            quote = null
            closeSource = 'sina'
            sinaKlineAt = new Date().toISOString()
            log(`${spec.code} ${tencentError.message}，收盘价改用新浪日线`)
          } catch (e) {
            // LOF 没有场内行情是常态（160213），只记净值；ETF 两家都取不到行情算失败
            if (spec.kind === 'etf') throw new Error(`${tencentError.message}；新浪日线：${e.message}`)
          }
          await sleep(300)
        }
      }
      const navs = await fetchNavs(fetchImpl, spec.code, (prev?.history?.length ?? 0) >= 40 ? 1 : 4, sleep)
      if (!navs.length) throw new Error('天天基金没有净值')
      navAt = new Date().toISOString()
      // 先推一遍拿 asOf 候选；整份 expectedAsOf 在循环后取全体最新收盘日
      const previous = spec.kind !== 'otc' && prev?.history
        ? { ...prev, history: dropUnsettledBar(prev.history, started) } : prev
      const built = buildFundEntry(spec, { daily, navs, quote, previous })
      const entry = closeSource ? { ...built, closeSource } : built
      funds.push(entry)
      // 第二读数：新浪基金净值只核对，取不到或没有共同估值日只记日志（核对源本身不可靠时不告警）
      await sleep(300)
      try {
        const sinaNavs = parseSinaNav(await getJson(fetchImpl, `${SINA_NAV}?symbol=${spec.code}&page=1`, {}, { sleep }))
        sinaNavAt = new Date().toISOString()
        const check = crossCheckNavs(navs, sinaNavs)
        if (check.noOverlap) {
          navCheck.unavailable.push(spec.code)
          log(`${spec.code} 新浪净值与天天基金没有共同估值日，本次不核对`)
        } else {
          navCheck.checkedFunds++
          for (const m of check.mismatches) navCheck.mismatches.push({ code: spec.code, date: m.date, eastmoney: m.primary, sina: m.secondary })
          if (check.mismatches.length) log(`${spec.code} 净值核对不一致：${check.mismatches.map(m => `${m.date} 天天基金 ${m.primary} / 新浪 ${m.secondary}`).join('；')}（读数仍用天天基金）`)
        }
      } catch (e) {
        navCheck.unavailable.push(spec.code)
        log(`${spec.code} 新浪净值取不到，本次不核对：${e.message}`)
      }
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
      closeSource: '只在腾讯行情取不到时出现，值为 sina：当天收盘价改用新浪日线，没有收盘 IOPV',
      navCheck: '用新浪基金净值核对天天基金净值：每只取最近最多 5 个两家都有的估值日，相差超过 0.05% 记为不一致；只提醒，净值仍用天天基金。unavailable 是本次新浪取不到或没有共同估值日、没能核对的基金',
    },
    failures,
    navCheck,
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
    ...(sinaKlineAt ? [{ id: 'sina-kline', url: `${SINA_KLINE}?symbol={sh|sz}{code}&scale=240&ma=no&datalen=80`, fetchedAt: sinaKlineAt }] : []),
    { id: 'sina-fund-nav', url: `${SINA_NAV}?symbol={code}&page=1`, fetchedAt: sinaNavAt },
  ]
  const staleCount = stamped.filter(f => f.stale).length
  const status = failures.length || staleCount ? 'partial' : 'complete'
  const written = writeDatasetFile(out, payload, { asOf, source, status })
  log(`${written ? '已写入' : '内容未变'} ${out}：${stamped.length} 只，失败 ${failures.length}，stale ${staleCount}，asOf ${asOf}，status=${status}`)
  log(`净值核对：核对 ${navCheck.checkedFunds} 只，不一致 ${navCheck.mismatches.length} 处，没能核对 ${navCheck.unavailable.length} 只${navCheck.unavailable.length ? `（${navCheck.unavailable.join('、')}）` : ''}`)
  if (navCheck.mismatches.length) {
    const codes = [...new Set(navCheck.mismatches.map(m => m.code))]
    log(`::warning title=QDII 净值核对::${codes.length} 只基金的天天基金净值与新浪不一致（${codes.join('、')}，共 ${navCheck.mismatches.length} 个估值日），读数仍用天天基金，请人工核对基金公司公告`)
  }
  return { ok: true, written, status, failures, staleCount, navCheck }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const i = args.indexOf('--out')
  const result = await run({ out: i >= 0 ? resolve(args[i + 1]) : DEFAULT_OUT })
  if (!result.ok) process.exitCode = 1
}
