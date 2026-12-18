const openMonthFrom = last => { const d = new Date(`${last.slice(0, 7)}-01T00:00:00Z`); d.setUTCDate(0); return d.toISOString().slice(0, 10) }

/**
 * 新序列必须完整覆盖旧序列，且已收盘的观测不得改写。
 * open：'month' 当月区间可变；'last' 只有末尾一个点可变（按周取点的参考 PE，本周最新点会滚动替换）。
 */
export function assertRetained(old, fresh, label, open = null) {
  if (!old?.length) return
  if (!fresh?.length || fresh[0][0] > old[0][0] || fresh.at(-1)[0] < old.at(-1)[0]) throw new Error(`${label} 历史覆盖退化，保留原快照`)
  const settled = open === 'month' ? old.filter(p => p[0] < openMonthFrom(old.at(-1)[0])) : open === 'last' ? old.slice(0, -1) : old
  if (fresh.length < settled.length) throw new Error(`${label} 历史覆盖退化，保留原快照`)
  const current = new Map(fresh.map(p => [p[0], p[1]]))
  if (settled.some(p => current.get(p[0]) !== p[1])) throw new Error(`${label} 历史观测被改写，保留原快照；请走明确人工导入`)
}

/**
 * 雅虎月线按交易所当地时间标在当月 1 日（parseMonthly → yahooBarDate），末尾可多一行当日最新价。
 * 其他日期说明日期换算回退了（例如又按 UTC 把东八区月线标成上月月末），不能发布。
 */
export function assertYahooMonthLabels(ix, label) {
  if (!/Yahoo/i.test(ix?.priceSource ?? '') || !Array.isArray(ix?.monthly)) return
  const bad = ix.monthly.slice(0, -1).find(([d]) => typeof d !== 'string' || !d.endsWith('-01'))
  if (bad) throw new Error(`${label} 雅虎月线日期应为当月 1 日（交易所当地时间），出现 ${bad[0]}，保留原快照`)
}

/**
 * 自动更新时逐个指数把关月线：某个指数这次拿到的历史变短、改写了已收盘月份或最新日期回退，
 * 只让这个指数沿用旧的月线和最新价并返回警告，其余指数照常更新，避免一个来源异常拖垮整份快照。
 */
export function keepRegressedMonthly(next, previous) {
  const warnings = []
  for (const [key, ix] of Object.entries(next?.indexes ?? {})) {
    const old = previous?.indexes?.[key]
    if (!old?.monthly?.length || ix === old) continue
    try {
      assertYahooMonthLabels(ix, `${key} 月线`)
      assertRetained(old.monthly, ix.monthly, `${key} 月线`, 'month')
      if (old.latest?.date > ix.latest?.date) throw new Error(`${key} 最新观测回退，保留原快照`)
    } catch (error) {
      next.indexes[key] = { ...ix, monthly: old.monthly, latest: old.latest, priceSource: old.priceSource }
      warnings.push(`${ix.name ?? key}：${error.message.replace('，保留原快照', '')}，沿用旧月线`)
    }
  }
  return warnings
}

/**
 * HoM 偶发修订已落盘的周度点（forwardOwn、纳指滚动 PE、年末远期 PE）时，不要整次 index:update 中止：
 * 只把该指数的对应序列退回上一版并告警（与 keepRegressedMonthly 同思路）。
 */
export const HOM_SERIES = [['refOwn', '自算Forward PE'], ['refTrailing', '滚动PE（HoM）'], ['fpeYearEnd', '年末远期PE（HoM）']]
export function keepRewrittenRefOwn(next, previous) {
  const warnings = []
  for (const [key, ix] of Object.entries(next?.indexes ?? {})) {
    for (const [field, label] of HOM_SERIES) {
      const cur = next.indexes[key]
      const old = previous?.indexes?.[key]?.[field]
      if (!old?.points?.length || !cur[field] || cur[field] === old) continue
      if (old.source !== cur[field].source) continue
      try {
        assertRetained(old.points, cur[field].points, `${key} ${label}`, 'last')
      } catch (error) {
        next.indexes[key] = { ...cur, [field]: old }
        warnings.push(`${ix.name ?? key}：${error.message.replace('，保留原快照', '')}，沿用旧 ${field}`)
      }
    }
  }
  return warnings
}

/** 写盘前验证：自动更新不得静默改写历史；人工导入可明确修订，但仍须通过结构与日期门禁。 */
export function assertIndexSnapshot(next, previous = null, asOf = new Date().toISOString().slice(0, 10), options = {}) {
  const entries = Object.entries(next?.indexes ?? {})
  if (!entries.length) throw new Error('没有可发布的指数')
  // generatedAt 是 ISO 时间（统一外壳）；旧快照只写日期，取日期部分两者通用
  const cutoff = typeof next?.generatedAt === 'string' ? next.generatedAt.slice(0, 10) : asOf
  const realDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
  const validDate = d => realDate(d) && d <= asOf && d <= cutoff
  if (!realDate(asOf) || !realDate(cutoff) || cutoff > asOf) throw new Error('快照日期无效或超出截止日')
  const valid = rows => Array.isArray(rows) && rows.every((p, i) => Array.isArray(p) && validDate(p[0]) && Number.isFinite(p[1]) && p[1] > 0 && (!i || rows[i - 1][0] < p[0]))
  // 月线最后一根是当月未收盘的 K 线（本站 PE 当月值同理，随月内刷新变化），旧快照末尾还可能追加了当日最新价，二者每次运行都会变；
  // 可变区从上月最后一天算起：腾讯月线标在当月最后一个交易日，上月最后一天之后的点都属于当月或更晚。
  // （雅虎月线 2026-12 起按交易所当地时间标在当月 1 日；此前恒指、上证按 UTC 标成上月月末，已由 scripts/fix-index-monthly-labels.mjs 修正。）
  const retain = (old, fresh, label, open = null) => {
    if (!options.allowHistoryRewrite) assertRetained(old, fresh, label, open)
  }
  for (const key of Object.keys(previous?.indexes ?? {})) if (!next.indexes[key]) throw new Error(`${key} 指数消失，保留原快照`)
  for (const [key, ix] of entries) {
    if (!ix.latest || !Number.isFinite(ix.latest.value) || ix.latest.value <= 0 || !validDate(ix.latest.date) || !valid(ix.monthly) || !ix.monthly.length || !valid(ix.fpe) || (ix.ref && !valid(ix.ref.points)) || HOM_SERIES.some(([f]) => ix[f] && !valid(ix[f].points))) throw new Error(`${key} 指数数据结构或观测无效`)
    assertYahooMonthLabels(ix, key)
    const old = previous?.indexes?.[key]
    retain(old?.monthly, ix.monthly, `${key} 月线`, 'month')
    retain(old?.fpe, ix.fpe, `${key} 本站PE`, 'month')
    if (old?.ref && old.ref.source === ix.ref?.source) retain(old.ref.points, ix.ref?.points, `${key} 参考PE`, 'last')
    // refOwn：HoM 偶发修订由 keepRewrittenRefOwn 先退回旧序列；此处仍硬校验，避免漏网改写进盘
    for (const [f, label] of HOM_SERIES) if (old?.[f] && old[f].source === ix[f]?.source) retain(old[f].points, ix[f]?.points, `${key} ${label}`, 'last')
    if (old?.latest?.date > ix.latest.date) throw new Error(`${key} 最新观测回退，保留原快照`)
  }
}
