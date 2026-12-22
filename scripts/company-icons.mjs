// 公司图标：从公司官网自己提供的站点图标生成 public/company-icons/<市场>-<代码>.webp。
// 官网地址来自维基数据；规则、更新命令与人工核对办法见 docs/company-icons.md。
// 用法：node scripts/company-icons.mjs <sites|fetch|commons|render|sheet|publish> [--codes us-MSFT,hk-00700] [--seconds 55] [--force]
// 下载的文件是不可信数据：只存进 .local/company-icons/raw，断网的浏览器画布解码重画后才收录。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = new URL('..', import.meta.url).pathname
const CACHE = join(ROOT, '.local/company-icons')
const RAW = join(CACHE, 'raw')
const READY = join(CACHE, 'ready')
const OUT = join(ROOT, 'public/company-icons')
const LIST = join(ROOT, 'src/data/companyIcons.json')
const SOURCES = join(ROOT, 'data-raw/company-icons-sources.json')
const PLAYWRIGHT = process.env.PLAYWRIGHT_PACKAGE ?? '/Users/hassan/.openclaw/openclaw-mission-control/package.json'
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36'
const CONCURRENCY = 12
const TIMEOUT_MS = 8000
const MAX_ICONS = 4
const MAX_BYTES = 2_000_000
/** 原图下限；48–95px 的要单独出图，按 42px 两倍屏逐张看。 */
export const MIN_SOURCE_PX = 48
const SHARP_PX = 96
/** 共享资源标志的最大长宽比：接近方形即可，横排长字标不收。 */
const COMMONS_RATIO = 1.6
/** 人工看过、图形与名称上下叠放的标志（如思科）可放宽到 2。 */
const PINNED_RATIO = 2
export const MAX_WEBP_BYTES = 8 * 1024
const EXCHANGES = { us: ['Q13677', 'Q82059', 'Q846626', 'Q1930860'], hk: ['Q496672'], cn: ['Q739514', 'Q517750', 'Q59412100'] }

const readJson = (file, fallback) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

/** 与 CompanyIcon.tsx 的文件名规则一致：纳指与中概归入美股，港股补足五位。 */
export function iconKey(market, code) {
  const m = market === 'ndx' || market === 'adr' ? 'us' : market
  return `${m}-${m === 'hk' ? code.padStart(5, '0') : code.toUpperCase()}`
}

/** 维基数据里的代码写法不统一（5、0005、BRK/B），统一成公司库写法。 */
export function normalizeTicker(market, ticker) {
  if (market === 'us') return ticker.trim().toUpperCase().replace(/[/ -]/g, '.')
  const digits = ticker.replace(/\D/g, '')
  return digits ? digits.padStart(market === 'hk' ? 5 : 6, '0') : ''
}

const NAME_NOISE = new Set('the inc incorporated corp corporation co company companies ltd limited plc llc lp sa nv ag se holdings holding group trust class a b c new de adr and of international global com'.split(' '))
const words = name => (name ?? '').normalize('NFKD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !NAME_NOISE.has(w))

/** 英文名核对：去掉公司后缀后，首个词相同，或连写后一方是另一方开头。 */
export function englishNameMatches(a, b) {
  const [x, y] = [words(a), words(b)]
  if (!x.length || !y.length) return false
  const [p, q] = [x.join(''), y.join('')]
  return x[0] === y[0] || (Math.min(p.length, q.length) >= 3 && (p.startsWith(q) || q.startsWith(p)))
}

/** 中文名核对：去掉通用后缀后至少有连续两个字相同。繁简不同的交给人工核对。 */
export function chineseNameMatches(a, b) {
  const clean = s => (s ?? '').replace(/股份|有限|责任|公司|集团|集團|控股|中国|中國|科技|[^\p{L}\p{N}]/gu, '')
  const [x, y] = [clean(a), clean(b)]
  if (!x || !y) return false
  if (x === y) return true
  for (let i = 0; i + 1 < x.length; i++) if (y.includes(x.slice(i, i + 2))) return true
  return false
}

const SECOND_LEVEL = new Set(['com', 'co', 'net', 'org', 'gov', 'ac'])
/** 注册域名（够用的近似：处理 com.cn、co.jp 这类两级后缀）。 */
export function siteDomain(host) {
  const p = host.toLowerCase().split('.')
  return p.slice(p.length > 2 && p.at(-1).length === 2 && SECOND_LEVEL.has(p.at(-2)) ? -3 : -2).join('.')
}

/** 同一公司登记了多个网址：品牌域名相同就取主站，不同品牌返回 null（宁缺毋错）。 */
export function pickSite(urls) {
  const list = [...new Set(urls)].filter(u => { try { return /^https?:$/.test(new URL(u).protocol) } catch { return false } })
  if (!list.length) return null
  const brand = u => siteDomain(new URL(u).hostname).split('.')[0]
  if (new Set(list.map(brand)).size > 1) return null
  const rank = u => {
    const { hostname, pathname } = new URL(u)
    return (hostname.endsWith('.com') ? 0 : 100) + (hostname.replace(/^www\./, '') === siteDomain(hostname) ? 0 : 50) + pathname.length
  }
  return list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0]
}

