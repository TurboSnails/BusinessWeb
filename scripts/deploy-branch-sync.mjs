#!/usr/bin/env node
// 决定是否把 main 快进推到 deploy（Vercel 生产分支）。
// 规则见 docs/data-maintenance.md「部署预算」：含非数据改动立刻推；只有数据时按 DATA_MIN_INTERVAL_MINUTES（默认 60）节流；
// 只允许快进。口径与 scripts/vercel-ignore-build.sh 对齐：public/data、data-raw、未被 src 引用的 docs / *.md 算「数据」；
// 另加机器人产物 src/data/companyMarketSnapshot.json。
import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 与 vercel-ignore-build.sh 相同：扫 src 里字面引用的 docs/ 路径（.md?raw、.json 等）。 */
export function listBundledDocs(root = ROOT) {
  const src = join(root, 'src')
  const out = new Set()
  const walk = (dir) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) { walk(p); continue }
      if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name)) continue
      let text
      try { text = readFileSync(p, 'utf8') } catch { continue }
      for (const m of text.matchAll(/docs\/[^'"`?]+/g)) out.add(m[0])
    }
  }
  walk(src)
  return [...out].sort()
}

/**
 * 路径是否算「只数据 / 不影响页面」——节流而不是立刻推。
 * bundledDocs：src 直接引用的 docs 文件；改这些会进构建产物，视为非数据。
 */
export function isDataPath(path, { bundledDocs = [] } = {}) {
  const p = path.replace(/^\.\//, '')
  // public/research/：研究页静态 JSON / Markdown，前端运行时 fetch，不进 JS 包（与 public/data 同类）
  if (p.startsWith('public/data/') || p.startsWith('public/research/') || p.startsWith('data-raw/')) return true
  if (p === 'src/data/companyMarketSnapshot.json') return true
  const bundled = new Set(bundledDocs)
  if (p.startsWith('docs/')) return !bundled.has(p)
  if (/\.md$/i.test(p)) return !bundled.has(p)
  return false
}

/**
 * @param {{
 *   deploySha: string,
 *   mainSha: string,
 *   changedFiles: string[],
 *   deployUpdatedAt: Date | number,
 *   now: Date | number,
 *   dataMinIntervalMinutes?: number,
 *   force?: boolean,
 *   mainIsDescendantOfDeploy: boolean,
 *   bundledDocs?: string[],
 * }} input
 * @returns {{ action: 'push' | 'skip' | 'error', reason: string, nextEarliestAt?: Date }}
 */
export function decideDeploySync({
  deploySha,
  mainSha,
  changedFiles,
  deployUpdatedAt,
  now,
  dataMinIntervalMinutes = 60,
  force = false,
  mainIsDescendantOfDeploy,
  bundledDocs = [],
}) {
  if (!deploySha || !mainSha) {
    return { action: 'error', reason: '缺少 deploy 或 main 的提交 SHA' }
  }
  if (!mainIsDescendantOfDeploy) {
    return {
      action: 'error',
      reason: 'deploy 不是 main 的祖先（非快进）。请人工：git fetch origin && git log --oneline origin/deploy..origin/main && git log --oneline origin/main..origin/deploy；修好历史后用 workflow_dispatch force 或手动快进推送，不要强推。',
    }
  }
  if (deploySha === mainSha) {
    return { action: 'skip', reason: 'main 不领先 deploy，无需推送' }
  }
  if (force) {
    return { action: 'push', reason: 'force：忽略数据间隔，立即推送' }
  }
  const files = changedFiles.filter(Boolean)
  const nonData = files.filter((f) => !isDataPath(f, { bundledDocs }))
  if (nonData.length) {
    return { action: 'push', reason: `含非数据文件（例：${nonData.slice(0, 5).join(', ')}），立即推送` }
  }
  const deployMs = deployUpdatedAt instanceof Date ? deployUpdatedAt.getTime() : Number(deployUpdatedAt)
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  const intervalMs = Math.max(0, Number(dataMinIntervalMinutes) || 0) * 60_000
  const elapsed = nowMs - deployMs
  if (elapsed >= intervalMs) {
    return { action: 'push', reason: `只有数据改动，且距 deploy 上次更新已满 ${dataMinIntervalMinutes} 分钟` }
  }
  const nextEarliestAt = new Date(deployMs + intervalMs)
  return {
    action: 'skip',
    reason: `只有数据改动，距 deploy 上次更新不足 ${dataMinIntervalMinutes} 分钟；下次最早 ${nextEarliestAt.toISOString()}`,
    nextEarliestAt,
  }
}

const git = (args, cwd = process.cwd()) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 24 }).trim()

