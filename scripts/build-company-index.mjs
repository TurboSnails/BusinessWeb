// ⌘K 面板用的公司搜索索引：public/data/company-index.json
// 公司列表和 UI 一致（companyCore.resolveMarket 合并手工研究页 + public/data/{m}.json 程序化补全），
// 只保留搜索要用的字段，避免为了搜索去加载 cn.json 这类大文件。
// 输出带统一外壳（generatedAt 只在内容变化时更新），内容不变就不产生 diff；生成失败时保留已提交的旧文件，不让构建失败。
// 拼音：含汉字的名称在构建时用 pinyin-pro（devDependency，不进前端包）算出首字母 p 和全拼 q（无声调无空格），
// 供 ⌘K 输入 txkg / tengxun 找到腾讯控股；pinyin-pro 按词组处理多音字（重庆 chong、长江 chang、银行 hang）。
//
// 同一次合并顺带生成 public/data/company-refs.json：公司名称、研究评级、公司页价格锚点（marketRefresh）和已知的估值可靠性，
// 供服务端每日候选池提醒邮件（server/functions/candidate-alerts-digest.js）按站内同一口径判断，不用下载 cn.json 这类大文件。
// 最后顺带重建证券主数据 public/data/security-master.json（scripts/build-security-master.mjs）。
import { readFile, writeFile, rm, mkdtemp } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pinyin, customPinyin } from 'pinyin-pro'
import { datasetPayload, marketIsoDates, maxIsoDate } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public/data/company-index.json')
const REFS_OUT = join(ROOT, 'public/data/company-refs.json')
const MARKETS = ['us', 'ndx', 'adr', 'hk', 'cn']

