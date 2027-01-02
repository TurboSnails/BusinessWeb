// L-058 F2，只收集当时能见到的资料。没有日期参数、个股排序、信号或收益计算。
import { createHash } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { addDays, hasHolidayCalendar, isHkHalfDay, isTradingDay, localParts, marketDate, previousTradingDay } from './lib/trading-calendar.mjs'
import { fetchEligibility } from './lib/southbound-eligibility.mjs'
import { fetchHoldings, latestHoldingsDate } from './lib/southbound-holdings.mjs'
import { validDate } from './ths-hk-lib.mjs'

const PRIVATE = join(homedir(), '.local/share/businessweb/southbound-f2')
const ROOT = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const TYPES = ['holdings', 'eligibility']
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const hkDay = now => marketDate('hk', now)
const hkTime = now => localParts(now, 'Asia/Hong_Kong').time
const folder = (dir, kind, day, revision) => join(dir, kind + '-' + day +
  (kind === 'eligibility' ? '-' + String(revision).padStart(5, '0') : ''))

function privateDir(dir, create) {
  if (!isAbsolute(dir)) throw new Error('私有目录需要绝对路径')
  let existing = resolve(dir)
  while (!existsSync(existing)) existing = dirname(existing)
  const real = realpathSync(existing)
  if (real === ROOT || real.startsWith(ROOT + sep)) throw new Error('不能在项目目录存放第三方原件')
  if (!existsSync(dir)) {
    if (!create) return false
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || stat.mode & 0o077 || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error('存档目录须为当前用户独占的真实目录，权限 0700')
  }
  return true
}

function requireCalendar(day) {
  if (!validDate(day) || day.slice(0, 4) !== '2027' || !hasHolidayCalendar('hk', day) || !hasHolidayCalendar('cn', day)) {
    throw new Error('港股通交易日历未覆盖 ' + day)
  }
}

// 仅 2027 年已逐日核对两所的通知，见 docs/research/SOUTHBOUND-ARCHIVE.md。下一年需重新核实。
export function southboundSession(day) {
  requireCalendar(day)
  return isTradingDay('hk', day) && isTradingDay('cn', day)
}

function firstSession(month) {
  let first = month + '-01'
  while (!southboundSession(first)) first = addDays(first, 1)
  return first
}

function checkSources(kind, day, data, startedAt, writtenAt) {
  if (hkDay(new Date(startedAt)) !== day || hkDay(new Date(writtenAt)) !== day || startedAt > writtenAt) {
    throw new Error('采集跨日或时钟倒退')
  }
  const channels = kind === 'holdings' ? [data] : [data.sh, data.sz]
  for (const channel of channels) {
    if (channel.status === 'failed') throw new Error(channel.error)
    if (!validDate(channel.asOf) || channel.asOf > day || (kind === 'holdings' && channel.asOf !== day)) {
      throw new Error('来源日期缺失、未来或非当日持股')
    }
    if (!channel.responses.length || !channel.rows.length) throw new Error('存档证据为空')
    let previous = startedAt
    for (const page of channel.responses) {
      const raw = Buffer.from(page.bodyBase64, 'base64')
      if (page.sha256 !== sha(raw) || page.bytes !== raw.length) throw new Error('存档原始响应摘要不符')
      if (new Date(page.fetchedAt).toISOString() !== page.fetchedAt || page.fetchedAt < previous || page.fetchedAt > writtenAt) {
        throw new Error('采集时钟倒退或跨日')
      }
      previous = page.fetchedAt
    }
  }
}

function summary(kind, data) {
  if (kind === 'holdings') {
    return { asOf: data.asOf, count: data.rows.length, missingRatios: data.rows.filter(r => r.ratioPct === null).length,
      pages: data.responses.length }
  }
  const sh = new Set(data.sh.rows.map(row => row.code))
  const shared = data.sz.rows.filter(row => sh.has(row.code)).length
  return { shAsOf: data.sh.asOf, szAsOf: data.sz.asOf, shCount: sh.size, szCount: data.sz.rows.length,
    shOnly: sh.size - shared, szOnly: data.sz.rows.length - shared }
}

function rowsDigest(kind, data) {
  const roster = c => [c.asOf, c.rows]
  return sha(JSON.stringify(kind === 'holdings' ? roster(data) : [roster(data.sh), roster(data.sz)]))
}

// 只核对同一来源日期的代码集合。名单更新时间、实际生效日和研究可用时点各自独立。
export function compareCoverage(holdings, lists) {
  if (!lists) return { status: 'no-lists' }
  if (lists.sh.asOf !== holdings.asOf || lists.sz.asOf !== holdings.asOf) return { status: 'different-dates' }
  const held = new Set(holdings.rows.map(r => r.code))
  const sh = new Map(lists.sh.rows.map(r => [r.code, r.securityType]))
  const sz = new Set(lists.sz.rows.map(r => r.code))
  const stocks = [...sh].filter(([, type]) => type === '股票').map(([code]) => code)
  const outside = [...held].filter(code => !sh.has(code) && !sz.has(code))
  return {
    status: 'compared', shStocks: stocks.length,
    shEtfs: [...sh.values()].filter(type => type === 'ETF').length,
    shStocksWithoutHoldingsRow: stocks.filter(code => !held.has(code)).length,
    holdingsOutsideShStocks: [...held].filter(code => sh.get(code) !== '股票').length,
    holdingsOutsideBoth: outside.length,
    szOnlyUnclassified: [...sz].filter(code => !sh.has(code)).length,
  }
}

