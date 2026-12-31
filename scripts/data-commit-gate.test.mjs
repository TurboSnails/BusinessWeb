import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { WORKFLOW_OUTPUTS } from './lib/workflow-outputs.mjs'
import { SKIP_EXIT, diffJson, judgeStaged } from './data-commit-gate.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
const SCRIPT = join(HERE, 'data-commit-gate.mjs')
const NOW = Date.parse('2026-12-01T12:00:00Z')
const mod = (path, before, after) => ({ path, status: 'M', before: JSON.stringify(before), after: JSON.stringify(after) })

test('diffJson：只有 VOLATILE 键上的字符串变化算时间戳，其余都算实质变化', () => {
  assert.deepEqual(diffJson({ generatedAt: 'a', x: 1 }, { generatedAt: 'b', x: 1 }), { meaningful: false, stamps: [['a', 'b']] })
  assert.deepEqual(diffJson({ source: [{ fetchedAt: 'a' }] }, { source: [{ fetchedAt: 'b' }] }).stamps, [['a', 'b']])
  assert.equal(diffJson({ asOf: '2026-11-30' }, { asOf: '2026-12-01' }).meaningful, true)
  assert.equal(diffJson({ rows: [1, 2] }, { rows: [1, 2, 3] }).meaningful, true, '数组变长')
  assert.equal(diffJson({ a: 1 }, { a: 1, generatedAt: 'x' }).meaningful, true, '新增键（哪怕是时间戳键）')
  assert.equal(diffJson({ generatedAt: 1 }, { generatedAt: 2 }).meaningful, true, '时间戳键但不是字符串')
  assert.equal(diffJson({ meta: { generatedAt: 'a' } }, { meta: { generatedAt: 'b', n: 1 } }).meaningful, true)
})

test('judgeStaged：只改时间戳且都在 20 小时内 → 跳过', () => {
  const r = judgeStaged([
    mod('public/data/jixing-daily.json', { generatedAt: '2026-12-01T06:00:00Z', latest: { generatedAt: '2026-12-01T06:00:00Z', star: 3 } }, { generatedAt: '2026-12-01T11:00:00Z', latest: { generatedAt: '2026-12-01T11:00:00Z', star: 3 } }),
    mod('data-raw/jixing-daily/2026-11-30.json', { generatedAt: '2026-12-01T06:00:00Z' }, { generatedAt: '2026-12-01T11:00:00Z' }),
  ], { now: NOW })
  assert.equal(r.commit, false, r.reason)
})

test('judgeStaged：心跳——旧时间戳满 20 小时仍提交一次（财报前瞻 fetchedAt 3 天阈值、页面「N 天未更新」不误报）', () => {
  const r = judgeStaged([mod('public/data/earnings-calendar.json', { sources: { a: { fetchedAt: '2026-11-30T15:59:00Z' } } }, { sources: { a: { fetchedAt: '2026-12-01T12:00:00Z' } } })], { now: NOW })
  assert.equal(r.commit, true)
  assert.match(r.reason, /心跳/)
  assert.equal(judgeStaged([mod('a.json', { generatedAt: '2026-11-30T15:59:00Z' }, { generatedAt: 'x' })], { now: NOW, heartbeatHours: 24 }).commit, false)
})

test('judgeStaged：有实质变化、新增/删除文件、非 JSON、解析失败、时间戳无法解析 → 一律提交（宁可多部署，不丢数据）', () => {
  const stampOnly = mod('b.json', { generatedAt: '2026-12-01T10:00:00Z' }, { generatedAt: '2026-12-01T11:00:00Z' })
  assert.equal(judgeStaged([stampOnly, mod('a.json', { asOf: '2026-11-30' }, { asOf: '2026-12-01' })], { now: NOW }).commit, true)
  assert.equal(judgeStaged([stampOnly, { path: 'public/data/new.json', status: 'A', before: null, after: '{}' }], { now: NOW }).commit, true)
  assert.equal(judgeStaged([stampOnly, { path: 'data-raw/x.csv', status: 'M', before: 'a', after: 'b' }], { now: NOW }).commit, true)
  assert.equal(judgeStaged([{ path: 'a.json', status: 'M', before: '{', after: '{}' }], { now: NOW }).commit, true)
  assert.equal(judgeStaged([mod('a.json', { checkedAt: 'yesterday' }, { checkedAt: 'today' })], { now: NOW }).commit, true)
  assert.equal(judgeStaged([{ path: 'a.json', status: 'M', before: '{"a":1}', after: '{ "a": 1 }\n' }], { now: NOW }).commit, true, '只有格式变化')
})

