// L-053 冻结前诊断：只看数据覆盖、日历对齐、事件计数与信号（利率上行月）计数。
// 纪律：不计算任何候选或基准的收益、波动、夏普、回撤。不读取接口里的 change / changePct 字段；收盘价只用于
//   ① 判断「是否存在、是否 > 0、是否与前一日完全相同（停更检查，只计数）」；
//   ② 对基准 H00300 跑与 SCOPE 第五节相同的 20% 交替峰谷规则，取「谷底确认日」（只数事件与日期，不输出任何深度以外的统计；深度已在 counts.json 中公开）。
// 用法：node docs/research/lowvol-core-cn-2026-11-28/count.mjs  → 写出同目录 count-results.json，并改写 data-raw/lowvol-core-cn/SOURCES.md 第 7 节
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const RAW = `${ROOT}/data-raw/lowvol-core-cn/raw/prereg`
const START = '20041128', END = '20261128'
const W = {
  W1: ['2014-01-02', '2023-10-31'],
  W1a: ['2014-01-02', '2018-12-28'],
  W1b: ['2019-01-02', '2023-10-31'],
  W2: ['2023-11-01', '2026-11-27'],
  E1: ['2006-01-04', '2013-12-18'],
}
const CODES = ['H20269', 'H30269', 'H00300', '000300', 'N00300', 'H00906', 'H00985', 'H20955', 'H20740', 'H20782', 'H00803', 'H00922', 'H00015', '399986', 'H00951']
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const iso = (t) => `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`

const manifest = JSON.parse(fs.readFileSync(`${RAW}/manifest.json`, 'utf8'))
const files = {}
const series = {}
const fakeRows = {}
for (const c of CODES) {
  const f = `perf-${c}-${START}-${END}.json`
  const buf = fs.readFileSync(`${RAW}/${f}`)
  const m = manifest.find((x) => x.file === f)
  if (!m || m.sha256 !== sha(buf)) throw new Error(`${f} SHA-256 与 manifest 不符`)
  files[c] = { file: f, sha256: m.sha256, fetchedAt: m.fetchedAt, url: m.url, bytes: m.bytes }
  const data = JSON.parse(buf).data
  const rows = new Map()
  let dup = 0, nonpos = 0
  fakeRows[c] = []
  for (const r of data) {
    if (r.tradeDate === START) { fakeRows[c].push(iso(r.tradeDate)); continue } // 接口在查询起始日补的假行
    if (!(r.close > 0)) { nonpos++; continue }
    const d = iso(r.tradeDate)
    if (rows.has(d)) dup++
    rows.set(d, r.close)
  }
  const ds = [...rows.keys()].sort()
  series[c] = { dates: ds, close: rows, dup, nonpos }
}

const inWin = (ds, [a, b]) => ds.filter((d) => d >= a && d <= b)
const ref = series.H00300.dates
const out = { note: '只看覆盖、日历、事件与信号计数；没有计算任何候选或基准的收益、波动、夏普、回撤。', files, coverage: {}, calendar: {}, stale: {}, windows: {} }

