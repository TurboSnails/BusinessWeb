// 证券主数据 public/data/security-master.json 的构建与查询（docs/TODO-投资工具优化.md 3.1）。
// 只读仓库内已有数据，不联网；构建函数是纯函数（输入由 loadMasterInputs 读好），便于测试。
//
// 收录范围：
//   1. 研究池（company-index.json，即 companyCore 手工页 + public/data/{cn,hk,us,adr}.json 程序化补全；四个列表文件也直接读一遍兜底）；
//   2. 研究池 A 股在港上市的 H 股（同花顺 A/H 溢价表 ths-tab-hk.json，研究池外的 H 股也收，便于 A/H 对应）；
//   3. 数据里引用到的指数（index-history、今天几星表与历史文件、指数成分、ETF 目录）；
//   4. 研究池外但数据里跟踪的证券：DCF 预填库与各指数成分（origin 字段注明来源）；
//   5. 信号台账里仍有、已移出研究池的历史代码（status: inactive）。
// 每条记录的 legacyKeys 是它在研究池里的旧键（us:/ndx:/adr:/hk:/cn:），dcf-prefill 等交易地口径的 us:XXX 通过主键关联。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { datasetPayload } from './dataset-envelope.mjs'
import {
  CURRENCY, LEGACY_VENUE, fromLegacyKey, fromVendorSymbol, issuerKey, normalizeAlias, parseSecurityId, securityId, vendorIds,
} from './security-id.mjs'
import { parseNdxCodes } from './finra-universe.mjs'
import { HK_NAMES_FILE } from './hk-short-names.mjs'

export const MASTER_FILE = 'public/data/security-master.json'
const ADR_UNIT_SOURCE = 'src/data/details/adr.ts「证券单位」（2026-10-07 原件复核）'
/** 存托凭证比例、直接上市股份和两地交易代码的逐条披露原件 */
export const ADR_UNIT_SOURCES_FILE = 'src/data/details/adrUnitSources.json'
/** SEC 官方代码表（scripts/fetch-sec-tickers.mjs 抓取，只留主数据里的美股）：美股交易所优先取它，其次 yfinance（usExchanges.json） */
export const SEC_TICKERS_FILE = 'data-raw/sec-tickers/company-tickers-exchange.json'
/** SEC 表的交易所写法 → 主数据 exchange（CBOE = Cboe BZX，东财无对应 secid） */
const SEC_EXCHANGE = { Nasdaq: 'NASDAQ', NYSE: 'NYSE', CBOE: 'CBOE' }
const US_EXCHANGES = ['NASDAQ', 'NYSE', 'AMEX', 'CBOE']

/** 已移出研究池、但信号台账历史快照里还有的代码（名称与原因取自移出时的提交说明） */
export const RETIRED = {
  'us:QRVO': { name: 'Qorvo', note: '2026-10-06 被 Skyworks 合并后停止交易，2026-11-13 移出研究池（ee0030aa）' },
  'us:AES': { name: 'AES', note: '2026-12 被 GIP/EQT 财团以每股 $15.00 现金私有化后退市（最后成交 2026-12-04），2026-12-08 移出研究池' },
  'us:TECH': { name: 'Bio-Techne', note: '2026-12-02 被 Merck KGaA 以每股 $73.00 现金收购后退市，2026-12-08 移出研究池' },
  'us:BK': { name: '纽约梅隆银行', note: '纽约梅隆银行代码由 BK 改为 BNY，2026-11-13 研究池并入 US.BNY（ee0030aa）', successor: 'US.BNY' },
}