/** 人工指定的子站（新闻、投资者关系）必须与维基数据登记的官网同一注册域名。 */
export const sameDomain = (a, b) => siteDomain(new URL(a).hostname) === siteDomain(new URL(b).hostname)

/** 从维基数据的行里给一家公司选官网；选不出时给出原因。 */
export function chooseEntity(company, rows, sec) {
  const live = rows.filter(r => !r.end && !r.diss && !r.wend)
  if (!live.length) return { reason: rows.length ? '维基数据里只有已结束的上市记录' : '维基数据没有对应的上市记录或官网' }
  const named = live.filter(r => {
    if (sec && r.cik && Number(r.cik) === sec.cik) return true
    if (sec && englishNameMatches(sec.name, r.en)) return true
    return [r.zh, r.hans, r.cn, r.hant, r.hk].some(l => chineseNameMatches(company.n, l)) || englishNameMatches(company.n, r.en)
  })
  if (!named.length) return { reason: '名称对不上', seen: [...new Set(live.map(r => `${r.c} ${r.cn ?? r.zh ?? r.en} ${r.w}`))] }
  const ids = [...new Set(named.map(r => r.c))]
  const site = pickSite(named.map(r => r.w))
  if (!site) return { reason: '一个代码对应多个网址', seen: [...new Set(named.map(r => `${r.c} ${r.cn ?? r.zh ?? r.en} ${r.w}`))] }
  return { site, entity: ids[0], label: named[0].en ?? named[0].zh }
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find(v => v != null)
const maxSize = sizes => Math.max(0, ...[...(sizes ?? '').matchAll(/(\d+)\s*x\s*\d+/gi)].map(m => Number(m[1])))
const absolute = (href, base) => { try { const u = new URL(href.replace(/&amp;/g, '&').trim(), base); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null } }

/** 解析网页头部声明的图标，按适合做方形图标的程度排序。 */
export function parseIconLinks(html, base) {
  const icons = []
  let manifest = null
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase()
    const url = absolute(attr(tag, 'href') ?? '', base)
    if (!url || !attr(tag, 'href')) continue
    if (rel.split(/\s+/).includes('manifest')) { manifest = url; continue }
    if (!/icon/.test(rel) || /mask-icon/.test(rel)) continue
    const size = maxSize(attr(tag, 'sizes'))
    const type = /apple-touch/.test(rel) ? 'apple-touch-icon' : 'favicon'
    if (size && size < MIN_SOURCE_PX) continue
    const svg = /\.svg(?:$|[?#])/i.test(url) || /svg/.test(attr(tag, 'type') ?? '')
    icons.push({ url, type, score: type === 'apple-touch-icon' ? 1000 + Math.min(size || 180, 512) : size ? 700 + Math.min(size, 512) / 10 : svg ? 600 : 100 })
  }
  return { icons, manifest }
}

export function parseManifestIcons(text, base) {
  let icons
  try { icons = JSON.parse(text.replace(/^\uFEFF/, '')).icons } catch { return [] }
  if (!Array.isArray(icons)) return []
  return icons.flatMap(i => {
    const url = typeof i?.src === 'string' ? absolute(i.src, base) : null
    const size = maxSize(i?.sizes)
    if (!url || size < MIN_SOURCE_PX || i.purpose === 'monochrome') return []
    return [{ url, type: 'manifest', score: 800 + Math.min(size, 512) / 10 - (i.purpose === 'maskable' ? 40 : 0) }]
  })
}

/** 按文件头判断真实格式，不信任响应头；认不出返回 null。 */
export function sniffImage(buf) {
  const head = buf.subarray(0, 12)
  if (head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png'
  if (head.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0]))) return 'ico'
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg'
  if (head.toString('latin1', 0, 3) === 'GIF') return 'gif'
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  const text = buf.toString('utf8', 0, 2000)
  return /<svg[\s>]/i.test(text) && !/<html[\s>]/i.test(text) ? 'svg' : null
}

