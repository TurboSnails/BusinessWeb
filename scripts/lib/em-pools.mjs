// 东财涨停 / 炸板 / 跌停 / 昨日涨停 / 次新股池：一天取一次、原样存档、多处读（docs/TODO-投资工具优化.md 3.5）。
//
// 为什么：push2ex 股池只能查当天（date 参数早于最新交易日也只回最新一天），过了北京午夜就永久缺档；
// 原来 market-mood、ths-mood、kpl-daban / review / plates / auction / timeline / stock、cn-market-data 各自请求一遍，
// 同一天各页的涨停家数可能不同。现在：
// - 每日分析工作流（链条最前）第一步跑 scripts/em-pools-archive.mjs，把当天五个池的原始响应写进
//   data-raw/em-pools/YYYY-MM-DD.json 随数据提交；下游工作流（workflow_run，ref: main）检出时就能读到；
// - 各脚本经 createPoolLoader 读：存档里有且校验通过就用存档，否则现取并补写进本地存档（同一次运行里后面的脚本直接读）；
//   下游工作流不提交存档（只有每日分析工作流提交，避免几个工作流同时新增同一文件、变基冲突把整次推送拖垮）。
// - 存档保存的是东财原始响应（{ rc, data: { tc, qdate, pool } }），各脚本原有的 parsePool / mapZt 等解析不变。
//
// 每日分析 server/daily-analysis.mjs（含情绪的昨日涨停池）与 daily-backfill.mjs 也先读存档、缺的池才现取（地址同用 poolUrl；
// Vercel 实时接口不读存档）。不走这里的：scripts/limitdown-forward-record.mjs（L-087 冻结 SPEC 规定直接请求跌停池）。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { EM_HEADERS, EM_PUSH2EX_UT } from './eastmoney.mjs'

export const ARCHIVE_DIR = 'data-raw/em-pools'
export const ARCHIVE_VERSION = 1

/** 五个池：接口名、排序（排序字段必须是该池有的列，否则东财返回空池而 tc 仍有值）、中文名 */
export const POOL_KINDS = {
  zt: { ep: 'getTopicZTPool', sort: 'fbt:asc', label: '涨停池' },
  zb: { ep: 'getTopicZBPool', sort: 'fbt:asc', label: '炸板池' },
  dt: { ep: 'getTopicDTPool', sort: 'fund:asc', label: '跌停池' },
  yzt: { ep: 'getYesterdayZTPool', sort: 'zs:desc', label: '昨日涨停池' },
  cx: { ep: 'getTopicCXPool', sort: 'ods:asc', label: '次新股池' },
}
export const ALL_KINDS = Object.keys(POOL_KINDS)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function kindOf(kind) {
  const spec = POOL_KINDS[kind]
  if (!spec) throw new Error(`未知股池 ${kind}；可选：${ALL_KINDS.join('、')}`)
  return spec
}

/** 股池请求地址（date 为 YYYY-MM-DD） */
export function poolUrl(kind, date) {
  const { ep, sort } = kindOf(kind)
  return `https://push2ex.eastmoney.com/${ep}?${new URLSearchParams({ ut: EM_PUSH2EX_UT, dpt: 'wz.ztzt', Pageindex: '0', pagesize: '10000', sort, date: date.replaceAll('-', '') })}`
}

/**
 * 校验东财股池原始响应：rc=0、qdate 是请求的那天、pool 是数组且条数等于 tc。不通过时抛错（错误信息带池名）。
 * 返回原响应（不改动）。
 */
export function checkPoolBody(body, date, kind = '') {
  const d = body?.data
  const qdate = String(d?.qdate ?? '')
  const name = kind && POOL_KINDS[kind] ? POOL_KINDS[kind].label : '股池'
  if (body?.rc !== 0 || !d) throw new Error(`${name}返回异常（rc=${body?.rc ?? '无'}）`)
  if (qdate !== date.replaceAll('-', '')) throw new Error(`${name}日期不符（要 ${date}，返回 ${qdate || '无日期'}）`)
  if (!Array.isArray(d.pool) || d.tc !== d.pool.length) throw new Error(`${name}条数不符（tc=${d.tc}，实际 ${Array.isArray(d.pool) ? d.pool.length : '无'}）`)
  return body
}

