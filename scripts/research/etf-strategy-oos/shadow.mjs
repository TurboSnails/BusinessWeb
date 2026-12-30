// 第 ② 步：影子运行。每个工作日收盘后记录一次冻结名单（universe.json）上「择时＋只认金叉」的状态，只存档，不在网站展示。
// 输出：data-raw/etf-timing-shadow/<YYYY-MM-DD>.json（以最近交易日命名，节假日重跑覆盖同一文件），并刷新 public/data/etf-timing.json（实验页与择时观察邮件读取）。
// 数据：腾讯日线为主；腾讯拦截（GitHub 机器常见）时回落东财日线，每只记录 src。
// 复权（2026-11-30 起，L-095 修复，见 docs/research/etf-adjust-audit-2026-11-30/FIX-NOTES.md）：前复权是减法复权，
// 有分红 / 拆分的 ETF（adjust-events.json，或存档收盘与新取前复权对不上的）多取一份不复权日线，用 proportionalFromPair 合成
// 按分红比例复权，记 adjust: 'tr'；其余 ETF 前复权 = 不复权 = 比例复权，只取前复权，记 adjust: 'qfq'。已写入的快照不改。
// 腾讯每段最多回 640 根：分段 2 年一段，并断言每段未触顶、相邻两根相隔不超过 15 个自然日。
// 单只两个源都失败记入 missing，不中断。新浪日线不复权（分红日跳空会造成假死叉），不作备用。历史统计，不构成投资建议。
// 日期对齐：asOf = 三只基准最后日期中最早的一个；每只 ETF 截到 asOf，最后一根不是 asOf 的算缺失（不把别的日子的状态记成这一天）。
// 完整性：已完整的快照冻结不改；最终快照不完整时退出码 3（工作流照常提交，最后一步失败，数据巡检告警）。
import fs from 'node:fs'
import { ratioTiming, frozenTimingGold as timingGold } from './strategies.mjs'
import { publish } from './publish.mjs'
import {
  EM_KLINE_HOSTS, alignBars, archiveCloses, assertContinuous, assertSegmentComplete, assertShadowPatchable, commonAsOf, eastmoneyUrl, isComplete, mergeShadowPatch, needsProportional,
  parseEastmoney, preciseClosingRow, proportionalFromPair, shouldOverwrite, snapshotExitCode, tencentSegments, tencentSegmentUrl,
} from './sources.mjs'
import { recordParallel } from './lowvol-parallel.mjs'
import { recordY1 } from './y1-parallel.mjs'
import { broadComplete, readBroad, writeBroad } from './broad.mjs'
import { latestReadySession } from '../../lib/trading-calendar.mjs'
import { createTencentMirrors, TENCENT_KLINE_MIRRORS } from '../../lib/cn-quotes-ths.mjs'

const here = new URL('.', import.meta.url).pathname
const universe = JSON.parse(fs.readFileSync(here + 'universe.json', 'utf8'))
// 分红送配表（L-095 冻结，截至 2026-11-27）：决定哪些 ETF 要合成比例复权；拆分比例直接传给 proportionalFromPair
const ADJUST_EVENTS = JSON.parse(fs.readFileSync(here + 'adjust-events.json', 'utf8'))
// 默认写仓库 data-raw；PATCH_SHADOW_ASOF 时必须把 SHADOW_DIR 指到临时目录副本，禁止改仓库快照
const DEFAULT_SHADOW_DIR = 'data-raw/etf-timing-shadow'
const PATCH_ASOF = process.env.PATCH_SHADOW_ASOF || ''
const SHADOW_DIR = PATCH_ASOF ? process.env.SHADOW_DIR : DEFAULT_SHADOW_DIR
if (PATCH_ASOF) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(PATCH_ASOF)) throw new Error('PATCH_SHADOW_ASOF 应为 YYYY-MM-DD')
  if (!SHADOW_DIR || fs.realpathSync(SHADOW_DIR) === fs.realpathSync(DEFAULT_SHADOW_DIR)) {
    throw new Error('PATCH_SHADOW_ASOF 必须设置独立的临时目录 SHADOW_DIR')
  }
  const file = `${SHADOW_DIR}/${PATCH_ASOF}.json`
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('快照须为独立文件副本，不能使用链接')
}
// 存档快照记下的逐日收盘：始终读仓库默认目录（只读），避免临时副本缺历史时误判复权
const ARCHIVE = archiveCloses(fs.existsSync(DEFAULT_SHADOW_DIR)
  ? fs.readdirSync(DEFAULT_SHADOW_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(`${DEFAULT_SHADOW_DIR}/${f}`, 'utf8')))
  : [])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// 整轮抓取的时间预算：GitHub 任务限时 45 分钟，超时被杀会连已取到的一起丢掉，所以到点就停下保存已有结果