/** ico 里取最大的一张，重新包成只含一张图的 ico，免得浏览器挑到小图。 */
export function largestIcoFrame(buf) {
  const count = buf.length >= 6 ? buf.readUInt16LE(4) : 0
  let best = null
  for (let i = 0; i < count && 22 + i * 16 <= buf.length; i++) {
    const entry = buf.subarray(6 + i * 16, 22 + i * 16)
    const [size, offset] = [entry.readUInt32LE(8), entry.readUInt32LE(12)]
    if (offset + size > buf.length) continue
    const rank = (entry[0] || 256) * 1000 + entry.readUInt16LE(6)
    if (!best || rank > best.rank) best = { rank, entry, data: buf.subarray(offset, offset + size) }
  }
  if (!best) return buf
  const head = Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0]), best.entry])
  head.writeUInt32LE(22, 18)
  return Buffer.concat([head, best.data])
}

/** 拒绝自动访问的回应：遇到就放弃这家公司，不再试别的地址。 */
export const isRefusal = (status, body = '') => [401, 403, 405, 406, 412, 418, 429, 451, 503].includes(status)
  || (body.length < 60_000 && /cf-chl|<title>\s*(just a moment|attention required|access denied|robot check)|captcha-delivery|_incapsula_resource|px-captcha|awswaf|请完成(安全)?验证|滑动验证/i.test(body))

class Refused extends Error {}

async function request(url, accept, agent = BROWSER_UA) {
  const host = new URL(url).hostname
  if (/^[\d.]+$|:|^localhost$|\.local$|\.internal$/.test(host)) throw new Error('不是公网域名')
  const r = await fetch(url, { headers: { 'user-agent': agent, accept, 'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const chunks = []
  let size = 0
  for await (const c of r.body ?? []) { size += c.length; if (size > MAX_BYTES) break; chunks.push(c) }
  return { status: r.status, url: r.url, body: Buffer.concat(chunks) }
}

/** 一个官网最多 9 次请求：首页 2（含换协议重试）、manifest 1、图标与默认路径 6。 */
async function fetchSite(site, dir) {
  let page = null
  let failure = ''
  for (const url of [site, site.startsWith('https:') ? site.replace(/^https:/, 'http:') : site.replace(/^http:/, 'https:')]) {
    try { page = await request(url, 'text/html,application/xhtml+xml,*/*;q=0.8'); break } catch (e) { failure = e.cause?.code || e.name }
  }
  if (!page) return { status: 'failed', reason: `官网打不开（${failure}）` }
  const html = page.body.toString('utf8')
  if (isRefusal(page.status, html)) return { status: 'refused', reason: `官网拒绝自动访问（${page.status}）` }
  if (page.status >= 400) return { status: 'failed', reason: `官网返回 ${page.status}` }
  const { icons, manifest } = parseIconLinks(html, page.url)
  const candidates = [...icons]
  const files = []
  try {
    if (manifest && !icons.some(i => i.type === 'apple-touch-icon')) {
      const m = await request(manifest, 'application/manifest+json,*/*').catch(() => null)
      if (m && isRefusal(m.status)) throw new Refused(m.status)
      if (m?.status === 200) candidates.push(...parseManifestIcons(m.body.toString('utf8'), m.url))
    }
    if (!icons.some(i => i.type === 'apple-touch-icon')) candidates.push({ url: new URL('/apple-touch-icon.png', page.url).href, type: 'apple-touch-icon', score: 750, guess: true })
    if (!candidates.some(i => i.score === 100)) candidates.push({ url: new URL('/favicon.ico', page.url).href, type: 'favicon', score: 50, guess: true })
    const seen = new Set()
    // 网页没声明的默认路径放最后问：不少站点对不存在的文件也回 403
    const queue = candidates.sort((a, b) => Number(!!a.guess) - Number(!!b.guess) || b.score - a.score).filter(c => !seen.has(c.url) && seen.add(c.url)).slice(0, 6)
    for (const c of queue) {
      if (files.length >= MAX_ICONS) break
      const r = await request(c.url, 'image/*,*/*;q=0.8').catch(() => null)
      if (!r) continue
      if (isRefusal(r.status)) throw new Refused(r.status)
      const format = r.status === 200 ? sniffImage(r.body) : null
      if (!format) continue
      const sha = createHash('sha256').update(r.body).digest('hex')
      if (files.some(f => f.sha === sha)) continue
      writeFileSync(join(dir, `${sha.slice(0, 24)}.bin`), r.body)
      files.push({ url: c.url, type: c.type, score: c.score, format, sha })
    }
  } catch (e) {
    // 被拒后立刻停止请求；之前正常给出的图标仍可用
    if (!(e instanceof Refused)) throw e
    if (!files.length) return { status: 'refused', reason: `官网拒绝自动访问图标（${e.message}）` }
  }
  files.sort((a, b) => b.score - a.score)
  return files.length ? { status: 'ok', page: page.url, files } : { status: 'none', reason: '官网没有可用的图标文件' }
}

async function sparql(query) {
  const r = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST', body: new URLSearchParams({ query }), signal: AbortSignal.timeout(90_000),
    headers: { accept: 'application/sparql-results+json', 'user-agent': 'company-icon-script/1.0' },
  })
  if (!r.ok) throw new Error(`维基数据返回 ${r.status}`)
  return (await r.json()).results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replace('http://www.wikidata.org/entity/', '')])))
}