for (const c of CODES) {
  const s = series[c]
  // 日历间隔 > 10 个自然日的缺口（春节、国庆最长约 9–10 天）
  const gaps = []
  for (let i = 1; i < s.dates.length; i++) {
    const g = (Date.parse(s.dates[i]) - Date.parse(s.dates[i - 1])) / 864e5
    if (g > 10) gaps.push([s.dates[i - 1], s.dates[i], g])
  }
  out.coverage[c] = { first: s.dates[0], last: s.dates.at(-1), rows: s.dates.length, duplicates: s.dup, nonPositive: s.nonpos, fakeRowsDropped: fakeRows[c], gapsOver10d: gaps }
  // 与 H00300 的日历差异（各窗口）
  const cal = {}
  for (const [k, w] of Object.entries(W)) {
    const a = new Set(inWin(s.dates, w)), b = new Set(inWin(ref, w))
    cal[k] = { rows: a.size, refRows: b.size, missingVsH00300: [...b].filter((d) => !a.has(d)), extraVsH00300: [...a].filter((d) => !b.has(d)) }
  }
  out.calendar[c] = cal
  // 停更检查：W1 内收盘与前一交易日完全相同的天数（只计数）
  const w1 = inWin(s.dates, W.W1)
  let same = 0, run = 0, maxRun = 0
  const sameDates = []
  for (let i = 1; i < w1.length; i++) {
    if (s.close.get(w1[i]) === s.close.get(w1[i - 1])) { same++; run++; maxRun = Math.max(maxRun, run); sameDates.push(w1[i]) } else run = 0
  }
  out.stale[c] = { W1identicalCloses: same, W1maxRun: maxRun, dates: sameDates }
}

// 窗口交易日数与月末（C2 再平衡日）个数——按 PREREG 第三节规定的 000300 价格版日历（v1 改正：v0 按 H00300 日历计数，多算了 2018-06-18）；H00300 日历的天数并列
const cal300 = series['000300'].dates
for (const [k, w] of Object.entries(W)) {
  const ds = inWin(cal300, w)
  const monthEnds = ds.filter((d, i) => i === ds.length - 1 || ds[i + 1].slice(0, 7) !== d.slice(0, 7))
  out.windows[k] = { calendar: '000300', from: ds[0], to: ds.at(-1), tradingDays: ds.length, monthEnds: monthEnds.length, tradingDaysOnH00300Calendar: inWin(ref, w).length }
}
// 残差循环平移的 K（k = 250, 271, …, ≤ N − 250）
out.windows.W1.placeboK = Math.floor((out.windows.W1.tradingDays - 500) / 21) + 1

// 回填：候选发布日与各窗口的关系
const info = (c) => JSON.parse(fs.readFileSync(`${ROOT}/data-raw/lowvol-core-cn/raw/info-${c}.json`, 'utf8')).data
const pub = info('H30269').publishDate
out.backfill = { H30269: { basicDate: info('H30269').basicDate, publishDate: pub }, H20269: { basicDate: info('H20269').basicDate, publishDate: info('H20269').publishDate } }
for (const [k, w] of Object.entries(W)) {
  const ds = inWin(series.H20269.dates, w)
  out.backfill[k] = { days: ds.length, preLaunchDays: ds.filter((d) => d < pub).length }
}
out.backfill.N00300 = { publishDate: info('N00300').publishDate }

// 20% 交替峰谷（与 SCOPE count.py 相同），对 H00300 全史；额外记录谷底确认日（自谷底反弹 ≥ 20% 的首日）
function zigzag(ds, cl, th = 0.2) {
  const eps = []
  let state = 'bull', hiD = ds[0], hi = cl.get(ds[0]), loD = ds[0], lo = hi, peak = null
  for (const d of ds) {
    const c = cl.get(d)
    if (state === 'bull') {
      if (c > hi) { hiD = d; hi = c }
      if (c <= hi * (1 - th)) { state = 'bear'; peak = [hiD, hi]; loD = d; lo = c }
    } else {
      if (c < lo) { loD = d; lo = c }
      if (c >= lo * (1 + th)) { eps.push({ peak: peak[0], trough: loD, confirmedOn: d }); state = 'bull'; hiD = d; hi = c }
    }
  }
  if (state === 'bear') eps.push({ peak: peak[0], trough: loD, confirmedOn: null })
  return eps
}
const h = series.H00300
const h300 = h.dates.filter((d) => d >= '2004-12-31')
const eps = zigzag(h300, h.close)
// 与 SCOPE counts.json 的分段逐一核对（峰、谷日期）
const scope = JSON.parse(fs.readFileSync(`${HERE}/counts.json`, 'utf8')).series.H00300.zigzag20
const scopeMatch = scope.length === eps.length && scope.every((e, i) => e.peak === eps[i].peak && e.trough === eps[i].trough)
out.episodes = { rule: '20% 交替峰谷，H00300 日收盘，2004-12-31 起', matchesScopeCounts: scopeMatch, list: eps.map((e) => ({ ...e, depthFromCountsJson: scope.find((s) => s.peak === e.peak)?.depth ?? null })) }