export function readSnapshot(dir, kind, day, revision = 1) {
  if (!TYPES.includes(kind) || !validDate(day) || !Number.isSafeInteger(revision) || revision < 1) throw new Error('存档类型或日期无效')
  const path = folder(dir, kind, day, revision)
  try {
    const stat = lstatSync(path)
    if (!stat.isDirectory() || stat.mode & 0o077) throw new Error()
    const read = name => {
      const file = join(path, name)
      const info = lstatSync(file)
      if (!info.isFile() || info.mode & 0o077) throw new Error()
      return readFileSync(file)
    }
    const { digest, ...record } = JSON.parse(read('receipt.json'))
    const raw = read('source.json.gz')
    if (record.schema !== 1 || record.kind !== kind || record.observedOn !== day || record.revision !== revision ||
        digest !== sha(JSON.stringify(record)) || record.sourceSha256 !== sha(raw)) throw new Error()
    const data = JSON.parse(gunzipSync(raw))
    if (record.rowsSha256 !== rowsDigest(kind, data)) throw new Error()
    checkSources(kind, day, data, record.startedAt, record.writtenAt)
    return { ...record, digest, data }
  } catch {
    throw new Error('存档无法核验，停止追加，请检查 ' + kind + ' ' + day)
  }
}

// 每个来源单独核对顺序，避免一份名单故障导致另一个来源的原件被替换。
function history(dir, kind) {
  const results = []
  for (const file of readdirSync(dir).filter(s => s.startsWith(kind + '-')).sort()) {
    const day = file.slice(kind.length + 1, kind.length + 11)
    const previous = results.at(-1)
    const revision = kind === 'eligibility' && previous?.day === day ? previous.revision + 1 : 1
    if (join(dir, file) !== folder(dir, kind, day, revision)) throw new Error(kind + ' 存档文件名或版本断裂')
    const entry = readSnapshot(dir, kind, day, revision)
    if (entry.previous !== (results.at(-1)?.digest ?? null)) throw new Error(kind + ' 存档顺序断裂')
    results.push({ day, revision, digest: entry.digest, rowsSha256: entry.rowsSha256, writtenAt: entry.writtenAt, ...summary(kind, entry.data) })
  }
  return results
}

