// 东财五个股池（涨停 / 炸板 / 跌停 / 昨日涨停 / 次新股）当天原始响应存档：data-raw/em-pools/YYYY-MM-DD.json。
// 每日分析工作流（.github/workflows/daily-analysis-snapshot.yml，收盘后链条最前）第一步运行并提交；下游各页签脚本经
// scripts/lib/em-pools.mjs 的 createPoolLoader 直接读存档，不再各自请求（docs/TODO-投资工具优化.md 3.5）。
//
// 目标日 = 截至此刻最近一个已收盘（北京 15:05 后）的 A 股交易日；GitHub 排程迟到到次日凌晨时仍是上一交易日，
// 东财在下一交易日开盘前都还返回它。存档已完整就不再请求；缺哪个池补哪个。
// 用法：node scripts/em-pools-archive.mjs [--date YYYY-MM-DD] [--probe]
//   --probe：只取涨停池验证固定 ut 参数与接口可用（不写文件），失败退出码 1。
// 取数失败只报错退出码 1（工作流里这一步失败只打 warning，不影响每日分析归档）。
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { latestReadySession } from './lib/trading-calendar.mjs'
import { ALL_KINDS, POOL_KINDS, archivedBody, fetchPoolBody, readPoolArchive, writePoolArchive } from './lib/em-pools.mjs'

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function getJson(url, { headers = {} } = {}, attempts = 3) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      if (attempt >= attempts - 1) throw e
      await sleep(2000 * (attempt + 1))
    }
  }
}

/** 取齐目标日的五个池并写存档。返回 { date, complete, fetched[], failed[{kind, error}] } */
export async function archivePools({ date, root = '.', get = getJson, now = new Date() }) {
  const archive = readPoolArchive(date, { root })
  const missing = ALL_KINDS.filter(kind => !archivedBody(archive, kind, date))
  const entries = {}, failed = []
  for (const kind of missing) {
    try { entries[kind] = { ...(await fetchPoolBody(kind, date, { get })), fetchedAt: new Date().toISOString() } } catch (e) { failed.push({ kind, error: e.message }) }
  }
  const written = Object.keys(entries).length ? writePoolArchive(date, entries, { root, now }) : archive
  return { date, complete: Boolean(written?.complete), fetched: Object.keys(entries), failed, counts: written?.counts ?? {} }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isMain) {
  const args = process.argv.slice(2)
  const date = args.includes('--date') ? args[args.indexOf('--date') + 1] : (process.env.DATE || latestReadySession('cn', new Date(), '15:05'))
  if (args.includes('--probe')) {
    try {
      const { body } = await fetchPoolBody('zt', date, { get: getJson })
      console.log(`东财股池探测正常：${date} 涨停 ${body.data.tc} 家`)
    } catch (e) {
      console.error(`东财股池探测失败（固定 ut 参数可能已换，见 scripts/lib/eastmoney.mjs）：${e.message}`)
      process.exitCode = 1
    }
  } else {
    const r = await archivePools({ date })
    const counts = Object.entries(r.counts).map(([k, n]) => `${POOL_KINDS[k].label} ${n}`).join('、')
    console.log(`${date} 股池存档${r.complete ? '完整' : '不完整'}；本次取 ${r.fetched.length ? r.fetched.join('、') : '无（已有存档）'}；${counts}`)
    for (const f of r.failed) console.error(`${POOL_KINDS[f.kind].label}：${f.error}`)
    if (!r.complete) process.exitCode = 1
  }
}