test('命令行：在真实 git 暂存区上判定，跳过时退出码 10', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'))
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  const git = (...a) => execFileSync('git', a, { cwd: dir, env, encoding: 'utf8' })
  const run = () => spawnSync(process.execPath, [SCRIPT, '--now', '2026-12-01T12:00:00Z'], { cwd: dir, encoding: 'utf8' })
  try {
    git('init', '-q')
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ generatedAt: '2026-12-01T10:00:00Z', v: 1 }))
    git('add', '-A'); git('commit', '-q', '-m', 'base')
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ generatedAt: '2026-12-01T11:00:00Z', v: 1 }))
    git('add', '-A')
    const skip = run()
    assert.equal(skip.status, SKIP_EXIT, skip.stdout + skip.stderr)
    assert.match(skip.stdout, /跳过/)
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ generatedAt: '2026-12-01T11:00:00Z', v: 2 }))
    git('add', '-A')
    assert.equal(run().status, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// ------------------------------------------------------------------ 工作流接线
const wf = name => readFileSync(join(REPO, '.github/workflows', `${name}.yml`), 'utf8')
const job = name => Object.values(YAML.parse(wf(name)).jobs)[0]

test('高频数据工作流在 git commit 之前过闸门，跳过时 reset 暂存区且不派发 Pages', () => {
  const gated = ['daily-analysis-snapshot', 'jixing-tabs', 'ths-tabs', 'kpl-tabs', 'market-mood', 'ths-mood', 'cn-market', 'dcf-prefill', 'etf-technical', 'etf-timing-shadow', 'market-cycle', 'screener-us']
  for (const name of gated) {
    const step = job(name).steps.find(s => typeof s.run === 'string' && /git commit -m/.test(s.run))
    assert.ok(step, `${name} 有提交步骤`)
    const run = step.run
    const gate = run.indexOf('node scripts/data-commit-gate.mjs')
    assert.ok(gate > 0, `${name} 调用闸门`)
    assert.ok(run.lastIndexOf('git add', gate) >= 0 && run.lastIndexOf('git add', gate) < gate, `${name} 闸门在 git add 之后`)
    assert.ok(gate < run.indexOf('git commit -m'), `${name} 闸门在 git commit 之前`)
    assert.match(run, /if \[ "\$gate" = 10 \]; then git reset -q;/, `${name} 跳过时清空暂存区`)
    if (/changed=true/.test(run)) assert.match(run, /gate" = 10 \]; then git reset -q; echo "changed=false"/, `${name} 跳过时 changed=false（不派发 Pages）`)
  }
})

test('页签/情绪工作流不再被「每日分析」的迟到兜底排程连带；中国市场只接准点链路上的短线情绪', () => {
  for (const name of ['jixing-tabs', 'ths-tabs', 'kpl-tabs', 'market-mood', 'ths-mood']) {
    assert.deepEqual(YAML.parse(wf(name)).on.workflow_run.workflows, ['Update daily analysis'])
    assert.equal(job(name).if, "github.event_name != 'workflow_run' || github.event.workflow_run.event != 'schedule'", name)
  }
  const cn = job('cn-market').if
  for (const part of ["github.event_name != 'workflow_run'", "workflow_run.event != 'schedule'", "workflow_run.event != 'push'", "workflow_run.conclusion != 'skipped'"]) assert.ok(cn.includes(part), part)
})

test('几星末次兜底等蛋卷晚间估值，两页签仍各跑两次', () => {
  for (const [name, late] of [['jixing-tabs', '55 15'], ['ths-tabs', '30 15']]) {
    assert.deepEqual(YAML.parse(wf(name)).on.schedule.map(s => s.cron), ['30 10 * * 1-5', `${late} * * 1-5`], name)
    assert.equal(WORKFLOW_OUTPUTS[name].readyAfter, `23:${late.slice(0, 2)}`)
  }
})

test('国家队个股未通过核对时跳过提交和部署', () => {
  const { steps } = job('national-team')
  const fetch = steps.find(s => s.id === 'fetch')
  assert.match(fetch.run, /national-team-snapshot\.mjs \|\| status=1/)
  assert.match(fetch.run, /echo "stock_status=\$status" >> "\$GITHUB_OUTPUT"/)
  assert.equal(steps.find(s => s.id === 'commit').if, "steps.fetch.outputs.stock_status == '0'")
  assert.equal(steps.find(s => s.name === 'Deploy GitHub Pages').if, "steps.commit.outputs.changed == 'true'")
})