// 各窗口里用于 L 的大跌段（PREREG 第六节）：峰值日在窗口内、谷底日在窗口内为完整；谷底在窗口后的截到窗口末日；峰值在窗口前的不计
const segs = (w) => eps.filter((e) => e.peak >= w[0] && e.peak <= w[1]).map((e) => {
  const end = e.trough <= w[1] ? e.trough : w[1]
  return { peak: e.peak, end, complete: e.trough <= w[1] && e.confirmedOn !== null && e.confirmedOn <= w[1], truncated: e.trough > w[1] }
})
out.lSegments = { W1: segs(W.W1), W1a: segs(W.W1a), W1b: segs(W.W1b), W2: segs(W.W2), E1: segs(W.E1), straddlingW1Start: eps.filter((e) => e.peak < W.W1[0] && e.trough >= W.W1[0]).map((e) => ({ peak: e.peak, trough: e.trough })) }

// 前推需要多久：从每个月初出发，「峰值日 ≥ 出发日」的第 1 / 第 2 段谷底确认日距出发日的月数（只用历史事件日期；出发时若处在熊市，进行中的那段不计）
const wait = []
for (let y = 2005; y <= 2024; y++) for (let mo = 1; mo <= 12; mo++) {
  const s = `${y}-${String(mo).padStart(2, '0')}-01`
  const q = eps.filter((e) => e.peak >= s && e.confirmedOn)
  const months = (d) => d ? Math.round(((Date.parse(d) - Date.parse(s)) / 864e5 / 30.4375) * 10) / 10 : null
  wait.push({ start: s, first: months(q[0]?.confirmedOn), second: months(q[1]?.confirmedOn) })
}
const pct = (arr, p) => { const a = arr.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null }
const sec = wait.map((w) => w.second)
const post = wait.filter((w) => w.start >= '2014-01-01').map((w) => w.second)
out.forwardWait = {
  note: '出发月 2005-01 至 2024-12；第 2 段谷底确认的等待月数。2013 年后的出发月样本有右删失（2026-11 前未见第 2 段则记 null）。',
  allStarts: { n: sec.length, missing: sec.filter((x) => x == null).length, median: pct(sec, 0.5), p75: pct(sec, 0.75), p90: pct(sec, 0.9), max: Math.max(...sec.filter((x) => x != null)) },
  startsFrom2014: { n: post.length, missing: post.filter((x) => x == null).length, median: pct(post, 0.5), p75: pct(post, 0.75), max: Math.max(...post.filter((x) => x != null)) },
  within60m: sec.filter((x) => x != null && x <= 60).length, within120m: sec.filter((x) => x != null && x <= 120).length,
}

