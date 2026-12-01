// 研究持仓批量添加：把粘贴的清单（每行「代码 名称 | 主题」）解析成预览行，确认后再生成 ResearchPosition。
// 纯函数，不读写存储；公司库（company-index.json）与本机候选池由调用方传入，只用来核对代码、补名称和自动关联候选。
// 金额默认留空（用户照常逐条填）；行尾可加一列比例（15%）或美元金额（$15000），配合「总资金 + 建仓日」按收盘价算股数
// （算法见 modelPortfolio.ts）。非证券（比特币等加密资产、没给代码的黄金 / 白银）记成 instrument: null 的研究行。
import { findCandidate } from '../candidates/identity'
import type { CandidateItem } from '../candidates/validation'
import { legacyUsCode, normalizeHkCode, normalizeUsTicker, toHalfWidth } from '../../../scripts/lib/security-id.mjs'
import { candidateVenue } from './exposure'
import { normalizeYuanInput, percentToBps, type Yuan } from './money'
import type { CandidateRefMarket, Exposure, Holding, Mark, ResearchPosition, Venue } from './types'

/** 与 company-index.json 的条目同形（只用到代码、名称、市场、行业） */
export type CompanyRef = { c: string; n: string; m: CandidateRefMarket; s?: string }

export type ImportKind = 'security' | 'crypto' | 'gold' | 'silver'
/** new：会添加；duplicate：和已有研究持仓重复（默认跳过）；repeat：清单里前面已出现过（总是跳过）；error：没认出来 */
export type ImportStatus = 'new' | 'duplicate' | 'repeat' | 'error'

/** 行尾的建仓比例或美元金额（可选）。weight：基点（15% = 1500）；amount：美元，两位小数 */
export type ImportAlloc = { kind: 'weight'; bps: number; text: string } | { kind: 'amount'; usd: Yuan; text: string }

export type ImportLine = {
  /** 原文第几行（从 1 起） */
  line: number
  raw: string
  status: ImportStatus
  kind: ImportKind | null
  venue: Venue | null
  code: string | null
  /** 写进研究持仓的标签 */
  label: string
  name: string | null
  nameSource: 'input' | 'company' | null
  themes: string[]
  /** 公司库里这只证券的条目（名称、行业） */
  company: CompanyRef | null
  candidateRef: ResearchPosition['candidateRef']
  exposure: Exposure
  /** 提醒：不在公司库、名称和公司库不一致、重复等 */
  warnings: string[]
  /** 为了满足校验上限做过的改动（截断主题 / 标签等） */
  adjustments: string[]
  error: string | null
  /** 行尾写的比例 / 金额；没写为 null */
  alloc: ImportAlloc | null
  /** 本站价格文件的代码（美股按 Yahoo 写法；比特币 → BTC-USD）；没有价格来源为 null */
  priceSymbol: string | null
}

export const IMPORT_LIMITS = {
  maxRows: 200,
  labelMax: 80,
  tagMax: 32,
  tagsPerRow: 8,
  /** 一次最多解析多少行（防误贴大文本） */
  maxLines: 400,
} as const

/** 常见加密资产代码（大写）；中文名另行识别 */
const CRYPTO_TICKERS = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'USDT', 'USDC'])
const CRYPTO_NAMES: { re: RegExp; symbol: string }[] = [
  { re: /比特币|bitcoin/i, symbol: 'BTC' },
  { re: /以太坊|以太币|ethereum/i, symbol: 'ETH' },
]
const CRYPTO_GENERIC = /加密货币|加密资产|数字货币|虚拟货币|crypto/i
/** BTC-USD / BTCUSDT 这类交易对写法 → 币种 */
const CRYPTO_PAIR = /^(BTC|ETH|SOL|BNB|XRP|DOGE|ADA)[-/]?USDT?$/
/** 有价格文件的加密资产（portfolio-prices 里的代码）；其余加密资产没有价格 */
export const CRYPTO_PRICE_SYMBOL: Readonly<Record<string, string>> = { BTC: 'BTC-USD' }
const GOLD_RE = /黄金|金条|实物金|积存金|^gold$|^xau$|au9999/i
const SILVER_RE = /白银|银条|实物银|^silver$|^xag$/i