function syncDir(path) {
  const fd = openSync(path, 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}

function publish(dir, meta, data, clock) {
  const { kind, observedOn: day, revision } = meta
  const path = folder(dir, kind, day, revision)
  const temporary = mkdtempSync(join(dir, '.pending-'))
  const options = { mode: 0o600, flag: 'wx', flush: true }
  try {
    const raw = gzipSync(JSON.stringify(data))
    writeFileSync(join(temporary, 'source.json.gz'), raw, options)
    const writtenAt = clock().toISOString()
    checkSources(kind, day, data, meta.startedAt, writtenAt)
    const record = { ...meta, writtenAt, sourceSha256: sha(raw), rowsSha256: rowsDigest(kind, data) }
    const digest = sha(JSON.stringify(record))
    writeFileSync(join(temporary, 'receipt.json'), JSON.stringify({ ...record, digest }), options)
    syncDir(temporary)
    const now = clock()
    if (hkDay(now) !== day || now.toISOString() < writtenAt) throw new Error('写入跨日或时钟倒退')
    // 收据和原件在同一文件系统一起发布。不能以 rename 覆盖已有非空目录。
    try {
      if (!existsSync(path)) {
        renameSync(temporary, path)
        syncDir(dir)
        return { status: 'written', writtenAt }
      }
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error
    }
    const prior = readSnapshot(dir, kind, day, revision)
    if (prior.rowsSha256 !== record.rowsSha256) throw new Error('同日来源有修订，保留首份资料，请复核')
    return { status: 'unchanged', writtenAt: prior.writtenAt }
  } finally { rmSync(temporary, { recursive: true, force: true }) }
}

export async function capture(kind, { dir = PRIVATE, clock = () => new Date(), fetchImpl = fetch } = {}) {
  if (!TYPES.includes(kind)) throw new Error('存档类型无效')
  const start = clock(), day = hkDay(start)
  requireCalendar(day)
  if (kind === 'holdings') {
    if (!southboundSession(day)) return { status: 'closed', day }
    if (hkTime(start) < (isHkHalfDay(day) ? '12:15' : '16:15')) return { status: 'early', day }
  }
  privateDir(dir, true)
  const data = kind === 'holdings' ? await fetchHoldings(day, { fetchImpl, clock }) : await fetchEligibility({ fetchImpl, clock })
  const startedAt = start.toISOString()
  checkSources(kind, day, data, startedAt, clock().toISOString())
  // 取数期间不持锁。临界区内重读历史，避免跨进程并发和时钟倒退破坏顺序。
  const lock = join(dir, '.' + kind + '.lock')
  mkdirSync(lock, { mode: 0o700 })
  try {
    const last = history(dir, kind).at(-1)
    const sameDay = last?.day === day
    const counts = summary(kind, data)
    if (sameDay && last.rowsSha256 === rowsDigest(kind, data)) {
      return { kind, day, status: 'unchanged', writtenAt: last.writtenAt, ...counts }
    }
    if (sameDay && kind === 'holdings') throw new Error('同日持股来源有修订，保留首份资料，请复核')
    if (last && startedAt < last.writtenAt) throw new Error('已有较新存档，本次请重试')
    const revision = sameDay ? last.revision + 1 : 1
    const meta = { schema: 1, kind, observedOn: day, startedAt, previous: last?.digest ?? null, revision }
    return { kind, day, revision, ...publish(dir, meta, data, clock), ...counts }
  } finally { rmSync(lock, { recursive: true, force: true }) }
}

export function audit(dir = PRIVATE, now = new Date()) {
  const day = hkDay(now)
  requireCalendar(day)
  const exists = privateDir(dir, false)
  const holdings = exists ? history(dir, 'holdings') : []
  const lists = exists ? history(dir, 'eligibility') : []
  if ([holdings, lists].some(items => items.length && items.at(-1).writtenAt > now.toISOString())) {
    throw new Error('存档时间晚于当前时钟')
  }
  const seen = new Set(holdings.map(item => item.day))
  const sessionsToReview = []
  // 从首次留存任一资料起检查漏采。只有实际存下的首份持股数据决定起点。
  const watchFrom = [holdings[0]?.day, lists[0]?.day, day].filter(Boolean).sort()[0]
  for (let d = watchFrom; d < day; d = addDays(d, 1)) {
    if (southboundSession(d) && !seen.has(d)) sessionsToReview.push(d)
  }
  const observedMonths = new Set([...holdings, ...lists].map(item => item.day.slice(0, 7)))
  for (const date of sessionsToReview) observedMonths.add(date.slice(0, 7))
  observedMonths.add(day.slice(0, 7))
  const months = [...observedMonths].sort().map(month => {
    const first = firstSession(month)
    // 仅列出月初首次港股通交易日 09:00 前已收到的名单，交易所调整公告与实际生效日仍需核对。
    const list = lists.findLast(r => r.day.startsWith(month) && (r.day < first ||
      (r.day === first && hkTime(new Date(r.writtenAt)) < '09:00')))
    return { month, firstConnectSession: first, eligibilityObservation: list ?? null, universeVerified: false }
  })
  return { holdingsStatus: !holdings.length ? 'not-started' : sessionsToReview.length ? 'review-gaps' : 'recording',
    firstHoldingsAt: holdings[0]?.writtenAt ?? null, holdingsDays: holdings.length, latestHoldings: holdings.at(-1) ?? null,
    eligibilityDays: new Set(lists.map(r => r.day)).size, eligibilityVersions: lists.length, latestEligibility: lists.at(-1) ?? null, sessionsToReview, months }
}

// 可由独立本地任务触发。只在规定时窗取数，休眠后唤醒不回填前一个交易日。
export async function tick({ dir = PRIVATE, clock = () => new Date(), fetchImpl = fetch } = {}) {
  const now = clock(), day = hkDay(now), time = hkTime(now)
  if (!southboundSession(day)) return { status: 'closed', day }
  const morning = day === firstSession(day.slice(0, 7)) && time >= '08:00' && time < '09:00'
  if (!morning && time < '18:30') return { status: 'idle', day }
  const kind = morning ? 'eligibility' : 'holdings'
  const last = privateDir(dir, false) ? history(dir, kind).at(-1) : null
  // 名单允许同日修订。八点半前后的两次观察分开，重复内容不重写。
  if (last?.day === day && (!morning || time < '08:30' || hkTime(new Date(last.writtenAt)) >= '08:30')) {
    return { kind, status: 'recorded', day }
  }
  return capture(kind, { dir, clock, fetchImpl })
}

async function command(args) {
  const [mode] = args
  if (args.length !== 1) throw new Error('只接受一个操作，不接受历史日期')
  if (mode === 'audit') return audit()
  if (mode === 'tick') return tick()
  if (mode === 'probe') {
    const now = new Date(), day = hkDay(now)
    requireCalendar(day)
    const latest = await latestHoldingsDate()
    if (latest !== day && latest !== previousTradingDay('hk', day)) throw new Error('最新持股日期超出近期范围')
    const data = await fetchHoldings(latest)
    const list = audit(PRIVATE, now).latestEligibility
    const lists = list && readSnapshot(PRIVATE, 'eligibility', list.day, list.revision).data
    return { status: 'probe', ...summary('holdings', data), coverage: compareCoverage(data, lists) }
  }
  return capture(mode)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { console.log(JSON.stringify(await command(process.argv.slice(2)), null, 2)) }
  catch (error) { console.error('南向资料核对失败', error.message); process.exitCode = 1 }
}
