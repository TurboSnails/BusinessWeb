// 影子运行（shadow.mjs）的日线数据源解析：东财前复权（fqt=1）作为腾讯被拦时的备用。纯函数，便于测试。
export const emMarket = (code) => (/^(5|6)/.test(code) ? 1 : 0)
// 东财历史 K 线的同源备用域名（2026-11-28 实测返回相同内容）：GitHub 运行器上主域名常 fetch failed，依次回退
export const EM_KLINE_HOSTS = ['https://push2his.eastmoney.com', 'https://33.push2his.eastmoney.com', 'https://91.push2his.eastmoney.com', 'https://7.push2his.eastmoney.com']
export const eastmoneyUrl = (code, endDay, host = EM_KLINE_HOSTS[0]) =>
  `${host}/api/qt/stock/kline/get?secid=${emMarket(code)}.${code}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55&klt=101&fqt=1&beg=20100101&end=${endDay.replaceAll('-', '')}&lmt=10000`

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
