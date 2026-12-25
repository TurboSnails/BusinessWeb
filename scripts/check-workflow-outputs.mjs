// 收盘后批量采集工作流的最后一步：检查各产物文件的观测日期是否已更新到应到交易日，没更新或 status: partial 就让任务失败。
// 规则与清单在 scripts/lib/workflow-outputs.mjs（每日巡检 data-freshness-check.mjs 共用）。
//
// 用法：node scripts/check-workflow-outputs.mjs <workflow> [--failed FILE] [--now ISO] [--root DIR]
//   <workflow>：kpl-tabs | ths-tabs | jixing-tabs | market-mood | ths-mood | cn-market
//   --failed：工作流运行脚本时追加的「脚本 退出码」记录，用来把脚本失败和产物对上（文件不存在视为没有失败）
// 退出码：0 全部已更新（可能有提示）；1 有产物没更新 / partial / 读不到；2 参数错误。
// 设置了 GITHUB_STEP_SUMMARY 时把表格写进 Job summary，并为每个问题输出 ::error / ::warning 注解。
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FAIL_STATUSES, WORKFLOW_OUTPUTS, checkWorkflowOutputs, parseFailedScripts, renderMarkdown } from './lib/workflow-outputs.mjs'
import { buildHistorySnapshot } from './kpl-funds-lib.mjs'

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))

export function parseArgs(argv) {
  const opts = { root: REPO_ROOT }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--failed') opts.failed = argv[++i]
    else if (a === '--now') opts.now = argv[++i]
    else if (a === '--root') opts.root = resolve(argv[++i])
    else rest.push(a)
  }
  opts.workflow = rest[0]
  return opts
}

const escapeAnnotation = text => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

export function annotations(report) {
  const out = []
  for (const it of report.items) {
    if (it.status === 'ok') continue
    const level = it.status === 'warn' ? 'warning' : 'error'
    out.push(`::${level} file=${it.file}::${escapeAnnotation(`${it.label}：${it.detail ?? it.status}（观测 ${it.observed ?? '无'}，应到 ${it.expected ?? report.expected}）`)}`)
  }
  for (const f of report.orphanFailures) out.push(`::warning::${escapeAnnotation(`${f} 失败，清单里没有登记它的产物`)}`)
  return out
}

export function checkKplFundsAvailability(report, root, now, failedScripts) {
  const file = 'public/data/kpl-funds.json'
  const item = report.items.find(it => it.file === file && it.status === 'stale')
  if (!item || failedScripts.has('scripts/kpl-funds.mjs')) return
  try {
    const path = resolve(root, 'data-raw/kpl-funds/history-only/kpl-funds.json')
    const snapshot = JSON.parse(readFileSync(path, 'utf8'))
    const today = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
    if (snapshot.status !== 'complete' || snapshot.asOf < report.expected || snapshot.asOf > today || !snapshot.unavailable?.rankings) return
    // 只在页面可读历史与采集档案、逐日原件三者一致时将旧榜单降为提示。
    const published = JSON.parse(readFileSync(resolve(root, 'public/data/kpl-funds-history.json'), 'utf8'))
    if (published.status !== 'complete' || published.asOf !== snapshot.asOf || !published.unavailable?.rankings ||
        JSON.stringify(published.history) !== JSON.stringify(snapshot.history)) return
    const raw = JSON.parse(readFileSync(resolve(root, `data-raw/kpl-funds/days/${snapshot.asOf}.json`), 'utf8'))
    if (!raw.unavailable?.rankings || JSON.stringify(buildHistorySnapshot(raw.history, snapshot.asOf, raw.capturedAt).history) !== JSON.stringify(snapshot.history)) return
    item.status = 'warn'
    item.detail = `资金历史已更新至 ${snapshot.asOf}；主力资金排行暂不可用，页面单列 ${item.observed} 的存档排行`
    report.failed = report.items.some(it => FAIL_STATUSES.has(it.status))
  } catch { /* 缺新产物或校验失败时，保留原来的陈旧判定 */ }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts.workflow || !WORKFLOW_OUTPUTS[opts.workflow]) {
    console.error(`用法：node scripts/check-workflow-outputs.mjs <${Object.keys(WORKFLOW_OUTPUTS).join('|')}> [--failed FILE] [--now ISO] [--root DIR]`)
    process.exit(2)
  }
  const now = opts.now ? new Date(opts.now) : new Date()
  if (Number.isNaN(now.getTime())) { console.error(`--now 不是有效时间：${opts.now}`); process.exit(2) }
  const failedScripts = opts.failed && existsSync(opts.failed) ? parseFailedScripts(readFileSync(opts.failed, 'utf8')) : new Map()
  const report = checkWorkflowOutputs(opts.workflow, { root: opts.root, now, failedScripts })
  if (opts.workflow === 'kpl-tabs') checkKplFundsAvailability(report, opts.root, now, failedScripts)
  const md = renderMarkdown(report, now)
  console.log(md)
  if (process.env.GITHUB_ACTIONS) for (const line of annotations(report)) console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md)
  process.exit(report.failed ? 1 : 0)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
