// 影子运行（shadow.mjs）的日线数据源解析：东财（fqt=0 不复权 / fqt=1 前复权）作为腾讯被拦时的备用。纯函数，便于测试。
// 2026-11-30（L-095 修复，docs/research/etf-adjust-audit-2026-11-30/FIX-NOTES.md）：前复权是减法复权，
// 有分红 / 拆分的 ETF 改为「不复权 + 前复权」合成按分红比例复权（proportionalFromPair）；腾讯分段改 2 年一段并加连续性断言。
export { proportionalAdjust, proportionalFromPair } from '../../lib/proportional-adjust.mjs'

export const emMarket = (code) => (/^(5|6)/.test(code) ? 1 : 0)
// 东财历史 K 线的同源备用域名（2026-11-28 实测返回相同内容）：GitHub 运行器上主域名常 fetch failed，依次回退
export const EM_KLINE_HOSTS = ['https://push2his.eastmoney.com', 'https://33.push2his.eastmoney.com', 'https://91.push2his.eastmoney.com', 'https://7.push2his.eastmoney.com']
/** fqt：1 = 前复权（默认，减法复权），0 = 不复权（与前复权合成比例复权用），2 = 后复权（加法复权，不要再用） */
export const eastmoneyUrl = (code, endDay, host = EM_KLINE_HOSTS[0], fqt = 1) =>
  `${host}/api/qt/stock/kline/get?secid=${emMarket(code)}.${code}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55&klt=101&fqt=${fqt}&beg=20100101&end=${endDay.replaceAll('-', '')}&lmt=10000`

/** 东财 K 线 → [{date, open, close, high, low}]；校验返回的代码与交易所，防止串号 */
export function parseEastmoney(j, code) {
  const d = j?.data
  if (j?.rc !== 0 || !d || String(d.code) !== code || d.market !== emMarket(code) || !Array.isArray(d.klines)) throw new Error('东财返回异常')
  // fields2=f51..f55：日期、开、收、高、低
  return d.klines.map((s) => String(s).split(','))
    .filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f[0]))
    .map((f) => ({ date: f[0], open: +f[1], close: +f[2], high: +f[3], low: +f[4] }))
}

// ---------------------------------------------------------------- 快照日期与完整性规则（2026-11-28 盘点后补）
// 背景：11-16 / 11-23 两份快照是次日补跑写的——基准缺当天这根时 asOf 退回前一天，但单只 ETF 用的是新一天的日线，
// 结果「前一天的文件里装着后一天的状态」；11-23、11-26 另有 25 只因腾讯拦截、东财不可达而缺失，工作流仍显示成功。

/** 三只基准共同的最新日期：取各自最后一根日期中最早的一个（任何一只缺当天，就整份记前一天，不混用） */
export function commonAsOf(benchBars) {
  return benchBars.map((b) => b.at(-1).date).sort()[0]
}

/**
 * 把日线截到 want（含）为止，并要求最后一根正好是 want：行情没更新到这一天的，不能记成这一天的状态。
 * want 为空（尚未确定 asOf）时只做长度检查。
 */
export function alignBars(bars, want, min = 150) {
  const b = want ? bars.filter((x) => x.date <= want) : bars
  if (b.length < min) throw new Error('too few ' + b.length)
  if (want && b.at(-1).date !== want) throw new Error(`日线只到 ${b.at(-1).date}，缺 ${want}`)
  return b
}

export const isComplete = (snap) => Array.isArray(snap?.missing) && snap.missing.length === 0

/** 同一数据日期已有快照时是否用新结果覆盖：已完整的冻结不改；不完整的只被不少于它的结果覆盖 */
export function shouldOverwrite(prev, next) {
  if (!prev) return true
  if (isComplete(prev)) return false
  return (next.summary?.n ?? next.items?.length ?? 0) >= (prev.summary?.n ?? prev.items?.length ?? 0)
}

/** 本次运行的退出码：0 = 这一天的快照完整；3 = 已保存但不完整（工作流在提交后据此失败，数据巡检告警） */
export const snapshotExitCode = (finalSnap) => (isComplete(finalSnap) ? 0 : 3)

// ---------------------------------------------------------------- 同日不完整快照：只补 missing（PATCH_SHADOW_ASOF）
const ADJUST_OK = new Set(['qfq', 'tr'])

/**
 * 修补前闸门：必须同日、不完整、冻结名单版本/代码对齐、原记录日期与复权字段合法、择时重算与快照一致。
 * 通过才允许把 filled 并进副本；完整快照直接拒绝。
 */