const DETAILS = `?c p:P856 ?ws . ?ws ps:P856 ?w ; a wikibase:BestRank . OPTIONAL{?ws pq:P582 ?wend}
 OPTIONAL{?c wdt:P5531 ?cik} OPTIONAL{?c wdt:P576 ?diss}
 ${[['en', 'en'], ['zh', 'zh'], ['hans', 'zh-hans'], ['cn', 'zh-cn'], ['hant', 'zh-hant'], ['hk', 'zh-hk']].map(([v, l]) => `OPTIONAL{?c rdfs:label ?${v} FILTER(LANG(?${v})="${l}")}`).join(' ')}`
const FIELDS = '?c ?end ?w ?cik ?diss ?wend ?en ?zh ?hans ?cn ?hant ?hk'

/** 公司库全部公司，加上来源记录里 extra 登记的另一代码（如腾讯的 ADR），后者沿用 from 的官网。 */
function companies() {
  const seen = new Set()
  const list = readJson(join(ROOT, 'public/data/company-index.json')).items.flatMap(x => {
    const key = iconKey(x.m, x.c)
    return seen.has(key) || !seen.add(key) ? [] : [{ ...x, key, market: key.slice(0, 2), code: key.slice(3) }]
  })
  const { extra = {} } = readJson(SOURCES, {})
  return [...list, ...Object.entries(extra).filter(([key]) => !seen.has(key)).map(([key, { name, from }]) => ({ key, from, n: name, m: 'extra', market: key.slice(0, 2), code: key.slice(3) }))]
}

async function stepSites(options) {
  const file = join(CACHE, 'wikidata.json')
  const sources = readJson(SOURCES, {})
  const overrides = sources.overrides ?? {}
  let wd = options.force ? null : readJson(file, null)
  const listing = codes => `SELECT ?t ?ex ${FIELDS} WHERE { VALUES ?e { ${codes.map(q => `wd:${q}`).join(' ')} }
 ?c p:P414 ?s . ?s ps:P414 ?e ; pq:P249 ?t . OPTIONAL{?s pq:P582 ?end} BIND(STRAFTER(STR(?e),"entity/") AS ?ex) ${DETAILS} }`
  if (!wd) {
    const [us, hk, cn] = await Promise.all(Object.values(EXCHANGES).map(codes => sparql(listing(codes))))
    wd = { fetchedAt: new Date().toISOString(), listings: { us, hk, cn } }
    writeJson(file, wd)
  }
  const ids = [...new Set(Object.values(overrides).map(o => o.entity).filter(Boolean))]
  const pinned = ids.length ? await sparql(`SELECT ${FIELDS} WHERE { VALUES ?c { ${ids.map(q => `wd:${q}`).join(' ')} } ${DETAILS} }`) : []
  const sec = readJson(join(ROOT, 'data-raw/sec-tickers/company-tickers-exchange.json')).tickers
  const sites = {}
  for (const c of companies()) {
    if (c.from) { sites[c.key] = sites[c.from] ? { ...sites[c.from], from: c.from } : { reason: '没有对应的主代码' }; continue }
    const o = overrides[c.key]
    if (o) {
      const rows = pinned.filter(r => r.c === o.entity && !r.wend)
      const site = o.page ? (rows.some(r => sameDomain(r.w, o.page)) ? o.page : null)
        : o.site ? (rows.some(r => r.w === o.site) ? o.site : null) : pickSite(rows.map(r => r.w))
      sites[c.key] = site ? { site, entity: o.entity, label: rows[0].en ?? rows[0].zh } : { reason: '人工指定的维基数据条目没有唯一官网', seen: rows.map(r => r.w) }
      continue
    }
    sites[c.key] = chooseEntity(c, wd.listings[c.market].filter(r => normalizeTicker(c.market, r.t) === c.code), c.market === 'us' ? sec[c.code] : null)
  }
  writeJson(join(CACHE, 'sites.json'), sites)
  const tally = {}
  for (const [k, v] of Object.entries(sites)) { const t = `${k.slice(0, 2)} ${v.site ? '有官网' : v.reason}`; tally[t] = (tally[t] ?? 0) + 1 }
  console.log(tally)
}