export const NON_SECURITY_EXPOSURE: Record<Exclude<ImportKind, 'security'>, Exposure> = {
  // 比特币：全球交易、没有发行国，价格不由某一种法币决定，不并入「美元」（那是美股、美债这类美元资产）；
  // 记「其他外币」，和黄金单列 XAU 的做法一致，同样算非人民币定价。行业标「加密资产」。
  crypto: { currency: 'OTHER', market: 'other', sector: '加密资产' },
  // 黄金：沿用现有约定 XAU（按美元定价计入外币）
  gold: { currency: 'XAU', market: 'other', sector: null },
  // 白银：没有单独的币种选项，记「其他外币」（非人民币定价），不并入黄金
  silver: { currency: 'OTHER', market: 'other', sector: null },
}

const KIND_LABEL: Record<Exclude<ImportKind, 'security'>, string> = { crypto: '加密资产', gold: '黄金', silver: '白银' }

export type ParsedCode = { venue: Venue; code: string }

/**
 * 一个词 → 交易地 + 规范代码。
 * - A 股：6 位数字，可带 .SH / .SZ / .BJ / .SS 后缀或 SH / SZ / BJ 前缀
 * - 港股：1–5 位数字（补成 5 位），可带 .HK 后缀或 HK 前缀
 * - 美股：字母开头的代码，类别股写成 BRK.B / BRK-B（存成公司库写法 BRK.B）
 * strictCase：只认大写字母的美股代码（用于「名称在前、代码在后」的写法，免得把英文名当代码）
 */
export function parseSecurityCode(token: string, strictCase = false): ParsedCode | null {
  const s = toHalfWidth(token).trim()
  if (!s) return null
  const up = s.toUpperCase()
  const cn = /^(?:(?:SH|SZ|BJ)(\d{6})|(\d{6})(?:\.(?:SH|SZ|BJ|SS))?)$/.exec(up)
  if (cn) return { venue: 'cn', code: cn[1] ?? cn[2] }
  if (/^(?:HK)?\d{1,5}(?:\.HK)?$/.test(up)) {
    const hk = normalizeHkCode(up)
    if (hk && hk !== '00000') return { venue: 'hk', code: hk }
    return null
  }
  if (strictCase && s !== up) return null
  if (!/^[A-Za-z]/.test(s)) return null
  const us = normalizeUsTicker(s)
  return us ? { venue: 'us', code: legacyUsCode(us) } : null
}

/** 去重用的身份键：证券按交易地 + 规范代码；非证券按类别（加密资产再按币种） */
export function securityKey(p: ParsedCode): string {
  return `${p.venue}:${p.code}`
}

function nonSecurityOf(text: string): { kind: Exclude<ImportKind, 'security'>; key: string } | null {
  const t = toHalfWidth(text).trim()
  if (!t) return null
  const up = t.toUpperCase()
  if (CRYPTO_TICKERS.has(up)) return { kind: 'crypto', key: `crypto:${up}` }
  const pair = CRYPTO_PAIR.exec(up)
  if (pair) return { kind: 'crypto', key: `crypto:${pair[1]}` }
  for (const c of CRYPTO_NAMES) if (c.re.test(t)) return { kind: 'crypto', key: `crypto:${c.symbol}` }
  if (CRYPTO_GENERIC.test(t)) return { kind: 'crypto', key: `crypto:${t}` }
  if (GOLD_RE.test(t)) return { kind: 'gold', key: 'gold' }
  if (SILVER_RE.test(t)) return { kind: 'silver', key: 'silver' }
  return null
}

/** 整段名称（可能是「BTC 比特币」）里任一词认出非证券就算 */
export function nonSecurityOfText(text: string): { kind: Exclude<ImportKind, 'security'>; key: string } | null {
  const whole = nonSecurityOf(text)
  if (whole) return whole
  for (const tok of text.split(/\s+/)) {
    const hit = nonSecurityOf(tok)
    if (hit) return hit
  }
  return null
}

/** 已有研究持仓的身份键（与解析出来的行同一套规则） */
export function researchRowKey(row: Pick<ResearchPosition, 'instrument' | 'candidateRef' | 'label'>): string | null {
  if (row.instrument) {
    const p = parseSecurityCode(row.instrument.code)
    return p && p.venue === row.instrument.market ? securityKey(p) : `${row.instrument.market}:${row.instrument.code.toUpperCase()}`
  }
  if (row.candidateRef) {
    const venue = candidateVenue(row.candidateRef.market)
    const p = parseSecurityCode(row.candidateRef.code)
    return p && p.venue === venue ? securityKey(p) : `${venue}:${row.candidateRef.code.toUpperCase()}`
  }
  return nonSecurityOfText(row.label)?.key ?? null
}

export type CompanyBook = {
  byKey: Map<string, CompanyRef>
  byName: Map<string, CompanyRef>
}

