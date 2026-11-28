// L-053 预注册取数：中证指数官网公开接口（无需密钥），2004-11-28（周日，便于识别「查询起始日假行」）至 2026-11-28（周六；接口 endDate 不含当天，实际到 2026-11-27）
// 单次请求取全史（实测 H00300 一次返回 5,322 行，含假行）。照 L-056 fetch.mjs 的做法：只下载并记录行数 / 日期 / SHA-256，不计算任何收益、波动、回撤。
// 注意：接口返回里带有 change / changePct 字段（日涨跌），本脚本与 count.mjs 都不读取这两个字段。
// 限速：每次请求间隔 ≥ 4.5 秒；遇到 403 / 非 JSON 停 180 秒重试一次，仍失败则停止整批（可重复运行，已有有效文件跳过）。
// 用法：node docs/research/lowvol-core-cn-2026-11-28/fetch.mjs [输出目录，默认 data-raw/lowvol-core-cn/raw/prereg]
// 输出目录在 .gitignore 的 data-raw/lowvol-core-cn/raw/ 之下，原始响应不入库；SHA-256 由 count.mjs 汇总写入 data-raw/lowvol-core-cn/SOURCES.md 第 7 节。
import fs from 'node:fs'
import crypto from 'node:crypto'

const OUT = process.argv[2] || 'data-raw/lowvol-core-cn/raw/prereg'
fs.mkdirSync(OUT, { recursive: true })
const PACE = 4500
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 主判定：候选全收益 H20269、其价格版 H30269（红利税扣减 τ 要用「全收益 − 价格」）、基准 H00300 与价格版 000300（同上）
export const PRIMARY = ['H20269', 'H30269', 'H00300', '000300']
// 只报告：沪深 300 净收益 N00300（中证官方扣税口径，对照 τ 扣减）、对照基准中证 800 / 中证全指全收益
export const REPORT = ['N00300', 'H00906', 'H00985']
// 探索（只报告，不能据此采用）：红利低波 100、300 红利低波、500 行业中性低波、300 波动率加权、中证红利、上证红利（全收益版）；
// 中证银行 399986（价格版，其全收益代码未查到）；沪深 300 银行全收益 H00951（v1 补查到，E3 主口径）
export const EXPLORE = ['H20955', 'H20740', 'H20782', 'H00803', 'H00922', 'H00015', '399986', 'H00951']
const START = '20041128', END = '20261128'

const perf = (code, s = START, e = END) => ({ file: `perf-${code}-${s}-${e}.json`, url: `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=${s}&endDate=${e}` })
const info = (code) => ({ file: `info-${code}.json`, url: `https://www.csindex.com.cn/csindex-home/indexInfo/index-basic-info/${code}` })

const JOBS = [...PRIMARY, ...REPORT, ...EXPLORE].map((c) => perf(c)).concat([info('399986'), info('H00951')])

const MAN = `${OUT}/manifest.json`
const man = fs.existsSync(MAN) ? JSON.parse(fs.readFileSync(MAN, 'utf8')) : []
const byFile = new Map(man.map((m) => [m.file, m]))
const valid = (p) => { try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return j && j.data != null } catch { return false } }

function describe(buf) {
  const j = JSON.parse(buf)
  if (!Array.isArray(j.data)) return { rows: null, start: null, end: null }
  const ds = j.data.filter((r) => r.close > 0).map((r) => r.tradeDate).sort()
  return { rows: ds.length, start: ds[0] ?? null, end: ds.at(-1) ?? null }
}

let first = true
for (const job of JOBS) {
  const p = `${OUT}/${job.file}`
  if (byFile.has(job.file) && valid(p)) continue
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!first) await sleep(PACE)
    first = false
    let status = 0, buf = null
    try {
      const res = await fetch(job.url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(120000) })
      status = res.status
      buf = Buffer.from(await res.arrayBuffer())
    } catch (e) { status = 'ERR ' + e.message.slice(0, 60) }
    let ok = status === 200 && buf
    if (ok) { try { const j = JSON.parse(buf); ok = j && j.data != null } catch { ok = false } }
    if (ok) {
      fs.writeFileSync(p, buf)
      const m = { ...job, http: 200, fetchedAt: new Date().toISOString(), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), ...describe(buf) }
      byFile.set(job.file, m)
      fs.writeFileSync(MAN, JSON.stringify([...byFile.values()], null, 1))
      console.log(job.file, 200, m.rows ?? '—', m.start ?? '', m.end ?? '')
      break
    }
    console.log(job.file, status, attempt === 0 ? '→ 停 180 秒重试' : '→ 停止整批')
    if (attempt === 0) await sleep(180000)
    else { fs.writeFileSync(MAN, JSON.stringify([...byFile.values()], null, 1)); process.exit(2) }
  }
}
console.log('完成', byFile.size, '个文件')