async function collectCompanies() {
  const { build } = await import('esbuild')
  const entry = `
    import { resolveMarket } from './companyCore'
    import { parseValuationDocument, researchAlertReliable } from '../features/company-valuation/model'
    import { hasHoldingReview, reviewedStudies } from './coverage202612/holdings'
    import { noteOverrideFor } from './noteOverrides'
    import { recentReviewOf } from './recentReview'
    import { roughPriceOf } from './roughPrice'
    export async function collect(markets, readJson) {
      const out = []
      for (const m of markets) {
        const r = await resolveMarket(m)
        const valuations = parseValuationDocument(await readJson('company-valuations/' + m + '.json'), m)
        const reviewedAt = new Map(reviewedStudies(m).map(s => [s.key, s.reviewedAt]))
        for (const c of r.merge(await readJson(m + '.json') ?? [])) {
          const valuation = valuations.get(c.code)
          const refreshed = c.marketRefresh?.tradability === 'unverified' ? undefined : c.marketRefresh
          const v = valuation ? researchAlertReliable(valuation, refreshed) : undefined
          // 没有逐家复核、但专题笔记给过便宜价的，用笔记的
          const note = noteOverrideFor(m, c.code)
          // 12 月看过、只有三档价的（首次深度研究、A 股估值复核）
          const recent = recentReviewOf(c)
          out.push({ c: c.code, n: c.name, m: c.market, s: c.sector || '', r: c.rating || '', q: c.marketRefresh, v,
            w: hasHoldingReview(c) ? { d: reviewedAt.get(m + ':' + c.code), low: c.scenarios?.[0]?.price.value, base: c.scenarios?.[1]?.price.value }
              : recent ? { d: recent.date, low: recent.low, base: recent.base }
              : note?.rating && note.barValue && note.currency === (c.marketRefresh?.currency ?? note.currency) ? { d: note.noteDate, g: note.barValue } : undefined,
            // 还没细看过的，用电脑粗算的（评级是回避、挂 ST 的不列）
            x: c.plainLead && !c.plainLead.startsWith('先别碰') ? roughPriceOf(c) : undefined })
        }
      }
      return out
    }`
  const res = await build({
    stdin: { contents: entry, resolveDir: join(ROOT, 'src/data'), loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = await mkdtemp(join(tmpdir(), 'company-index-'))
  const file = join(dir, 'bundle.mjs')
  try {
    await writeFile(file, res.outputFiles[0].text)
    const { collect } = await import(pathToFileURL(file).href)
    const readJson = async relativePath => {
      // 统一外壳：公司数组在 data 里；company-valuations 外壳与原字段并列（records 照常读）
      try { return datasetPayload(JSON.parse(await readFile(join(ROOT, 'public/data', relativePath), 'utf8'))) } catch { return undefined }
    }
    return await collect(MARKETS, readJson)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// pinyin-pro 词库在公司名上读错的个别多音字：公司名里的「都」都是地名读 dū（成都、洪都、大都会），
// 厦钨新能的「厦」读 xià，藏格矿业的「藏」读 zàng（西藏）
customPinyin({ 都: 'dū', 厦钨: 'xià wū', 藏格: 'zàng gé' })

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/

/**
 * 名称的拼音首字母和全拼（小写、无声调、ü 写 v）；名称不含汉字返回 null。
 * 汉字以外只保留英文字母和数字（万科A → wka / wankea），去掉开头的 *ST / ST 风险警示标记。
 */
export function namePinyin(name) {
  const text = String(name || '').trim().replace(/^\*?ST\s*/i, '')
  if (!CJK.test(text)) return null
  let p = ''
  let q = ''
  for (const t of pinyin(text, { type: 'all', toneType: 'none', v: true, nonZh: 'consecutive' })) {
    if (t.isZh && t.pinyin) {
      const py = t.pinyin.toLowerCase().replace(/[^a-z]/g, '')
      p += py[0] || ''
      q += py
    } else {
      const raw = t.origin.toLowerCase().replace(/[^a-z0-9]/g, '')
      p += raw
      q += raw
    }
  }
  return p ? { p, q } : null
}

export function toIndex(rows) {
  const seen = new Set()
  const items = []
  for (const r of rows) {
    const code = String(r.c || '').trim()
    const name = String(r.n || '').trim()
    if (!code || !name || !MARKETS.includes(r.m)) continue
    const key = `${r.m}:${code}`
    if (seen.has(key)) continue
    seen.add(key)
    const py = namePinyin(name)
    items.push({ c: code, n: name, m: r.m, ...(r.s ? { s: String(r.s) } : {}), ...(py ? py : {}) })
  }
  return items
}

/** 提醒邮件用的参考数据：键 market:code；q 为价位判断所需行情，v 为已知的估值可靠性；w 为最近一次复核（逐家复核优先，其次专题笔记）：日期 d 与「往上是往下两倍」的价 g；没有复核过的，x 为电脑粗算的便宜价 g 和用到的财报期 d */
export function toRefs(rows) {
  const items = {}
  for (const r of rows) {
    const code = String(r.c || '').trim()
    if (!code || !MARKETS.includes(r.m)) continue
    const key = `${r.m}:${code}`
    if (Object.hasOwn(items, key)) continue
    const q = r.q && Number.isFinite(r.q.price) && r.q.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.q.priceDate ?? '')
      ? { price: r.q.price, priceDate: r.q.priceDate, ...(r.q.currency ? { currency: r.q.currency } : {}), source: String(r.q.source ?? ''), ...(r.q.tradability ? { tradability: r.q.tradability } : {}) }
      : undefined
    const w = r.w && /^\d{4}-\d{2}-\d{2}$/.test(r.w.d ?? '') && (r.w.g > 0 || (r.w.low > 0 && r.w.base > r.w.low))
      ? { d: r.w.d, g: r.w.g ?? Math.round((r.w.base + 2 * r.w.low) / 3 * 100) / 100 }
      : undefined
    items[key] = { n: String(r.n || '').trim(), ...(r.r ? { r: String(r.r) } : {}), ...(q ? { q } : {}), ...(typeof r.v === 'boolean' ? { v: r.v } : {}), ...(w ? { w } : r.x?.gate > 0 ? { x: { d: r.x.period, g: r.x.gate } } : {}) }
  }
  return items
}

// 每家公司一行，方便看 diff（旧格式，不带外壳；正式文件由 dataset-specs 的同款排版写出）
export const serialize = items => `{"version":1,"count":${items.length},"items":[\n${items.map(i => JSON.stringify(i)).join(',\n')}\n]}\n`

async function main() {
  let rows, items
  try {
    rows = await collectCompanies()
    items = toIndex(rows)
    if (!items.length) throw new Error('公司列表为空')
  } catch (e) {
    console.warn(`[company-index] 生成失败，保留现有文件：${e.message}`)
    return
  }
  // 统一外壳：数据日取所依据的公司库最新行情日；混合市场分别记各市场数据日
  const asOfByMarket = marketIsoDates(rows, row => row.m, row => row.q?.priceDate)
  const asOf = maxIsoDate(Object.values(asOfByMarket))
  const written = writeDatasetFile(OUT, { version: 1, count: items.length, items }, { asOf, asOfByMarket })
  console.log(`[company-index] ${written ? '已写入' : '未变化'} company-index.json（${items.length} 家）`)
  // company-refs.json 同样带外壳（inline，scripts/lib/dataset-specs/cycle-reference.mjs）：数据日取 items 里最新的行情日并按市场分组
  const refsWritten = writeDatasetFile(REFS_OUT, { version: 1, items: toRefs(rows) })
  console.log(`[company-index] ${refsWritten ? '已写入' : '未变化'} company-refs.json`)
  // 证券主数据随研究池一起重建（docs/TODO-投资工具优化.md 3.1）；失败不影响构建
  try {
    const { writeSecurityMaster } = await import('./build-security-master.mjs')
    await writeSecurityMaster(ROOT)
  } catch (e) {
    console.warn(`[security-master] 生成失败，保留现有文件：${e.message}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main()
