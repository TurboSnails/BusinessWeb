import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { collectChecks, decideDeploySync, evaluateRepo, isDataPath, PAGES_WORKFLOW, runVerdict } from './deploy-branch-sync.mjs'

const deploy = 'd'.repeat(40)
const main = 'm'.repeat(40)
const passed = { checks: [{ sha: main, state: 'passed' }] }
const t0 = Date.parse('2026-12-02T10:00:00Z')

test('isDataPath：public/data、data-raw、companyMarketSnapshot、未打包 docs / md 为数据；代码与打包 docs 否', () => {
  assert.equal(isDataPath('public/data/a.json'), true)
  assert.equal(isDataPath('data-raw/x.csv'), true)
  assert.equal(isDataPath('public/research/hk-valuation-2026-10-20/audit.json'), true)
  assert.equal(isDataPath('public/index.html'), false)
  assert.equal(isDataPath('src/data/companyMarketSnapshot.json'), true)
  assert.equal(isDataPath('docs/research/x.md'), true)
  assert.equal(isDataPath('README.md'), true)
  assert.equal(isDataPath('src/pages/Home.tsx'), false)
  assert.equal(isDataPath('vercel.json'), false)
  assert.equal(isDataPath('docs/research/bundled/README.md', { bundledDocs: ['docs/research/bundled/README.md'] }), false)
})

test('isDataPath：研究登记簿与短线明细表进构建，单独改也立即推；其他 docs 仍算数据', () => {
  assert.equal(isDataPath('docs/research/LEDGER.md'), false)
  assert.equal(isDataPath('docs/research/short-term-studies.csv'), false)
  assert.equal(isDataPath('./docs/research/LEDGER.md'), false)
  assert.equal(isDataPath('docs/research/x/LEDGER.md'), true)
  assert.equal(isDataPath('docs/research/short-term-groups.csv'), true)
})

test('main 不领先 → skip', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: deploy,
    changedFiles: [],
    deployUpdatedAt: t0,
    now: t0 + 3_600_000,
    mainIsDescendantOfDeploy: true,
  })
  assert.equal(r.action, 'skip')
  assert.match(r.reason, /不领先/)
})

test('含代码文件 → 立即 push', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: main,
    gate: passed,
    changedFiles: ['public/data/a.json', 'src/pages/Home.tsx'],
    deployUpdatedAt: t0,
    now: t0 + 60_000,
    dataMinIntervalMinutes: 60,
    mainIsDescendantOfDeploy: true,
  })
  assert.equal(r.action, 'push')
  assert.match(r.reason, /非数据/)
})

test('只有数据未到间隔 → skip 并给出下次最早时间', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: main,
    gate: passed,
    changedFiles: ['public/data/a.json', 'data-raw/b.csv', 'docs/research/note.md'],
    deployUpdatedAt: t0,
    now: t0 + 30 * 60_000,
    dataMinIntervalMinutes: 60,
    mainIsDescendantOfDeploy: true,
  })
  assert.equal(r.action, 'skip')
  assert.match(r.reason, /不足/)
  assert.equal(r.nextEarliestAt.toISOString(), new Date(t0 + 60 * 60_000).toISOString())
})

test('只有数据已到间隔 → push', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: main,
    gate: passed,
    changedFiles: ['public/data/a.json', 'src/data/companyMarketSnapshot.json'],
    deployUpdatedAt: t0,
    now: t0 + 60 * 60_000,
    dataMinIntervalMinutes: 60,
    mainIsDescendantOfDeploy: true,
  })
  assert.equal(r.action, 'push')
  assert.match(r.reason, /已满/)
})

test('非快进 → error', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: main,
    gate: passed,
    changedFiles: ['src/a.ts'],
    deployUpdatedAt: t0,
    now: t0 + 3_600_000,
    mainIsDescendantOfDeploy: false,
  })
  assert.equal(r.action, 'error')
  assert.match(r.reason, /非快进/)
})

test('force → 即使只有数据且未到间隔也 push', () => {
  const r = decideDeploySync({
    deploySha: deploy,
    mainSha: main,
    gate: passed,
    changedFiles: ['public/data/a.json'],
    deployUpdatedAt: t0,
    now: t0 + 60_000,
    dataMinIntervalMinutes: 60,
    force: true,
    mainIsDescendantOfDeploy: true,
  })
  assert.equal(r.action, 'push')
  assert.match(r.reason, /force/)
})

// ---------------------------------------------------------------- 发布门禁

const old = 'a'.repeat(40)
const base = {
  deploySha: deploy, mainSha: main, changedFiles: ['src/a.ts'], deployUpdatedAt: t0, now: t0 + 3_600_000, mainIsDescendantOfDeploy: true,
}
const decide = (gate, extra = {}) => decideDeploySync({ ...base, gate, ...extra })

test('头部通过 → 推 main 头', () => {
  const r = decide(passed)
  assert.equal(r.action, 'push')
  assert.equal(r.targetSha, main)
})