/** 各指数成分来源 → 指数主键 */
const MEMBERSHIP_INDEX = { spx: 'US.IDX.SPX', ndx: 'US.IDX.NDX', csi300: 'CN.IDX.SH000300', hsi: 'HK.IDX.HSI', hstech: 'HK.IDX.HSTECH' }
const INDEX_NAMES = { 'US.IDX.SPX': '标普 500', 'US.IDX.NDX': '纳斯达克 100', 'CN.IDX.SH000300': '沪深300', 'HK.IDX.HSI': '恒生指数', 'HK.IDX.HSTECH': '恒生科技指数' }
const CN_EXCHANGE_NAME = { SH: 'SSE', SZ: 'SZSE', BJ: 'BSE', CSI: 'CSI' }
const CLASS_NAME = /-\s*[A-C]$/

const listItems = doc => (Array.isArray(doc) ? doc : Array.isArray(doc?.items) ? doc.items : [])

/**
 * 解析 details/adr.ts 的「m: 证券单位|…」：每个 @adr:CODE 一条。
 * 返回 Map(code → { form: 'ADS' | 'direct', ordinaryPerUnit: number | null, underlyingClass, text })。
 * 「1 ADS = N 股普通股」「3 ADS = 1 股普通股」→ 每份 ADS 对应的股数；「直接上市/注册普通股」→ direct；「ADS底层比例 [MISSING]」→ null。
 */
export function parseAdrUnits(source) {
  const out = new Map()
  for (const block of String(source).split(/\n(?=@)/)) {
    const code = /^@adr:([A-Z0-9.-]+)/.exec(block)?.[1]
    const text = /\nm: 证券单位\|([^\n]*)/.exec(block)?.[1]?.trim()
    if (!code || !text) continue
    let m
    if (/直接上市|注册普通股/.test(text)) out.set(code, { form: 'direct', ordinaryPerUnit: null, underlyingClass: 'ordinary', text })
    else if ((m = /^(\d+(?:\.\d+)?)\s*ADS\s*=\s*(\d+(?:\.\d+)?)\s*股\s*(普通股|优先股)/.exec(text))) {
      out.set(code, { form: 'ADS', ordinaryPerUnit: Number((Number(m[2]) / Number(m[1])).toPrecision(6)), underlyingClass: m[3] === '优先股' ? 'preferred' : 'ordinary', text })
    } else out.set(code, { form: 'ADS', ordinaryPerUnit: null, underlyingClass: null, text })
  }
  return out
}

