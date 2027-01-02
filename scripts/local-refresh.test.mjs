import test from 'node:test'
import assert from 'node:assert/strict'
import { grade, collect, publish, record } from './lib/local-refresh.mjs'

const asOf = '2026-12-31'
const snapshot = { asOf, status: 'complete' }
test('区分深交所自身缺口、无关源提示、腾讯推算与真实份额，拒绝回退', () => {
  assert.equal(grade('cycle', 0, { ...snapshot, issues: ['other: failure'] }), 'ok')
  for (const id of ['margin', 'cn-funding', 'cn-turnover', 'szse-etf'])
    assert.equal(grade('cycle', 0, { ...snapshot, issues: [id + ': 保留旧值'] }), 'partial')
  for (const source of ['szse', 'tencent', null]) {
    const file = { ...snapshot, exchanges: { szse: { status: 'ok', source } } }
    assert.equal(grade('ths', 0, file), source === 'szse' ? 'ok' : 'partial')
  }
  assert.equal(grade('ratings', 0, snapshot, '2027-01-01'), 'failed')
  assert.equal(grade('ths', 2, snapshot), 'failed')
  assert.equal(grade('silver', 1, snapshot), 'failed')
  assert.equal(grade('silver', 0, { asOf, status:'error' }), 'failed')
  assert.equal(grade('ratings', 0, { ...snapshot, asOf:'2026-02-31' }), 'failed')
})

test('只重试异常项一次，第二次失败不提交损坏结果', () => {
  for (const [codes, states, expected, staged] of [
    [[0], ['complete'], 'ok', 1],
    [[1, 0], ['partial', 'complete'], 'ok', 1],
    [[0, 1], ['partial', 'partial'], 'partial', 1],
    [[1, 1], ['partial', 'partial'], 'failed', 0],
  ]) {
    let i = 0, count = 0, sleeps = 0
    const result = collect({ id: 'silver' }, asOf, {
      sample: () => ({ code: codes[i], file: { asOf, status: states[i++] } }),
      stage: () => count++, sleep: () => sleeps++,
    })
    assert.deepEqual(result, { asOf, status: expected, attempts: codes.length })
    assert.equal(count, staged)
    assert.equal(sleeps, codes.length - 1)
  }
})

test('连续失败按运行次数计，恢复即归零；推送冲突停止，不覆盖远端', () => {
  let previous
  for (const [status, expected] of [['failed', 1], ['partial', 2], ['ok', 0]]) {
    const state = { sources: {} }
    assert.equal(record(state, 'cycle', { status }, previous), expected)
    previous = state
  }
  let calls = 0
  assert.throws(() => publish(() => { calls++; return false }, () => false), /推送未成功/)
  assert.equal(calls, 1)
  assert.equal(publish(() => ++calls === 3, () => true), 'pushed')
})