/** 公司库 → 按「交易地:代码」与名称查找；美股三个分组（us / ndx / adr）都落到 us */
export function buildCompanyBook(items: readonly CompanyRef[]): CompanyBook {
  const byKey = new Map<string, CompanyRef>()
  const byName = new Map<string, CompanyRef>()
  for (const e of items) {
    const key = `${candidateVenue(e.m)}:${e.c}`
    if (!byKey.has(key)) byKey.set(key, e)
    const n = e.n.trim()
    if (n && !byName.has(n)) byName.set(n, e)
  }
  return { byKey, byName }
}

function cleanTags(raw: string, adjustments: string[]): string[] {
  const parts = raw
    .split(/[,，、;；|｜]/)
    .map(s => s.trim())
    .filter(Boolean)
  const out: string[] = []
  for (const p of parts) {
    let t = p
    if (t.length > IMPORT_LIMITS.tagMax) {
      t = t.slice(0, IMPORT_LIMITS.tagMax).trim()
      adjustments.push(`主题「${p}」超过 ${IMPORT_LIMITS.tagMax} 字，已截断`)
    }
    if (t && !out.includes(t)) out.push(t)
  }
  if (out.length > IMPORT_LIMITS.tagsPerRow) {
    adjustments.push(`主题超过 ${IMPORT_LIMITS.tagsPerRow} 个，只保留前 ${IMPORT_LIMITS.tagsPerRow} 个`)
    return out.slice(0, IMPORT_LIMITS.tagsPerRow)
  }
  return out
}

function clampLabel(label: string, adjustments: string[]): string {
  if (label.length <= IMPORT_LIMITS.labelMax) return label
  adjustments.push(`标签超过 ${IMPORT_LIMITS.labelMax} 字，已截断`)
  return label.slice(0, IMPORT_LIMITS.labelMax).trim()
}

const ALLOC_LIKE = /^(?:US\$|USD|\$)?\s*[\d,]+(?:\.\d+)?\s*(?:%|USD|美元)?$/i

/**
 * 解析行尾的比例 / 金额：15%、12.5%；$15000、$15,000.50、USD 15000、15000 美元。
 * 纯数字（没有 % 或 $）分不清是比例还是金额，返回 ambiguous，由调用方提示。
 */
export function parseAlloc(field: string): { ok: true; alloc: ImportAlloc } | { ok: false; reason: 'ambiguous' | 'invalid' } {
  const text = toHalfWidth(field).trim()
  const compact = text.replace(/\s+/g, '')
  if (compact.endsWith('%')) {
    const r = percentToBps(compact.slice(0, -1))
    if (!r.ok || r.bps <= 0) return { ok: false, reason: 'invalid' }
    return { ok: true, alloc: { kind: 'weight', bps: r.bps, text } }
  }
  const m = /^(US\$|USD|\$)?([\d,]+(?:\.\d+)?)(USD|美元)?$/i.exec(compact)
  if (!m) return { ok: false, reason: 'invalid' }
  if (!m[1] && !m[3]) return { ok: false, reason: 'ambiguous' }
  const digits = m[2]
  if (digits.includes(',') && !/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(digits)) return { ok: false, reason: 'invalid' }
  const usd = normalizeYuanInput(digits.replace(/,/g, ''))
  if (!usd || usd === '0.00') return { ok: false, reason: 'invalid' }
  return { ok: true, alloc: { kind: 'amount', usd, text } }
}

/**
 * 从一行里取出比例 / 金额那一列（| 或 Tab 隔开的某一列，通常是最后一列），返回去掉这一列后的原文。
 * 只看第一列之后的列，免得把代码当成金额。
 */
export function extractAllocField(raw: string): { rest: string; field: string | null } {
  const bar = /[|｜]/.test(raw)
  if (!bar && !raw.includes('\t')) return { rest: raw, field: null }
  const parts = raw.split(bar ? /[|｜]/ : '\t')
  for (let i = parts.length - 1; i >= 1; i--) {
    if (ALLOC_LIKE.test(toHalfWidth(parts[i]).trim())) {
      const field = parts[i].trim()
      const rest = [...parts.slice(0, i), ...parts.slice(i + 1)].join(bar ? '|' : '\t')
      return { rest, field }
    }
  }
  return { rest: raw, field: null }
}