test('头部失败但前一个通过 → 推前一个', () => {
  const r = decide({ checks: [{ sha: main, state: 'failed' }, { sha: old, state: 'passed' }] })
  assert.equal(r.action, 'push')
  assert.equal(r.targetSha, old)
  assert.match(r.reason, /最近一个通过检查的提交 a{9}.*未通过 1/)
})

test('全部失败、检查还在跑、没有检查结果 → 都不推，原因写明各有几个', () => {
  const failed = decide({ checks: [{ sha: main, state: 'failed' }, { sha: old, state: 'failed' }] })
  assert.equal(failed.action, 'skip')
  assert.equal(failed.targetSha, undefined)
  assert.match(failed.reason, /未通过 2/)
  const running = decide({ checks: [{ sha: main, state: 'pending' }] })
  assert.equal(running.action, 'skip')
  assert.match(running.reason, /检查未完成 1/)
  assert.equal(decide({ checks: [] }).action, 'skip')
  assert.equal(decide(undefined).action, 'skip', '没有传入检查结果时不能放行')
})

test('接口出错 → 不推并写明原因；force 不受影响', () => {
  const r = decide({ error: 'HTTP 503' })
  assert.equal(r.action, 'skip')
  assert.match(r.reason, /接口不可用.*下次触发再试.*HTTP 503/)
  const forced = decide({ error: 'HTTP 503' }, { force: true })
  assert.equal(forced.action, 'push')
  assert.equal(forced.targetSha, main)
  assert.match(forced.reason, /跳过发布检查.*没有核对/)
})

test('force 也不能非快进', () => {
  assert.equal(decide(passed, { force: true, mainIsDescendantOfDeploy: false }).action, 'error')
})

test('机器人触发的检查完成后：含代码照推，只有数据留给排程', () => {
  assert.equal(decide(passed, { allowDataPush: false }).action, 'push')
  const r = decide(passed, { allowDataPush: false, changedFiles: ['public/data/a.json'] })
  assert.equal(r.action, 'skip')
  assert.match(r.reason, /排程/)
})

const job = (name, conclusion = 'success', status = 'completed') => ({ name, status, conclusion })
const allGreen = [job('test (1/2)'), job('test (2/2)'), job('check'), job('build')]

test('runVerdict：看 test、check、build；Pages 自己的 deploy 失败不影响', () => {
  const failedRun = { status: 'completed', conclusion: 'failure' }
  assert.equal(runVerdict({ status: 'completed', conclusion: 'success' }), 'passed')
  assert.equal(runVerdict(failedRun, [...allGreen, job('deploy', 'failure')]), 'passed')
  assert.equal(runVerdict({ status: 'in_progress', conclusion: null }, [...allGreen, job('deploy', null, 'in_progress')]), 'passed')
  assert.equal(runVerdict({ status: 'in_progress', conclusion: null }, [...allGreen.slice(1), job('test (1/2)', null, 'in_progress')]), 'pending')
  for (const bad of ['failure', 'cancelled', 'skipped', 'timed_out']) {
    assert.equal(runVerdict(failedRun, [...allGreen.slice(0, 3), job('build', bad)]), 'failed', bad)
  }
  assert.equal(runVerdict(failedRun, allGreen.slice(1)), 'failed', '缺一个测试分片')
  assert.equal(runVerdict(failedRun, allGreen.slice(0, 3)), 'failed', '缺 build')
  assert.equal(runVerdict(failedRun, []), 'failed')
  assert.equal(runVerdict(failedRun, [...allGreen, job('e2e', 'failure')]), 'failed', '以后新增的检查任务也算')
})

test('collectChecks：取消的运行不算结论；同一提交任一次通过即可；找到通过的就停止查询', () => {
  const run = (id, sha, conclusion, status = 'completed') => ({ id, head_sha: sha, status, conclusion })
  const jobs = { 1: [], 2: [job('test (1/2)', 'failure')], 3: [...allGreen, job('deploy', 'failure')] }
  const asked = []
  const got = collectChecks({
    commits: ['c5', 'c4', 'c3', 'c2', 'c1'],
    runs: [run(1, 'c5', 'cancelled'), run(2, 'c4', 'failure'), run(3, 'c2', 'failure'), run(4, 'c1', 'success')],
    jobsOf: (r) => { asked.push(r.id); return jobs[r.id] },
  })
  assert.deepEqual(got, [{ sha: 'c5', state: 'none' }, { sha: 'c4', state: 'failed' }, { sha: 'c3', state: 'none' }, { sha: 'c2', state: 'passed' }])
  assert.deepEqual(asked, [1, 2, 3])
  const retried = collectChecks({ commits: ['x'], runs: [run(2, 'x', 'failure'), run(4, 'x', 'success')], jobsOf: () => assert.fail('整体成功时不必查任务') })
  assert.deepEqual(retried, [{ sha: 'x', state: 'passed' }])
})

