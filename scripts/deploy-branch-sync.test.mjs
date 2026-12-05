import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideDeploySync, isDataPath } from './deploy-branch-sync.mjs'

const deploy = 'd'.repeat(40)
const main = 'm'.repeat(40)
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