const wanted = options => key => !options.codes || options.codes.has(key)

async function stepFetch(options) {
  const sites = readJson(join(CACHE, 'sites.json'), {})
  const file = join(CACHE, 'fetched.json')
  const state = readJson(file, {})
  const todo = [...new Set(Object.entries(sites).filter(([k, v]) => v.site && wanted(options)(k)).map(([, v]) => v.site))].filter(s => options.force || !state[s])
  // 同一注册域名排成一队，避免同时打同一家
  const groups = Object.values(Object.groupBy(todo, s => siteDomain(new URL(s).hostname)))
  const stopAt = Date.now() + options.seconds * 1000
  let done = 0
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (groups.length && Date.now() < stopAt) {
      for (const site of groups.shift()) {
        state[site] = await fetchSite(site, RAW).catch(e => ({ status: 'failed', reason: `官网读取出错（${e.cause?.code || e.name}）` }))
        done++
      }
    }
  }))
  writeJson(file, state)
  console.log(`本批 ${done}，剩余 ${groups.flat().length}`)
}

/** 维基共享资源里只收公有领域或 CC0、接近方形的标志。 */
export function isFreeSquareLogo(info, maxRatio = COMMONS_RATIO) {
  const license = `${info?.extmetadata?.License?.value ?? ''} ${info?.extmetadata?.LicenseShortName?.value ?? ''}`.toLowerCase()
  const [w, h] = [info?.width ?? 0, info?.height ?? 0]
  return /(^|\s)(pd|cc0|cc-zero|public domain)/.test(license) && !/cc[ -]by|gfdl/.test(license) && Math.min(w, h) > 0 && Math.max(w, h) / Math.min(w, h) <= maxRatio && (info.mime === 'image/svg+xml' || Math.min(w, h) >= MIN_SOURCE_PX)
}

/** 第二来源：官网没有合格图标、打不开或拒绝访问时，查维基数据登记的标志（P8972 小图标优先，其次 P154），或 commons 里人工指定的文件。 */
async function stepCommons(options) {
  const sites = readJson(join(CACHE, 'sites.json'), {})
  const fetched = readJson(join(CACHE, 'fetched.json'), {})
  const rendered = readJson(join(CACHE, 'rendered.json'), {})
  const file = join(CACHE, 'commons.json')
  const state = readJson(file, {})
  const { commons: pinned = {} } = readJson(SOURCES, {})
  const missing = Object.entries(sites).filter(([k, v]) => v.site && !pinned[k] && wanted(options)(k) && fetched[v.site] && !rendered[k]?.url && (options.force || !state[v.entity])).map(([, v]) => v.entity)
  const pins = Object.entries(pinned).filter(([k, f]) => wanted(options)(k) && (options.force || state[k]?.file !== f))
  const ids = [...new Set([...missing, ...pins.map(([k]) => k)])]
  if (!ids.length) { console.log('没有要查的公司'); return }
  const rows = !missing.length ? [] : await sparql(`SELECT ?c ?p ?f WHERE { VALUES ?c { ${[...new Set(missing)].map(q => `wd:${q}`).join(' ')} }
 { ?c p:P154 ?s . ?s ps:P154 ?f ; a wikibase:BestRank . FILTER NOT EXISTS{?s pq:P582 ?x} BIND("P154" AS ?p) } UNION { ?c wdt:P8972 ?f . BIND("P8972" AS ?p) } }`)
  const title = u => u.startsWith('File:') ? u : `File:${decodeURIComponent(u.split('/').pop()).replace(/_/g, ' ')}`
  rows.push(...pins.map(([k, f]) => ({ c: k, p: 'pin', f })))
  const titles = [...new Set(rows.map(r => title(r.f)))]
  const info = {}
  for (let i = 0; i < titles.length; i += 50) {
    const r = await fetch('https://commons.wikimedia.org/w/api.php', {
      method: 'POST', headers: { 'user-agent': 'company-icon-script/1.0' }, signal: AbortSignal.timeout(30_000),
      body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'License|LicenseShortName', iiurlwidth: '500', titles: titles.slice(i, i + 50).join('|') }),
    })
    if (!r.ok) throw new Error(`维基共享资源返回 ${r.status}`)
    for (const p of (await r.json()).query.pages) if (p.imageinfo) info[p.title] = p.imageinfo[0]
  }
  const stopAt = Date.now() + options.seconds * 1000
  let left = 0
  let throttled = false
  for (const id of ids) {
    if (throttled || Date.now() > stopAt) { left++; continue }
    const files = []
    for (const r of rows.filter(x => x.c === id).sort((a, b) => b.p.localeCompare(a.p))) {
      const i = info[title(r.f)]
      if (!isFreeSquareLogo(i, r.p === 'pin' ? PINNED_RATIO : COMMONS_RATIO)) continue
      // 共享资源限流：单线程、每秒一张，提示过密就停下，下次续跑
      await new Promise(done => setTimeout(done, 1000))
      const got = await request(i.thumburl ?? i.url, 'image/*', 'company-icon-script/1.0').catch(() => null)
      if (got?.status === 429) { throttled = true; break }
      const format = got?.status === 200 ? sniffImage(got.body) : null
      if (!format) continue
      const sha = createHash('sha256').update(got.body).digest('hex')
      writeFileSync(join(RAW, `${sha.slice(0, 24)}.bin`), got.body)
      files.push({ url: i.descriptionurl, type: 'commons', license: i.extmetadata.LicenseShortName?.value ?? i.extmetadata.License.value, format, sha })
    }
    if (throttled) { left++; continue }
    state[id] = { files, ...(pinned[id] ? { file: pinned[id] } : {}) }
  }
  writeJson(file, state)
  console.log(`查了 ${ids.length - left} 家，有可用标志 ${ids.filter(i => state[i]?.files.length).length}，剩余 ${left}`)
}