// 10 年国债（L-057 冻结快照，东财）：W1 内有值月末数、利率上行月个数（只数信号）
const BOND = `${ROOT}/data-raw/erp-timing-cn/raw/em_bond_10y.json`
const bbuf = fs.readFileSync(BOND)
if (sha(bbuf) !== '7a110108b52a08e87d61b2ff938c31794262ddd35ab5a9d822cfa4d65d8874c8') throw new Error('em_bond_10y.json SHA-256 不符')
const bj = JSON.parse(bbuf)
const i10 = bj.columns.indexOf('中国国债收益率10年')
const y = new Map(bj.rows.filter((r) => r[i10] != null).map((r) => [r[0].slice(0, 10), r[i10]]))
const me = (w) => { const ds = inWin(ref, w); return ds.filter((d, i) => i === ds.length - 1 || ds[i + 1].slice(0, 7) !== d.slice(0, 7)) }
const lastY = (d) => { let best = null; for (const [k, v] of y) if (k <= d && (!best || k > best[0])) best = [k, v]; return best }
const w1me = [lastY('2013-12-31'), ...me(W.W1).map(lastY)]
let up = 0, down = 0, flat = 0, stale = 0
for (let i = 1; i < w1me.length; i++) {
  const [k0, v0] = w1me[i - 1], [k1, v1] = w1me[i]
  if (k1 === k0) stale++
  if (v1 > v0) up++; else if (v1 < v0) down++; else flat++
}
out.rates = { source: 'data-raw/erp-timing-cn/raw/em_bond_10y.json（L-057 冻结快照，SHA-256 7a110108…）', W1months: w1me.length - 1, rateUpMonths: up, rateDownMonths: down, flat, monthEndsWithoutNewValue: stale, y10_2013_12: w1me[0], y10_2023_10: w1me.at(-1) }

// 前推冻结摘录（PREREG 第九节 (b)）：冻结快照中 2026-11 的四个收盘（000300 日历；全收益只取 000300 有收盘的日子），供执行环境做上线核对与重叠日修订比对。只抽取，不计算。
const FW_CODES = ['H20269', 'H30269', 'H00300', '000300']
const nov = series['000300'].dates.filter((d) => d >= '2026-11-01' && d <= '2026-11-27')
const frozen = {
  note: 'L-053 前推冻结摘录：冻结快照（data-raw/lowvol-core-cn/raw/prereg/，不入库）中 2026-11-02 至 2026-11-27 的收盘，只抽取、不计算。前推峰谷规则在 2026-11-30 收盘重启（PREREG 第九节 (c)），不需要更早的状态；2026-11-30 收盘在首次写入时取得，写入首行 base_closes。',
  source: Object.fromEntries(FW_CODES.map((c) => [c, { file: files[c].file, sha256: files[c].sha256 }])),
  dates: nov,
  closes: Object.fromEntries(FW_CODES.map((c) => [c, nov.map((d) => series[c].close.get(d) ?? null)])),
}
fs.writeFileSync(`${HERE}/frozen-window.json`, JSON.stringify(frozen, null, 1) + '\n')
out.frozenWindow = { file: 'docs/research/lowvol-core-cn-2026-11-28/frozen-window.json', sha256: sha(fs.readFileSync(`${HERE}/frozen-window.json`)), days: nov.length }

// 编制方案（v1 补查）：中证官网 index-details-data 只提供现行版本
const METH = `${RAW}/H30269_Index_Methodology_cn.pdf`
if (fs.existsSync(METH)) out.methodology = { file: 'raw/prereg/H30269_Index_Methodology_cn.pdf', url: 'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/indices/detail/files/zh_CN/H30269_Index_Methodology_cn.pdf', sha256: sha(fs.readFileSync(METH)), version: 'V1.1（2020 年 12 月更新）', note: '官网只提供现行版本，未提供修订记录与旧版本' }

fs.writeFileSync(`${HERE}/count-results.json`, JSON.stringify(out, null, 1))

// SOURCES.md 第 7 节（幂等改写）
const SRC = `${ROOT}/data-raw/lowvol-core-cn/SOURCES.md`
const A = '<!-- L053-PREREG-START -->', B = '<!-- L053-PREREG-END -->'
const lines = [A, '', '## 7. 预注册取数（L-053，2026-11-28；全史单次请求）', '',
  '脚本 `docs/research/lowvol-core-cn-2026-11-28/fetch.mjs`（照 L-056 做法：间隔 4.5 秒、403 停 180 秒重试一次），原始响应在 `raw/prereg/`（已被 .gitignore 的 `data-raw/lowvol-core-cn/raw/` 覆盖，不入库）。查询区间 2004-11-28 至 2026-11-28；接口在起始日 2004-11-28（周日）补一行假行，`count.mjs` 剔除。下表行数为剔除假行后 `close > 0` 的行数。**本节文件是 L-053 冻结输入**，回测执行器须先校验 SHA-256。', '',
  '| 代码 | 用途 | 文件 | 取数时间（UTC） | 行数 | 起 | 止 | SHA-256 |', '|---|---|---|---|---:|---|---|---|']