const DEADLINE = Date.now() + 25 * 60_000
const overBudget = () => Date.now() > DEADLINE
// 北京时间：15:30 前当天的日线还没收盘（盘中手动或 push 触发时），一律丢掉当天这根，避免用盘中 MACD 记录信号
const now = new Date()
const bj = new Date(now.getTime() + 8 * 3600_000)
const bjToday = bj.toISOString().slice(0, 10)
const beforeClose = bj.getUTCHours() * 60 + bj.getUTCMinutes() < 15 * 60 + 30
// 排程可能迟到到午夜以后。按最近已收盘交易日检查两份产物，不能只看大名单。
const expected = latestReadySession('cn', now, '15:30')
const expectedFile = `${DEFAULT_SHADOW_DIR}/${expected}.json`
const saved = fs.existsSync(expectedFile) ? JSON.parse(fs.readFileSync(expectedFile, 'utf8')) : null
const skipComplete = !PATCH_ASOF && process.env.SKIP_IF_COMPLETE === '1'
const onlyBroad = process.env.BROAD_ONLY === '1' || (skipComplete && saved?.asOf === expected && isComplete(saved))
const broadReady = !PATCH_ASOF && broadComplete(readBroad(), expected)
if (skipComplete && onlyBroad && broadReady) {
  console.log(`${expected} 快照和四宽基均已完整，跳过`)
  process.exit(0)
}
async function getJson(url, headers = {}) {
  if (overBudget()) throw new Error('time budget exceeded')
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`)
  return res.json()
}
const sym = (c) => (/^(5|6)/.test(c) ? 'sh' : 'sz') + c
// 分段交替取数，单个服务返回 HTML 或网络失败时只重取该段。
const mirrors = TENCENT_KLINE_MIRRORS.map((_, i, hosts) =>
  createTencentMirrors([...hosts.slice(i), ...hosts.slice(0, i)])(getJson))
const clean = (list) => list.sort((a, b) => a.date.localeCompare(b.date)).filter((b) => b.open > 0 && b.close > 0 && b.date <= bjToday && !(beforeClose && b.date === bjToday))
// 数据本身有问题（触顶、缺口、两份对不上），不是被拦截：不计入腾讯连续失败次数
const dataIssue = (fn) => { try { return fn() } catch (e) { e.dataIssue = true; throw e } }
// kind：'qfq' 前复权 / 'raw' 不复权。每 2 年一段（约 490 根，腾讯每段上限 640 根），结束日期最多截到北京当天
async function tencentBars(code, kind = 'qfq') {
  const out = new Map()
  for (const [i, [from, to]] of tencentSegments(2010, bjToday).entries()) {
    const url = tencentSegmentUrl(TENCENT_KLINE_MIRRORS[0], sym(code), from, to, bjToday, kind)
    const j = await mirrors[i % mirrors.length](url)
    const d = j?.data?.[sym(code)]
    const rows = (kind === 'raw' ? d?.day : d?.qfqday || d?.day) || []
    dataIssue(() => assertSegmentComplete(rows, from, to))
    if (!beforeClose && to === bjToday && rows.length) {
      rows[rows.length - 1] = dataIssue(() => preciseClosingRow(rows.at(-1), d.qt?.[sym(code)], code, bjToday))
    }
    for (const r of rows) out.set(r[0], { date: r[0], open: +r[1], close: +r[2], high: +r[3], low: +r[4] })
    await sleep(400)
  }
  return dataIssue(() => assertContinuous(clean([...out.values()]), code))
}
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
// 东财：主域名不可达（GitHub 运行器上常见 fetch failed）时依次换同源备用域名
async function eastmoneyBars(code, kind = 'qfq') {
  const errors = []
  for (const host of EM_KLINE_HOSTS) {
    if (overBudget()) break
    try {
      const b = clean(parseEastmoney(await getJson(eastmoneyUrl(code, bjToday, host, kind === 'raw' ? 0 : 1), { 'user-agent': UA, referer: 'https://quote.eastmoney.com/' }), code))
      await sleep(300)
      return b
    } catch (e) { errors.push(`${new URL(host).host} ${String(e.message).slice(0, 40)}`) }
  }
  throw new Error(errors.join(' | ') || 'time budget exceeded')
}
// 同一数据源取前复权；有分红 / 拆分的再取不复权，合成按分红比例复权（只对这些 ETF 多一次请求，控制限流）
async function adjustedBars(code, get) {
  const q = await get(code, 'qfq')
  if (!needsProportional(code, q, { events: ADJUST_EVENTS, archive: ARCHIVE })) return { bars: q, adjust: 'qfq' }
  const raw = await get(code, 'raw')
  const b = proportionalFromPair(raw, q, { splits: ADJUST_EVENTS.splits?.[code] ?? [] })
  dataIssue(() => { if (!b.length || b.at(-1).date !== q.at(-1).date || b.length < q.length * 0.98) throw new Error(`不复权与前复权日期对不上（${b.length}/${q.length}）`) })
  return { bars: b, adjust: 'tr' }
}
// 腾讯连续失败 5 次后认为整轮被拦，后面的直接先走东财，省掉每只的退避等待
let tencentStreak = 0
// want：要求的数据日期（asOf）；给出时截到这一天，最后一根不是这一天的换下一个源，都不行算失败
async function bars(code, want = null) {
  const sources = tencentStreak >= 5 ? [['em', eastmoneyBars], ['tencent', tencentBars]] : [['tencent', tencentBars], ['em', eastmoneyBars]]
  const errors = []
  for (const [src, get] of sources) {
    if (overBudget()) break
    let got = null
    try {
      got = await adjustedBars(code, get)
      const b = alignBars(got.bars, want)
      if (src === 'tencent') tencentStreak = 0
      return { bars: b, src, adjust: got.adjust }
    } catch (e) {
      // 取到了数据、只是没更新到 want，或数据本身有问题：不算被拦截
      if (src === 'tencent') tencentStreak = got || e.dataIssue ? 0 : tencentStreak + 1
      errors.push(`${src}: ${String(e.message).slice(0, 60)}`)
    }
  }
  throw new Error(errors.join('; ') || 'time budget exceeded')
}

// 基准决定择时状态：三只日期不齐时择时会落后一天（腾讯偶尔缺当天这根，2026-11-17 实测 510300），
// 所以基准缺最新交易日时再取东财，用最后日期更新的那份
async function benchBars(code) {
  const first = await bars(code)
  if (first.src !== 'tencent' || first.bars.at(-1).date >= expected) return first
  try {
    const em = await adjustedBars(code, eastmoneyBars)
    if (em.bars.length >= 150 && em.bars.at(-1).date > first.bars.at(-1).date) return { bars: em.bars, src: 'em', adjust: em.adjust }
  } catch { /* 用腾讯那份 */ }
  return first
}
// 基准取不到整轮无法计算：歇一分钟重试，最多 3 次（2026-11-23 一次失败直接退出，当天没有快照）
async function benchWithRetry(code) {
  for (let attempt = 1; ; attempt++) {
    try { return await benchBars(code) } catch (e) {
      if (attempt >= 3 || overBudget()) throw new Error(`基准 ${code} 取不到：${e.message}`)
      console.log(`基准 ${code} 第 ${attempt} 次失败，60 秒后重试：${String(e.message).slice(0, 120)}`)
      await sleep(60000)
    }
  }
}
const bench = [await benchWithRetry('510300'), await benchWithRetry('510880'), await benchWithRetry('159915')]
// 三只基准任何一只缺最新一天，整份记前一天：基准与单只 ETF 都截到同一天
const asOf = commonAsOf(bench.map((x) => x.bars))
if (PATCH_ASOF && asOf !== PATCH_ASOF) throw new Error(`仅可补齐基准共同交易日 ${asOf}，拒绝改写 ${PATCH_ASOF}`)
const [hs300, div, cybEtf] = bench.map((x) => alignBars(x.bars, asOf))
const tHs = ratioTiming(hs300, div), tCyb = ratioTiming(cybEtf, div)
const timing = { hs300Bull: [...tHs.values()].at(-1), cybBull: [...tCyb.values()].at(-1) }
if (!PATCH_ASOF && asOf !== expected) {
  const dates = bench.map((x, i) => ['510300', '510880', '159915'][i] + '=' + x.bars.at(-1).date)
  console.error(`::error::应为 ${expected}，基准日线未对齐（${dates.join('，')}），保留已有文件，等待重试`)
  process.exit(3)
}
const pick = (r) => ({ holding: r.pos.at(-1) === 1, pending: r.pending ?? null, lastSignal: r.lastSignal ?? null })
async function collect(list, into, keptMap) {
  const failed = []
  for (const { code, name } of list) {
    if (overBudget()) { failed.push({ code, name, error: 'time budget exceeded' }); continue }
    try {
      const { bars: b, src, adjust } = await bars(code, asOf)
      keptMap?.set(code, { bars: b, src })
      into.push({ code, name, close: b.at(-1).close, date: b.at(-1).date, src, adjust, hs: pick(timingGold(b, tHs)), cyb: pick(timingGold(b, tCyb)) })
    } catch (e) { failed.push({ code, name, error: e.message.slice(0, 160) }) }
  }
  return failed
}

// PATCH_SHADOW_ASOF：只补同日不完整快照的 missing；必须写临时目录副本，不动仓库、宽基、平行实验、publish
if (PATCH_ASOF) {
  const file = `${SHADOW_DIR}/${PATCH_ASOF}.json`
  const prev = JSON.parse(fs.readFileSync(file, 'utf8'))
  const { missingCodes } = assertShadowPatchable(prev, { asOf, universe, timing, events: ADJUST_EVENTS })
  const nameOf = Object.fromEntries(universe.items.map((u) => [u.code, u.name]))
  const filled = []
  let failed = await collect(missingCodes.map((code) => ({ code, name: nameOf[code] ?? code })), filled, null)
  for (const wait of [60000, 180000]) {
    if (!failed.length || overBudget()) break
    console.log(`PATCH ${failed.length} 只未取到，${wait / 1000} 秒后补抓`)
    await sleep(wait)
    failed = await collect(failed, filled, null)
  }
  const snap = mergeShadowPatch(prev, filled, failed.map(({ code, error }) => ({ code, error })), universe)
  let final = prev
  if (filled.length && shouldOverwrite(prev, snap)) {
    fs.writeFileSync(file, JSON.stringify(snap, null, 1))
    final = snap
  } else {
    console.log(`PATCH 未写入：已有 ${prev.summary?.n} 只，本次合并后 ${snap.summary?.n} 只`)
  }
  console.log(JSON.stringify({
    patch: true, asOf, timing, summary: final.summary, filled: filled.map((x) => x.code),
    stillMissing: final.missing, out: file,
  }))
  const exitCode = snapshotExitCode(final)
  if (exitCode) console.log(`::error::${asOf} 快照仍不完整：${final.missing.length} 只 ETF 行情没取到（候选已保存于临时目录）`)
  process.exit(exitCode)
}

// 作者「我用的规则」第④条：独立检查四宽基，失败不能被大名单的成功掩盖。
// BROAD_ONLY=1 时只做这一步（手动补数据用），不抓冻结名单、不动快照。
if (!skipComplete || !broadReady) {
  try {
    const broad = await writeBroad({
      asOf, bull: tHs, hsBull: timing.hs300Bull,
      have: new Map([['510300', hs300], ['159915', cybEtf]]),
      fetchBars: async code => (await bars(code, asOf)).bars,
    })
    console.log(JSON.stringify({ asOf, broad }))
  } catch (e) { console.log(`::warning::宽基 ETF 状态写入失败：${String(e.message).slice(0, 160)}`) }
}
const broadOk = broadComplete(readBroad(), expected)
if (!broadOk) console.error(`::error::${expected} 四宽基不完整，等待重试`)
if (onlyBroad) process.exit(broadOk ? 0 : 3)
const items = []
// 本次取到的日线（code → { bars, src }），只给 L-062 / L-123 并行记录用；快照内容不受影响
const kept = new Map()
let missing = []
let failed = await collect(universe.items, items, kept)
// 第二、三轮：歇一分钟、再歇三分钟补抓失败的（拦截通常是短时限流）
for (const wait of [60000, 180000]) {
  if (!failed.length || overBudget()) break
  console.log(`${failed.length} 只未取到，${wait / 1000} 秒后补抓`)
  await sleep(wait)
  failed = await collect(failed, items, kept)
}
missing = failed.map(({ code, error }) => ({ code, error }))
items.sort((a, b) => universe.items.findIndex((u) => u.code === a.code) - universe.items.findIndex((u) => u.code === b.code))
const snap = {
  asOf, generatedAt: new Date().toISOString(), universeVersion: universe.version,
  timing,
  summary: { n: items.length, hsHolding: items.filter((x) => x.hs.holding).length, cybHolding: items.filter((x) => x.cyb.holding).length, missing: missing.length },
  // 数据来源：腾讯或东财；adjust = 'tr' 为「不复权 + 前复权」合成的按分红比例复权（2026-11-30 起），'qfq' 为没有分红 / 拆分、前复权即比例复权
  sources: {
    benchmarks: Object.fromEntries(['510300', '510880', '159915'].map((c, i) => [c, bench[i].src])), tencent: items.filter((x) => x.src === 'tencent').length, em: items.filter((x) => x.src === 'em').length,
    adjust: { benchmarks: Object.fromEntries(['510300', '510880', '159915'].map((c, i) => [c, bench[i].adjust])), tr: items.filter((x) => x.adjust === 'tr').length, qfq: items.filter((x) => x.adjust === 'qfq').length },
  },
  items, missing,
  note: '影子运行存档：用于事后检验规则，不是买卖指令。',
}
fs.mkdirSync(SHADOW_DIR, { recursive: true })
const file = `${SHADOW_DIR}/${asOf}.json`
// 同一数据日期重跑（兜底排程、节假日）时：已完整的快照冻结不改；不完整的不用更不完整的结果覆盖
const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
let final = snap
if (shouldOverwrite(prev, snap)) fs.writeFileSync(file, JSON.stringify(snap, null, 1))
else {
  final = prev
  console.log(isComplete(prev) ? `已有完整快照 ${asOf}，不改` : `保留已有快照：已有 ${prev.summary?.n} 只，本次只取到 ${items.length} 只`)
}
console.log(JSON.stringify({ asOf, timing: snap.timing, summary: snap.summary }))
// L-062 并行记录（同一套信号，空仓时改持 512890）：只追加、不回改；2026-12-01 之前只报「未开始」、不写文件。
// 只记录、不判定；这里出错不影响上面的快照与退出码。存档 data-raw/etf-timing-shadow/lowvol/，汇总由 publish() 写进 etf-timing.json 的 lowvolParallel。
try { console.log(JSON.stringify({ lowvolParallel: recordParallel({ asOf, universe: universe.items, kept, bull: tHs }) })) } catch (e) { console.log(`::warning::红利低波并行记录失败：${String(e.message).slice(0, 160)}`) }
// L-123 并行记录（朋友规则 Y1：创业板÷红利择时 + KD10，同一批 ETF、同一份日线；日线本来就带最高 / 最低价，KDJ 直接用）：只追加、不回改；
// 2026-11-30 为基线、之前不写。只记录、不判定；这里出错只告警，不影响上面的快照与退出码。存档 data-raw/etf-timing-shadow/y1/，汇总由 publish() 写进 y1Parallel。
try { console.log(JSON.stringify({ y1Parallel: recordY1({ asOf, universe: universe.items, kept, timingCyb: tCyb, timingHs: tHs }) })) } catch (e) { console.log(`::warning::Y1 并行记录失败：${String(e.message).slice(0, 160)}`) }
console.log(publish())
if (!isComplete(final)) console.log(`::error::${asOf} 快照不完整：${final.missing.length} 只 ETF 行情没取到（已保存；下一次排程会补跑）`)
process.exitCode = snapshotExitCode(final) || (broadOk ? 0 : 3)