function repo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'deploy-sync-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  const commit = (file) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), String(Math.random()))
    git('add', '.')
    git('commit', '-qm', file)
    return git('rev-parse', 'HEAD')
  }
  return { cwd, git, commit }
}
const fakeApi = (states, pushedAt = '2026-12-01T00:00:00Z') => ({
  runs: () => Object.entries(states).map(([sha, conclusion], id) => ({ id, head_sha: sha, status: 'completed', conclusion })),
  jobs: () => [job('test (1/2)', 'failure')],
  deployPushedAt: () => pushedAt,
})

test('evaluateRepo：真实仓库里推最近通过的提交，按它的改动范围判断代码 / 数据', (t) => {
  const { cwd, git, commit } = repo(t)
  const first = commit('src/a.ts')
  git('branch', 'deploy')
  const good = commit('public/data/a.json')
  const bad = commit('src/b.ts')
  const now = new Date('2026-12-22T12:00:00Z')
  const run = (extra) => evaluateRepo({ cwd, deployRef: 'deploy', now, dataMinIntervalMinutes: 60, bundledDocs: [], ...extra })

  const r = run({ api: fakeApi({ [bad]: 'failure', [good]: 'success' }) })
  assert.equal(r.decision.action, 'push')
  assert.equal(r.decision.targetSha, good)
  assert.deepEqual(r.changedFiles, ['public/data/a.json'], '没通过的 src/b.ts 不算进来')

  // 节流看 deploy 上次被推送的时刻，不看提交时刻
  const recent = run({ api: fakeApi({ [good]: 'success' }, '2026-12-22T11:30:00Z') })
  assert.equal(recent.decision.action, 'skip')
  assert.equal(recent.decision.nextEarliestAt.toISOString(), '2026-12-22T12:30:00.000Z')

  const down = { runs: () => { throw new Error('HTTP 502') } }
  assert.equal(run({ api: down }).decision.action, 'skip')
  assert.equal(run({ api: down }).exitCode, 0)
  assert.equal(run({ api: down, force: true }).decision.targetSha, bad)

  git('checkout', '-q', '-b', 'fork', first)
  const fork = commit('src/c.ts')
  const diverged = run({ mainRef: 'main', deployRef: fork, force: true, api: down })
  assert.equal(diverged.exitCode, 2)
  assert.equal(diverged.decision.action, 'error')
})

test('工作流接线：监听的名称、任务名与 pages.yml 一致，只推决策给出的提交', () => {
  const read = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')
  const pages = read(PAGES_WORKFLOW)
  const sync = read('deploy-branch.yml')
  const name = /^name:\s*(.+)$/m.exec(pages)[1].trim()
  assert.ok(sync.includes(`workflows: ['${name}']`), 'workflow_run 按名称匹配，改名会让门禁失灵')
  assert.match(pages, /name: test \(\$\{\{ matrix\.shard \}\}\/2\)/)
  for (const id of ['check', 'build', 'deploy']) assert.match(pages, new RegExp(`^  ${id}:$`, 'm'))
  assert.match(sync, /^ {2}actions: read$/m)
  assert.match(sync, /steps\.decide\.outputs\.target_sha/)
  assert.doesNotMatch(sync, /push[^\n]*(--force|\s-f\b|\+)/)
})

test('evaluateRepo：git pull 式合并让 deploy 落在第二父节点一侧时，仍能找到通过的提交', (t) => {
  const { cwd, git, commit } = repo(t)
  const base = commit('src/a.ts')
  const deployed = commit('public/data/a.json')
  git('branch', 'deploy')
  const remote = commit('public/data/b.json')
  git('checkout', '-q', '-b', 'local', base)
  const localOnly = commit('src/b.ts')
  git('merge', '-q', '--no-ff', '-m', 'pull', remote)
  const merge = git('rev-parse', 'HEAD')
  const head = commit('public/data/c.json')
  const run = (states) => evaluateRepo({ cwd, mainRef: 'local', deployRef: 'deploy', bundledDocs: [], api: fakeApi(states) }).decision

  assert.equal(run({ [merge]: 'success', [head]: 'failure' }).targetSha, merge)
  assert.equal(run({ [head]: 'success', [merge]: 'success' }).targetSha, head)
  // 不含 deploy 的本地提交即使通过也不能推，推了就不是快进
  assert.equal(run({ [localOnly]: 'success' }).action, 'skip')
  git('merge-base', '--is-ancestor', deployed, merge)
})

test('evaluateRepo：中文文件名的文档不会被当成代码', (t) => {
  const { cwd, commit, git } = repo(t)
  commit('src/a.ts')
  git('branch', 'deploy')
  const head = commit('docs/待办.md')
  const r = evaluateRepo({ cwd, deployRef: 'deploy', bundledDocs: [], api: fakeApi({ [head]: 'success' }), allowDataPush: false })
  assert.deepEqual(r.changedFiles, ['docs/待办.md'])
  assert.equal(r.decision.action, 'skip')
})
