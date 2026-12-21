// 策略 K 线公共库 · OHLC 合法性与 BarSeries 组装。
// 规则：high ≥ max(open, close)，low ≤ min(open, close)，价格有限且 > 0。任何一根不合法，整条序列退 close 形状
// （[日, 收]，缺高低价时不伪造 OHLC）；不修补、不夹逼。

/** 检查 [日,开,高,低,收,量?]；返回不合法的行（含原因） */
export function ohlcProblems(rows, eps = 1e-9) {
  const bad = []
  let prev = null
  for (const r of rows) {
    const [day, o, h, l, c] = r
    const why = []
    if (prev !== null && !(day > prev)) why.push('日期未升序')
    prev = day
    if (![o, h, l, c].every(v => Number.isFinite(v) && v > 0)) why.push('价格非正或非有限')
    else {
      if (h < Math.max(o, c) * (1 - eps)) why.push('high < max(open, close)')
      if (l > Math.min(o, c) * (1 + eps)) why.push('low > min(open, close)')
      if (h < l) why.push('high < low')
    }
    if (why.length) bad.push({ day, why: why.join('、'), row: r })
  }
  return bad
}

export const isValidOhlc = rows => ohlcProblems(rows).length === 0

const round = (v, dp) => Math.round(v * 10 ** dp) / 10 ** dp

/**
 * 组装 bars/<seriesId>.json 载荷。
 * @param {object} o
 * @param {Array<[string, number, number, number, number, number?]>} o.rows  [日,开,高,低,收,量?]（高低可为 null/NaN 表示缺失 → 直接 close 形状）
 * @param {number} [o.dp=4]  价格显示小数位（量不取整）
 * @returns {{series: object, shape: 'ohlc'|'close', problems: object[]}}
 */
export function buildBarSeries({ seriesId, code, name, currency, adjust, freq = 'D', rows, source, frozen, dp = 4, forceClose = false }) {
  if (!['D', 'W', 'M'].includes(freq)) throw new Error('freq 只能是 D/W/M，且单一频率')
  const hasHL = rows.every(r => Number.isFinite(r[2]) && Number.isFinite(r[3]))
  const problems = hasHL ? ohlcProblems(rows) : [{ day: null, why: '缺高低价', row: null }]
  const ohlc = !forceClose && hasHL && problems.length === 0
  const withVol = ohlc && rows.some(r => r[5] !== undefined && r[5] !== null)
  const bars = ohlc
    ? rows.map(([d, o, h, l, c, v]) => (withVol ? [d, round(o, dp), round(h, dp), round(l, dp), round(c, dp), v ?? 0] : [d, round(o, dp), round(h, dp), round(l, dp), round(c, dp)]))
    : rows.map(r => [r[0], round(r[4], dp)])
  const series = { seriesId, code, name, currency, adjust, freq, shape: ohlc ? 'ohlc' : 'close', bars, source, ...(frozen ? { frozen } : {}) }
  return { series, shape: series.shape, problems }
}

/** 按日期边界把行情切成分片：cuts 是各片的起始日（含），首片从头开始。返回 [{from, to, rows}] */
export function shardRows(rows, cuts) {
  const starts = [rows[0][0], ...cuts]
  return starts.map((from, i) => {
    const next = starts[i + 1]
    const part = rows.filter(r => r[0] >= from && (next === undefined || r[0] < next))
    return { from: part[0]?.[0] ?? from, to: part.at(-1)?.[0] ?? null, rows: part }
  })
}

/** 行情分片 id：标的 + 数据源 + 复权口径 + 冻结版本（sha 前 8 位）；只含小写字母数字和连字符 */
export function seriesIdOf({ code, venue, adjust, sha, part }) {
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return [code, venue, adjust, part, sha ? String(sha).slice(0, 8) : null].filter(Boolean).map(slug).join('-')
}
