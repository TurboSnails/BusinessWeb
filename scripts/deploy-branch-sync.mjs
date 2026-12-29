#!/usr/bin/env node
// 决定是否把 main 快进推到 deploy（Vercel 生产分支），以及推到哪个提交。
// 规则见 docs/data-maintenance.md「部署预算」：只推「main 上最近一个检查通过的提交」；含非数据改动立刻推；
// 只有数据时按 DATA_MIN_INTERVAL_MINUTES（默认 60）节流；只允许快进。GitHub 接口不可用时不推，等下次再试。口径与 scripts/vercel-ignore-build.sh 对齐：public/data、data-raw、未被 src 引用的 docs / *.md 算「数据」；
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

/** 构建脚本直接读的 docs 文件（build-research-registry.mjs），与 vercel-ignore-build.sh 同一份清单 */
const BUILD_INPUT_DOCS = ['docs/research/LEDGER.md', 'docs/research/short-term-studies.csv']

/**
 * 路径是否算「只数据 / 不影响页面」——节流而不是立刻推。
 * bundledDocs：src 直接引用的 docs 文件；改这些会进构建产物，视为非数据。
 */
export function isDataPath(path, { bundledDocs = [] } = {}) {
  const p = path.replace(/^\.\//, '')
  // public/research/：研究页静态 JSON / Markdown，前端运行时 fetch，不进 JS 包（与 public/data 同类）
  if (p.startsWith('public/data/') || p.startsWith('public/research/') || p.startsWith('data-raw/')) return true
  if (p === 'src/data/companyMarketSnapshot.json') return true
  if (BUILD_INPUT_DOCS.includes(p)) return false
  const bundled = new Set(bundledDocs)
  if (p.startsWith('docs/')) return !bundled.has(p)
  if (/\.md$/i.test(p)) return !bundled.has(p)
  return false
}

/** 发布检查所在的工作流；其中 deploy 是 GitHub Pages 自己的发布步骤，失败与提交好坏无关，不作依据。 */
export const PAGES_WORKFLOW = 'pages.yml'
const PUBLISH_JOB = 'deploy'

/**
 * 一次 Pages 运行对它的提交说明了什么。
 * jobs 为 null 表示还没有取任务明细（只有整体结论成功时不需要）。
 * 除 deploy 外的每个任务都要成功，并且 test 各分片、check、build 必须齐全（缺一个就不算通过）。
 * @returns {'passed' | 'failed' | 'pending'}
 */
export function runVerdict(run, jobs = null) {
  if (run.status === 'completed' && run.conclusion === 'success') return 'passed'
  const checks = (jobs ?? []).filter((j) => j.name !== PUBLISH_JOB)
  const shards = checks.map((j) => /^test \((\d+)\/(\d+)\)$/.exec(j.name)).filter(Boolean)
  const total = Number(shards[0]?.[2] ?? 0)
  const complete = total > 0 && new Set(shards.map((m) => m[1])).size === total
    && ['check', 'build'].every((name) => checks.some((j) => j.name === name))
  if (complete && checks.every((j) => j.status === 'completed' && j.conclusion === 'success')) return 'passed'
  return run.status === 'completed' ? 'failed' : 'pending'
}

/**
 * 从新到旧核对提交，遇到第一个通过的就停（更早的不影响决策，省接口调用）。
 * 同一提交有多次运行时，任一次通过即算通过。被取消的运行没有结论，记作 none。
 * @param {{ commits: string[], runs: object[], jobsOf: (run: object) => object[] }} input commits 从新到旧
 * @returns {{ sha: string, state: 'passed' | 'failed' | 'pending' | 'none' }[]}
 */
export function collectChecks({ commits, runs, jobsOf }) {
  const bySha = new Map()
  for (const run of runs) bySha.set(run.head_sha, [...(bySha.get(run.head_sha) ?? []), run])
  const out = []
  for (const sha of commits) {
    const own = bySha.get(sha) ?? []
    let state = own.some((r) => runVerdict(r) === 'passed') ? 'passed' : 'none'
    for (const run of own) {
      if (state === 'passed') break
      const verdict = runVerdict(run, jobsOf(run))
      if (verdict === 'passed' || verdict === 'pending') state = verdict
      else if (run.conclusion !== 'cancelled' && state === 'none') state = 'failed'
    }
    out.push({ sha, state })
    if (state === 'passed') break
  }
  return out
}

/** 最近一个检查通过的提交；没有则 null */
export const pickVerified = (checks) => checks.find((c) => c.state === 'passed')?.sha ?? null

const short = (sha) => sha.slice(0, 9)

/**
 * @param {{
 *   deploySha: string,
 *   mainSha: string,
 *   gate?: { error?: string, checks?: { sha: string, state: string }[] },
 *   changedFiles: string[],
 *   deployUpdatedAt: Date | number,
 *   now: Date | number,
 *   dataMinIntervalMinutes?: number,
 *   force?: boolean,
 *   allowDataPush?: boolean,
 *   mainIsDescendantOfDeploy: boolean,
 *   bundledDocs?: string[],
 * }} input
 * gate.checks：deploy 之后的 main 提交，从新到旧；changedFiles：deploy 到「将要推的提交」之间的文件；
 * deployUpdatedAt：deploy 上次被推送的时刻；allowDataPush=false：本次触发只负责代码，只有数据时留给排程。
 * @returns {{ action: 'push' | 'skip' | 'error', reason: string, targetSha?: string, warning?: boolean, nextEarliestAt?: Date }}
 */
export function decideDeploySync({
  deploySha,
  mainSha,
  gate = {},
  changedFiles,
  deployUpdatedAt,
  now,
  dataMinIntervalMinutes = 60,
  force = false,
  allowDataPush = true,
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
    return {
      action: 'push', targetSha: mainSha, warning: true,
      reason: `force：人工应急，跳过发布检查与数据间隔，直接推送 main 头 ${short(mainSha)}；这个提交的检查结果没有核对`,
    }
  }
  if (gate.error) {
    return { action: 'skip', warning: true, reason: `GitHub 接口不可用，无法确认检查结果，本次不推，下次触发再试：${gate.error}` }
  }
  const checks = gate.checks ?? []
  const targetSha = pickVerified(checks)
  const count = (state) => checks.filter((c) => c.state === state).length
  const newer = `未通过 ${count('failed')}、检查未完成 ${count('pending')}、没有检查结果 ${count('none')}`
  if (!targetSha) {
    return { action: 'skip', reason: `deploy 之后的 main 提交还没有一个通过检查（${newer}），不推送` }
  }
  const target = targetSha === mainSha
    ? `main 头 ${short(targetSha)} 已通过检查`
    : `推到最近一个通过检查的提交 ${short(targetSha)}（之后的提交：${newer}）`
  const files = changedFiles.filter(Boolean)
  const nonData = files.filter((f) => !isDataPath(f, { bundledDocs }))
  if (nonData.length) {
    return { action: 'push', targetSha, reason: `含非数据文件（例：${nonData.slice(0, 5).join(', ')}），立即推送；${target}` }
  }
  if (!allowDataPush) {
    return { action: 'skip', reason: `只有数据改动，由每 30 分钟的排程按间隔补推；${target}` }
  }
  const deployMs = deployUpdatedAt instanceof Date ? deployUpdatedAt.getTime() : Number(deployUpdatedAt)
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  const intervalMs = Math.max(0, Number(dataMinIntervalMinutes) || 0) * 60_000
  const elapsed = nowMs - deployMs
  if (elapsed >= intervalMs) {
    return { action: 'push', targetSha, reason: `只有数据改动，且距 deploy 上次更新已满 ${dataMinIntervalMinutes} 分钟；${target}` }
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

const ghJson = (path) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return JSON.parse(execFileSync('gh', ['api', path], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, maxBuffer: 1 << 26,
      }))
    } catch (error) {
      // 排程常迟到几小时，偶发网络错误值得当场再试两次
      if (attempt === 3) throw new Error(String(error.stderr || error.message).trim().split('\n')[0])
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 2_000)
    }
  }
}