export const archiveFile = (date, root = '.') => join(root, ARCHIVE_DIR, `${date}.json`)

/** 读当天存档；没有或损坏时返回 null */
export function readPoolArchive(date, { root = '.' } = {}) {
  const file = archiveFile(date, root)
  if (!existsSync(file)) return null
  try {
    const json = JSON.parse(readFileSync(file, 'utf8'))
    return json && json.date === date && json.pools && typeof json.pools === 'object' ? json : null
  } catch { return null }
}

/** 存档里某个池的原始响应（校验通过才返回，否则 null） */
export function archivedBody(archive, kind, date) {
  const entry = archive?.pools?.[kind]
  if (!entry?.body) return null
  try { return checkPoolBody(entry.body, date, kind) } catch { return null }
}

/** 合并写入存档（只增补 / 替换给出的池）；complete = 五个池都在且校验通过。原子替换。返回写入后的存档。 */
export function writePoolArchive(date, entries, { root = '.', now = new Date() } = {}) {
  if (!ISO_DATE.test(date)) throw new Error(`存档日期无效：${date}`)
  const prev = readPoolArchive(date, { root })
  const pools = { ...(prev?.pools ?? {}) }
  for (const [kind, entry] of Object.entries(entries)) {
    kindOf(kind)
    pools[kind] = { url: entry.url ?? poolUrl(kind, date), fetchedAt: entry.fetchedAt ?? now.toISOString(), body: entry.body }
  }
  const ordered = Object.fromEntries(ALL_KINDS.filter(k => pools[k]).map(k => [k, pools[k]]))
  const complete = ALL_KINDS.every(k => archivedBody({ pools: ordered }, k, date))
  const archive = { version: ARCHIVE_VERSION, date, complete, updatedAt: now.toISOString(), counts: Object.fromEntries(Object.entries(ordered).map(([k, v]) => [k, v.body?.data?.tc ?? null])), pools: ordered }
  const file = archiveFile(date, root)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(archive)}\n`)
  renameSync(tmp, file)
  return archive
}

/** 现取一个池并校验；get(url, { headers }) 返回解析后的 JSON（各脚本自己的带重试请求函数） */
export async function fetchPoolBody(kind, date, { get }) {
  const url = poolUrl(kind, date)
  return { url, body: checkPoolBody(await get(url, { headers: EM_HEADERS }), date, kind) }
}

/**
 * 股池读取器：loader(kind) → 当天该池的东财原始响应（已校验）。先读存档，没有就现取并补写存档（write=false 时不写）。
 * loader.origins 记录每个池实际来自 'archive' 还是 'live'，脚本可写进产物的来源说明。
 */
export function createPoolLoader({ date, get, root = '.', write = true, log = () => {} }) {
  if (!ISO_DATE.test(date)) throw new Error(`股池日期无效：${date}`)
  let archive = readPoolArchive(date, { root })
  const origins = {}
  const loader = async (kind) => {
    kindOf(kind)
    const cached = archivedBody(archive, kind, date)
    if (cached) { origins[kind] ??= 'archive'; return cached }
    if (!get) throw new Error(`${POOL_KINDS[kind].label}没有 ${date} 的存档，且未提供请求函数`)
    const { url, body } = await fetchPoolBody(kind, date, { get })
    origins[kind] = 'live'
    if (write) {
      try { archive = writePoolArchive(date, { [kind]: { url, body } }, { root }) } catch (e) { log(`股池存档写入失败（不影响本次）：${e.message}`) }
    }
    return body
  }
  loader.origins = origins
  loader.date = date
  return loader
}
