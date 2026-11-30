// 前推记录的接口原始响应留档（docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md 建议 1）。
//
// 只作证据：接口事后改口径或读数被质疑时，可以拿当天实际收到的响应复核。留档不是任何读数的输入，
// 生产脚本照旧用内存里的响应计算；SPEC、规则、门槛与已写入的读数都不因留档改变。
// 文件：data-raw/<记录>/raw/YYYY-MM-DD.json.gz（gzip 压缩的 JSON）：
//   { ledger, date, fetchedAt, responses: [{ url, fetchedAt, body }], omitted?: [{ url, fetchedAt, sha256, bytes, reason }] }
//   body 是接口返回、解析后的 JSON，原样保存（抓到时立刻序列化，之后计算中对象被改动也不影响留档）；
//   omitted 记体积大、当天只用于完整性核对的响应（只留 SHA-256 与字节数，不留正文）。
// 同一天已有留档时不覆盖（先到先得），除非这一天的读数是本次第一次写入（replace）。
// 写失败不抛错：返回 { status: 'failed', error }，由生产脚本发 warning，不影响前推记录本身与退出码。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

/** 一次运行收到的响应记录：add() 在抓到时调用，原样返回 body（不改变调用方拿到的对象） */
export function createRawLog(clock = () => new Date().toISOString()) {
  const entries = []
  return {
    entries,
    add(tag, url, body) {
      entries.push({ tag, url, fetchedAt: clock(), json: JSON.stringify(body) })
      return body
    },
    /** 按标签挑出要留档的响应（keep(tag, entry) 为真） */
    pick(keep) {
      return entries.filter(e => keep(e.tag, e))
    },
  }
}

/** 响应正文的 SHA-256 与字节数（omitted 用） */
export function digestEntry(entry, reason) {
  return {
    url: entry.url,
    fetchedAt: entry.fetchedAt,
    sha256: createHash('sha256').update(entry.json).digest('hex'),
    bytes: Buffer.byteLength(entry.json),
    reason,
  }
}

export const rawArchivePath = (dir, date) => join(dir, `${date}.json.gz`)

/** 组装留档文本（JSON）。body 直接拼接抓到时的序列化结果，不再经过一次解析。 */
export function rawArchiveText({ ledger, date, fetchedAt, responses, omitted = [] }) {
  const items = responses.map(e => `{"url":${JSON.stringify(e.url)},"fetchedAt":${JSON.stringify(e.fetchedAt)},"body":${e.json}}`)
  const tail = omitted.length ? `,"omitted":${JSON.stringify(omitted)}` : ''
  return `{"ledger":${JSON.stringify(ledger)},"date":${JSON.stringify(date)},"fetchedAt":${JSON.stringify(fetchedAt)},"responses":[${items.join(',')}]${tail}}\n`
}

/**
 * 写一天的留档。返回 { status, file, bytes?, error? }：
 * - 'written'：已写入（bytes 为压缩后字节数）；
 * - 'kept'：当天已有留档且不是第一次写入这一天的读数，保留原文件；
 * - 'skipped'：没有要留档的响应；
 * - 'failed'：写入出错（不抛错）。
 */
export function writeRawArchive({ dir, ledger, date, fetchedAt, responses, omitted = [], replace = false }) {
  const file = rawArchivePath(dir, date)
  if (!responses.length) return { status: 'skipped', file }
  if (!replace && existsSync(file)) return { status: 'kept', file }
  const temporary = `${file}.${process.pid}.tmp`
  try {
    const gz = gzipSync(rawArchiveText({ ledger, date, fetchedAt, responses, omitted }), { level: 9 })
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temporary, gz)
    renameSync(temporary, file)
    return { status: 'written', file, bytes: gz.length }
  } catch (error) {
    try { rmSync(temporary, { force: true }) } catch { /* 临时文件可能不存在 */ }
    return { status: 'failed', file, error: error.message }
  }
}

/** 读回一天的留档（核对与测试用） */
export function readRawArchive(file) {
  return JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
}

/** 生产脚本打印留档结果：失败发 GitHub Actions warning（醒目，但不让工作流失败、不影响记录） */
export function reportRawArchive(label, result) {
  if (result.status === 'written') console.log(`${label} 原始响应已留档：${result.file.replace(/^.*\/data-raw\//, 'data-raw/')}（${(result.bytes / 1024).toFixed(0)} KB）`)
  else if (result.status === 'kept') console.log(`${label} 当天原始响应已有留档，保留先前的版本`)
  else if (result.status === 'failed') console.warn(`::warning::${label} 原始响应留档失败（${result.error}），前推记录照常写入`)
}

// ---------------------------------------------------------------- 各前推记录何时留档（只看本次有没有新写入的冻结内容）

const keysOf = (rows, key) => new Set((rows ?? []).map(key))
const grew = (before, after, key) => {
  const had = keysOf(before, key)
  return (after ?? []).filter(r => !had.has(key(r))).map(key)
}

/**
 * L-087：本次新写入了读数或指数收盘才留档；当天读数是第一次写入时覆盖当天已有留档。
 * 留档的响应：交易日历；快照与跌停池只在当天读数用到时；中证 H00300 只在本次取到时（used 由脚本给出）。
 */
export function limitdownArchivePlan({ previous, record, closedDay }) {
  const readings = grew(previous?.readings, record?.readings, r => r[0])
  const closes = grew(previous?.closes, record?.closes, r => r[0])
  return { archive: readings.length > 0 || closes.length > 0, replace: readings.includes(closedDay) }
}

/**
 * L-093：本次新写入了名单、逐日收盘、指数收盘、退出、终值或债券信息才留档；
 * 当天（closedDay）的逐日收盘或以当天为排序日的名单是第一次写入时覆盖当天已有留档。
 * fullList：转债清单（全部列，约 3.8 MB / 500 KB 压缩）只在写名单、退出或终值时留正文，平常只用于完整性核对，留 SHA-256。
 */
export function cbondArchivePlan({ previous, record, closedDay }) {
  const rankings = grew(previous?.rankings, record?.rankings, r => r.rankDate)
  const prices = grew(previous?.prices, record?.prices, r => r[0])
  const index = grew(previous?.index, record?.index, r => r[0])
  const ended = grew(previous?.ended, record?.ended, r => r[0])
  const recoveries = grew(previous?.recoveries, record?.recoveries, r => r[0])
  const bonds = Object.keys(record?.bonds ?? {}).filter(code => !(code in (previous?.bonds ?? {})))
  const archive = [rankings, prices, index, ended, recoveries, bonds].some(x => x.length > 0)
  return {
    archive,
    replace: prices.includes(closedDay) || rankings.includes(closedDay),
    fullList: rankings.length > 0 || ended.length > 0 || recoveries.length > 0,
    events: ended.length > 0 || recoveries.length > 0,
    prices,
  }
}
