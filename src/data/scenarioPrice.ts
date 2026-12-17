// 研究三情景的情景价：数值 + 币种 + 状态（TODO 3.6）。
// 以前存成「9.3 元」「$142」「[MISSING]（未认证）」这类展示文本，读的地方各写一套正则；现在数据文件（public/data/{market}.json）
// 与深度研究页解析结果（detailParser）都是结构化对象，展示文本由 scenarioPriceText 按原写法复现，页面文字不变。
// 本文件也被 Node 脚本经 companyMarketRefresh.ts 直接加载（类型剥离），只用可擦除的 TS 语法、不引运行时依赖。

// 旧研究保留原价供查阅。刷新行情和页面计算共用同一个暂停标记。
export const PAUSED_SCENARIO_CHANGE = '原模型未认证／已暂停，待重估'

export const isPausedScenarioChange = (change?: string | null): boolean => change === PAUSED_SCENARIO_CHANGE

export type ScenarioCurrency = 'CNY' | 'HKD' | 'USD'
/**
 * - ok：有每股价（区间时 value 为下限、high 为上限）
 * - missing：没有价格（[MISSING]），原因写在 note，如「未认证」「撤回旧情景价格」
 * - text：不是单一每股价的写法（如「市值 $55.6bn」），原文在 text，不参与计算
 */
export type ScenarioPriceStatus = 'ok' | 'missing' | 'text'

export interface ScenarioPrice {
  status: ScenarioPriceStatus
  /** 每股价；区间取下限；missing / text 为 null */
  value: number | null
  /** 区间上限（如 $175–190） */
  high?: number
  currency: ScenarioCurrency | null
  /** 括注：ok 时是口径（估值初稿、敏感性草案），missing 时是缺失原因 */
  note?: string
  /** status=text 的原文 */
  text?: string
  /**
   * 复现原写法用的格式提示，缺省即默认写法（USD 写 $、HKD 写 HK$、CNY 写「 元」，数字按最短写法、不加千分位）：
   * sym：'US$' 写成 US$；'none' 不写币种（A 股深度页的裸数字）
   * dp：固定小数位（原文带尾随 0，如 18.10）
   * group：千分位逗号
   * plus：数字后带「+」（如 $73.00+，表示至少）
   * tight：「元」前不留空格（如 9.80元）
   */
  fmt?: { sym?: 'US$' | 'none'; dp?: number; group?: true; plus?: true; tight?: true }
}

type MarketLike = 'us' | 'cn' | 'hk' | 'adr' | 'ndx' | string

const MARKET_CURRENCY: Record<string, ScenarioCurrency> = { cn: 'CNY', hk: 'HKD', us: 'USD', adr: 'USD', ndx: 'USD' }

const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)'
const PRICE_RE = new RegExp(`^(US\\$|HK\\$|\\$)?${NUM}(?:–${NUM})?(\\+)?( ?元)?(?:（([^（）]+)）)?$`)
const MISSING_RE = /^\[MISSING\](?:（(.+)）)?$/