/** 一行 → 左边（代码 + 名称）与右边（主题）。主题用 | 或全角｜分隔，也可以用 Tab（最后一列是主题） */
export function splitLine(raw: string): { left: string; right: string } {
  const bar = raw.search(/[|｜]/)
  if (bar >= 0) return { left: raw.slice(0, bar).trim(), right: raw.slice(bar + 1).trim() }
  if (raw.includes('\t')) {
    const cols = raw
      .split('\t')
      .map(s => s.trim())
      .filter(Boolean)
    if (cols.length >= 2) return { left: cols.slice(0, -1).join(' '), right: cols[cols.length - 1] }
    return { left: cols[0] ?? '', right: '' }
  }
  return { left: raw.trim(), right: '' }
}

const sameName = (a: string, b: string): boolean => {
  const x = a.replace(/\s+/g, '').toLowerCase()
  const y = b.replace(/\s+/g, '').toLowerCase()
  return x.includes(y) || y.includes(x)
}

export type ParseContext = {
  companies?: CompanyBook | null
  candidates?: readonly CandidateItem[]
  existing?: readonly Pick<ResearchPosition, 'instrument' | 'candidateRef' | 'label'>[]
}

export type ParseResult = { lines: ImportLine[]; truncatedLines: number }

const blankLine = (line: number, raw: string): ImportLine => ({
  line,
  raw,
  status: 'error',
  kind: null,
  venue: null,
  code: null,
  label: '',
  name: null,
  nameSource: null,
  themes: [],
  company: null,
  candidateRef: null,
  exposure: { currency: null, market: null, sector: null },
  warnings: [],
  adjustments: [],
  error: null,
  alloc: null,
  priceSymbol: null,
})

/** 解析整段粘贴文本。空行、# 或 // 开头的注释行忽略。 */
export function parseResearchPaste(text: string, ctx: ParseContext = {}): ParseResult {
  const companies = ctx.companies ?? null
  const existingKeys = new Set((ctx.existing ?? []).map(researchRowKey).filter((k): k is string => !!k))
  const seen = new Set<string>()
  const lines: ImportLine[] = []
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n')
  let truncatedLines = 0
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue
    if (lines.length >= IMPORT_LIMITS.maxLines) {
      truncatedLines++
      continue
    }
    const out = blankLine(i + 1, trimmed)
    const { rest, field } = extractAllocField(raw)
    if (field !== null) {
      const a = parseAlloc(field)
      if (a.ok) out.alloc = a.alloc
      else
        out.warnings.push(
          a.reason === 'ambiguous'
            ? `「${field}」看不出是比例还是金额：比例写 15%，美元金额写 $15000；这一列已忽略`
            : `「${field}」不是有效的比例（0.01%–100%，最多两位小数）或美元金额；这一列已忽略`,
        )
    }
    const { left, right } = splitLine(rest)
    out.themes = cleanTags(right, out.adjustments)
    const tokens = toHalfWidth(left).split(/\s+/).filter(Boolean)
    if (!tokens.length) {
      out.error = '只有主题，没有代码或名称'
      lines.push(out)
      continue
    }

    const companyOf = (p: ParsedCode): CompanyRef | null => companies?.byKey.get(securityKey(p)) ?? null
    let parsed: ParsedCode | null = null
    let nameTokens: string[] = []
    let nonSec: ReturnType<typeof nonSecurityOf> = null

    const first = parseSecurityCode(tokens[0])
    const firstNonSec = nonSecurityOf(tokens[0])
    if (firstNonSec && !(first && companyOf(first))) {
      // BTC、GOLD 这类词：公司库里没有同代码的股票时按非证券处理
      nonSec = firstNonSec
    } else if (first) {
      parsed = first
      nameTokens = tokens.slice(1)
    } else if (tokens.length > 1) {
      const last = parseSecurityCode(tokens[tokens.length - 1], true)
      if (last) {
        parsed = last
        nameTokens = tokens.slice(0, -1)
      }
    }
    if (!parsed && !nonSec) nonSec = nonSecurityOfText(tokens.join(' '))
    if (!parsed && !nonSec && companies) {
      const byName = companies.byName.get(tokens.join(' ')) ?? companies.byName.get(tokens.join(''))
      if (byName) {
        parsed = { venue: candidateVenue(byName.m), code: byName.c }
        nameTokens = tokens
        out.warnings.push(`按名称在公司库里找到代码 ${byName.c}，请核对`)
      }
    }

    if (nonSec) {
      const text0 = tokens.join(' ')
      out.kind = nonSec.kind
      out.name = text0
      out.nameSource = 'input'
      out.label = clampLabel(text0, out.adjustments)
      out.exposure = { ...NON_SECURITY_EXPOSURE[nonSec.kind] }
      out.priceSymbol = nonSec.kind === 'crypto' ? CRYPTO_PRICE_SYMBOL[nonSec.key.slice('crypto:'.length)] ?? null : null
      out.status = 'new'
      if (existingKeys.has(nonSec.key)) {
        out.status = 'duplicate'
        out.warnings.push(`已有一条${KIND_LABEL[nonSec.kind]}研究持仓`)
      } else if (seen.has(nonSec.key)) {
        out.status = 'repeat'
        out.warnings.push('清单里前面已经有同一项，只加第一条')
      }
      seen.add(nonSec.key)
      lines.push(out)
      continue
    }

    if (!parsed) {
      out.error = '认不出代码：首个词应是美股代码（如 MSFT）、港股代码（如 00700 / 0700.HK）或 6 位 A 股代码；非证券可写比特币 / 黄金 / 白银'
      lines.push(out)
      continue
    }

    const company = companyOf(parsed)
    const inputName = nameTokens.join(' ').trim()
    out.kind = 'security'
    out.venue = parsed.venue
    out.code = parsed.code
    out.company = company
    out.name = inputName || company?.n || null
    out.nameSource = inputName ? 'input' : company ? 'company' : null
    out.label = clampLabel(out.name ? `${parsed.code} ${out.name}` : parsed.code, out.adjustments)
    out.priceSymbol = parsed.venue === 'us' ? parsed.code.toUpperCase().replace(/\./g, '-') : null
    if (companies && !company) out.warnings.push('公司库里没有这个代码（ETF、未收录的公司都会这样），名称和行业请自己核对')
    if (company && inputName && !sameName(inputName, company.n)) out.warnings.push(`公司库里这个代码是「${company.n}」，请确认代码没写错`)
    const candidate = ctx.candidates?.length
      ? findCandidate(ctx.candidates, { market: parsed.venue, code: parsed.code })
      : undefined
    out.candidateRef = candidate ? { market: candidate.market, code: candidate.code } : null
    const key = securityKey(parsed)
    out.status = 'new'
    if (existingKeys.has(key)) {
      out.status = 'duplicate'
      out.warnings.push('已有同一代码的研究持仓')
    } else if (seen.has(key)) {
      out.status = 'repeat'
      out.warnings.push('清单里前面已经有同一代码，只加第一条')
    }
    seen.add(key)
    lines.push(out)
  }
  return { lines, truncatedLines }
}