import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('隔离演练四个采集任务，失败不影响后续，last-run 可见，状态查询不采集', t => {
  const home = mkdtempSync(join(tmpdir(), 'bw-refresh-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { HOME: home, SZSE_FORCE: '1', SZSE_NODE: join(home, 'bin/node'), SZSE_REPO: join(home, 'repo'), PATH: '/bin:/usr/bin' }
  for (const dir of ['repo/.git', 'bin', 'seed/scripts/lib', 'seed/public/data']) mkdirSync(join(home, dir), { recursive: true })
  symlinkSync(process.execPath, env.SZSE_NODE)
  const put = (file, content) => writeFileSync(join(home, file), content, { mode: 0o700 })
  copyFileSync('scripts/lib/local-refresh.mjs', join(home, 'seed/scripts/lib/local-refresh.mjs'))
  put('bin/sleep', '#!/bin/sh\nexit 0')
  put('bin/git', `#!/bin/bash
if [[ "$1" == "-C" ]]; then shift 2; fi
case "$1" in
  fetch) ;;
  worktree) if [[ "$2" == add ]]; then cp -R "$HOME/seed" "$5"; else rm -r "$4"; fi ;;
  diff|restore|add|clean) ;;
  *) exit 88;;
esac`)
  for (const [script, file] of [['market-cycle-local-szse', 'market-cycle-auto'], ['ths-etf', 'ths-tab-etf'], ['us-analyst-ratings', 'us-analyst-ratings'], ['silver-physical', 'silver-physical']]) {
    put('seed/scripts/' + script + '.mjs', `import { writeFileSync } from 'node:fs'
if ('${script}' === 'market-cycle-local-szse') process.exit(1)
writeFileSync('public/data/${file}.json', JSON.stringify({asOf:'2026-12-31',status:'complete', exchanges:{szse:{status:'ok',source:'szse'}}}))`)
  }
  const run = (...args) => spawnSync('/bin/bash', ['scripts/szse-local-refresh.sh', ...args], { env, encoding: 'utf8' })
  const first = run()
  assert.equal(first.status, 2, first.stderr)
  const state = JSON.parse(readFileSync(join(home, 'status.json')))
  assert.equal(state.sources.cycle.attempts, 2)
  assert.equal(state.sources.ratings.status, 'ok')
  assert.equal(state.sources.silver.status, 'ok')
  assert.equal(state.publication, 'unchanged')
  assert.match(run('--status').stdout, /exit=2/)
  assert.match(run().stdout, /连续异常/)
})

test('本地临时 Git 仓库验证首次失败生成的新文件不进入第二次采集或提交', t => {
  const home = mkdtempSync(join(tmpdir(), 'bw-retry-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const seed = join(home, 'seed')
  const repo = join(home, 'repo')
  const bare = join(home, 'fixture.git')
  const env = { HOME: home, PATH: '/bin:/usr/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
    SZSE_FORCE: '1', SZSE_NODE: join(home, 'bin/node'), SZSE_REPO: repo }
  const git = (cwd, ...args) => {
    const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  for (const dir of ['bin', 'seed/scripts/lib', 'seed/public/data', 'seed/data-raw/ths-tab-etf']) mkdirSync(join(home, dir), { recursive: true })
  symlinkSync(process.execPath, env.SZSE_NODE)
  writeFileSync(join(home, 'bin/sleep'), '#!/bin/sh\nexit 0', { mode: 0o700 })
  copyFileSync('scripts/lib/local-refresh.mjs', join(seed, 'scripts/lib/local-refresh.mjs'))
  git(seed, 'init', '-q', '-b', 'main')
  writeFileSync(join(seed, 'data-raw/ths-tab-etf/old'), 'keep')
  for (const id of ['market-cycle-auto', 'market-cycle-report', 'ths-tab-etf', 'us-analyst-ratings', 'silver-physical'])
    writeFileSync(join(seed, 'public/data/' + id + '.json'), JSON.stringify({ asOf, status: 'complete', issues: [] }))
  for (const script of ['market-cycle-local-szse', 'us-analyst-ratings', 'silver-physical'])
    writeFileSync(join(seed, 'scripts/' + script + '.mjs'), '')
  writeFileSync(join(seed, 'scripts/ths-etf.mjs'), `
    import { existsSync, writeFileSync } from 'node:fs'
    const marker = process.env.HOME + '/attempt'
    const stale = 'data-raw/ths-tab-etf/invalid'
    if (!existsSync(marker)) { writeFileSync(marker,'1'); writeFileSync(stale,'broken'); process.exit(1) }
    if (existsSync(stale)) throw Error('stale data')
    writeFileSync('public/data/ths-tab-etf.json', JSON.stringify({asOf:'2027-01-04', status:'complete', exchanges:{szse:{status:'ok',source:'szse'}}}))
  `)
  git(seed, 'add', '.')
  git(seed, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
  git(home, 'clone', '-q', '--bare', seed, bare)
  git(home, 'clone', '-q', bare, repo)
  writeFileSync(join(repo, 'data-raw/ths-tab-etf/old'), 'preserve local edit')
  const run = spawnSync('/bin/bash', ['scripts/szse-local-refresh.sh'], { env, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr + run.stdout)
  assert.equal(readFileSync(join(repo, 'data-raw/ths-tab-etf/old'), 'utf8'), 'preserve local edit')
  assert.equal(git(bare, 'diff', '--name-only', 'HEAD^', 'HEAD').trim(), 'public/data/ths-tab-etf.json')
  assert.equal(JSON.parse(readFileSync(join(home, 'status.json'))).sources.ths.attempts, 2)
})