export function assertShadowPatchable(prev, { asOf, universe, timing, events = {} } = {}) {
  if (!prev) throw new Error('无基线快照，不能修补')
  if (isComplete(prev)) throw new Error(`${prev.asOf ?? asOf} 已完整，拒绝修补`)
  if (!asOf || prev.asOf !== asOf) throw new Error(`基准日不一致：快照 ${prev.asOf} vs 本次 ${asOf}`)
  if (!universe?.version || prev.universeVersion !== universe.version) {
    throw new Error(`冻结名单版本不一致：快照 ${prev.universeVersion} vs 当前 ${universe?.version}`)
  }
  const codes = new Set((universe.items ?? []).map((u) => u.code))
  const missingCodes = (prev.missing ?? []).map((m) => m.code)
  if (!missingCodes.length) throw new Error('missing 为空却判定不完整，拒绝修补')
  const missSet = new Set(missingCodes)
  if (missSet.size !== missingCodes.length) throw new Error('missing 代码重复')
  for (const c of missSet) {
    if (!codes.has(c)) throw new Error(`missing ${c} 不在冻结名单`)
  }
  const seen = new Set()
  for (const it of prev.items ?? []) {
    if (!it?.code || !codes.has(it.code)) throw new Error(`原记录 ${it?.code} 不在冻结名单`)
    if (missSet.has(it.code)) throw new Error(`原记录与 missing 重叠 ${it.code}`)
    if (seen.has(it.code)) throw new Error(`原记录重复 ${it.code}`)
    seen.add(it.code)
    if (it.date !== asOf) throw new Error(`原记录 ${it.code} 日期 ${it.date} ≠ ${asOf}`)
    if (!ADJUST_OK.has(it.adjust)) throw new Error(`原记录 ${it.code} 复权规则异常：${it.adjust}`)
    const mustTr = events.dividends?.[it.code]?.length || events.splits?.[it.code]?.length
    if (mustTr && it.adjust !== 'tr') throw new Error(`原记录 ${it.code} 在分红送配表中但 adjust≠tr`)
  }
  if (seen.size + missSet.size !== codes.size) {
    throw new Error(`条目 ${seen.size} + missing ${missSet.size} ≠ 冻结名单 ${codes.size}`)
  }
  if (timing?.hs300Bull !== prev.timing?.hs300Bull || timing?.cybBull !== prev.timing?.cybBull) {
    throw new Error(`择时重算与快照不一致：本次 hs=${timing?.hs300Bull}/cyb=${timing?.cybBull}，快照 hs=${prev.timing?.hs300Bull}/cyb=${prev.timing?.cybBull}`)
  }
  return { missingCodes: [...missSet] }
}

/** 把新取到的 missing 条目并进原快照：保留成功条目与基准来源，按冻结名单排序，重算 summary / sources 计数 */
export function mergeShadowPatch(prev, filled, stillMissing, universe) {
  const byCode = new Map((prev.items ?? []).map((it) => [it.code, it]))
  const pending = new Set(prev.missing.map(m => m.code))
  for (const it of [...filled, ...stillMissing]) {
    if (!pending.delete(it.code) || byCode.has(it.code)) throw new Error(`非缺失或重复代码 ${it.code}`)
  }
  if (pending.size) throw new Error('补抓结果未覆盖全部缺失代码')
  for (const it of filled) {
    if (it.date !== prev.asOf || !Number.isFinite(it.close) || it.close <= 0 ||
        !ADJUST_OK.has(it.adjust) || !['em', 'tencent'].includes(it.src) ||
        typeof it.hs?.holding !== 'boolean' || typeof it.cyb?.holding !== 'boolean') {
      throw new Error(`补抓记录异常 ${it.code}`)
    }
    byCode.set(it.code, it)
  }
  const items = (universe.items ?? []).map((u) => byCode.get(u.code)).filter(Boolean)
  const missing = (stillMissing ?? []).map((m) => ({ code: m.code, error: m.error }))
  return {
    ...prev,
    generatedAt: new Date().toISOString(),
    summary: {
      n: items.length,
      hsHolding: items.filter((x) => x.hs?.holding).length,
      cybHolding: items.filter((x) => x.cyb?.holding).length,
      missing: missing.length,
    },
    sources: {
      benchmarks: prev.sources?.benchmarks ?? {},
      tencent: items.filter((x) => x.src === 'tencent').length,
      em: items.filter((x) => x.src === 'em').length,
      adjust: {
        benchmarks: prev.sources?.adjust?.benchmarks ?? {},
        tr: items.filter((x) => x.adjust === 'tr').length,
        qfq: items.filter((x) => x.adjust === 'qfq').length,
      },
    },
    items,
    missing,
  }
}

// ---------------------------------------------------------------- 腾讯分段与连续性（L-095：每段最多只回最近 640 根）
// 旧写法每 3 年一段（约 730 根），每段开头 1–5 个月被截掉：2013、2016、2019、2022 年 1–5 月整段缺失。
export const TENCENT_MAX_ROWS = 640