/** 按比例 / 金额算好的建仓明细（原币持仓 + 人民币市值），按原文行号对应 */
export type ImportFill = { holding: Holding; mark: Mark }

export type BuildOptions = {
  /** 和已有研究持仓重复的也添加 */
  includeDuplicates: boolean
  /** 还能加几行（200 − 配置类别 − 研究持仓） */
  room: number
  makeId: (index: number) => string
  /** 行号 → 建仓明细；没有的行金额留空 */
  fills?: ReadonlyMap<number, ImportFill>
  /** 跟在清单后面添加的行（建仓剩余的现金）；行数不够时不加 */
  tail?: readonly Omit<ResearchPosition, 'id'>[]
}

export type BuildResult = { rows: ResearchPosition[]; selected: ImportLine[]; overflow: ImportLine[] }

/** 预览里要添加的行（按选项过滤后，再按剩余行数截断） */
export function selectImportLines(lines: readonly ImportLine[], includeDuplicates: boolean): ImportLine[] {
  return lines.filter(l => l.status === 'new' || (includeDuplicates && l.status === 'duplicate'))
}

export function buildResearchRows(lines: readonly ImportLine[], opts: BuildOptions): BuildResult {
  const wanted = selectImportLines(lines, opts.includeDuplicates)
  const room = Math.max(0, opts.room)
  const selected = wanted.slice(0, room)
  const overflow = wanted.slice(room)
  const rows = selected.map((l, i): ResearchPosition => {
    const fill = opts.fills?.get(l.line)
    return {
      id: opts.makeId(i),
      label: l.label,
      mark: fill ? { ...fill.mark } : { value: null, asOf: null, source: 'manual', verifiedAt: null },
      instrument: l.kind === 'security' && l.venue && l.code ? { market: l.venue, code: l.code } : null,
      candidateRef: l.candidateRef,
      riskTags: [...l.themes],
      exposure: { ...l.exposure },
      holding: fill ? { ...fill.holding } : null,
    }
  })
  for (const t of opts.tail ?? []) {
    if (rows.length >= room) break
    rows.push({ ...t, id: opts.makeId(rows.length) })
  }
  return { rows, selected, overflow }
}
