#!/usr/bin/env node
// 前推记录月度小结：每月初把策略监控页的全部前推 / 影子记录读一遍，写成一份存档，监控页顶部显示。
//
// 判断规则不在这里另写：用 esbuild 把 src/features/strategy-lab/monitor/records.ts 打包一次，
// 调用每条记录的 evaluate(loaded, now)，并与监控页共用读取和解析异常处理。
// 这里只做三件事：从本地 public/ 读各数据文件（读法对齐 StrategyMonitor.tsx 的 loadSource）、
// 把 evaluate 的结果按「需要注意」规则整理、写 public/data/forward-digest/YYYY-MM.json 与 index.json。
//
// 「需要注意」规则（buildDigest）：
//   - 数据文件读不到 / 格式异常 → 接口失败
//   - 任一检查「中断」→ 中断；「滞后」→ 读数过期
//   - evaluate 的说明里写了「漏记」→ 漏记
//   - 写定的复核 / 判定日落在本月（或刚过去 31 天内）→ 到达判定时点；落在下个月 → 下月提醒
//
// 月份 = 生成当天的北京时间年月；同一月份重跑覆盖当月文件（幂等）。
// 用法：node scripts/forward-digest.mjs [--month YYYY-MM] [--now ISO时间] [--scheduled]
//   --scheduled：给定时任务用。当月文件已存在就不再写（一个月只提交一次）；
//                每月 1、2 日遇周末先跳过，3 日无论如何生成（≈ 每月第一个工作日）。
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { evaluateMonitorRecord, readMonitorJson, readMonitorJsonl } from '../src/features/strategy-lab/monitorReading.ts'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))
export const DIGEST_DIR = 'data/forward-digest'
export const DIGEST_VERSION = 1

const MONITOR_DIR = 'src/features/strategy-lab/monitor'

