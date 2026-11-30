// ── 统一数字格式（7.6）──
// 约定（新代码一律用下面的 fmt*，旧的 formatPrice / formatPercent 只给行情页沿用）：
// · 负号统一 U+2212「−」（与加号等宽，不和连字符混淆）；四舍五入后是 0 不带符号，不出现「−0%」「+0.0%」。
// · 缺数据统一「—」，页面另有说法（财报前瞻的「缺失」）时用 missing 传入。
// · 小数位：价格 2 位；比例类（安全边际、上涨空间、相对买入价）整数 %；增速、超预期幅度 1 位 %；倍数（PE）1 位加「×」。
// · 金额的货币符号放在负号之后：−$1.23、−HK$3.4 亿。

/** 统一负号 */
export const MINUS = '−'
/** 缺数据 */
export const DASH = '—'

type Num = number | null | undefined

export interface NumOptions {
  /** 小数位（trim 时为最多几位） */
  digits?: number
  /** 正数带「+」 */
  signed?: boolean
  /** 千分位 */
  group?: boolean
  /** 去掉末尾多余的 0（最多 digits 位） */
  trim?: boolean
  /** 缺数据时的写法，默认「—」 */
  missing?: string
}

const isNum = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v)

/** 数字：负号 U+2212，四舍五入后为 0 不带符号；signed 时正数带 + */
export function fmtNum(v: Num, { digits = 2, signed = false, group = false, trim = false, missing = DASH }: NumOptions = {}): string {
  if (!isNum(v)) return missing
  const abs = Math.abs(v)
  const body = abs.toLocaleString('en-US', {
    minimumFractionDigits: trim ? 0 : digits,
    maximumFractionDigits: digits,
    useGrouping: group,
  })
  const zero = Number(abs.toFixed(digits)) === 0
  const sign = zero ? '' : v < 0 ? MINUS : signed ? '+' : ''
  return sign + body
}

export interface PctOptions extends NumOptions {
  /** 输入是比例（0.12 → 12%） */
  ratio?: boolean
}

/** 百分比：默认 1 位；ratio 时先乘 100 */
export function fmtPct(v: Num, { ratio = false, digits = 1, ...rest }: PctOptions = {}): string {
  if (!isNum(v)) return rest.missing ?? DASH
  return `${fmtNum(ratio ? v * 100 : v, { digits, ...rest })}%`
}

export interface MoneyOptions extends NumOptions {
  /** 货币符号或前缀（$、HK$、「USD 」），放在负号之后 */
  symbol?: string
}

/** 金额 / 价格：默认 2 位、千分位；符号在负号之后 */
export function fmtMoney(v: Num, { symbol = '', digits = 2, group = true, ...rest }: MoneyOptions = {}): string {
  if (!isNum(v)) return rest.missing ?? DASH
  const s = fmtNum(v, { digits, group, ...rest })
  return s.startsWith(MINUS) || s.startsWith('+') ? `${s[0]}${symbol}${s.slice(1)}` : `${symbol}${s}`
}

/** 倍数（PE、PB）：默认 1 位加「×」 */
export function fmtMultiple(v: Num, { digits = 1, ...rest }: NumOptions = {}): string {
  if (!isNum(v)) return rest.missing ?? DASH
  return `${fmtNum(v, { digits, ...rest })}×`
}

/** 大额：万 / 亿 / 万亿（≥100 亿取整，≥1 亿 1 位，万亿 2 位） */
export function fmtCompactCn(v: Num, { symbol = '', missing = DASH }: { symbol?: string; missing?: string } = {}): string {
  if (!isNum(v)) return missing
  const a = Math.abs(v)
  const [n, unit, digits] = a >= 1e12 ? [v / 1e12, ' 万亿', 2] : a >= 1e8 ? [v / 1e8, ' 亿', a >= 1e10 ? 0 : 1] : a >= 1e4 ? [v / 1e4, ' 万', 0] : [v, '', 0]
  return `${fmtMoney(n, { symbol, digits, group: false })}${unit}`
}

// ── 旧接口（行情页沿用，负号为连字符，测试锁定了现有输出）──

// 格式化价格
export const formatPrice = (price: number, symbol?: string): string => {
  if (symbol === 'BTC-USD') {
    return price.toLocaleString('en-US', { maximumFractionDigits: 0 })
  }
  return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// 格式化百分比
export const formatPercent = (percent: number): string => {
  const sign = percent >= 0 ? '+' : ''
  return `${sign}${percent.toFixed(2)}%`
}


// 数据层的 [MISSING] 占位符只用于程序判断，展示给读者时统一写成「未取得」
export const displayMissing = (text: string): string => text.replace(/\[MISSING\]/g, '未取得')