const latestRefreshDir = root => {
  const base = join(root, 'public/research')
  if (!existsSync(base)) return null
  const dirs = readdirSync(base).filter(d => /^data-refresh-\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  return dirs.length ? join(base, dirs.at(-1)) : null
}

/** 读构建所需的仓库文件；缺失的可选输入给空值 */
export function loadMasterInputs(root, { ledgerKeys } = {}) {
  const read = (rel, fallback) => {
    const file = join(root, rel)
    // 统一外壳：cn/hk/us/adr、lynch 的载荷在 data 里；对象文件外壳与原字段并列，旧格式原样
    return existsSync(file) ? datasetPayload(JSON.parse(readFileSync(file, 'utf8'))) : fallback
  }
  const text = (rel, fallback = '') => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : fallback)
  const refresh = latestRefreshDir(root)
  const lists = Object.fromEntries(['cn', 'hk', 'us', 'adr'].map(m => [m, listItems(read(`public/data/${m}.json`, []))]))
  const dataFiles = readdirSync(join(root, 'public/data'))
  const ledgerFiles = dataFiles.filter(name => /^signal-ledger-\d{4}\.json$/.test(name)).sort()
  const historicalKeys = () => ledgerFiles.flatMap(name =>
    Object.values(read('public/data/' + name).snapshots ?? {}).flatMap(snapshot => Object.keys(snapshot)))
  return {
    companyIndex: read('public/data/company-index.json', { items: [] }).items ?? [],
    lists,
    usExchanges: read('src/features/company-chart/usExchanges.json', { exchanges: {} }).exchanges ?? {},
    spx: read('public/data/sp500-members.json', { symbols: [] }).symbols ?? [],
    ndx: parseNdxCodes(text('src/data/ndx100.ts', "NDX_CODES = []")),
    universes: read('public/data/market-cycle-universes.json', { universes: {} }).universes ?? {},
    ahRows: read('public/data/ths-tab-hk.json', {}).ah?.rows ?? [],
    hkShortNames: read(HK_NAMES_FILE, { names: {} }).names ?? {},
    // SOFI 的研究页单独放在 sofi.ts（同样是 @adr: 块）
    adrUnits: parseAdrUnits(`${text('src/data/details/adr.ts')}\n${text('src/data/details/sofi.ts')}`),
    adrUnitSources: read(ADR_UNIT_SOURCES_FILE, { units: {} }).units ?? {},
    secTickers: read(SEC_TICKERS_FILE, { tickers: {} }).tickers ?? {},
    secTickersFetchedAt: read(SEC_TICKERS_FILE, {}).fetchedAt ?? null,
    tencentQuotes: refresh ? JSON.parse(readFileSync(join(refresh, 'tencent-quotes.json'), 'utf8')).quotes ?? {} : {},
    yahooQuotes: refresh && existsSync(join(refresh, 'yahoo-quote-batch.json')) ? JSON.parse(readFileSync(join(refresh, 'yahoo-quote-batch.json'), 'utf8')).quotes ?? {} : {},
    refreshDir: refresh ? refresh.slice(root.length + 1) : null,
    indexHistory: read('public/data/index-history.json', { indexes: {} }).indexes ?? {},
    jixingRows: read('public/data/jixing-table.json', { rows: [] }).rows ?? [],
    jixingHistCodes: dataFiles.map(f => /^jixing-table-hist-([0-9A-Z]+)\.json$/.exec(f)?.[1]).filter(Boolean).sort(),
    etfCatalog: read('public/data/index-etf-catalog.json', { relations: [] }).relations ?? [],
    prefillItems: (read('public/data/dcf-prefill.json', { items: [] }).items ?? []).map(r => ({ m: r.m, c: r.c, n: r.n })),
    ledgerKeys: ledgerKeys ?? [...new Set(historicalKeys())].sort(),
  }
}

const uniqAliases = (name, candidates) => {
  const seen = new Set([normalizeAlias(name)])
  const out = []
  for (const c of candidates) {
    const s = String(c ?? '').trim()
    if (!s || seen.has(normalizeAlias(s))) continue
    seen.add(normalizeAlias(s))
    out.push(s)
  }
  return out
}