/** 只读的 GitHub 查询（gh 命令；{owner}/{repo} 由 GH_REPO 或 git remote 解析） */
export const githubApi = {
  /** main 上最近 100 次 Pages 运行，从新到旧（约两天的量；更早通过的提交早已推过） */
  runs: () => ghJson(`repos/{owner}/{repo}/actions/workflows/${PAGES_WORKFLOW}/runs?branch=main&per_page=100`).workflow_runs,
  jobs: (run) => ghJson(`repos/{owner}/{repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs,
  /** deploy 上次被推送的时刻；查不到记录返回 null */
  deployPushedAt: () => ghJson('repos/{owner}/{repo}/activity?ref=deploy&per_page=1')[0]?.timestamp ?? null,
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
  allowDataPush = true,
  api = githubApi,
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
  const mainIsDescendantOfDeploy = tryGit(['merge-base', deploySha, mainSha], cwd) === deploySha
  // 推送时刻而不是提交时刻：推的可能是较早的提交，按提交时刻算会让数据间隔形同虚设
  let deployUpdatedAt = new Date(Number(git(['show', '-s', '--format=%ct', deploySha], cwd)) * 1000)
  let gate = {}
  let changedFiles = []
  if (mainIsDescendantOfDeploy && deploySha !== mainSha) {
    if (!force) {
      try {
        // 只取 deploy 的后代，保证推过去一定是快进。不加 --first-parent：git pull 式合并会让 deploy
        // 落在第二父节点一侧，只走主线就一个候选也没有；支线提交没有 Pages 运行，记为没有结果、不会被推
        const commits = git(['rev-list', '--topo-order', '--ancestry-path', `${deploySha}..${mainSha}`], cwd).split('\n').filter(Boolean)
        gate = { checks: collectChecks({ commits, runs: api.runs(), jobsOf: api.jobs }) }
        const pushedAt = api.deployPushedAt()
        if (pushedAt) deployUpdatedAt = new Date(pushedAt)
      } catch (error) {
        gate = { error: error.message }
      }
    }
    const target = force ? mainSha : pickVerified(gate.checks ?? [])
    if (target) changedFiles = git(['-c', 'core.quotepath=false', 'diff', '--name-only', deploySha, target], cwd).split('\n').filter(Boolean)
  }
  const decision = decideDeploySync({
    deploySha,
    mainSha,
    gate,
    changedFiles,
    deployUpdatedAt,
    now,
    dataMinIntervalMinutes,
    force: Boolean(force),
    allowDataPush,
    mainIsDescendantOfDeploy,
    bundledDocs: bundledDocs ?? listBundledDocs(cwd),
  })
  const exitCode = decision.action === 'error' ? 2 : 0
  return { exitCode, decision, mainSha, deploySha, deployMissing: false, gate, changedFiles, deployUpdatedAt }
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
  const allowDataPush = process.env.ALLOW_DATA_PUSH !== 'false'
  const { decision, mainSha, deploySha, deployMissing, exitCode, deployUpdatedAt, changedFiles, gate } = evaluateRepo({ force, allowDataPush })
  console.log(JSON.stringify({
    deploySha: deploySha ?? null,
    mainSha: mainSha ?? null,
    targetSha: decision.targetSha ?? null,
    checks: gate?.checks ?? null,
    deployUpdatedAt: deployUpdatedAt?.toISOString?.() ?? null,
    changedCount: changedFiles?.length ?? 0,
    allowDataPush,
    action: decision.action,
    reason: decision.reason,
    nextEarliestAt: decision.nextEarliestAt?.toISOString?.() ?? null,
    deployMissing: Boolean(deployMissing),
  }, null, 2))
  if (decision.action === 'error') console.error(decision.reason)
  // ::warning:: 会显示在运行页顶部
  else console.log(decision.warning && process.env.GITHUB_ACTIONS ? `::warning::${decision.reason}` : decision.reason)
  writeGithubOutput({
    action: decision.action,
    reason: decision.reason,
    target_sha: decision.targetSha ?? '',
    should_push: decision.action === 'push' ? 'true' : 'false',
  })
  process.exit(exitCode)
}