/* 在浏览器里运行：解码、检查、重画。返回 { reason } 或 { webp, hash, mode, px }。 */
async function draw({ data, format, minPx, maxRatio, maxBytes }) {
  const S = 128
  const mime = { svg: 'image/svg+xml', ico: 'image/x-icon' }[format] ?? `image/${format}`
  const img = new Image()
  img.src = `data:${mime};base64,${data}`
  try { await img.decode() } catch { return { reason: '图片无法解码' } }
  const svg = format === 'svg'
  const [w, h] = [img.naturalWidth || S, img.naturalHeight || S]
  if (!svg && Math.min(w, h) < minPx) return { reason: `原图小于 ${minPx}px` }
  if (Math.max(w, h) / Math.min(w, h) > maxRatio) return { reason: '不是方形图标' }
  const N = svg ? 512 : Math.min(512, Math.max(w, h))
  const canvas = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return [c, x] }
  const [src, sx] = canvas(N)
  const k = N / Math.max(w, h)
  sx.drawImage(img, (N - w * k) / 2, (N - h * k) / 2, w * k, h * k)
  const px = sx.getImageData(0, 0, N, N).data
  const at = (x, y) => (y * N + x) * 4
  const e = Math.max(1, Math.round(N * .015))
  const corners = [[e, e], [N - 1 - e, e], [e, N - 1 - e], [N - 1 - e, N - 1 - e]].map(([x, y]) => px.slice(at(x, y), at(x, y) + 4))
  const clear = corners.filter(c => c[3] < 40).length >= 3
  const white = !clear && corners.filter(c => c[3] > 200 && c[0] > 244 && c[1] > 244 && c[2] > 244).length === 4
  const [out, ox] = canvas(S)
  ox.fillStyle = '#fff'
  ox.fillRect(0, 0, S, S)
  if (clear || white) {
    let [l, t, r, b] = [N, N, -1, -1]
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = at(x, y)
      const a = px[i + 3]
      if (a < 24 || (white && Math.min(px[i], px[i + 1], px[i + 2]) > 240)) continue
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y)
    }
    if (r < 0) return { reason: '空白图片' }
    const [bw, bh] = [r - l + 1, b - t + 1]
    if (bw / bh > 2.4 || bh / bw > 2.4) return { reason: '横排长文字' }
    if (!svg && Math.max(bw, bh) < Math.min(60, minPx * .75)) return { reason: '图形部分太小' }
    const f = S * .76 / Math.max(bw, bh)
    ox.drawImage(src, l, t, bw, bh, (S - bw * f) / 2, (S - bh * f) / 2, bw * f, bh * f)
  } else ox.drawImage(src, 0, 0, S, S)
  // 对比检查：与底色对比度 ≥1.5 的像素太少，就是白底白字或纯色空白
  const o = ox.getImageData(0, 0, S, S).data
  const lum = i => { const v = [0, 1, 2].map(j => { const s = o[i + j] / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4 }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }
  const base = lum((3 * S + 3) * 4)
  let strong = 0
  for (let i = 0; i < o.length; i += 4) { const v = lum(i); if ((Math.max(v, base) + .05) / (Math.min(v, base) + .05) >= 1.5) strong++ }
  if (strong / (S * S) < .02) return { reason: '与底色对比不足或纯色空白' }
  const tx = canvas(8)[1]
  tx.drawImage(out, 0, 0, 8, 8)
  const hash = [...tx.getImageData(0, 0, 8, 8).data].filter((_, i) => i % 4 < 3).map(v => v >> 4)
  for (const q of [.9, .8, .7, .6]) {
    const webp = out.toDataURL('image/webp', q).split(',')[1]
    if (webp.length * .75 <= maxBytes) return { webp, hash, px: svg ? 'svg' : Math.min(w, h), mode: clear || white ? 'pad' : 'full' }
  }
  return { reason: '压缩后仍超过 8KB' }
}