const ROLE = { H20269: '候选（主）', H30269: '候选价格版（τ 扣减）', H00300: '基准（主）', '000300': '基准价格版（τ 扣减）', N00300: '报告：沪深 300 净收益', H00906: '报告：对照基准', H00985: '报告：对照基准', H20955: '探索', H20740: '探索', H20782: '探索', H00803: '探索', H00922: '探索（已用，L-004）', H00015: '探索', '399986': '探索：中证银行（价格版）', H00951: '探索 E3：沪深 300 银行全收益' }
for (const c of CODES) {
  const cv = out.coverage[c]
  lines.push(`| ${c} | ${ROLE[c]} | \`${files[c].file}\` | ${files[c].fetchedAt.slice(0, 19)} | ${cv.rows} | ${cv.first} | ${cv.last} | \`${files[c].sha256}\` |`)
}
lines.push('', '**v1 补充（2026-11-28）**：① 中证银行全收益代码：试过 `H20986`（实为「中证金融科技主题全收益」）、`H09986`（无此代码），列表检索「银行」返回 76 条，其中没有 399986 的全收益版；改用 **沪深 300 银行全收益 H00951**（基日 2004-12-31，发布 2009-10-28，W1 内无回填）作 E3 主口径，`raw/prereg/info-H00951.json`；399986 价格版保留作对照。② H30269 编制方案：`index-details-data?fileLang=2&indexCode=H30269` 只给出现行版本 `H30269_Index_Methodology_cn.pdf`（V1.1，2020 年 12 月更新；存 `raw/prereg/`，SHA-256 `' + (out.methodology?.sha256 ?? '—') + '`），没有修订记录与旧版本。③ 中证官方 N00300 的扣税细则未在基础资料中找到（`indexCnDesc` 为空），τ = 5% 的依据见 PREREG 第三节。', '', `\`raw/prereg/info-399986.json\`：中证银行基础资料（基日 2004-12-31，发布 2013-07-15）。\`raw/prereg/manifest.json\` SHA-256：\`${sha(fs.readFileSync(`${RAW}/manifest.json`))}\`。利率报告项另用 L-057 的冻结快照 \`data-raw/erp-timing-cn/raw/em_bond_10y.json\`（SHA-256 \`7a110108b52a08e87d61b2ff938c31794262ddd35ab5a9d822cfa4d65d8874c8\`）。`, '', B)
let src = fs.readFileSync(SRC, 'utf8')
const block = lines.join('\n')
src = src.includes(A) ? src.replace(new RegExp(`${A}[\\s\\S]*?${B}`), block) : src.trimEnd() + '\n\n' + block + '\n'
fs.writeFileSync(SRC, src)
console.log(JSON.stringify({ windows: out.windows, backfill: out.backfill, episodesMatchScope: scopeMatch, lSegments: out.lSegments, forwardWait: out.forwardWait, rates: out.rates }, null, 1))
for (const c of CODES) {
  const cal = out.calendar[c]
  console.log(c, out.coverage[c].first, out.coverage[c].last, out.coverage[c].rows, 'dup', out.coverage[c].duplicates, 'gaps', out.coverage[c].gapsOver10d.length, 'stale', out.stale[c].W1identicalCloses, out.stale[c].W1maxRun,
    Object.entries(cal).map(([k, v]) => `${k}:-${v.missingVsH00300.length}/+${v.extraVsH00300.length}`).join(' '))
}
