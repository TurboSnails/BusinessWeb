import { isCalendarDate } from '../../utils/datasetEnvelope'
import { benchmarks } from './topics'
import type { Datasets, Market, Metric, Point, Reading } from './types'

export const markets = { us: '美股 SPY', qqq: '美股 QQQ', cn: 'A 股', hk: '港股' }
export const indices = { us: '标普 500', qqq: '纳指 100', cn: '沪深 300', hk: '恒生指数' }
const indexKeys = benchmarks
const path = '/monitor?tab=market-cycle'
export function object(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
}
function child(data: unknown, ...keys: string[]) {
  return keys.reduce<Record<string, unknown>>((v, k) => object(v[k]), object(data))
}
export function series(raw: unknown, breadth = false): Point[] {
  const values = new Map<string, number>()
  if (Array.isArray(raw)) for (const row of raw) {
    if (!Array.isArray(row)) continue
    const [day, value] = row
    if (isCalendarDate(day) && Number.isFinite(value) && (breadth ? value >= 0 && value <= 100 : value > 0)) values.set(day, value)
  }
  return [...values].sort(([a], [b]) => a.localeCompare(b))
}
export function prices(m: Market, data: Datasets): Point[] {
  if (m === 'hk') return series(child(data['index-history'], 'indexes', 'hsi').daily).slice(-540)
  if (m === 'us' || m === 'qqq') {
    const symbol = m === 'us' ? 'SPY' : 'QQQ'
    const { symbol: ticker, currency, seriesStatus, dates, adjClose } = object(data['portfolio-prices/' + symbol])
    if (ticker !== symbol || currency !== 'USD' || seriesStatus !== 'ok' ||
        !Array.isArray(dates) || !Array.isArray(adjClose) || dates.length !== adjClose.length) return []
    return series(dates.map((d,i) => [d, adjClose[i]])).slice(-540)
  }
  const id = indexKeys[m]
  const d = object(data['return-benchmark-' + id])
  if (d.id !== id || d.code !== '000300.SH' || d.currency !== 'CNY') return []
  return series(d.prices).slice(-540)
}
function usBreadth(data: Datasets, slug: string, name: string): Metric | undefined {
  const raw = child(data['us-market-breadth'], 'breadth', slug)
  const { covered, total, date, above200 } = raw
  if (typeof covered !== 'number' || typeof total !== 'number' || !(covered > 0 && covered <= total)
    || !isCalendarDate(date) || typeof above200 !== 'number' || !(above200 >= 0 && above200 <= 100)) return
  const points = series(raw.history, true).filter(([d]) => d < date).slice(-119)
  points.push([date, above200])
  return { label: name + ' · 站上 200 日线占比', points, unit: '%', frequency: '日', source: '美股市场宽度 · Yahoo 复权收盘',
    note: '站上 200 日均线的成分股占比。覆盖 ' + covered + '/' + total + ' 只。按当前名单回算，存在幸存者偏差。' }
}
function asiaBreadth(m: 'cn' | 'hk', data: Datasets): Metric | undefined {
  const rows = child(data['market-cycle-breadth-history'], 'markets')[indexKeys[m]]
  if (!Array.isArray(rows)) return
  const points = series(rows.filter(r => r?.qualified === true && r.kind === 'observed')
    .map(r => [r.observationDate, r.breadth]), true).slice(-120)
  if (!points.length) return
  return { label: indices[m] + ' · 站上 200 日线占比', points, unit: '%', frequency: '周', source: '市场周期 · 已留档的成分宽度',
    note: '站上 200 日均线的成分股占比。仅含通过覆盖检查的观察记录，成分名单和有效样本可能跨期变化。' }
}
export function trend(m: Market, data: Datasets, daily: Point[]): Reading {
  const fund = m === 'us' ? 'SPY' : m === 'qqq' ? 'QQQ' : undefined
  const main = m === 'us' || m === 'qqq' ? usBreadth(data, indexKeys[m], indices[m]) : asiaBreadth(m, data)
  const pct = main?.points.at(-1)?.[1]
  const metrics: Metric[] = main ? [main] : []
  const perf: Point[] = []
  for (let i = Math.max(20, daily.length - 120); i < daily.length; i++) {
    if (Date.parse(daily[i][0]) - Date.parse(daily[i-20][0]) <= 45 * 86400000)
      perf.push([daily[i][0], (daily[i][1] / daily[i-20][1] - 1) * 100])
  }
  if (perf.length) metrics.push({ label: (fund ?? indices[m]) + ' · 近 20 个交易日涨跌', unit: '%', frequency: '日', points: perf,
    source: fund ? '组合行情 · ' + fund + ' 美元复权收盘' : m === 'hk' ? '指数历史 · 恒指日线' : '指数全景 · 日线', note: fund ? '按相隔 20 个交易日的美元复权收盘价计算，含分红再投资。' : '以相隔 20 个收盘观测的点位计算，不含分红。' })
  const up = pct !== undefined && pct > 50
  const divergence = perf.at(-1)?.[1]
  return { id: 'trend', state: pct === undefined ? (metrics.length ? '宽度待补' : '资料不足') : up ? '宽度过半' : '宽度未过半',
    observation: pct === undefined ? '成分宽度缺失，只能观察指数本身。' :
      up ? '超过一半成分股站上 200 日均线。' :
        divergence !== undefined && divergence > 0 ? (fund ?? '指数') + '近 20 日上涨，但站上 200 日均线的成分股不超过一半。' : '站上 200 日均线的成分股不超过一半。',
    counter: '对照指数与成分股的走势。指数走强而参与面收窄时，检查是否由少数权重股推动。', to: m === 'us' ? '/invest/market-radar' : path, metrics }
}