/** 打包并加载 records.ts（含 freshness.ts 的状态文字）；返回模块导出 */
export async function loadMonitorModule(root = REPO_ROOT) {
  const { build } = await import('esbuild')
  const result = await build({
    stdin: {
      contents: [
        `export * from './${MONITOR_DIR}/records.ts'`,
        `export { STATUS_TEXT } from './${MONITOR_DIR}/freshness.ts'`,
      ].join('\n'),
      resolveDir: root,
      sourcefile: 'forward-digest-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    write: false,
    logLevel: 'silent',
    // 记录里有模块在顶层读 import.meta.env.BASE_URL（浏览器取数地址用，这里不取数）
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = mkdtempSync(join(tmpdir(), 'forward-digest-'))
  const file = join(dir, 'records.mjs')
  try {
    writeFileSync(file, result.outputFiles[0].text)
    return await import(pathToFileURL(file).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * 从本地 public/ 读数据文件，结果形状与监控页 loadSource 相同：
 * json → { data }；jsonl → { text }（缺少留档时为空串）；其他读取或解析失败 → { error }。
 */
export function loadSourcesFromDir(publicDir, sources, keys) {
  const out = {}
  for (const key of keys) {
    const spec = sources[key]
    if (!spec) { out[key] = { error: '未登记的数据来源' }; continue }
    const file = join(publicDir, spec.path)
    try {
      const raw = readFileSync(file, 'utf8')
      out[key] = spec.kind === 'json' ? readMonitorJson(JSON.parse(raw)) : readMonitorJsonl(raw)
    } catch (error) {
      if (error.code === 'ENOENT') out[key] = spec.kind === 'jsonl' ? { text: '' } : { error: '文件不存在' }
      else out[key] = { error: error instanceof SyntaxError ? '格式异常' : '文件读取失败' }
    }
  }
  return out
}

// ---------------------------------------------------------------- dates

/** 北京时间的日期（YYYY-MM-DD） */
export const beijingDate = now => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
export const monthOf = date => date.slice(0, 7)
export const shiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000)
const monthDiff = (a, b) => {
  const [ya, ma] = a.split('-').map(Number)
  const [yb, mb] = b.split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}

/** 离复核日还有多久（白话）；date 为 YYYY-MM 或 YYYY-MM-DD */
export function timeUntil(date, today) {
  if (date.length === 7) {
    const n = monthDiff(monthOf(today), date)
    if (n <= 0) return '本月'
    if (n === 1) return '下个月'
    return n >= 24 ? `约 ${(n / 12).toFixed(1).replace(/\.0$/, '')} 年后` : `约 ${n} 个月后`
  }
  const d = dayDiff(today, date)
  if (d <= 0) return '今天'
  if (d <= 45) return `${d} 天后`
  const n = Math.round(d / 30.44)
  return n >= 24 ? `约 ${(n / 12).toFixed(1).replace(/\.0$/, '')} 年后` : `约 ${n} 个月后`
}

/** 定时运行时今天是否该生成：当月文件已有就不写；1、2 日遇周末跳过，3 日一定生成 */
export function shouldRunScheduled(today, exists) {
  if (exists) return false
  const day = Number(today.slice(8, 10))
  if (day > 3) return true
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay()
  return day === 3 || (dow !== 0 && dow !== 6)
}

// ---------------------------------------------------------------- digest

const LEVEL_ORDER = { alert: 0, warn: 1, info: 2 }

/** 读数文字里的内部判定代号（如「O1 ✓ O2 ✗」）对普通读者没有意义，小结里去掉 */
export const plainText = s => String(s ?? '')
  .replace(/[；，]?\s*(?:\b[A-Z]\d\b\s*[✓✗]\s*)+(?:（[^）]*）)?/g, '')
  .trim()

/**
 * 整理一份月度小结（纯函数）。
 * mod：records 模块导出（MONITOR_RECORDS / VERDICT_TEXT / STATUS_TEXT / nextReview）；loaded：各来源读取结果。
 */
export function buildDigest({ mod, loaded, now, month }) {
  const { MONITOR_RECORDS, VERDICT_TEXT, STATUS_TEXT, nextReview } = mod
  const today = beijingDate(now)
  const ym = month ?? monthOf(today)
  const nextYm = shiftMonth(ym, 1)
  const attention = []
  const push = (level, kind, record, text) => attention.push({ level, kind, recordId: record.id, record: record.name, text })

  const records = MONITOR_RECORDS.map(record => {
    const ev = evaluateMonitorRecord(record, loaded, now)
    const failedSources = record.sources.filter(k => loaded[k]?.error)

    if (failedSources.length) {
      const why = [...new Set(failedSources.map(k => loaded[k].error))].join('、')
      push('alert', 'fetch-failed', record, `数据读取失败（${why}），受影响的读数缺失，需要查对应的记录任务。`)
    }
    for (const c of ev.checks) {
      if (failedSources.length && c.label === '读取') continue // 已按接口失败提醒
      if (c.status === 'broken') push('alert', 'broken', record, `${c.label}已中断：${c.detail}。`)
      else if (c.status === 'lagging') push('warn', 'stale', record, `${c.label}已过期：${c.detail}。`)
    }
    for (const n of ev.notes ?? []) {
      if (/漏记/.test(n)) push('warn', 'missed', record, n)
    }
    const reviews = ev.decisions?.remaining ?? record.reviews
    for (const r of reviews) {
      if (r.done) continue // 判定已经做完，不再催
      const rMonth = r.date.slice(0, 7)
      const recentlyPassed = r.date.length === 10 && r.date <= today && dayDiff(r.date, today) <= 31
      if (rMonth === ym || recentlyPassed) {
        const passed = r.date.length === 10 ? r.date <= today : rMonth < monthOf(today)
        push('warn', 'review-due', record, passed
          ? `${r.date} 的判定时点已到：${r.label}。`
          : `本月（${r.date}）到达判定时点：${r.label}。`)
      } else if (rMonth === nextYm) {
        push('info', 'review-soon', record, `下个月（${r.date}）到达判定时点：${r.label}。`)
      }
    }

    const nr = nextReview(reviews, now)
    return {
      id: record.id,
      name: record.name,
      market: record.market,
      verdict: record.verdict.kind,
      verdictText: VERDICT_TEXT[record.verdict.kind],
      status: ev.status,
      statusText: STATUS_TEXT[ev.status],
      accumulated: ev.accumulated,
      latest: plainText(ev.latest),
      gauges: ev.gauges.map(g => ({ label: g.label, value: g.value, target: g.target, distance: g.distance, ...(g.progress != null ? { progress: Math.round(g.progress * 1000) / 1000 } : {}) })),
      notes: ev.notes ?? [],
      checks: ev.checks.map(c => ({ label: c.label, status: c.status, detail: c.detail })),
      nextReview: nr ? { date: nr.date, label: nr.label, until: timeUntil(nr.date, today) } : null,
      reviewText: nr
        ? `${timeUntil(nr.date, today)}（${nr.date}）`
        : !reviews.length && ev.decisions ? '已完成登记的复核' : record.reviews.length ? '已过全部写定的判定时点' : '未事先写定',
    }
  })

  attention.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
  const counts = {}
  for (const r of records) counts[r.status] = (counts[r.status] ?? 0) + 1
  return {
    version: DIGEST_VERSION,
    month: ym,
    generatedAt: now.toISOString(),
    asOf: today,
    counts,
    attention,
    records,
  }
}

/**
 * 按统一外壳写一份文件（规则见 scripts/lib/dataset-specs/forward.mjs）。规则按 public/data 下的相对路径查，
 * 与实际写到哪个目录无关（测试写临时目录）；除生成时间外内容没变就不动文件。
 */
function writeEnveloped(file, key, payload) {
  writeDataset(file, envelopeFor(key, payload), { serialize: env => serializeDataset(key, env) })
}

/** 写当月文件并更新 index.json（月份倒序、去重）；返回写入的路径 */
export function writeDigest(outDir, digest) {
  mkdirSync(outDir, { recursive: true })
  const file = join(outDir, `${digest.month}.json`)
  writeEnveloped(file, `forward-digest/${digest.month}.json`, digest)
  const indexFile = join(outDir, 'index.json')
  let months = []
  try {
    const prev = JSON.parse(readFileSync(indexFile, 'utf8'))
    months = Array.isArray(prev?.months) ? prev.months.filter(m => m && typeof m.month === 'string') : []
  } catch { /* 首份 */ }
  const entry = {
    month: digest.month,
    generatedAt: digest.generatedAt,
    alerts: digest.attention.filter(a => a.level === 'alert').length,
    attention: digest.attention.filter(a => a.level !== 'info').length,
  }
  months = [entry, ...months.filter(m => m.month !== digest.month)].sort((a, b) => b.month.localeCompare(a.month))
  writeEnveloped(indexFile, 'forward-digest/index.json', { version: DIGEST_VERSION, latest: months[0].month, months })
  return file
}

/** 读数据 → 整理 → 写入；scheduled 且今天不该生成时返回 null */
export async function runDigest({ root = REPO_ROOT, publicDir, outDir, now = new Date(), month, scheduled = false, mod } = {}) {
  const pub = publicDir ?? join(root, 'public')
  const out = outDir ?? join(pub, DIGEST_DIR)
  const today = beijingDate(now)
  const ym = month ?? monthOf(today)
  if (scheduled && !shouldRunScheduled(today, existsSync(join(out, `${ym}.json`)))) return null
  const m = mod ?? await loadMonitorModule(root)
  const keys = [...new Set(m.MONITOR_RECORDS.flatMap(r => r.sources))]
  const loaded = loadSourcesFromDir(pub, m.SOURCES, keys)
  const digest = buildDigest({ mod: m, loaded, now, month: ym })
  const file = writeDigest(out, digest)
  return { digest, file }
}

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--scheduled') opts.scheduled = true
    else if (a === '--month') opts.month = argv[++i]
    else if (a === '--now') opts.now = new Date(argv[++i])
    else throw new Error(`未知参数：${a}`)
  }
  if (opts.month && !/^\d{4}-\d{2}$/.test(opts.month)) throw new Error(`--month 需为 YYYY-MM：${opts.month}`)
  if (opts.now && Number.isNaN(opts.now.getTime())) throw new Error('--now 不是有效时间')
  return opts
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2))
  const res = await runDigest(opts)
  if (!res) {
    console.log('forward-digest: 当月小结已存在或今天不是生成日，跳过')
  } else {
    const { digest, file } = res
    console.log(`forward-digest: ${digest.month} → ${file.replace(REPO_ROOT, '')}`)
    console.log(`状态：${Object.entries(digest.counts).map(([k, n]) => `${k} ${n}`).join('，')}`)
    console.log(digest.attention.length ? '需要注意：' : '需要注意：无')
    for (const a of digest.attention) console.log(`  [${a.level}] ${a.record}：${a.text}`)
  }
}
