// 科技 ETF 对比页的基金清单与持仓下载（各基金公司官网的持仓文件）。解析函数是纯函数，测试用样例在 scripts/tech-etf-compare.test.mjs。
// 只发不带个人信息的通用 User-Agent；每家之间间隔一会儿，单只失败不影响其它（沿用上一份）。
import { inflateSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { unzipEntry } from '../ths-etf-lib.mjs'
import { normalizeHoldings } from './tech-etf-metrics.mjs'

const UA = 'Mozilla/5.0 (compatible; etf-data/1.0)'
// Invesco 拒绝以 Mozilla 开头的 User-Agent（406）
const PLAIN_UA = 'etf-data/1.0'
// SEC 要求 UA 写明联系方式（与 scripts/dcf-prefill.mjs 同一口径）；生产用 SEC_USER_AGENT 密钥
const SEC_UA = process.env.SEC_USER_AGENT || 'BusinessWeb ETF research contact@example.org'

/**
 * 基金清单。group：benchmark 基准 / tech 科技板块 / semis 半导体 / theme 软件与互联网 / growth 大盘成长 / contrast 对照。
 * index / note 是 2026-12-01 按基金公司产品页核对的结构说明；validFrom 之前的价格不是这只基金（见 note）。
 */
export const FUNDS = [
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', cn: '纳指 100', issuer: 'Invesco', group: 'benchmark', index: '纳斯达克 100 指数', note: '纳斯达克上市的 100 家最大非金融公司，按市值加权并限制单只权重；除科技外也含亚马逊、特斯拉、好市多、谷歌、Meta 等。本页的基准。' },
  { symbol: 'QQQM', name: 'Invesco NASDAQ 100 ETF', cn: '纳指 100（低费率版）', issuer: 'Invesco', group: 'benchmark', index: '纳斯达克 100 指数', note: '与 QQQ 跟踪同一指数，费率更低，2020 年 10 月才成立；长期持有选它和选 QQQ 的差别主要是费率与买卖价差。' },
  { symbol: 'XLK', name: 'Technology Select Sector SPDR', cn: '标普科技板块', issuer: 'State Street', group: 'tech', index: '标普 500 信息技术板块（Technology Select Sector Index）', note: '只含标普 500 里的信息技术股，按规则对最大几只股票的权重封顶；不含谷歌、Meta（2018 年起归通信服务）和亚马逊、特斯拉（可选消费）。' },
  { symbol: 'VGT', name: 'Vanguard Information Technology ETF', cn: '先锋科技', issuer: 'Vanguard', group: 'tech', index: 'MSCI 美国可投资市场信息技术 25/50 指数', note: '覆盖大中小盘信息技术股（三百多只），单一发行人不超过 25%、超过 5% 的合计不超过 50%；和 XLK 的差别主要是多了中小盘和封顶规则不同。' },
  { symbol: 'FTEC', name: 'Fidelity MSCI Information Technology ETF', cn: '富达科技', issuer: 'Fidelity', group: 'tech', index: 'MSCI 美国可投资市场信息技术 25/50 指数', note: '与 VGT 跟踪同一指数，费率相近；2013 年才成立，历史较短。' },
  { symbol: 'IYW', name: 'iShares U.S. Technology ETF', cn: '安硕美国科技', issuer: 'iShares', group: 'tech', index: '罗素 1000 科技封顶指数（早年跟踪道琼斯美国科技指数）', note: '按罗素的科技定义，含谷歌、Meta 等互联网平台，和 QQQ 更像；费率明显高于 XLK / VGT。' },
  { symbol: 'IXN', name: 'iShares Global Tech ETF', cn: '安硕全球科技', issuer: 'iShares', group: 'tech', index: '标普全球 1200 信息技术指数', note: '全球科技股，除美国公司外还含台积电、阿斯麦、三星、SAP 等境外上市股票。' },
  { symbol: 'SMH', name: 'VanEck Semiconductor ETF', cn: '半导体（VanEck）', issuer: 'VanEck', group: 'semis', index: 'MVIS 美国上市半导体 25 指数', note: '约 25 只半导体股（含台积电、阿斯麦的美国存托凭证），单只封顶约 20%，英伟达、台积电权重很高。2011-12-20 以前的 SMH 代码属于美林半导体 HOLDRS（另一种产品），本页不计入。', validFrom: '2011-12-20' },
  { symbol: 'SOXX', name: 'iShares Semiconductor ETF', cn: '半导体（安硕）', issuer: 'iShares', group: 'semis', index: '纽交所半导体指数（2021 年前为费城半导体指数）', note: '约 30 只美国上市半导体股，大权重股封顶约 8%，比 SMH 分散。' },
  { symbol: 'IGV', name: 'iShares Expanded Tech-Software Sector ETF', cn: '软件', issuer: 'iShares', group: 'theme', index: '标普北美扩展科技软件指数', note: '软件公司（微软、甲骨文、Salesforce、Palantir 等），不含硬件和半导体。' },
  { symbol: 'FDN', name: 'First Trust Dow Jones Internet Index Fund', cn: '互联网', issuer: 'First Trust', group: 'theme', index: '道琼斯互联网综合指数', note: '收入主要来自互联网的公司（亚马逊、Meta、Netflix 等），与半导体几乎不重合。' },
  { symbol: 'MGK', name: 'Vanguard Mega Cap Growth ETF', cn: '超大盘成长', issuer: 'Vanguard', group: 'growth', index: '美国超大盘成长指数（以 Vanguard 产品页为准）', note: '只拿最大的几十只成长股，前十大集中度很高，和 QQQ 重合度高。' },
  { symbol: 'VUG', name: 'Vanguard Growth ETF', cn: '大盘成长（先锋）', issuer: 'Vanguard', group: 'growth', index: '美国大盘成长指数（以 Vanguard 产品页为准）', note: '大盘成长股，一百多只，费率极低。' },
  { symbol: 'SCHG', name: 'Schwab U.S. Large-Cap Growth ETF', cn: '大盘成长（嘉信）', issuer: 'Schwab', group: 'growth', index: '道琼斯美国大盘成长全市场指数', note: '大盘成长股，费率极低；2009 年 12 月成立。' },
  { symbol: 'SPYG', name: 'SPDR Portfolio S&P 500 Growth ETF', cn: '标普 500 成长', issuer: 'State Street', group: 'growth', index: '标普 500 成长指数（早年跟踪另一只大盘成长指数）', note: '标普 500 里按成长因子筛出的一半左右成分股，费率极低。' },
  { symbol: 'QQEW', name: 'First Trust NASDAQ-100 Equal Weighted', cn: '纳指 100 等权', issuer: 'First Trust', group: 'contrast', index: '纳斯达克 100 等权类指数（以 First Trust 产品页为准）', note: '每只股票差不多一样重，用来对照「集中」到底贡献了多少；不靠少数巨头。' },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', cn: '标普 500（大盘）', issuer: 'State Street', group: 'contrast', index: '标普 500 指数', note: '美国大盘对照：目标是跑赢它且回撤更小时，看这一行。' },
]

// ---------------------------------------------------------------- 小工具

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** 各家日期写法 → YYYY-MM-DD：27-Nov-2026 / 27-NOV-26 / Nov 27, 2026 / 11/27/2026 / 2026-11-27 */
export function parseIssuerDate(text) {
  const t = String(text ?? '')
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (m) return iso(m[1], m[2], m[3])
  m = t.match(/(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/)
  if (m && MONTHS[m[2].toUpperCase()]) return iso(m[3].length === 2 ? `20${m[3]}` : m[3], MONTHS[m[2].toUpperCase()], m[1])
  m = t.match(/([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})/)
  if (m && MONTHS[m[1].toUpperCase()]) return iso(m[3], MONTHS[m[1].toUpperCase()], m[2])
  m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return iso(m[3], m[1], m[2])
  return null
}

const num = v => {
  const n = Number(String(v ?? '').replace(/[,%$\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** 一行 CSV（双引号转义） */
export function csvFields(line) {
  const out = []
  let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur.trim()); cur = '' }
    else cur += c
  }
  out.push(cur.trim())
  return out
}

const xmlText = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim()

/** xlsx 第一张表 → 二维字符串数组；兼容带命名空间前缀（<x:row>）的写法 */
export function xlsxRows(buf) {
  const strip = x => (x ?? '').replace(/<(\/?)[A-Za-z]+:/g, '<$1')
  const sheet = strip(unzipEntry(buf, 'xl/worksheets/sheet1.xml'))
  if (!sheet) throw new Error('xlsx 缺少 sheet1')
  const shared = [...strip(unzipEntry(buf, 'xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1]))
  const rows = []
  for (const m of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = []
    for (const c of m[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = /r="([A-Z]+)\d+"/.exec(c[1])?.[1]
      const idx = col ? [...col].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length
      const type = /t="(\w+)"/.exec(c[1])?.[1]
      const body = c[2] ?? ''
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ''
      cells[idx] = type === 'inlineStr' ? xmlText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '') : type === 's' ? (shared[Number(v)] ?? '') : xmlText(v)
    }
    rows.push(Array.from(cells, x => x ?? ''))
  }
  return rows
}

// ---------------------------------------------------------------- 各家解析（纯函数）

/** State Street 每日持仓 xlsx：第 3 行「As of 27-Nov-2026」，表头 Name / Ticker / … / Weight（百分数） */
export function parseSsga(rows) {
  const asOf = parseIssuerDate(rows.find(r => /^Holdings:?$/i.test(r[0] ?? ''))?.[1] ?? rows.slice(0, 6).flat().join(' '))
  const h = rows.findIndex(r => r.includes('Ticker') && r.includes('Weight'))
  if (h < 0) throw new Error('SSGA 持仓表头变了')
  const ti = rows[h].indexOf('Ticker'), wi = rows[h].indexOf('Weight'), ni = rows[h].indexOf('Name')
  const out = []
  for (const r of rows.slice(h + 1)) {
    const w = num(r[wi])
    if (w === null) break
    if (!r[ti] || r[ti] === '-') continue
    out.push({ ticker: r[ti], name: r[ni], weight: w / 100 })
  }
  return { asOf, holdings: normalizeHoldings(out) }
}

/** iShares latest-holdings.csv：Fund Holdings as of,"Nov 27, 2026"；表头 Ticker,Name,Sector,Asset Class,…,Weight (%)；只取股票行 */
export function parseIshares(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const asOf = parseIssuerDate(lines.find(l => /^Fund Holdings as of/i.test(l)) ?? '')
  const h = lines.findIndex(l => l.startsWith('Ticker,'))
  if (h < 0) throw new Error('iShares 持仓表头变了')
  const head = csvFields(lines[h])
  const col = name => head.indexOf(name)
  const [ti, ni, si, ai, wi] = [col('Ticker'), col('Name'), col('Sector'), col('Asset Class'), col('Weight (%)')]
  if ([ti, ni, ai, wi].some(i => i < 0)) throw new Error('iShares 持仓缺列')
  const out = []
  for (const line of lines.slice(h + 1)) {
    if (!line.trim() || line.startsWith('\u00a0')) break
    const r = csvFields(line)
    if (r.length < head.length - 2) break
    if (r[ai] !== 'Equity') continue
    const w = num(r[wi])
    if (w === null) continue
    out.push({ ticker: r[ti], name: r[ni], weight: w / 100, sector: si >= 0 && r[si] && r[si] !== '-' ? r[si] : undefined })
  }
  return { asOf, holdings: normalizeHoldings(out) }
}

/** Vanguard portfolio-holding/stock JSON（按月公布） */
export function parseVanguard(body) {
  const rows = body?.fund?.entity
  if (!Array.isArray(rows) || !rows.length) throw new Error('Vanguard 持仓为空')
  return {
    asOf: parseIssuerDate(body.asOfDate ?? rows[0]?.asOfDate),
    holdings: normalizeHoldings(rows.map(r => ({ ticker: r.ticker, name: r.longName ?? r.shortName, weight: (num(r.percentWeight) ?? 0) / 100 }))),
  }
}

/** Schwab SCHG_FundHoldings_*.CSV：As-Of-Date,Symbol,Quantity,Percent of Assets,Name,…,Sector */
export function parseSchwab(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const h = lines.findIndex(l => /^As-Of-Date,Symbol,/i.test(l))
  if (h < 0) throw new Error('Schwab 持仓表头变了')
  const head = csvFields(lines[h])
  const [di, ti, wi, ni, si] = ['As-Of-Date', 'Symbol', 'Percent of Assets', 'Name', 'Sector'].map(n => head.indexOf(n))
  let asOf = null
  const out = []
  for (const line of lines.slice(h + 1)) {
    const r = csvFields(line)
    const d = parseIssuerDate(r[di])
    if (!d) break
    asOf ??= d
    const w = num(r[wi])
    if (w === null || !r[ti] || r[ti] === 'USD' || /cash/i.test(r[ni] ?? '')) continue
    out.push({ ticker: r[ti], name: r[ni], weight: w / 100, sector: si >= 0 && r[si] && r[si] !== '-' ? r[si] : undefined })
  }
  return { asOf, holdings: normalizeHoldings(out) }
}

/** VanEck 持仓 xlsx：A1「Daily Holdings (%)  11/27/2026」；表头 Number / Ticker / Holding Name / … / % of Net Assets */
export function parseVaneck(rows) {
  const asOf = parseIssuerDate(rows[0]?.[0] ?? '')
  const h = rows.findIndex(r => r.includes('Ticker') && r.some(c => /% of Net Assets/i.test(c)))
  if (h < 0) throw new Error('VanEck 持仓表头变了')
  const ti = rows[h].indexOf('Ticker'), ni = rows[h].indexOf('Holding Name'), wi = rows[h].findIndex(c => /% of Net Assets/i.test(c)), ci = rows[h].indexOf('Asset Class')
  const out = []
  for (const r of rows.slice(h + 1)) {
    const w = num(r[wi])
    if (w === null || !r[ti] || /cash/i.test(`${r[ti]} ${r[ni]} ${ci >= 0 ? r[ci] : ''}`)) continue
    out.push({ ticker: r[ti], name: r[ni], weight: w / 100 })
  }
  return { asOf, holdings: normalizeHoldings(out) }
}

/** Invesco 持仓 JSON 只有持股数（市值字段为 0）：持股数 × 收盘价 ÷ 合计 推算权重（不含现金） */
export function parseInvesco(body, priceOf) {
  const rows = (body?.holdings ?? []).filter(r => r?.ticker && Number(r.units) > 0 && ['COM', 'ADR', 'DRNY'].includes(r.securityTypeCode))
  if (!rows.length) throw new Error('Invesco 持仓为空')
  const valued = rows.map(r => ({ ticker: r.ticker, name: r.issuerName, mv: Number(r.units) * (priceOf(r.ticker) ?? NaN) }))
  const missing = valued.filter(r => !Number.isFinite(r.mv))
  if (missing.length > rows.length * 0.03) throw new Error(`Invesco 持仓有 ${missing.length} 只取不到价格`)
  const total = valued.reduce((a, r) => a + (Number.isFinite(r.mv) ? r.mv : 0), 0)
  return {
    asOf: parseIssuerDate(body.effectiveBusinessDate ?? body.effectiveDate),
    holdings: normalizeHoldings(valued.filter(r => Number.isFinite(r.mv)).map(r => ({ ticker: r.ticker, name: r.name, weight: r.mv / total }))),
  }
}

/** SEC N-PORT primary_doc.xml：repPdDate 为持仓日；只取股票（assetCat EC） */
export function parseNport(xml) {
  const asOf = parseIssuerDate(/<repPdDate>([^<]+)</.exec(xml)?.[1] ?? '')
  const out = []
  for (const [, body] of xml.matchAll(/<invstOrSec>([\s\S]*?)<\/invstOrSec>/g)) {
    if (!/<assetCat>EC</.test(body)) continue
    const ticker = /<ticker value="([^"]+)"/.exec(body)?.[1]
    const pct = num(/<pctVal>([^<]+)</.exec(body)?.[1])
    if (!ticker || pct === null) continue
    out.push({ ticker, name: xmlText(/<name>([\s\S]*?)<\/name>/.exec(body)?.[1] ?? ''), weight: pct / 100 })
  }
  if (!out.length) throw new Error('N-PORT 没有股票持仓')
  return { asOf, holdings: normalizeHoldings(out) }
}

/** PDF 里的文字（只认 FlateDecode 内容流的 Tj / TJ / '），按出现顺序：每个 TJ / Tj 一项（字符串数组） */
export function pdfTextRuns(buf) {
  const s = buf.toString('latin1')
  const runs = []
  const unescape = t => t.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' })[c] ?? String.fromCharCode(parseInt(c, 8)))
  const strings = t => [...t.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map(m => unescape(m[1]))
  for (const m of s.matchAll(/<<([\s\S]*?)>>\s*stream\r?\n/g)) {
    const start = m.index + m[0].length
    const end = s.indexOf('endstream', start)
    if (end < 0) continue
    let data = buf.subarray(start, end)
    if (/FlateDecode/.test(m[1])) { try { data = inflateSync(data) } catch { continue } }
    const text = data.toString('latin1')
    for (const op of text.matchAll(/\[((?:\\.|[^\]\\])*)\]\s*TJ|(\((?:\\.|[^\\)])*\))\s*(?:Tj|')/g)) runs.push(strings(op[1] ?? op[2]))
  }
  return runs
}

/** Fidelity 每日持仓 PDF：「Holding as of: 27-NOV-26」；每只持仓是两个 TJ：代码 / CUSIP / ISIN / SEDOL / 名称 / 证券类型 …，接着 数量 / $ / 市值 / 占比% */
export function parseFidelityPdf(buf) {
  const runs = pdfTextRuns(buf)
  const asOf = parseIssuerDate(runs.flat().find(t => /Holding as of/i.test(t)) ?? '')
  const out = []
  for (let i = 0; i + 1 < runs.length; i++) {
    const a = runs[i], b = runs[i + 1]
    const last = b.at(-1) ?? ''
    // 证券类型列定位名称（境外注册的公司没有 CUSIP，列会前移）；只要股票类，跳过借券现金池等
    const ti = a.findIndex(x => /^(Common Stock|American Depositary|ADR|REIT|Preferred)/i.test(x))
    if (ti < 2 || !/^\d+(\.\d+)?%$/.test(last) || /^Total/i.test(a[0])) continue
    out.push({ ticker: a[0], name: a[ti - 1], weight: num(last) / 100 })
    i++
  }
  if (!out.length) throw new Error('Fidelity PDF 没解析出持仓')
  return { asOf, holdings: normalizeHoldings(out) }
}

// ---------------------------------------------------------------- 下载

async function get(url, { headers = {}, as = 'text', timeoutMs = 30_000 } = {}) {
  let last
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await delay(2_000)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) { last = new Error(`HTTP ${res.status}`); if (res.status < 500 && res.status !== 429) break; continue }
      if (as === 'buffer') return Buffer.from(await res.arrayBuffer())
      if (as === 'json') return await res.json()
      return await res.text()
    } catch (error) { last = error }
  }
  throw last
}

const ISHARES_ID = { IYW: 239522, IXN: 239750, SOXX: 239705, IGV: 239771 }
const INVESCO_CUSIP = { QQQ: '46090E103', QQQM: '46138G649' }
const NPORT_SERIES = { FDN: 'S000012479', QQEW: 'S000011047' }
const VANECK_COOKIE = 've-country-us=iso%3Dus%26investortype%3Dretail%26language%3Den%26disclaimer%3Dtrue%26foreigntax%3Dfalse%26foreigntaxdisclaimer%3Dfalse; ve-country=current%3Dus%26previous%3D; sitelanguage=en; visitortype=user; EPiStateMarker=true'
// Fidelity 官方文件库的每日持仓报告（FTEC CUSIP 316092808）
const FTEC_PDF = 'https://www.actionsxchangerepository.fidelity.com/ShowDocument/documentPDF.htm?clientId=Fidelity&applicationId=MFL&securityId=316092808&docType=DALY&docFormat=pdf&securityIdType=CUSIP&collectionId=1115847'

/** 每只基金：怎么取、来源名称、来源网址 */
export const SOURCES = {
  ssga: { label: 'State Street 每日持仓', url: s => `https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-${s.toLowerCase()}.xlsx` },
  ishares: { label: 'iShares 持仓文件', url: s => `https://www.ishares.com/us/products/${ISHARES_ID[s]}/x/latest-holdings.csv` },
  vanguard: { label: 'Vanguard 持仓（月末）', url: s => `https://investor.vanguard.com/vmf/api/${s}/portfolio-holding/stock` },
  fidelity: { label: 'Fidelity 每日持仓报告（PDF）', url: () => FTEC_PDF },
  invesco: { label: 'Invesco 持仓（持股数 × 收盘价推算权重）', url: s => `https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/${INVESCO_CUSIP[s]}/holdings/fund?idType=cusip&productType=ETF` },
  vaneck: { label: 'VanEck 每日持仓', url: () => 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/downloads/holdings/' },
  schwab: { label: 'Schwab 持仓文件', url: () => 'https://www.schwabassetmanagement.com/products/schg' },
  nport: { label: 'SEC N-PORT 季度持仓申报（First Trust 官网拒绝自动下载）', url: s => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${NPORT_SERIES[s]}&type=NPORT-P&count=10&output=atom` },
}
export const ISSUER_OF = {
  XLK: 'ssga', SPYG: 'ssga', SPY: 'ssga', IYW: 'ishares', IXN: 'ishares', SOXX: 'ishares', IGV: 'ishares',
  VGT: 'vanguard', MGK: 'vanguard', VUG: 'vanguard', FTEC: 'fidelity', QQQ: 'invesco', QQQM: 'invesco',
  SMH: 'vaneck', SCHG: 'schwab', FDN: 'nport', QQEW: 'nport',
}

async function fetchOne(symbol, kind, ctx) {
  const url = SOURCES[kind].url(symbol)
  switch (kind) {
    case 'ssga': return { ...parseSsga(xlsxRows(await get(url, { as: 'buffer' }))), sourceUrl: url }
    case 'ishares': return { ...parseIshares(await get(url)), sourceUrl: `https://www.ishares.com/us/products/${ISHARES_ID[symbol]}/` }
    case 'vanguard': return { ...parseVanguard(await get(url, { as: 'json' })), sourceUrl: `https://investor.vanguard.com/investment-products/etfs/profile/${symbol.toLowerCase()}#portfolio-composition` }
    case 'fidelity': return { ...parseFidelityPdf(await get(url, { as: 'buffer' })), sourceUrl: url }
    case 'vaneck': return { ...parseVaneck(xlsxRows(await get(url, { as: 'buffer', headers: { cookie: VANECK_COOKIE } }))), sourceUrl: 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/holdings/' }
    case 'schwab': {
      const page = await get(url)
      const path = page.match(/[^"'\s]*product_files\/SCHG\/SCHG_FundHoldings_[^"'\s]+\.CSV/i)?.[0]
      if (!path) throw new Error('Schwab 产品页里找不到持仓文件链接')
      const file = new URL(path.replace(/&amp;/g, '&'), url).href
      return { ...parseSchwab(await get(file)), sourceUrl: url }
    }
    case 'invesco': {
      const body = await get(url, { as: 'json', headers: { 'User-Agent': PLAIN_UA } })
      const tickers = (body?.holdings ?? []).map(h => h.ticker).filter(Boolean)
      const prices = await ctx.prices(tickers)
      return { ...parseInvesco(body, t => prices.get(t)), sourceUrl: `https://www.invesco.com/us/en/financial-products/etfs/invesco-${symbol === 'QQQ' ? 'qqq-trust-series-1' : 'nasdaq-100-etf'}.html` }
    }
    case 'nport': {
      const atom = await get(url, { headers: { 'User-Agent': SEC_UA } })
      const href = atom.match(/<filing-href>([^<]+)<\/filing-href>/)?.[1]
      if (!href) throw new Error('SEC 没有 N-PORT 申报')
      const doc = href.replace(/-index\.htm$/, '').replace(/\/(\d{10}-\d{2}-\d{6})$/, '') + '/primary_doc.xml'
      const xml = await get(doc, { headers: { 'User-Agent': SEC_UA } })
      return { ...parseNport(xml), sourceUrl: href }
    }
    default: throw new Error(`未知来源 ${kind}`)
  }
}

/** Yahoo 批量报价的最新收盘价（Invesco 推算权重用） */
async function yahooPrices(tickers) {
  const { yahooSession, yahooQuotes } = await import('./us-daily-common.mjs')
  const session = await yahooSession()
  const { quotes } = await yahooQuotes(session, tickers.map(t => t.replace(/[./]/g, '-')))
  const out = new Map()
  for (const t of tickers) {
    const q = quotes.get(t.replace(/[./]/g, '-').toUpperCase())
    const p = Number(q?.regularMarketPrice)
    if (Number.isFinite(p) && p > 0) out.set(t, p)
  }
  return out
}

/** 下载全部基金的持仓：{ [symbol]: { holdings, asOf, source, sourceUrl, fetchedAt } | { error } }；单只失败不影响其它 */
export async function fetchHoldings(symbols, { prices = yahooPrices } = {}) {
  const out = {}
  const priceCache = new Map()
  const ctx = {
    async prices(tickers) {
      const need = tickers.filter(t => !priceCache.has(t))
      if (need.length) for (const [t, p] of await prices(need)) priceCache.set(t, p)
      return priceCache
    },
  }
  for (const symbol of symbols) {
    const kind = ISSUER_OF[symbol]
    if (!kind) { out[symbol] = { error: '没有登记持仓来源' }; continue }
    try {
      const got = await fetchOne(symbol, kind, ctx)
      if (got.holdings.length < 10) throw new Error(`只解析出 ${got.holdings.length} 只持仓`)
      const sum = got.holdings.reduce((a, h) => a + h.weight, 0)
      if (sum < 0.85 || sum > 1.08) throw new Error(`权重合计 ${(sum * 100).toFixed(1)}%，不像完整持仓`)
      out[symbol] = { ...got, source: SOURCES[kind].label, fetchedAt: new Date().toISOString() }
      console.log(`${symbol} 持仓：${got.holdings.length} 只，${got.asOf}，${SOURCES[kind].label}`)
    } catch (error) {
      out[symbol] = { error: String(error?.message ?? error).slice(0, 160) }
      console.warn(`::warning::${symbol} 持仓取数失败（${SOURCES[kind].label}）：${out[symbol].error}`)
    }
    await delay(800)
  }
  return out
}