const sectors = { xlc: '通信服务', xly: '可选消费', xlp: '必需消费', xle: '能源', xlf: '金融', xlv: '医疗保健', xli: '工业', xlk: '信息技术', xlb: '材料', xlre: '房地产', xlu: '公用事业' }
function week(data: Datasets, id: string) {
  const rows = child(data['market-cycle'], 'markets', id).week
  return series(Array.isArray(rows) ? rows.map(r => [r?.date, r?.close]) : [])
}
// 基准和行业必须在同一个起点、同一个终点有数据。跨月缺口不当作连续月份。
function relative(name: string, values: Point[], base: Point[], hk: boolean): Metric | undefined {
  const byDay = new Map(values)
  const points: Point[] = []
  const span = hk ? 4 : 1
  for (let i = span; i < base.length; i++) {
    const [d, close] = base[i], [p, earlier] = base[i - span]
    const length = (Date.parse(d) - Date.parse(p)) / 86400000
    const x = byDay.get(d), y = byDay.get(p)
    if (!x || !y || (hk ? length < 22 || length > 34 : length > 42 || d.slice(0, 7) === p.slice(0, 7))) continue
    points.push([d, (x / y - close / earlier) * 100])
  }
  if (!points.length || points.at(-1)?.[0] !== base.at(-1)?.[0]) return
  return { label: name + (hk ? ' 相对恒指' : ' 相对沪深 300'), unit: '个百分点', frequency: hk ? '周' : '月',
    source: hk ? '市场周期 · 恒生科技与恒指周线' : '指数历史 · 腾讯证券月线', points: points.slice(-60),
    note: (hk ? '相隔四个周线观测' : '从上月末至当期月线观测') + '的价格涨跌幅之差，起止日一致。最新一期可能尚未结束。' }
}
export function themes(m: Market, data: Datasets): Reading {
  if (m === 'qqq') return techLeaders(data)
  let rows: (Metric | undefined)[]
  if (m === 'us') {
    rows = Object.entries(sectors).map(([id, name]) => usBreadth(data, 'sector-' + id, name))
  } else if (m === 'cn') {
    const monthly = (id: string) => series(child(data['index-history'], 'indexes', id).monthly)
    const base = monthly('csi300')
    rows = Object.entries({ csiMedicine: '全指医药', csiBank: '中证银行', csiBroker: '证券公司', csiConsumption: '中证主要消费' })
      .map(([id, name]) => relative(name, monthly(id), base, false))
  } else rows = [relative('恒生科技', week(data, 'hstech'), week(data, 'hsi'), true)]
  const valid = rows.filter((r): r is Metric => !!r)
  const newest = valid.map(r => r.points.at(-1)![0]).sort().at(-1)
  const metrics = valid.filter(r => r.points.at(-1)![0] === newest).sort((a,b) => b.points.at(-1)![1] - a.points.at(-1)![1])
  const lead = metrics[0]
  const state = !lead ? '资料不足' : m === 'hk' ? (lead.points.at(-1)![1] > 0 ? '科技跑赢' : lead.points.at(-1)![1] < 0 ? '科技跑输' : '同步') :
    lead.label.split(' ')[0] + (m === 'us' ? '参与度最高' : '居前')
  return { id: 'themes', state, metrics, to: m === 'us' ? '/invest/us-data' : m === 'cn' ? '/sector-rotation' : path,
    observation: !lead ? '缺少同日可比的观测。' : m === 'hk' ? '用恒生科技相对恒指的四周表现跟踪科技主线。' :
      m === 'us' ? '按站上 200 日均线的比例排列美股行业，覆盖 ' + metrics.length + '/11 个行业。' :
        '按本月相对沪深 300 的涨跌幅排列，覆盖 ' + metrics.length + '/4 个行业样本。',
    counter: '价格和市场宽度只能反映交易热度。还要核对订单、利润率和经营现金流是否同步改善。' }
}