async function browserPage() {
  const { chromium } = createRequire(PLAYWRIGHT)('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({ offline: true, viewport: { width: 1320, height: 900 } })
  return { browser, page: await context.newPage() }
}

async function stepRender(options) {
  const sites = readJson(join(CACHE, 'sites.json'), {})
  const fetched = readJson(join(CACHE, 'fetched.json'), {})
  const commons = readJson(join(CACHE, 'commons.json'), {})
  const picks = readJson(SOURCES, {}).picks ?? {}
  const file = join(CACHE, 'rendered.json')
  const state = readJson(file, {})
  const { browser, page } = await browserPage()
  const stopAt = Date.now() + options.seconds * 1000
  let [done, left] = [0, 0]
  try {
    for (const [key, { site, entity, from }] of Object.entries(sites)) {
      const all = [...fetched[site]?.files ?? [], ...commons[from ?? key]?.files ?? commons[entity]?.files ?? []]
      // 新增了候选文件的公司会重画
      if (!all.length || !wanted(options)(key) || (state[key] && !options.force && (state[key].url || (state[key].candidates === all.map(f => f.sha.slice(0, 8)).join() && state[key].minPx === MIN_SOURCE_PX)))) continue
      if (Date.now() > stopAt) { left++; continue }
      const tried = []
      let best = null
      const files = picks[key] ? all.filter(f => f.url === picks[key]) : all
      // 先找 96px 以上或 svg，再找共享资源，都没有才用 48–95px 的小图
      const passes = [[SHARP_PX, files], [MIN_SOURCE_PX, files.filter(f => f.format !== 'svg' && f.type !== 'commons')]]
      for (const [minPx, f] of passes.flatMap(([px, list]) => list.map(f => [px, f]))) {
        const raw = readFileSync(join(RAW, `${f.sha.slice(0, 24)}.bin`))
        const r = await page.evaluate(draw, { data: (f.format === 'ico' ? largestIcoFrame(raw) : raw).toString('base64'), format: f.format, minPx, maxRatio: f.type === 'commons' ? PINNED_RATIO : 1.34, maxBytes: MAX_WEBP_BYTES })
        if (r.reason) { tried.push(r.reason); continue }
        writeFileSync(join(READY, `${key}.webp`), Buffer.from(r.webp, 'base64'))
        best = { url: f.url, type: f.type, format: f.format, px: r.px, mode: r.mode, hash: r.hash, sha: f.sha, ...(f.license ? { license: f.license } : {}) }
        break
      }
      state[key] = best ?? { reason: tried.at(-1) ?? '官网没有可用的图标文件', tried, candidates: all.map(f => f.sha.slice(0, 8)).join(), minPx: MIN_SOURCE_PX }
      done++
    }
  } finally { await browser.close() }
  writeJson(file, state)
  console.log(`本批 ${done}，剩余 ${left}`)
}

export const hashDistance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length

/** 不同官网出现几乎一样的图：多半是建站工具的默认图标，返回成组的 key。 */
export function duplicateGroups(entries) {
  const groups = []
  for (const e of entries) {
    const g = groups.find(x => hashDistance(x[0].hash, e.hash) < .35)
    if (g) g.push(e); else groups.push([e])
  }
  return groups.filter(g => new Set(g.map(e => e.domain)).size > 1)
}

/** 可收录的图标：渲染合格、未被人工剔除。 */
function accepted() {
  const sites = readJson(join(CACHE, 'sites.json'), {})
  const rendered = readJson(join(CACHE, 'rendered.json'), {})
  const { rejected = {} } = readJson(SOURCES, {})
  return companies().filter(c => sites[c.key]?.site && rendered[c.key]?.url && !rejected[c.key]).map(c => ({ ...c, ...sites[c.key], ...rendered[c.key], domain: siteDomain(new URL(sites[c.key].site).hostname) }))
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

async function stepSheet(options) {
  const dir = join(CACHE, 'sheets')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const list = accepted().filter(c => wanted(options)(c.key) && (!options.small || c.px < SHARP_PX))
  for (const g of duplicateGroups(list)) console.log('近似重复：', g.map(e => `${e.key} ${e.n} ${e.domain}`).join(' | '))
  const { browser, page } = await browserPage()
  try {
    for (let i = 0; i < list.length; i += 70) {
      await page.setContent(`<style>body{margin:12px;font:12px/1.3 -apple-system;background:#e9ebef;display:grid;grid-template-columns:repeat(10,1fr);grid-auto-rows:max-content;gap:10px 6px}div{text-align:center;overflow:hidden}img{width:84px;height:84px;border-radius:16px;display:block;margin:auto}b,i{display:block;white-space:nowrap;font-style:normal}i{color:#555;font-size:10px}</style>${list.slice(i, i + 70).map(c => `<div><img src="data:image/webp;base64,${readFileSync(join(READY, `${c.key}.webp`)).toString('base64')}"><b>${esc(c.key)} ${c.px}${c.license ? ' 共享' : ''}</b><b>${esc(c.n)}</b><i>${esc(c.domain)}</i></div>`).join('')}`)
      await page.screenshot({ path: join(dir, `${String(i / 70 + 1).padStart(2, '0')}.png`), fullPage: true })
    }
  } finally { await browser.close() }
  console.log(`${list.length} 个图标，截图在 ${dir}`)
}

/** 清单：代码按市场分组、升序、空格分隔。 */
export function iconList(keys) {
  const pick = m => keys.filter(k => k.startsWith(`${m}-`)).map(k => k.slice(3)).sort().join(' ')
  return { us: pick('us'), hk: pick('hk'), cn: pick('cn') }
}

function stepPublish() {
  const sources = readJson(SOURCES, {})
  const icons = { ...sources.icons }
  const { rejected = {} } = sources
  for (const c of accepted()) {
    writeFileSync(join(OUT, `${c.key}.webp`), readFileSync(join(READY, `${c.key}.webp`)))
    icons[c.key] = { name: c.n, site: c.site, entity: c.entity, icon: c.url, type: c.type, px: c.px, sourceSha256: c.sha, ...(c.license ? { license: c.license } : {}) }
  }
  for (const key of Object.keys(rejected)) delete icons[key]
  // 没有来源记录的文件一律清掉，清单与文件始终一一对应
  for (const f of readdirSync(OUT).filter(f => f.endsWith('.webp'))) if (!icons[f.slice(0, -5)]) rmSync(join(OUT, f))
  const keys = Object.keys(icons).filter(k => existsSync(join(OUT, `${k}.webp`))).sort()
  writeJson(LIST, iconList(keys))
  writeJson(SOURCES, { ...sources, updatedAt: new Date().toISOString().slice(0, 10), icons: Object.fromEntries(keys.map(k => [k, icons[k]])) })
  const all = companies()
  for (const m of ['us', 'ndx', 'adr', 'hk', 'cn', 'extra']) { const l = all.filter(c => c.m === m); console.log(m, `${l.filter(c => icons[c.key]).length}/${l.length}`) }
  const sites = readJson(join(CACHE, 'sites.json'), {})
  const fetched = readJson(join(CACHE, 'fetched.json'), {})
  const rendered = readJson(join(CACHE, 'rendered.json'), {})
  const why = {}
  for (const c of all.filter(x => !icons[x.key])) {
    const s = sites[c.key] ?? {}
    const f = fetched[s.site] ?? {}
    const reason = `${c.market} ${rejected[c.key] ? '人工剔除' : s.reason ?? f.reason ?? rendered[c.key]?.reason ?? '尚未处理'}`
    ;(why[reason] ??= []).push(c.key)
  }
  writeJson(join(CACHE, 'missing.json'), why)
  console.log(Object.fromEntries(Object.entries(why).map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1])))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const value = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] }
  const options = { codes: value('--codes') ? new Set(value('--codes').split(',')) : null, seconds: Number(value('--seconds') ?? 55), force: args.includes('--force'), small: args.includes('--small') }
  const step = { sites: stepSites, fetch: stepFetch, commons: stepCommons, render: stepRender, sheet: stepSheet, publish: stepPublish }[args[0]]
  if (!step) { console.error('用法：node scripts/company-icons.mjs <sites|fetch|commons|render|sheet|publish> [--codes us-MSFT] [--seconds 55] [--force]'); process.exit(1) }
  for (const d of [RAW, READY, OUT]) mkdirSync(d, { recursive: true })
  await step(options)
}