const tryGit = (args, cwd = process.cwd()) => {
  try { return git(args, cwd) } catch { return null }
}

/**
 * 在已 fetch 过 deploy 的仓库里决策。
 * @returns {{ exitCode: number, decision: object, mainSha?: string, deploySha?: string, deployMissing?: boolean }}
 */
export function evaluateRepo({
  cwd = process.cwd(),
  deployRef = 'origin/deploy',
  mainRef = 'HEAD',
  force = false,
  dataMinIntervalMinutes = (() => {
    const raw = process.env.DATA_MIN_INTERVAL_MINUTES
    const n = raw === undefined || raw === '' ? 60 : Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : 60
  })(),
  now = new Date(),
  bundledDocs,
} = {}) {
  const deployExists = tryGit(['rev-parse', '--verify', deployRef], cwd)
  if (!deployExists) {
    const reason = `分支 ${deployRef} 不存在。请协调者首次创建：git branch deploy <main头> && git push -u origin deploy；然后在 Vercel 把 Production Branch 设为 deploy。本工作流退出 0，不推送。`
    return { exitCode: 0, decision: { action: 'skip', reason }, deployMissing: true }
  }
  const deploySha = git(['rev-parse', deployRef], cwd)
  const mainSha = git(['rev-parse', mainRef], cwd)
  const mergeBase = tryGit(['merge-base', deploySha, mainSha], cwd)
  const mainIsDescendantOfDeploy = mergeBase === deploySha
  const changedFiles = mainIsDescendantOfDeploy && deploySha !== mainSha
    ? git(['diff', '--name-only', deploySha, mainSha], cwd).split('\n').filter(Boolean)
    : []
  const committerUnix = Number(git(['show', '-s', '--format=%ct', deploySha], cwd))
  const deployUpdatedAt = new Date(committerUnix * 1000)
  const docs = bundledDocs ?? listBundledDocs(cwd)
  const decision = decideDeploySync({
    deploySha,
    mainSha,
    changedFiles,
    deployUpdatedAt,
    now,
    dataMinIntervalMinutes,
    force: Boolean(force),
    mainIsDescendantOfDeploy,
    bundledDocs: docs,
  })
  const exitCode = decision.action === 'error' ? 2 : 0
  return { exitCode, decision, mainSha, deploySha, deployMissing: false, changedFiles, deployUpdatedAt }
}

function writeGithubOutput(fields) {
  const file = process.env.GITHUB_OUTPUT
  if (!file) return
  const body = Object.entries(fields)
    .map(([k, v]) => `${k}=${String(v ?? '').replace(/\n/g, ' ')}`)
    .join('\n') + '\n'
  appendFileSync(file, body)
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const force = process.argv.includes('--force')
    || process.env.FORCE === '1'
    || process.env.FORCE === 'true'
  const result = evaluateRepo({ force })
  const { decision, mainSha, deploySha, deployMissing, exitCode, deployUpdatedAt, changedFiles } = result
  console.log(JSON.stringify({
    deploySha: deploySha ?? null,
    mainSha: mainSha ?? null,
    deployUpdatedAt: deployUpdatedAt?.toISOString?.() ?? null,
    changedCount: changedFiles?.length ?? 0,
    action: decision.action,
    reason: decision.reason,
    nextEarliestAt: decision.nextEarliestAt?.toISOString?.() ?? null,
    deployMissing: Boolean(deployMissing),
  }, null, 2))
  if (decision.action === 'error') console.error(decision.reason)
  else console.log(decision.reason)
  writeGithubOutput({
    action: decision.action,
    reason: decision.reason,
    main_sha: mainSha ?? '',
    deploy_sha: deploySha ?? '',
    deploy_missing: deployMissing ? 'true' : 'false',
    should_push: decision.action === 'push' ? 'true' : 'false',
  })
  process.exit(exitCode)
}