// 同一月区间的累计回报作差。接口的 excess 用的是年化口径，不能直接拿来用。
function techLeaders(data: Datasets): Reading {
  const source = object(data['tech-etf-compare'])
  const funds = source.benchmark === 'QQQ' && Array.isArray(source.funds) ? source.funds : []
  const month = (symbol: string) => child(funds.find(f => f?.symbol === symbol), 'windows', '1m')
  const base = month('QQQ')
  const metrics: Metric[] = []
  const {from, to, ret} = base
  if (isCalendarDate(from) && isCalendarDate(to) && from < to && typeof ret === 'number' && Number.isFinite(ret)) {
    for (const [symbol, theme] of Object.entries({ SMH: '半导体', IGV: '软件', FDN: '互联网', XLK: '信息技术' })) {
      const fund = month(symbol)
      if (fund.from !== from || fund.to !== to || typeof fund.ret !== 'number' || !Number.isFinite(fund.ret)) continue
      metrics.push({
        label: theme + ' ' + symbol + ' 相对 QQQ', frequency: '日', unit: '个百分点', points: [[to, (fund.ret - ret) * 100]],
        source: '美股科技 ETF 对比 · Yahoo Finance',
        note: from + ' 至 ' + to + '，' + symbol + ' 含分红回报 ' + (fund.ret*100).toFixed(2) +
          '%，QQQ 同期 ' + (ret*100).toFixed(2) + '%。两者相减得到近一个月的相对表现。',
      })
    }
  }
  metrics.sort((a,b) => b.points[0][1] - a.points[0][1])
  const lead = metrics[0]
  return {
    id: 'themes', metrics, to: '/invest/tech-etf-compare',
    state: !lead ? '资料不足' : lead.points[0][1] > 0 ? lead.label.split(' ')[0] + '领先' : '均未跑赢',
    observation: lead ? '近一个月，' + metrics.filter(m=>m.points[0][1]>0).length + ' 只样本 ETF 跑赢 QQQ，覆盖 ' + metrics.length + '/4 只。' : '缺少与 QQQ 同期的 ETF 表现。',
    counter: '对照更长区间的相对收益和持仓重合度，检查领先是否只来自少数共同重仓股。',
  }
}
