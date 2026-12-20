// 申报封面（dei）按类别的证券结构：证券名称（Security12bTitle）、交易代码、交易所、按类别的在外股数。
// companyfacts 不含按类别维度的事实（多类股发行人没有 EntityCommonStockSharesOutstanding，伯克希尔只剩 2011 年的旧值），
// 所以多类股、外国发行人（20-F / 40-F）从 SEC 渲染的封面表 R1.htm 取（每份 XBRL 申报都有，几十 KB）。
// ADS 每份代表的普通股数封面一般不写（TSM 封面写「Common Shares」），只认封面标题原文里的明确比例或
// share-classes.json 人工来源表（带 accession 与原文）；都没有就为 null（ADR_RATIO_MISSING），不估算。
import { FLAG } from './fields.mjs'

const decode = s => String(s ?? '')
  .replace(/<[^>]+>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/[\u00a0\s]+/g, ' ').trim()

const MONTH_DATE = /([A-Z][a-z]{2})\.? (\d{1,2}), (\d{4})/g
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 }
const toIso = (mon, d, y) => (MONTHS[mon] ? `${y}-${String(MONTHS[mon]).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null)

export const normalizeTicker = t => String(t ?? '').trim().toUpperCase().replace(/\./g, '-').replace(/\s+/g, '')

/**
 * 解析 R1.htm（封面表）。返回 { ok, documentType, periodEnd, sections }；
 * sections：[{ member, label, title, ticker, exchange, noTicker, shares, sharesAsOf }]，member 为 null 的是发行人整体一栏。
 */
export function parseCoverR1(html) {
  const text = String(html ?? '')
  if (!/defref_dei_/.test(text)) return { ok: false, reason: 'not-cover' }
  const firstTd = text.search(/<tr[^>]*>\s*<td/i)
  const head = firstTd > 0 ? text.slice(0, firstTd) : ''
  const headText = decode(head)
  const scale = /shares in Millions/i.test(headText) ? 1e6 : /shares in Thousands/i.test(headText) ? 1e3 : 1
  const columns = []
  for (const th of head.match(/<th[^>]*>[\s\S]*?<\/th>/gi) ?? []) {
    if (/class="tl"/.test(th)) continue
    const t = decode(th)
    const m = [...t.matchAll(MONTH_DATE)]
    if (m.length === 1) columns.push(toIso(m[0][1], m[0][2], m[0][3]))
  }
  const sections = [{ member: null, label: null }]
  let documentType = null, periodEnd = null
  for (const row of text.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
    const ref = /defref_([^'"]+)['"]/.exec(row)?.[1]
    if (!ref) continue
    const cells = (row.match(/<td[^>]*>[\s\S]*?<\/td>/gi) ?? []).map(decode)
    if (/class="rh"/.test(row) || ref.includes('=')) {
      sections.push({ member: ref.split('=').pop(), label: cells[0] ?? null })
      continue
    }
    const element = ref.replace(/^dei_/, '')
    const values = cells.slice(1)
    const idx = values.findIndex(v => v !== '')
    if (idx < 0) continue
    const value = values[idx]
    const cur = sections[sections.length - 1]
    if (element === 'DocumentType' && !documentType) documentType = value
    else if (element === 'DocumentPeriodEndDate' && !periodEnd) { const m = [...value.matchAll(MONTH_DATE)][0]; periodEnd = m ? toIso(m[1], m[2], m[3]) : null }
    else if (element === 'Security12bTitle') cur.title = value
    else if (element === 'TradingSymbol') cur.ticker = value
    else if (element === 'SecurityExchangeName') cur.exchange = value
    else if (element === 'NoTradingSymbolFlag') cur.noTicker = /true/i.test(value)
    else if (element === 'EntityCommonStockSharesOutstanding') {
      const n = Number(value.replace(/[,$\s]/g, ''))
      if (Number.isFinite(n)) {
        cur.shares = n * scale
        cur.sharesAsOf = columns.length === values.length ? columns[idx] : columns.length === 1 ? columns[0] : null
      }
    }
  }
  return { ok: true, documentType, periodEnd, sections: sections.filter(s => s.title || s.ticker || s.shares != null) }
}

/** 证券名称 → 'ads' | 'common' | 'exclude' */
export function classifyTitle(title) {
  const t = String(title ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  if (!t) return 'exclude'
  if (/american ?deposit[ao]ry/.test(t) || /\bads\b|\badrs?\b/.test(t)) return /preferred/.test(t) ? 'exclude' : 'ads'
  if (/^(class [a-z0-9]+ )?(common|ordinary|capital stock|subordinate voting|multiple voting|limited partner|shares of beneficial interest)/.test(t)) return 'common'
  if (/\bunits?\b|warrant|\brights?\b|preferred|\bnotes?\b|debenture|\bbonds?\b|guarantee|\d+(\.\d+)?\s*%/.test(t)) return 'exclude'
  if (/common|ordinary/.test(t)) return 'common'
  return 'exclude'
}

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 }
const FRACTIONS = { half: 2, third: 3, fourth: 4, quarter: 4, fifth: 5, sixth: 6, eighth: 8, tenth: 10, twentieth: 20, fortieth: 40, hundredth: 100 }
const num = w => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS[w] ?? null)

/** ADS 标题里明确写出的每份代表普通股数；没写或读不懂返回 null */
export function adsRatioFromTitle(title) {
  const t = String(title ?? '').toLowerCase().replace(/[()]/g, ' ').replace(/\s+/g, ' ')
  let m = /each (?:ads |american deposit[ao]ry share )?represent(?:s|ing)? one[- ](half|third|fourth|quarter|fifth|sixth|eighth|tenth|twentieth|fortieth|hundredth) of (?:one|an|a)\b/.exec(t)
  if (m) return 1 / FRACTIONS[m[1]]
  m = /each (?:ads |american deposit[ao]ry share )?represent(?:s|ing)? (\d+(?:\.\d+)?|[a-z]+)(?: \d+)? (?:class [a-z] )?(?:ordinary|common|equity|share)/.exec(t)
  if (m && num(m[1]) != null) return num(m[1])
  m = /(\d+|[a-z]+) (?:adss?|american ?deposit[ao]ry shares?) represent(?:s|ing)? (\d+(?:\.\d+)?|[a-z]+) (?:class [a-z] ?)?(?:ordinary|common)/.exec(t)
  if (m && num(m[1]) && num(m[2])) return num(m[2]) / num(m[1])
  return null
}

/** 类别名比对键：去掉「[Member]」、common / stock / shares 等通用词与标点（「Common Class B [Member]」与「Class B」相同） */
export const labelMatchKey = s => String(s ?? '').toLowerCase().replace(/\[member\]/g, '').replace(/\b(common|stock|shares?|capital)\b/g, '').replace(/[^a-z0-9]+/g, '')
const classToken = s => /\bclass ([a-z0-9]+)\b/i.exec(String(s ?? ''))?.[1]?.toLowerCase() ?? null
const looksCommonMember = s => /class|common|ordinary|capital/i.test(String(s ?? ''))
/** 交易所表里不是普通股的代码后缀：优先股 -P / -PA、权证 -WT / -WS、单位 -U、权利 -R / -RT */
const COMMON_EXCLUDE = /-(P[A-Z]?|W[ST]?|U|R|RT|WI)$/
const labelKey = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'COMMON'

/**
 * 发行人的证券结构。issuer：{ cik, tickers（交易所表顺序）, masterTicker }；cover：parseCoverR1 结果或 null；
 * dei：{ value, asOf, accn, classes }（companyfacts 封面股数，已判断新旧）；annualForm：10-K / 20-F / 40-F；
 * curated：share-classes.json 的该发行人条目；coverAccn：封面所在申报。
 * 返回 { securities, tickers, primaryId, flags, sharesOut, sharesAsOf, coverUsed }。
 */
export function buildSecurities({ issuer, cover = null, dei = null, annualForm = null, curated = null, coverAccn = null }) {
  const cik = issuer.cik
  const listedSet = new Set(issuer.tickers)
  // 封面代码与交易所表写法不同（Brown-Forman 封面 BFB、表里 BF-B）：去掉标点再比
  const looseKey = t => String(t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const loose = new Map(issuer.tickers.map(t => [looseKey(t), t]))
  const resolveTicker = raw => { const t = normalizeTicker(raw); return t && (listedSet.has(t) ? t : loose.get(looseKey(t)) ?? t) }
  const unlistedId = label => `US.CIK${cik}.${labelKey(label)}`
  const sections = cover?.ok ? cover.sections : null
  const findSection = from => {
    if (!sections || !from) return null
    if (from.ticker) return sections.find(s => resolveTicker(s.ticker) === from.ticker) ?? null
    const want = labelMatchKey(from.label)
    return sections.find(s => labelMatchKey(s.label) === want) ?? sections.find(s => labelMatchKey(s.label).endsWith(want)) ?? null
  }
  let flags = 0
  const classes = []
  const excludedListed = []
  if (curated) {
    for (const c of curated.classes) {
      const sec = findSection(c.sharesFrom)
      const listed = c.listed ?? (c.ticker ? listedSet.has(c.ticker) : false)
      const id = c.ticker && c.listed !== false ? `US.${c.ticker}` : unlistedId(c.label ?? c.ticker)
      const sharesSource = sec?.shares != null ? { shares: sec.shares, sharesAsOf: sec.sharesAsOf, sharesAccn: coverAccn }
        : c.kind !== 'ads' && curated.classes.filter(x => x.kind !== 'ads').length === 1 && dei ? { shares: dei.value, sharesAsOf: dei.asOf, sharesAccn: dei.accn } : { shares: null, sharesAsOf: null, sharesAccn: null }
      classes.push({
        id, kind: c.kind, classLabel: c.classLabel ?? sec?.title ?? c.label ?? c.ticker, listed, ticker: c.ticker ?? null,
        ...(c.kind === 'ads' ? { shares: null, sharesAsOf: null, sharesAccn: null } : sharesSource),
        underlyingPerUnit: c.kind === 'ads' || c.kind === 'unlisted-common' ? c.underlyingPerUnit ?? null : 1,
        convertsToRef: c.convertsTo ?? null, ratioAccn: c.underlyingPerUnit != null || c.kind !== 'common' ? curated.accession : null, perPrimary: c.perPrimary ?? null,
      })
    }
    for (const c of classes) {
      if (!c.convertsToRef) { c.convertsTo = null; continue }
      const target = classes.find(x => x.ticker === c.convertsToRef || labelKey(x.id.split('.').pop()) === labelKey(c.convertsToRef) || x.id === unlistedId(c.convertsToRef))
      c.convertsTo = target?.id ?? null
    }
  } else if (sections && !sections.some(s => s.title) && sections.filter(s => s.shares != null).length === 1 && issuer.tickers.length === 1 && annualForm !== '20-F' && annualForm !== '40-F') {
    // 封面没有 12(b) 证券表（部分 10-Q 不列），只有一个股数栏、交易所表只有一个代码 → 单一类别普通股
    const s = sections.find(x => x.shares != null)
    classes.push({ id: `US.${issuer.tickers[0]}`, kind: 'common', classLabel: 'Common stock', listed: true, ticker: issuer.tickers[0], shares: s.shares, sharesAsOf: s.sharesAsOf ?? null, sharesAccn: coverAccn, underlyingPerUnit: 1, convertsTo: null, ratioAccn: null, perPrimary: null })
  } else if (sections) {
    for (const s of sections) {
      let kind = s.title ? classifyTitle(s.title) : (s.shares != null && (s.member == null ? sections.length === 1 : looksCommonMember(s.label ?? s.member)) ? 'common' : 'exclude')
      if (kind === 'exclude') { const t = s.ticker && !s.noTicker ? resolveTicker(s.ticker) : null; if (t && listedSet.has(t)) excludedListed.push(t); continue }
      const ticker = s.ticker && !s.noTicker ? resolveTicker(s.ticker) : null
      const listed = !!ticker && listedSet.has(ticker)
      if (kind === 'common' && !listed && !s.title) kind = 'unlisted-common'
      let underlyingPerUnit = kind === 'ads' ? adsRatioFromTitle(s.title) : kind === 'common' ? 1 : null
      // 20-F 发行人的上市代码写成普通股：可能是 ADS，也可能是直接上市，封面分不出 → 比例未知
      if (kind === 'common' && listed && annualForm === '20-F') { underlyingPerUnit = null; flags |= FLAG.CLASS_UNKNOWN }
      classes.push({
        id: listed ? `US.${ticker}` : unlistedId(s.label ?? s.title ?? 'COMMON'), kind, classLabel: s.title ?? s.label ?? '', listed, ticker,
        shares: kind === 'ads' ? null : s.shares ?? null, sharesAsOf: kind === 'ads' ? null : s.sharesAsOf ?? null, sharesAccn: kind === 'ads' || s.shares == null ? null : coverAccn,
        underlyingPerUnit, convertsTo: null, ratioAccn: kind === 'ads' && underlyingPerUnit != null ? coverAccn : null, perPrimary: null, titled: !!s.title,
      })
    }
    // 封面把 12(b) 证券（名称、代码）与按类别的股数分在两栏（Shopify、PDD）：没有名称、只有股数的类别栏
    // 并入同一类别（「class X」相同）的已命名普通股；只有一个已命名普通股缺股数、一个无名股数栏时直接并入
    const untitled = classes.filter(c => c.kind === 'unlisted-common' && !c.titled)
    for (const u of untitled) {
      const named = classes.filter(c => c.kind === 'common' && c.titled && c.shares == null)
      const byToken = named.filter(c => classToken(c.classLabel) && classToken(c.classLabel) === classToken(u.classLabel))
      const noToken = classToken(u.classLabel) ? [] : named.filter(c => !classToken(c.classLabel))
      const target = byToken.length === 1 ? byToken[0] : noToken.length === 1 ? noToken[0] : named.length === 1 && untitled.length === 1 && !classToken(u.classLabel) ? named[0] : null
      if (target) { Object.assign(target, { shares: u.shares, sharesAsOf: u.sharesAsOf, sharesAccn: u.sharesAccn }); classes.splice(classes.indexOf(u), 1) }
    }
    // 股数为 0 的未上市类别（PDD 的 B 类）不构成权益，去掉
    for (let i = classes.length - 1; i >= 0; i--) if (classes[i].kind === 'unlisted-common' && classes[i].shares === 0) classes.splice(i, 1)
    // 去重：同一代码只留一行（多个封面栏写同一代码时取第一栏）
    for (let i = classes.length - 1; i >= 0; i--) if (classes.findIndex(c => c.id === classes[i].id) < i) classes.splice(i, 1)
    // ADS 指向唯一的普通股类别；封面只有 ADS 一栏时补一个未上市普通股类别（股数取发行人整体一栏或 companyfacts）
    const ads = classes.filter(c => c.kind === 'ads')
    if (ads.length) {
      let commons = classes.filter(c => c.kind !== 'ads')
      if (!commons.length) {
        const whole = sections.find(s => s.member == null && s.shares != null)
        classes.push({ id: unlistedId('ORDINARY'), kind: 'common', classLabel: 'Ordinary shares (underlying ADS)', listed: false, ticker: null,
          shares: whole?.shares ?? dei?.value ?? null, sharesAsOf: whole ? whole.sharesAsOf : dei?.asOf ?? null, sharesAccn: whole ? coverAccn : dei?.accn ?? null,
          underlyingPerUnit: 1, convertsTo: null, ratioAccn: null, perPrimary: null })
        commons = classes.filter(c => c.kind !== 'ads')
      }
      for (const a of ads) {
        const token = classToken(a.classLabel)
        const byToken = token ? commons.filter(c => classToken(c.classLabel) === token) : []
        a.convertsTo = commons.length === 1 ? commons[0].id : byToken.length === 1 ? byToken[0].id : null
      }
    }
    // 单一普通股类别封面没写股数 → 用 companyfacts 的封面股数
    const commons = classes.filter(c => c.kind !== 'ads')
    if (commons.length === 1 && commons[0].shares == null && dei) Object.assign(commons[0], { shares: dei.value, sharesAsOf: dei.asOf, sharesAccn: dei.accn })
  }
  // 封面各栏都没带能对上交易所表的代码（20-F 封面常不写、10-Q 只写债券代码、改名后封面仍是旧代码）：
  // 唯一 ADS、唯一一个类别、或唯一一个有 12(b) 名称的普通股（其余是无名股数栏的未上市类别）时，绑定到交易所表里
  // 像普通股的代码（研究池代码优先）；优先股、权证、单位、权利代码以及封面上标明是优先股、票据的代码不算。
  // 证据不足以判断是哪一类时，另建一个上市证券保留这个代码，股数与比例留空（CLASS_UNKNOWN），主证券始终是上市证券。
  const commonish = issuer.tickers.filter(t => !COMMON_EXCLUDE.test(t) && !excludedListed.includes(t))
  if (!curated && classes.length && !classes.some(c => c.listed) && commonish.length) {
    const adsList = classes.filter(c => c.kind === 'ads')
    const titledCommons = classes.filter(c => c.kind === 'common')
    const target = adsList.length === 1 ? adsList[0] : adsList.length ? null : classes.length === 1 ? classes[0] : titledCommons.length === 1 ? titledCommons[0] : null
    const ticker = issuer.masterTicker && commonish.includes(issuer.masterTicker) ? issuer.masterTicker : commonish[0]
    if (target) {
      const oldId = target.id
      Object.assign(target, { id: `US.${ticker}`, ticker, listed: true, kind: target.kind === 'unlisted-common' ? 'common' : target.kind })
      for (const c of classes) if (c.convertsTo === oldId) c.convertsTo = target.id
      if (target.kind === 'common') {
        target.underlyingPerUnit = annualForm === '20-F' ? null : 1
        if (annualForm === '20-F') flags |= FLAG.CLASS_UNKNOWN
      }
    } else {
      classes.push({ id: `US.${ticker}`, kind: 'common', classLabel: '', listed: true, ticker, shares: null, sharesAsOf: null, sharesAccn: null, underlyingPerUnit: null, convertsTo: null, ratioAccn: null, perPrimary: null })
      flags |= FLAG.CLASS_UNKNOWN
    }
  }
  // 交易所表里该发行人的代码全是优先股、票据等（公用事业子公司）：没有上市的普通股或 ADS，不进股票池
  const noListedEquity = !curated && !classes.some(c => c.listed) && (excludedListed.length > 0 || !commonish.length)
  if (!classes.length) {
    // 没有封面（或封面里没有普通股 / ADS 栏）：按代码表保留第一个代码
    const ticker = issuer.masterTicker && listedSet.has(issuer.masterTicker) ? issuer.masterTicker : issuer.tickers[0]
    const single = issuer.tickers.length === 1 && annualForm !== '20-F' && annualForm !== '40-F' && !cover && (dei?.classes ?? 1) <= 1
    if (!single) flags |= FLAG.CLASS_UNKNOWN
    classes.push({
      id: `US.${ticker}`, kind: 'common', classLabel: single ? 'Common stock' : '', listed: true, ticker,
      shares: single && dei ? dei.value : null, sharesAsOf: single && dei ? dei.asOf : null, sharesAccn: single && dei ? dei.accn : null,
      underlyingPerUnit: single ? 1 : null, convertsTo: null, ratioAccn: null, perPrimary: null,
    })
  }
  const listedTickers = classes.filter(c => c.listed && c.ticker).map(c => c.ticker)
  const tickers = issuer.tickers.filter(t => listedTickers.includes(t))
  const primaryTicker = issuer.masterTicker && tickers.includes(issuer.masterTicker) ? issuer.masterTicker : tickers[0] ?? null
  const primaryId = primaryTicker ? `US.${primaryTicker}` : (classes.find(c => c.listed) ?? classes[0]).id
  const commons = classes.filter(c => c.kind !== 'ads')
  if (commons.length >= 2) flags |= FLAG.MULTI_CLASS
  if (classes.some(c => c.kind === 'ads' && c.listed && c.underlyingPerUnit == null)) flags |= FLAG.ADR_RATIO_MISSING
  // 未上市类别不知道换算到哪个上市类别（无整理表条目）→ 类别值不可靠，市值留空
  if (commons.length >= 2 && classes.some(c => c.kind === 'unlisted-common' && c.convertsTo == null)) flags |= FLAG.CLASS_UNKNOWN
  let sharesOut = null, sharesAsOf = null
  if (commons.length === 1) { sharesOut = commons[0].shares; sharesAsOf = commons[0].sharesAsOf }
  else if (commons.length > 1 && commons.every(c => c.shares != null && c.perPrimary != null)) {
    sharesOut = commons.reduce((s, c) => s + c.shares * c.perPrimary, 0)
    sharesAsOf = commons.map(c => c.sharesAsOf).filter(Boolean).sort().at(-1) ?? null
  }
  const securities = classes.map(c => ({
    id: c.id, issuer: cik, kind: c.kind, classLabel: c.classLabel ?? '', listed: c.listed, quoteCcy: c.listed ? 'USD' : null,
    shares: c.shares ?? null, sharesAsOf: c.sharesAsOf ?? null, sharesAccn: c.sharesAccn ?? null,
    underlyingPerUnit: c.underlyingPerUnit ?? null, convertsTo: c.convertsTo ?? null, ratioAccn: c.ratioAccn ?? null, primary: c.id === primaryId,
  }))
  return { securities, tickers: tickers.length ? tickers : [primaryTicker ?? issuer.tickers[0]], primaryId, flags, sharesOut, sharesAsOf, coverUsed: !!sections, noListedEquity }
}
