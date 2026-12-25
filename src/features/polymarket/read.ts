// 预测市场页的读法：把合约标签译成中文、挑出每个事件的「答案」、描述概率怎么变过来。
import type { PolyEvent, PolyMarket } from './model'

export type Point = [string, number]

/** 10% 以下留一位小数，其余取整 */
const pctText = (p: number) => {
  const v = p * 100
  return (v < 10 ? v.toFixed(1) : v.toFixed(0)) + '%'
}
export const prob = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? '—' : pctText(p))
/** 概率点变化，带正负号，单位「个百分点」 */
export const pts = (d: number | null | undefined) => {
  if (d == null || !Number.isFinite(d)) return '—'
  const v = d * 100
  if (Math.abs(v) < 0.05) return '持平'
  return (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' 个百分点'
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const trillion = (raw: string) => {
  const n = Number(raw.replace(/[$,]/g, ''))
  return Number.isFinite(n) ? `${Number(n.toFixed(2))} 万亿美元` : raw
}
const plainNum = (raw: string) => raw.replace(/^\$/, '').trim()

/** 合约标签 → 中文。认不出的原样返回（公司名、区间等）。 */
export function outcomeName(m: PolyMarket, ev: Pick<PolyEvent, 'shape' | 'title'>): string {
  const raw = (m.label || m.groupItemTitle || m.question).trim()
  if (ev.shape === 'binary') return '会发生'
  if (ev.shape === 'deadline') {
    // 期限档标签常不带年份（June 30）；合约截止日是标签日期的次日（December 31 → 次年 01-01），年份按截止日前一天算
    const md = raw.match(/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,\s*(\d{4}))?$/i)
    const end = m.endDate && /^\d{4}-\d{2}-\d{2}/.test(m.endDate) ? new Date(Date.parse(m.endDate.slice(0, 10)) - 86_400_000) : null
    if (md) {
      const year = md[3] ?? (end ? String(end.getUTCFullYear()) : null)
      const month = MONTHS.indexOf(md[1].toLowerCase()) + 1
      if (year) return `${year} 年 ${month} 月 ${Number(md[2])} 日前`
    }
    if (end) return `${end.getUTCFullYear()} 年 ${end.getUTCMonth() + 1} 月 ${end.getUTCDate()} 日前`
  }
  let x: RegExpMatchArray | null
  if ((x = raw.match(/^(↑|↓)\s*(\$?[\d,.]+%?)$/))) return (x[1] === '↑' ? '升至 ' : '降至 ') + plainNum(x[2])
  if ((x = raw.match(/^Above\s+(.+)$/i))) return '高于 ' + x[1]
  if ((x = raw.match(/^Below\s+(.+)$/i))) return '低于 ' + x[1]
  if (/^no change$/i.test(raw)) return '利率不变'
  if ((x = raw.match(/^(\d+)(\+)?\s*bps\s+(increase|decrease|hike|cut)$/i))) {
    return (/increase|hike/i.test(x[3]) ? '加息 ' : '降息 ') + Number(x[1]) / 100 + ' 个百分点' + (x[2] ? '及以上' : '')
  }
  if ((x = raw.match(/^(\d+)\s*\((\d+)\s*bps\)$/i))) return x[2] === '0' ? `${x[1]} 次` : `${x[1]} 次（${Number(x[2]) / 100} 个百分点）`
  if (/rate cuts/i.test(ev.title) && (x = raw.match(/^(\d+)(\+)?$/))) return `${x[1]} 次${x[2] ? '及以上' : ''}`
  if ((x = raw.match(/^<\s*(\$[\d,.]+)T$/i))) return '低于 ' + trillion(x[1])
  if ((x = raw.match(/^>\s*(\$[\d,.]+)T$/i))) return '高于 ' + trillion(x[1])
  if ((x = raw.match(/^(\$[\d,.]+)\s*[-–]\s*(\$[\d,.]+)T$/i))) return `${trillion(x[1]).replace(' 万亿美元', '')}–${trillion(x[2])}`
  if ((x = raw.match(/^<\s*([\d.]+%)$/))) return '低于 ' + x[1]
  if ((x = raw.match(/^>\s*([\d.]+%)$/))) return '高于 ' + x[1]
  if (ev.shape === 'ladder' && /^[\d.]+%$/.test(raw)) return '达到 ' + raw
  return raw
}

const LOW_PROBABILITY = 0.05
const lowPercent = `${LOW_PROBABILITY * 100}%`

export type Answer = {
  /** 一句话：市场现在押的是什么 */
  text: string
  /** 用来画主曲线的那一档 */
  market: PolyMarket | null
  name: string | null
}

/**
 * 事件的「答案」：
 * - 是否：会发生的概率
 * - 互斥：概率最高的结果（再带上第二名）
 * - 台阶 / 期限：最接近五五开的那一档，相当于市场的中位预期；各档都很低时直说碰不到
 */
export function answerOf(ev: PolyEvent): Answer {
  const ms = ev.markets.filter(m => m.price != null)
  if (!ms.length) return { text: '暂时没有可用报价。', market: null, name: null }
  if (ev.shape === 'binary') {
    const m = ms[0]
    return { text: `市场认为会发生的概率是 ${prob(m.price)}。`, market: m, name: '会发生' }
  }
  if (ev.shape === 'exclusive') {
    const [a, b] = [...ms].sort((x, y) => (y.price ?? 0) - (x.price ?? 0))
    const second = b && (b.price ?? 0) >= 0.05 ? `，其次是${outcomeName(b, ev).replace(/^(?=[\dA-Za-z])/, ' ')}（${prob(b.price)}）` : ''
    return { text: `最可能的结果：${outcomeName(a, ev)}（${prob(a.price)}）${second}。`, market: a, name: outcomeName(a, ev) }
  }
  const top = Math.max(...ms.map(m => m.price ?? 0))
  if (top < LOW_PROBABILITY) {
    const most = ms.reduce((x, y) => ((y.price ?? 0) > (x.price ?? 0) ? y : x))
    const question = ev.shape === 'deadline' ? '这里问的是能否赶在各个日期前发生。' : '这里问的是能否达到所列水平。'
    const scope = ms.length < ev.markets.length ? '有报价的各项' : ev.shape === 'deadline' ? '每个日期' : '每个水平'
    return { text: `${question}${scope}的市场估计概率都低于 ${lowPercent}。`, market: most, name: outcomeName(most, ev) }
  }
  const pivot = ms.reduce((x, y) => (Math.abs((y.price ?? 0) - 0.5) < Math.abs((x.price ?? 0) - 0.5) ? y : x))
  const lead = ev.shape === 'deadline' ? '最接近五五开的时间点' : '最接近五五开的一档'
  return { text: `${lead}：${outcomeName(pivot, ev)}，概率 ${prob(pivot.price)}。`, market: pivot, name: outcomeName(pivot, ev) }
}

/** 几个字的答案，给页面顶部用 */
export function shortAnswer(ev: PolyEvent): string {
  const { market, name } = answerOf(ev)
  if (!market) return '暂时没有报价'
  if (ev.shape === 'binary') return `会发生的概率 ${prob(market.price)}`
  if ((ev.shape === 'ladder' || ev.shape === 'deadline') && ev.markets.every(m => m.price == null || m.price < LOW_PROBABILITY)) {
    // 点名是哪一档：只写「都低于 5%」容易读成「通胀低于 5%」。
    // 「高于 X」这类台阶点最容易到的第一档，别的点概率最高的那一档
    const quoted = ev.markets.filter(m => m.price != null)
    const rising = ev.shape === 'ladder' && quoted.every(m => /^(Above\s|[\d.]+%$)/.test(m.label ?? ''))
    return `${rising ? outcomeName(quoted[0], ev) : name}：几乎没人押（不到 ${lowPercent}）`
  }
  return `${name} ${prob(market.price)}`
}

const ym = (d: string) => `${Number(d.slice(0, 4))} 年 ${Number(d.slice(5, 7))} 月`
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000

/** 有效历史点（日期升序、概率 0–1） */
export function cleanHistory(m: PolyMarket | null): Point[] {
  const raw = m?.history ?? []
  return raw.filter(([d, p]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(p) && p >= 0 && p <= 1)
    .sort((a, b) => a[0].localeCompare(b[0]))
}

/** 「开盘时 44% → 三个月前 20% → 一个月前 2.3% → 现在 1.3%」 */
export function trendText(m: PolyMarket | null, asOf: string): string | null {
  const h = cleanHistory(m)
  const now = m?.price ?? h.at(-1)?.[1]
  if (now == null || h.length < 2) return null
  const at = (days: number) => [...h].reverse().find(([d]) => daysBetween(d, asOf) >= days)
  const parts: string[] = []
  const first = h[0]
  const span = daysBetween(first[0], asOf)
  parts.push(`${ym(first[0])}开盘时 ${prob(first[1])}`)
  const q = span > 120 ? at(90) : undefined
  if (q && q[0] !== first[0]) parts.push(`三个月前 ${prob(q[1])}`)
  const mo = span > 45 ? at(30) : undefined
  if (mo && mo[0] !== first[0]) parts.push(`一个月前 ${prob(mo[1])}`)
  parts.push(`现在 ${prob(now)}`)
  return parts.join(' → ')
}

/** 一个月变化：优先用 Polymarket 给的 oneMonthPriceChange，没有再用历史推 */
export function monthChange(m: PolyMarket, asOf: string): number | null {
  if (m.change1m != null && Number.isFinite(m.change1m)) return m.change1m
  const h = cleanHistory(m)
  const then = [...h].reverse().find(([d]) => daysBetween(d, asOf) >= 30)
  return then && m.price != null ? m.price - then[1] : null
}

/** 已基本确定：快到期或主答案 ≥ 95% / ≤ 2% */
export function isSettled(ev: PolyEvent): boolean {
  if (ev.nearResolved) return true
  const p = answerOf(ev).market?.price
  return p != null && ev.shape !== 'ladder' && (p >= 0.95 || (ev.shape === 'binary' && p <= 0.02))
}
