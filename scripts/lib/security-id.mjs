// 证券主键与各数据源代码互转（纯函数，无 I/O）。全站唯一口径，替换各脚本里各自写的 sh/sz、secid、.SS/.HK 换算。
//
// 主键（id）：
//   A 股     CN.SH.600519 / CN.SZ.000001 / CN.BJ.920001（基金、可转债同样按交易所归属：CN.SH.510300、CN.SZ.123001）
//   A 股指数 CN.IDX.SH000001（上证指数）/ CN.IDX.SZ399001 / CN.IDX.CSI930955（中证官网独有、无交易所行情的指数）
//   港股     HK.00700；港股指数 HK.IDX.HSI
//   美股     US.BRK-B（类别股分隔符统一为连字符）；美股指数 US.IDX.NDX
// 指数与个股在主键上永远分开：上证指数 CN.IDX.SH000001 ≠ 平安银行 CN.SZ.000001。
// 美股主键只有两段、指数三段，代码本身不含点号，因此 US.IDX（若真有代码 IDX 的股票）与 US.IDX.NDX 不会混淆。
//
// 旧键（legacy key）：数据文件里的 `market:code`。market 是「研究池分组」而不是交易地：
// us = 标普500、ndx = 纳指100 补充、adr = 美股非标普，三者都在美股交易，主键都是 US.*；
// ndx 只表示纳指100 成分（indexMemberships），不再当市场（docs/TODO-投资工具优化.md 3.1）。
// dcf-prefill / dcf-auto / signal-ledger 的 `us:` 是交易地口径，同样落到 US.*。

export const MARKETS = /** @type {const} */ (['CN', 'HK', 'US'])
export const CURRENCY = { CN: 'CNY', HK: 'HKD', US: 'USD' }
/** 旧分组 → 交易地 */
export const LEGACY_VENUE = { cn: 'CN', hk: 'HK', us: 'US', ndx: 'US', adr: 'US' }
/** 旧分组隐含的指数成分（ndx 分组 = 纳指100 成员） */
export const LEGACY_MEMBERSHIP = { ndx: 'US.IDX.NDX' }

// ---------- 名称与别名 ----------