/** 腾讯日线分段：startYear 起每 2 年一段（约 490 根 < 640），结束日期不写到 today 之后（腾讯在结束日晚于今天时只回到昨天） */
export function tencentSegments(startYear, today) {
  const out = []
  for (let y = startYear; y <= +today.slice(0, 4); y += 2) {
    const stop = `${y + 1}-12-31`
    out.push([`${y}-01-01`, stop < today ? stop : today])
  }
  return out
}

// 收盘后指定结束日的前复权接口仍可能少最后一天。只对最后一段留空结束日，
// 起点与历史段不变，仍在本地按北京时间过滤未收盘日。
export function tencentSegmentUrl(host, symbol, from, to, today, kind) {
  const end = to === today ? '' : to
  return `${host}/appstock/app/fqkline/get?param=${symbol},day,${from},${end},1000,${kind === 'raw' ? '' : 'qfq'}`
}

// 腾讯临时追加的末根 ETF 日线有时只保留两位小数。只对已有的同日 K 线校准精度，
// 不用报价拼接缺失交易日。末日的前复权价应等于原价，复权历史交给原算法处理。
export function preciseClosingRow(row, quote, code, today) {
  if (!row || row[0] !== today) return row
  const values = row.slice(1, 5)
  const needsQuote = values.some(v => !/\.\d{3,}$/.test(String(v)))
  if (!quote && !needsQuote) return row
  const stamp = String(quote?.[30] ?? '')
  if (quote?.[2] !== code || !/^\d{14}$/.test(stamp) || stamp.slice(0, 8) !== today.replaceAll('-', '') || stamp.slice(8) < '150000') {
    throw new Error(`${code} 缺少同日收盘报价，不能核实日线`)
  }
  const prices = [quote[5], quote[3], quote[33], quote[34]].map(Number)
  const [open, close, high, low] = prices
  if (prices.some((p, i) => !Number.isFinite(p) || !(p > 0) || !(Number(values[i]) > 0)
    || Math.abs(p - Number(values[i])) > (/\.\d{3,}$/.test(String(values[i])) ? 0.0005 : 0.00501))
    || low > Math.min(open, close) || high < Math.max(open, close)) {
    throw new Error(`${code} 收盘报价与最新日线不一致`)
  }
  return [today, ...prices, ...row.slice(5)]
}

/** 一段返回满 640 根说明被截断（该段开头缺行情），不能静默使用 */
export function assertSegmentComplete(rows, from, to) {
  if ((rows?.length ?? 0) >= TENCENT_MAX_ROWS) throw new Error(`腾讯 ${from}–${to} 返回 ${rows.length} 根，已触及上限，该段开头缺行情`)
}

/**
 * 相邻两根间隔不超过 maxGapDays 个自然日：A 股最长的春节 / 国庆休市（含 2020 年春节延长）不超过 12 天，15 天以上视为缺行情。
 * 成交稀少、本来就有长时间无成交的品种（161716 债券 LOF：2015–2018 年多次 17–31 天无成交）列入 SPARSE_CODES 跳过。
 */
export const SPARSE_CODES = new Set(['161716'])
export function assertContinuous(bars, code = '', maxGapDays = 15) {
  if (SPARSE_CODES.has(code)) return bars
  for (let i = 1; i < bars.length; i++) {
    const gap = (Date.parse(bars[i].date) - Date.parse(bars[i - 1].date)) / 86_400_000
    if (gap > maxGapDays) throw new Error(`${code} 日线 ${bars[i - 1].date} 至 ${bars[i].date} 相隔 ${gap} 天，疑似缺行情`)
  }
  return bars
}

// ---------------------------------------------------------------- 哪些 ETF 要合成比例复权（多取一份不复权日线）

/** 存档快照 → Map(code → [[date, close]])：快照里记的是当天收盘（前复权最新一天 = 不复权价） */
export function archiveCloses(snapshots) {
  const out = new Map()
  for (const s of snapshots) for (const it of s?.items ?? []) {
    if (!(it?.close > 0) || !it.date) continue
    if (!out.has(it.code)) out.set(it.code, [])
    out.get(it.code).push([it.date, it.close])
  }
  return out
}

/**
 * 是否需要「不复权 + 前复权」合成：分红送配表（adjust-events.json）里有分红或拆分的；
 * 或者存档快照记下的某天收盘，与这次取到的前复权同一天对不上（说明那天之后发生了新的分红 / 拆分，前复权整段被改写）。
 * 其余 ETF 前复权 = 不复权 = 比例复权，不必多取（控制腾讯限流）。
 */
export function needsProportional(code, qfqBars, { events = {}, archive = new Map() } = {}) {
  if (events.dividends?.[code]?.length || events.splits?.[code]?.length) return true
  const seen = archive.get(code)
  if (!seen?.length) return false
  const q = new Map(qfqBars.map((b) => [b.date, b.close]))
  return seen.some(([date, close]) => q.has(date) && Math.abs(q.get(date) - close) > 0.0005)
}