function amountText(value: number, dp: number | undefined, group: boolean): string {
  const raw = dp != null ? value.toFixed(dp) : String(value)
  if (!group) return raw
  const [int, frac] = raw.split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac != null ? `.${frac}` : ''}`
}

/** 情景价的展示文本，与结构化之前的原文逐字一致 */
export function scenarioPriceText(p: ScenarioPrice): string {
  if (p.status === 'text') return p.text ?? ''
  if (p.status === 'missing' || p.value == null) return `[MISSING]${p.note ? `（${p.note}）` : ''}`
  const f = p.fmt ?? {}
  const group = !!f.group
  const body = `${amountText(p.value, f.dp, group)}${p.high != null ? `–${amountText(p.high, f.dp, group)}` : ''}${f.plus ? '+' : ''}`
  const note = p.note ? `（${p.note}）` : ''
  if (f.sym === 'none') return `${body}${note}`
  if (p.currency === 'CNY') return `${body}${f.tight ? '' : ' '}元${note}`
  if (p.currency === 'HKD') return `HK$${body}${note}`
  if (p.currency === 'USD') return `${f.sym === 'US$' ? 'US$' : '$'}${body}${note}`
  return `${body}${note}`
}

const decimalsOf = (s: string): number | undefined => {
  const plain = s.replace(/,/g, '')
  return String(Number(plain)) === plain ? undefined : (plain.split('.')[1] ?? '').length
}

/**
 * 把情景价原文解析成结构化对象；解析结果必须能逐字复现原文，否则记为 text（原文照存，不参与计算）。
 * @param market 原文不写币种（A 股深度页裸数字）时，按市场报价币种理解
 */
export function parseScenarioPriceText(raw: string, market?: MarketLike): ScenarioPrice {
  const text = String(raw ?? '').trim()
  const asText: ScenarioPrice = { status: 'text', value: null, currency: null, text }
  const missing = text.match(MISSING_RE)
  if (missing) return { status: 'missing', value: null, currency: null, ...(missing[1] ? { note: missing[1] } : {}) }
  const m = text.match(PRICE_RE)
  if (!m) return asText
  const [, prefix, lowText, highText, plus, yuan, note] = m
  if (prefix && yuan) return asText
  const currency: ScenarioCurrency | null = prefix === 'HK$' ? 'HKD' : prefix ? 'USD' : yuan ? 'CNY' : (market ? MARKET_CURRENCY[market] ?? null : null)
  const value = Number(lowText.replace(/,/g, ''))
  const high = highText != null ? Number(highText.replace(/,/g, '')) : undefined
  if (!Number.isFinite(value) || (high != null && !Number.isFinite(high))) return asText
  const dpLow = decimalsOf(lowText)
  const dpHigh = highText != null ? decimalsOf(highText) : undefined
  const fmt: NonNullable<ScenarioPrice['fmt']> = {}
  if (prefix === 'US$') fmt.sym = 'US$'
  if (!prefix && !yuan) fmt.sym = 'none'
  if (dpLow != null || dpHigh != null) fmt.dp = dpLow ?? dpHigh
  if (lowText.includes(',') || highText?.includes(',')) fmt.group = true
  if (plus) fmt.plus = true
  if (yuan === '元') fmt.tight = true
  const out: ScenarioPrice = {
    status: 'ok', value, ...(high != null ? { high } : {}), currency,
    ...(note ? { note } : {}), ...(Object.keys(fmt).length ? { fmt } : {}),
  }
  return scenarioPriceText(out) === text ? out : asText
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** 结构校验：数据文件与列表载荷读入时用 */
export function isScenarioPrice(v: unknown): v is ScenarioPrice {
  if (!isRecord(v)) return false
  if (v.status !== 'ok' && v.status !== 'missing' && v.status !== 'text') return false
  if (v.currency !== null && v.currency !== 'CNY' && v.currency !== 'HKD' && v.currency !== 'USD') return false
  if (v.status === 'ok') return typeof v.value === 'number' && Number.isFinite(v.value) && (v.high === undefined || (typeof v.high === 'number' && Number.isFinite(v.high)))
  if (v.value !== null) return false
  return v.status === 'missing' || typeof v.text === 'string'
}

/** 读入边界的兼容：旧版数据（字符串）当场解析，新版对象原样返回；都不是时当作空缺 */
export function toScenarioPrice(v: unknown, market?: MarketLike): ScenarioPrice {
  if (typeof v === 'string') return parseScenarioPriceText(v, market)
  if (isScenarioPrice(v)) return v
  return { status: 'missing', value: null, currency: null }
}

/** 单一每股价（不含区间、「至少」写法）；口径备注由调用方按需判断 */
export function scenarioPoint(p: ScenarioPrice | null | undefined): number | null {
  if (!p || p.status !== 'ok' || p.value == null || p.high != null || p.fmt?.plus) return null
  return p.value
}

/** 写数据用的简写：scenarioAmount(115, 'USD') → $115 */
export function scenarioAmount(value: number, currency: ScenarioCurrency, extra?: Pick<ScenarioPrice, 'note' | 'fmt' | 'high'>): ScenarioPrice {
  return { status: 'ok', value, currency, ...extra }
}

/** 把一组情景的 price 统一成结构化对象（读入 public/data/{market}.json 或旧缓存时） */
export function normalizeScenarioList<T extends { price: unknown }>(list: readonly T[] | undefined, market?: MarketLike): (Omit<T, 'price'> & { price: ScenarioPrice })[] | undefined {
  if (!list) return undefined
  return list.map(s => ({ ...s, price: toScenarioPrice(s.price, market) }))
}

/** 暂停情景的价只留存档：计算与精简投影统一经此剥成 missing（保留币种与说明）；非暂停或本无价则原样返回 */
export function scenarioPriceForCalc(s: { price: ScenarioPrice; change?: string | null }): ScenarioPrice {
  if (!isPausedScenarioChange(s.change) || s.price.status !== 'ok') return s.price
  return { status: 'missing', value: null, currency: s.price.currency ?? null, note: s.price.note || '原模型已暂停，待重估' }
}