const sortById = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** 构建主数据文档（纯函数）。 */
export function buildSecurityMaster(input) {
  const records = new Map()
  const unresolvedKeys = []
  const ensure = (id, init) => {
    if (!records.has(id)) {
      const p = parseSecurityId(id)
      records.set(id, {
        id, assetType: p.assetType === 'index' ? 'index' : 'stock', market: p.market,
        exchange: p.market === 'CN' ? CN_EXCHANGE_NAME[p.exchange] : p.market === 'HK' && p.assetType === 'stock' ? 'HKEX' : null,
        currency: CURRENCY[p.market], code: p.code, name: null, aliases: [], vendorIds: null,
        legacyKeys: [], indexMemberships: [], ...init,
      })
    }
    return records.get(id)
  }

  // 1. 研究池：company-index 优先（含手工页名称），四个列表文件兜底
  const poolRows = [
    ...input.companyIndex.map(r => ({ m: r.m, c: r.c, n: r.n })),
    ...Object.entries(input.lists).flatMap(([m, items]) => items.map(r => ({ m: r.market && LEGACY_VENUE[r.market] ? r.market : m, c: r.code, n: r.name }))),
  ]
  for (const row of poolRows) {
    const key = `${row.m}:${row.c}`
    const hit = fromLegacyKey(key)
    if (!hit) { unresolvedKeys.push(key); continue }
    const rec = ensure(hit.id, {})
    if (!rec.name && row.n) rec.name = String(row.n).trim()
    if (!rec.legacyKeys.includes(key)) rec.legacyKeys.push(key)
    // 旧研究页的分组保留在 legacyKeys，指数归属由下面的当期名单填写。
  }

  // 1b. 研究池外、但数据里跟踪的证券：DCF 预填库（指数成分 + 研究公司）与各指数成分。origin 记来源，legacyKeys 为空
  for (const row of input.prefillItems) {
    const hit = fromLegacyKey(`${row.m}:${row.c}`)
    if (!hit) { unresolvedKeys.push(`${row.m}:${row.c}`); continue }
    if (!records.has(hit.id)) ensure(hit.id, { name: row.n ? String(row.n).trim() : null, origin: 'dcf-prefill' })
  }
  const constituents = [
    ...input.spx.map(code => ['spx', 'US', code]), ...input.ndx.map(code => ['ndx', 'US', code]),
    ...['csi300', 'hsi', 'hstech'].flatMap(u => (input.universes[u]?.codes ?? []).map(code => [u, u === 'csi300' ? 'CN' : 'HK', String(code).padStart(u === 'csi300' ? 6 : 5, '0')])),
  ]
  for (const [u, market, code] of constituents) {
    const id = securityId({ market, code })
    if (id && !records.has(id)) ensure(id, { origin: `membership:${u}` })
  }

  // 2. 历史代码（信号台账里有、研究池里已没有）
  for (const key of input.ledgerKeys) {
    const hit = fromLegacyKey(key)
    if (!hit) { unresolvedKeys.push(key); continue }
    if (records.has(hit.id)) continue
    const retired = RETIRED[key]
    ensure(hit.id, { name: retired?.name ?? null, status: 'inactive', origin: 'signal-ledger', note: retired?.note ?? '信号台账历史快照里的代码，已不在研究池', ...(retired?.successor ? { successor: retired.successor } : {}) })
  }

  // 3. 指数成分
  const addMembership = (id, indexId) => {
    const rec = records.get(id)
    if (rec && !rec.indexMemberships.includes(indexId)) rec.indexMemberships.push(indexId)
  }
  for (const s of input.spx) { const id = securityId({ market: 'US', code: s }); id && addMembership(id, MEMBERSHIP_INDEX.spx) }
  for (const s of input.ndx) { const id = securityId({ market: 'US', code: s }); id && addMembership(id, MEMBERSHIP_INDEX.ndx) }
  for (const [u, market] of [['csi300', 'CN'], ['hsi', 'HK'], ['hstech', 'HK']]) {
    for (const c of input.universes[u]?.codes ?? []) {
      const id = securityId({ market, code: String(c).padStart(market === 'CN' ? 6 : 5, '0') })
      id && addMembership(id, MEMBERSHIP_INDEX[u])
    }
  }

  // 4. 指数记录：数据里引用到的
  const indexRef = (id, name, ref) => {
    if (!id || !parseSecurityId(id) || parseSecurityId(id).assetType !== 'index') return
    const rec = ensure(id, { dataKeys: [] })
    if (!rec.name && name) rec.name = name
    else if (name && name !== rec.name) rec.aliases = uniqAliases(rec.name, [...rec.aliases, name])
    if (ref && !rec.dataKeys.includes(ref)) rec.dataKeys.push(ref)
  }
  for (const [key, ix] of Object.entries(input.indexHistory)) indexRef(fromVendorSymbol(ix.symbol), ix.name, `index-history:${key}`)
  for (const row of input.jixingRows) indexRef(securityId({ market: 'CN', code: row.code, assetType: 'index' }), row.name, `jixing-table:${row.code}`)
  for (const code of input.jixingHistCodes) indexRef(securityId({ market: 'CN', code, assetType: 'index' }), null, `jixing-table-hist-${code}.json`)
  for (const r of input.etfCatalog) indexRef(securityId({ market: 'CN', code: r.indexCode, assetType: 'index' }), r.indexName, `index-etf-catalog:${r.indexCode}`)
  for (const [u, id] of Object.entries(MEMBERSHIP_INDEX)) indexRef(id, INDEX_NAMES[id], `membership:${u}`)

  // 5. A/H：同花顺 A/H 溢价表；研究池 A 股对应的 H 股即使不在研究池也收
  const related = (id, other, rel, source) => {
    const rec = records.get(id)
    if (!rec || rec.related?.some(r => r.id === other && r.rel === rel)) return
    ;(rec.related ??= []).push({ id: other, rel, source })
  }
  const hkShortNameMissing = []
  for (const row of input.ahRows) {
    const a = securityId({ market: 'CN', code: row.aCode }), h = securityId({ market: 'HK', code: row.hCode })
    if (!a || !h || !(records.has(a) || records.has(h))) continue
    // 溢价表名称是当天的 A 股行情简称：除权除息日会带 XD / XR / DR 前缀并截成四个字（2026-12-07 宁沪高速显示为「XD宁沪高」）。
    // A 股：研究池名称优先，否则用去掉前缀的行情简称。H 股：研究池名称优先，否则用港股简称（HK_NAMES_FILE），
    // 都没有才借 A 股名称并记进 unresolved.hkShortNameMissing；A 股名称留作 H 股别名，搜 A 股简称也能找到。
    const quoteName = String(row.name ?? '').trim().replace(/^(?:XD|XR|DR)(?=\S)/, '') || null
    const aName = records.get(a)?.name || quoteName
    const hkName = input.hkShortNames?.[row.hCode]?.name || null
    if (!records.has(h) && !hkName) hkShortNameMissing.push(h)
    ensure(a, { name: aName, origin: 'ths-tab-hk.ah' }); ensure(h, { name: hkName || aName, origin: 'ths-tab-hk.ah' })
    const hRec = records.get(h)
    if (aName && hRec.name !== aName) hRec.aliases = uniqAliases(hRec.name ?? '', [...hRec.aliases, aName])
    related(a, h, 'A+H', 'ths-tab-hk.ah'); related(h, a, 'A+H', 'ths-tab-hk.ah')
  }
  // 以申报文件的交易代码为准。不要靠删除「集团」「汽车」等字样猜发行人。
  const disclosedHk = new Map()
  for (const [code, unit] of Object.entries(input.adrUnitSources ?? {})) {
    if (!unit.hkCode) continue
    const us = securityId({ market: 'US', code })
    const hk = securityId({ market: 'HK', code: unit.hkCode })
    if (!us || !hk) throw new Error(`两地上市代码无效：${code} / ${unit.hkCode}`)
    disclosedHk.set(us, hk)
    if (![us, hk].every(id => records.has(id) && records.get(id).status !== 'inactive')) continue
    related(us, hk, 'US+HK', unit.source)
    related(hk, us, 'US+HK', unit.source)
  }
  // 名称归并补充：同一发行人在 A/H、美股/港股两地都在研究池，但不在 A/H 溢价表（或美股 ADR 与港股二次上市）
  const byIssuer = new Map()
  for (const rec of records.values()) {
    if (rec.assetType !== 'stock' || !rec.name || rec.status === 'inactive') continue
    const k = `${issuerKey(rec.name)}`
    if (!k) continue
    ;(byIssuer.get(k) ?? byIssuer.set(k, []).get(k)).push(rec)
  }
  for (const group of byIssuer.values()) {
    if (group.length < 2) continue
    for (const x of group) for (const y of group) {
      if (x === y) continue
      if (x.market === y.market) {
        // 同市场只认类别股：两边名称都带 -A/-B/-C 且不同（谷歌-A / 谷歌-C）
        if (CLASS_NAME.test(x.name) && CLASS_NAME.test(y.name) && normalizeAlias(x.name) !== normalizeAlias(y.name)) related(x.id, y.id, 'share-class', 'name-match')
        continue
      }
      const pair = [x.market, y.market].sort().join('+')
      if (pair === 'HK+US' && disclosedHk.has(x.market === 'US' ? x.id : y.id)) continue
      const rel = pair === 'CN+HK' ? 'A+H' : pair === 'HK+US' ? 'US+HK' : pair === 'CN+US' ? 'US+A' : pair
      if (!x.related?.some(r => r.id === y.id)) related(x.id, y.id, rel, 'name-match')
    }
  }

  // 6. 存托凭证：adr 分组的「证券单位」
  const adrRatioMissing = []
  const depositaryUnknown = []
  const unitSourceMismatch = [] // 研究页「证券单位」与来源表不一致
  for (const rec of records.values()) {
    const adrKey = rec.legacyKeys.find(k => k.startsWith('adr:'))
    if (!adrKey) continue
    const unit = input.adrUnits.get(adrKey.slice(4))
    const hk = rec.related?.find(r => r.rel === 'US+HK')?.id ?? null
    if (!unit) { depositaryUnknown.push(rec.id); continue } // 研究页没写证券单位，不建 depositary
    const cited = input.adrUnitSources?.[adrKey.slice(4)]
    const source = cited ? `${cited.sourceForm} ${cited.sourceFiled} ${cited.source}（${cited.checkedAt} 核对）` : ADR_UNIT_SOURCE
    rec.depositary = { form: unit.form, ordinaryPerUnit: unit.ordinaryPerUnit, underlyingClass: unit.underlyingClass, underlying: unit.form === 'ADS' ? hk : null, source }
    if (cited && (cited.form !== unit.form || (cited.form === 'ADS' && cited.ordinaryPerUnit !== unit.ordinaryPerUnit))) unitSourceMismatch.push(rec.id)
    if (unit.form === 'ADS' && unit.ordinaryPerUnit == null) adrRatioMissing.push(rec.id)
  }

  // 7. 名称别名、数据源代码、美股交易所
  const usExchangeUnknown = []
  const usExchangeConflicts = [] // SEC 与 yfinance 不一致（以 SEC 为准，如 2026-11 GM、HLT 由 NYSE 转 Nasdaq）
  for (const rec of records.values()) {
    let sec = null
    if (rec.assetType === 'stock') {
      if (rec.market === 'US') {
        sec = input.secTickers?.[rec.code] ?? null
        const yf = input.usExchanges[rec.code.replace(/-/g, '.')] ?? input.usExchanges[rec.code] ?? null
        const secEx = SEC_EXCHANGE[sec?.exchange] ?? null
        const yfEx = US_EXCHANGES.includes(yf) ? yf : null
        rec.exchange = secEx ?? yfEx
        if (secEx && yfEx && secEx !== yfEx) usExchangeConflicts.push(`${rec.id} SEC=${secEx} yfinance=${yfEx}`)
        if (!rec.exchange && rec.status !== 'inactive') usExchangeUnknown.push(rec.id)
        if (sec?.name) rec.legalName = sec.name // EDGAR 登记名（英文长名，SEC 原样大小写）
      }
      rec.vendorIds = vendorIds(rec.id, { usExchange: rec.exchange })
      const tencent = input.tencentQuotes[rec.vendorIds.tencent]?.name
      const yahoo = input.yahooQuotes[rec.vendorIds.yahoo]?.shortName ?? input.yahooQuotes[rec.vendorIds.yahoo]?.longName
      const stripped = rec.name ? issuerKey(rec.name) : null
      rec.aliases = uniqAliases(rec.name ?? '', [...rec.aliases, tencent, yahoo, sec?.name, stripped && stripped !== normalizeAlias(rec.name) ? stripped : null])
    } else {
      rec.vendorIds = vendorIds(rec.id)
    }
    rec.indexMemberships.sort()
    rec.legacyKeys.sort()
    rec.related?.sort(sortById)
    if (!rec.name) rec.name = rec.aliases[0] ?? rec.code
  }

  const list = [...records.values()].sort(sortById)
  const count = pred => list.filter(pred).length
  return {
    schemaVersion: 1,
    description: '证券主数据：主键 CN.SH.600519 / CN.SZ.000001 / CN.IDX.SH000001 / HK.00700 / US.BRK-B；legacyKeys 为研究池旧键（us = 标普500、ndx = 纳指100 补充、adr = 美股非标普，都是美股，ndx 只是 indexMemberships 里的纳指成分）。由 scripts/build-security-master.mjs 从仓库数据生成，勿手改。',
    sources: [
      'public/data/company-index.json + public/data/{cn,hk,us,adr}.json（研究池）',
      `${SEC_TICKERS_FILE}（SEC company_tickers_exchange.json${input.secTickersFetchedAt ? ` ${input.secTickersFetchedAt.slice(0, 10)}` : ''}：美股交易所优先、EDGAR 登记名 legalName）`,
      'src/features/company-chart/usExchanges.json（美股交易所，SEC 表没有时用）',
      'public/data/sp500-members.json、src/data/ndx100.ts NDX_CODES、public/data/market-cycle-universes.json（指数成分）',
      'public/data/ths-tab-hk.json ah（A/H 对应）',
      `${HK_NAMES_FILE}（不在研究池的 H 股用港股简称）`,
      ADR_UNIT_SOURCE,
      `${ADR_UNIT_SOURCES_FILE}（证券单位逐条一手来源）`,
      `${input.refreshDir ?? 'public/research/data-refresh-*'}/tencent-quotes.json、yahoo-quote-batch.json（行情名与英文简称别名）`,
      'public/data/index-history.json、jixing-table*.json、index-etf-catalog.json（指数）',
      'public/data/dcf-prefill.json（DCF 预填库跟踪的指数成分）',
      'public/data/signal-ledger-YYYY.json（各年历史代码）',
    ],
    counts: {
      total: list.length,
      stock: count(r => r.assetType === 'stock'),
      index: count(r => r.assetType === 'index'),
      researchPool: count(r => r.legacyKeys.length > 0),
      inactive: count(r => r.status === 'inactive'),
      byMarket: Object.fromEntries(['CN', 'HK', 'US'].map(m => [m, count(r => r.market === m && r.assetType === 'stock')])),
      aPlusH: count(r => r.market === 'CN' && r.related?.some(x => x.rel === 'A+H')),
      depositaryWithRatio: count(r => r.depositary?.ordinaryPerUnit != null),
    },
    unresolved: {
      adrRatioMissing: adrRatioMissing.sort(), depositaryUnknown: depositaryUnknown.sort(), unitSourceMismatch: unitSourceMismatch.sort(),
      usExchangeUnknown: usExchangeUnknown.sort(), usExchangeConflicts: usExchangeConflicts.sort(), keys: [...new Set(unresolvedKeys)].sort(),
      hkShortNameMissing: [...new Set(hkShortNameMissing)].sort(),
    },
    records: list,
  }
}

/** 一行一条记录，方便看 diff */
export function serializeMaster(doc) {
  const { records, ...head } = doc
  return `{${JSON.stringify(head).slice(1, -1)},"records":[\n${records.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`
}

/** 主数据查询：按主键、旧键（含交易地口径 us:XXX）、数据源代码找记录 */
export function createMasterIndex(doc) {
  const byId = new Map(doc.records.map(r => [r.id, r]))
  const byLegacy = new Map(doc.records.flatMap(r => r.legacyKeys.map(k => [k, r])))
  return {
    byId,
    get: id => byId.get(id) ?? null,
    /** 旧键 → 记录：先按研究池旧键精确找，找不到按主键找（dcf-prefill 的 us:ARM → US.ARM，即 adr:ARM 那条） */
    resolveKey(key) {
      if (byLegacy.has(key)) return byLegacy.get(key)
      const hit = fromLegacyKey(key)
      return hit ? byId.get(hit.id) ?? null : null
    },
    resolveVendor: symbol => byId.get(fromVendorSymbol(symbol)) ?? null,
  }
}