/** 全角 ASCII（！到～）与全角空格转半角 */
export function toHalfWidth(value) {
  return String(value ?? '').replace(/[\uff01-\uff5e]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ')
}

/** 别名比对用的规范写法：半角、去首尾空白、连续空白合一、拉丁字母大写 */
export function normalizeAlias(value) {
  return toHalfWidth(value).trim().replace(/\s+/g, ' ').toUpperCase()
}

// 港股名称后缀：-W 同股不同权、-S 第二上市、-SW、-R 人民币柜台、-U 未盈利（科创板 U）、-B 18A 生物科技（港股）
const LISTING_SUFFIX = /\s*-\s*(?:SW|WR|W|S|R|U|B)$/
// 美股中文名的类别后缀：谷歌-A / 谷歌-C、福克斯-A / 福克斯-B
const CLASS_SUFFIX = /\s*-\s*[A-C]$/

/**
 * 发行人归并键：同一发行人在不同上市地 / 不同类别股的名称归到一起（阿里巴巴-W ≈ 阿里巴巴，紫金矿业(五百) ≈ 紫金矿业，谷歌-A ≈ 谷歌-C）。
 * 去掉 *ST/ST 前缀、末尾括注、上市后缀与类别后缀、「股份有限公司 / 有限公司 / 股份」。只用于找候选配对，不单独作为主键。
 */
export function issuerKey(name) {
  let s = normalizeAlias(name).replace(/^\*?ST\s*/, '')
  for (let i = 0; i < 3; i++) {
    const next = s.replace(/\s*[(（][^()（）]*[)）]$/, '').replace(LISTING_SUFFIX, '').replace(CLASS_SUFFIX, '').replace(/(?:股份)?(?:有限公司)$/, '').replace(/股份$/, '').trim()
    if (next === s) break
    s = next
  }
  return s
}

// ---------- 代码规范化 ----------

/** 港股代码统一 5 位：700 / 0700 / 00700 / 0700.HK / hk00700 → 00700；不是港股数字代码返回 null */
export function normalizeHkCode(code) {
  const s = toHalfWidth(code).trim().toUpperCase().replace(/^HK/, '').replace(/\.HK$/, '')
  return /^\d{1,5}$/.test(s) ? s.padStart(5, '0') : null
}

/**
 * 美股代码规范：大写，类别股分隔符（. / _ 空格）统一为连字符：BRK.B / brk-b / BRK/B → BRK-B。
 * 不合法（含其他字符、以分隔符结尾、超过 10 位）返回 null。
 */
export function normalizeUsTicker(code) {
  const s = toHalfWidth(code).trim().toUpperCase().replace(/[./_ ]/g, '-')
  return /^[A-Z][A-Z0-9]{0,6}(?:-[A-Z0-9]{1,3})?$/.test(s) ? s : null
}

/** 旧数据里的美股写法（点号分类别股，与 sp500-members.json、公司库一致）：BRK-B → BRK.B */
export const legacyUsCode = ticker => String(ticker).replace(/-/g, '.')

/**
 * A 股（含基金、债券）代码所属交易所：
 *   北交所 92xxxx / 8xxxxx / 4xxxxx；上交所 6xxxxx、9xxxxx（B 股）、5xxxxx（基金）、11xxxx（可转债）；
 *   深交所 0xxxxx、2xxxxx（B 股）、3xxxxx、其余 1xxxxx（基金 15/16/18、可转债 12）。不是 6 位数字返回 null。
 * 指数代码请用 cnIndexExchangeOf：000001 作为个股是深交所平安银行，作为指数是上交所上证指数。
 */
export function cnExchangeOf(code) {
  const c = String(code ?? '').trim()
  if (!/^\d{6}$/.test(c)) return null
  if (/^(92|8|4)/.test(c)) return 'BJ'
  if (/^(6|9|5|11)/.test(c)) return 'SH'
  if (/^[0-3]/.test(c)) return 'SZ'
  return null
}

/** A 股指数代码的行情归属：000xxx 上交所、399xxx 深交所、93xxxx / H3xxxx 等中证官网指数归 CSI；其余返回 null */
export function cnIndexExchangeOf(code) {
  const c = String(code ?? '').trim().toUpperCase()
  if (/^000\d{3}$/.test(c)) return 'SH'
  if (/^399\d{3}$/.test(c)) return 'SZ'
  if (/^(9\d{5}|H\d{5})$/.test(c)) return 'CSI'
  return null
}

/** 6 位 A 股代码的大类（无其他信息时的推断）：基金 / 债券 / 股票 */
export function cnAssetTypeOf(code) {
  const c = String(code ?? '')
  if (/^(15|16|18|50|51|52|56|58)/.test(c)) return 'fund'
  if (/^(11|12|10)/.test(c)) return 'bond'
  return 'stock'
}

// ---------- 主键 ----------

/**
 * 主键：securityId({ market: 'cn', code: '000001' }) → CN.SZ.000001；
 * securityId({ market: 'cn', code: '000001', assetType: 'index' }) → CN.IDX.SH000001。
 * market 可写交易地（CN/HK/US，大小写均可）或旧分组（ndx/adr）。无法识别返回 null。
 */
export function securityId({ market, code, assetType } = {}) {
  const venue = venueOf(market)
  const index = assetType === 'index'
  if (venue === 'CN') {
    const c = String(code ?? '').trim().toUpperCase()
    if (index) { const ex = cnIndexExchangeOf(c); return ex ? `CN.IDX.${ex}${c}` : null }
    const ex = cnExchangeOf(c)
    return ex ? `CN.${ex}.${c}` : null
  }
  if (venue === 'HK') {
    if (index) { const c = indexSymbol(code); return c ? `HK.IDX.${c}` : null }
    const c = normalizeHkCode(code)
    return c ? `HK.${c}` : null
  }
  if (venue === 'US') {
    if (index) { const c = indexSymbol(code); return c ? `US.IDX.${c}` : null }
    const c = normalizeUsTicker(code)
    return c ? `US.${c}` : null
  }
  return null
}

const indexSymbol = code => { const c = toHalfWidth(code).trim().toUpperCase().replace(/^\^/, ''); return /^[A-Z0-9]{2,12}$/.test(c) ? c : null }

function venueOf(market) {
  const m = String(market ?? '').trim()
  return LEGACY_VENUE[m.toLowerCase()] ?? null
}

/**
 * 解析主键：{ id, market, assetType: 'stock' | 'index', exchange, code }。
 * stock 的 exchange：SH / SZ / BJ / HKEX / null（美股交易所不在主键里，见主数据 exchange 字段）；index 的 exchange：SH / SZ / CSI / null。
 * 格式不合法返回 null。
 */
export function parseSecurityId(id) {
  const s = String(id ?? '').trim()
  let m = /^CN\.(SH|SZ|BJ)\.(\d{6})$/.exec(s)
  if (m) return m[1] === cnExchangeOf(m[2]) ? { id: s, market: 'CN', assetType: 'stock', exchange: m[1], code: m[2] } : null
  m = /^CN\.IDX\.(SH|SZ|CSI)([0-9A-Z]{6})$/.exec(s)
  if (m) return m[1] === cnIndexExchangeOf(m[2]) ? { id: s, market: 'CN', assetType: 'index', exchange: m[1], code: m[2] } : null
  m = /^HK\.(\d{5})$/.exec(s)
  if (m) return { id: s, market: 'HK', assetType: 'stock', exchange: 'HKEX', code: m[1] }
  m = /^(HK|US)\.IDX\.([A-Z0-9]{2,12})$/.exec(s)
  if (m) return { id: s, market: m[1], assetType: 'index', exchange: null, code: m[2] }
  m = /^US\.([A-Z0-9-]+)$/.exec(s)
  if (m && normalizeUsTicker(m[1]) === m[1]) return { id: s, market: 'US', assetType: 'stock', exchange: null, code: m[1] }
  return null
}

export const isSecurityId = id => parseSecurityId(id) !== null

/**
 * 旧键 → 主键：'cn:000001' → CN.SZ.000001；'ndx:HONA' → US.HONA（memberships ['US.IDX.NDX']）；'us:BRK.B' → US.BRK-B；'hk:700' → HK.00700。
 * 旧键一律是证券（数据文件里没有指数旧键）。返回 { id, legacyMarket, memberships } 或 null。
 */
export function fromLegacyKey(key) {
  const m = /^([a-z]+):(.+)$/.exec(String(key ?? '').trim())
  if (!m || !LEGACY_VENUE[m[1]]) return null
  const id = securityId({ market: m[1], code: m[2] })
  if (!id) return null
  return { id, legacyMarket: m[1], memberships: LEGACY_MEMBERSHIP[m[1]] ? [LEGACY_MEMBERSHIP[m[1]]] : [] }
}

/** 主键 → 交易地口径的旧键（dcf-prefill 用法）：CN.SZ.000001 → cn:000001、US.BRK-B → us:BRK.B；指数返回 null */
export function toVenueKey(id) {
  const p = parseSecurityId(id)
  if (!p || p.assetType !== 'stock') return null
  return `${p.market.toLowerCase()}:${p.market === 'US' ? legacyUsCode(p.code) : p.code}`
}

// ---------- 数据源代码 ----------

/** 东方财富美股市场号：NASDAQ 105、NYSE 106、NYSE American / Arca（AMEX）107 */
export const EM_US_MARKET = { NASDAQ: 105, NYSE: 106, AMEX: 107 }
const EM_CN = { SH: 1, SZ: 0, BJ: 0 }
const EM_CN_INDEX = { SH: 1, SZ: 0, CSI: 2 }
// 港美指数在各数据源的写法（只列核对过的；未列出返回 null）
const INDEX_VENDOR = {
  'HK.IDX.HSI': { em: '100.HSI', tencent: 'hkHSI', sina: 'hkHSI', yahoo: '^HSI' },
  'HK.IDX.HSTECH': { em: '124.HSTECH', tencent: 'hkHSTECH', sina: 'hkHSTECH', yahoo: 'HSTECH.HK' },
  'HK.IDX.HSAHP': { em: '100.HSAHP', tencent: null, sina: null, yahoo: null },
  'US.IDX.NDX': { em: '100.NDX', tencent: null, sina: null, yahoo: '^NDX' },
  'US.IDX.SPX': { em: '100.SPX', tencent: null, sina: null, yahoo: '^GSPC' },
  'US.IDX.SPXEW': { em: null, tencent: null, sina: null, yahoo: '^SPXEW' },
  'US.IDX.SOX': { em: '100.SOX', tencent: null, sina: null, yahoo: '^SOX' },
  'US.IDX.RUT': { em: null, tencent: null, sina: null, yahoo: '^RUT' },
  'US.IDX.IXIC': { em: null, tencent: null, sina: null, yahoo: '^IXIC' },
}

/** 入参可以是主键、旧键（'cn:600519'）或 { market, code, assetType } */
function resolve(ref) {
  if (ref && typeof ref === 'object') return parseSecurityId(securityId(ref))
  const s = String(ref ?? '')
  return parseSecurityId(s) ?? (fromLegacyKey(s) ? parseSecurityId(fromLegacyKey(s).id) : null)
}

/**
 * 东方财富 secid：A 股 1.600519 / 0.000001 / 0.920001（北交所也是 0）；指数 1.000001 / 0.399001 / 2.930955；
 * 港股 116.00700；美股 105.AAPL / 106.BRK_B（需要 opts.usExchange：NASDAQ / NYSE / AMEX，未知返回 null，不猜）。
 */
export function toEastmoneySecid(ref, { usExchange } = {}) {
  const p = resolve(ref)
  if (!p) return null
  if (p.assetType === 'index') return p.market === 'CN' ? `${EM_CN_INDEX[p.exchange]}.${p.code}` : INDEX_VENDOR[p.id]?.em ?? null
  if (p.market === 'CN') return `${EM_CN[p.exchange]}.${p.code}`
  if (p.market === 'HK') return `116.${p.code}`
  const mk = EM_US_MARKET[usExchange]
  return mk ? `${mk}.${p.code.replace(/-/g, '_')}` : null
}

/** 腾讯行情：sh600519 / sz000001 / bj920001；指数 sh000001 / sz399001（中证 CSI 指数返回 null）；港股 hk00700；美股 usBRK.B */
export function toTencentSymbol(ref) {
  const p = resolve(ref)
  if (!p) return null
  if (p.assetType === 'index') return p.market === 'CN' ? (p.exchange === 'CSI' ? null : `${p.exchange.toLowerCase()}${p.code}`) : INDEX_VENDOR[p.id]?.tencent ?? null
  if (p.market === 'CN') return `${p.exchange.toLowerCase()}${p.code}`
  if (p.market === 'HK') return `hk${p.code}`
  return `us${legacyUsCode(p.code)}`
}

/** 新浪行情：sh600519 / sz000001 / bj920001；港股 hk00700；美股 gb_brk.b（小写）；中证 CSI 指数返回 null */
export function toSinaSymbol(ref) {
  const p = resolve(ref)
  if (!p) return null
  if (p.assetType === 'index') return p.market === 'CN' ? (p.exchange === 'CSI' ? null : `${p.exchange.toLowerCase()}${p.code}`) : INDEX_VENDOR[p.id]?.sina ?? null
  if (p.market === 'CN') return `${p.exchange.toLowerCase()}${p.code}`
  if (p.market === 'HK') return `hk${p.code}`
  return `gb_${legacyUsCode(p.code).toLowerCase()}`
}

/** Yahoo：600519.SS / 000001.SZ / 920001.BJ；指数 000001.SS / 399001.SZ（CSI 返回 null）、^HSI / ^NDX；港股 0700.HK（至少 4 位）；美股 BRK-B */
export function toYahooSymbol(ref) {
  const p = resolve(ref)
  if (!p) return null
  const CN_SUFFIX = { SH: 'SS', SZ: 'SZ', BJ: 'BJ' }
  if (p.assetType === 'index') return p.market === 'CN' ? (p.exchange === 'CSI' ? null : `${p.code}.${CN_SUFFIX[p.exchange]}`) : INDEX_VENDOR[p.id]?.yahoo ?? null
  if (p.market === 'CN') return `${p.code}.${CN_SUFFIX[p.exchange]}`
  if (p.market === 'HK') return `${p.code.replace(/^0+(?=\d{4})/, '')}.HK`
  return p.code
}

/** 四个数据源的代码一次给齐（主数据 vendorIds 字段）；opts 同 toEastmoneySecid */
export function vendorIds(ref, opts = {}) {
  return { em: toEastmoneySecid(ref, opts), tencent: toTencentSymbol(ref), sina: toSinaSymbol(ref), yahoo: toYahooSymbol(ref) }
}

/**
 * 数据源代码 → 主键。可识别：东财 secid（1.600519、0.399001、2.930955、116.00700、105.AAPL、106.BRK_B）、
 * 腾讯 / 新浪（sh600519、sz399001、bj920001、hk00700、rt_hk00700、usBRK.B、gb_brk.b）、
 * Yahoo（600519.SS、000001.SS（指数）、0700.HK、^HSI、BRK-B）、带交易所前后缀的写法（SH600519、600519.SH）。
 * 上交所 000xxx 与深交所 399xxx 带前缀时是指数（sh000001 = 上证指数）；其余按证券处理。
 * 裸 6 位代码按证券处理（000001 → 平安银行）；要指数请用 securityId({ market: 'cn', code, assetType: 'index' })。无法识别返回 null。
 */
export function fromVendorSymbol(symbol) {
  const raw = toHalfWidth(symbol).trim()
  if (!raw) return null
  if (isSecurityId(raw)) return raw
  for (const [id, v] of Object.entries(INDEX_VENDOR)) if (Object.values(v).includes(raw)) return id
  let m = /^(\d{1,3})\.([A-Za-z0-9_]+)$/.exec(raw) // 东财 secid
  if (m) {
    const mk = Number(m[1]), code = m[2].toUpperCase()
    if (mk === 116 || mk === 128) return securityId({ market: 'HK', code })
    if (mk === 105 || mk === 106 || mk === 107) return securityId({ market: 'US', code })
    if (mk === 2) return securityId({ market: 'CN', code, assetType: 'index' })
    if (mk === 1 && /^000\d{3}$/.test(code)) return securityId({ market: 'CN', code, assetType: 'index' })
    if (mk === 0 && /^399\d{3}$/.test(code)) return securityId({ market: 'CN', code, assetType: 'index' })
    if (mk === 1 || mk === 0) { const id = securityId({ market: 'CN', code }); return id && (mk === 1) === id.startsWith('CN.SH.') ? id : null }
    return null
  }
  m = /^(sh|sz|bj)(\d{6})$/i.exec(raw)
  const suffixed = /^(\d{6})\.(SH|SZ|BJ|SS)$/i.exec(raw)
  if (m || suffixed) {
    const ex = m ? m[1].toUpperCase() : suffixed[2].toUpperCase().replace('SS', 'SH')
    const code = m ? m[2] : suffixed[1]
    if (ex === 'SH' && /^000\d{3}$/.test(code)) return `CN.IDX.SH${code}`
    if (ex === 'SZ' && /^399\d{3}$/.test(code)) return `CN.IDX.SZ${code}`
    return cnExchangeOf(code) === ex ? `CN.${ex}.${code}` : null
  }
  m = /^(?:rt_)?hk(\d{1,5})$/i.exec(raw) ?? /^(\d{1,5})\.HK$/i.exec(raw)
  if (m) return securityId({ market: 'HK', code: m[1] })
  m = /^us([A-Z][A-Z0-9.-]*)$/.exec(raw) ?? /^gb_([a-z][a-z0-9.-]*)$/.exec(raw)
  if (m) return securityId({ market: 'US', code: m[1] })
  if (/^\^[A-Z0-9]+$/.test(raw)) return null // 未登记的 Yahoo 指数
  if (/^\d{6}$/.test(raw)) return securityId({ market: 'CN', code: raw })
  if (/^\d{1,5}$/.test(raw)) return securityId({ market: 'HK', code: raw })
  return securityId({ market: 'US', code: raw })
}
