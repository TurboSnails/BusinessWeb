import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'vercel-ignore-build.sh')

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'vib-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim()
  const put = (file, text) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text) }
  git('init', '-q')
  put('src/a.ts', "import x from '../docs/research/bundled/README.md?raw'\nimport y from '../docs/research/bundled/forward.json'\n")
  put('docs/research/bundled/README.md', 'v1\n')
  put('docs/research/x/RESULTS.md', 'v1\n')
  put('public/data/a.json', '{}\n')
  git('add', '-A')
  execFileSync('git', ['commit', '-q', '-m', 'base'], { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_COMMITTER_DATE: '2026-11-30T00:00:00Z', GIT_AUTHOR_DATE: '2026-11-30T00:00:00Z' } })
  const base = git('rev-parse', 'HEAD')
  const commit = (files, minutes = 10) => {
    for (const f of files) put(f, `changed ${Math.random()}\n`)
    git('add', '-A')
    const when = new Date(Date.parse('2026-11-30T00:00:00Z') + minutes * 60_000).toISOString()
    execFileSync('git', ['commit', '-q', '-m', 'c'], { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when } })
    return git('rev-parse', 'HEAD')
  }
  const run = (cur, extra = {}) => spawnSync('bash', [SCRIPT], { cwd: dir, encoding: 'utf8', env: { ...process.env, VERCEL_SKIP_WINDOW_SECONDS: '', ...extra, VERCEL_GIT_PREVIOUS_SHA: base, VERCEL_GIT_COMMIT_SHA: cur } }).status
  return { dir, commit, run }
}

test('只改不进构建产物的研究文档：跳过（与时间无关）', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['docs/research/x/RESULTS.md'], 600)), 0) } finally { rmSync(r.dir, { recursive: true, force: true }) }
})

test('改了页面以 ?raw 引用的文档：构建', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['docs/research/bundled/README.md'])), 1) } finally { rmSync(r.dir, { recursive: true, force: true }) }
})

test('改了代码：构建', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['docs/research/x/RESULTS.md', 'src/a.ts'])), 1) } finally { rmSync(r.dir, { recursive: true, force: true }) }
})

test('只改数据：默认构建（跳过也计入 Vercel 部署额度，跳过只会让数据晚到）', () => {
  const r = repo()
  try {
    assert.equal(r.run(r.commit(['public/data/a.json'], 10)), 1)
  } finally { rmSync(r.dir, { recursive: true, force: true }) }
  const s = repo()
  try { assert.equal(s.run(s.commit(['public/data/a.json', 'docs/research/x/RESULTS.md'], 10)), 1) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test('显式设了 VERCEL_SKIP_WINDOW_SECONDS：数据 + 研究文档按窗口（窗口内跳过，满窗口构建）', () => {
  const env = { VERCEL_SKIP_WINDOW_SECONDS: '3600' }
  const r = repo()
  try { assert.equal(r.run(r.commit(['public/data/a.json', 'docs/research/x/RESULTS.md'], 10), env), 0) } finally { rmSync(r.dir, { recursive: true, force: true }) }
  const s = repo()
  try { assert.equal(s.run(s.commit(['public/data/a.json', 'docs/research/x/RESULTS.md'], 61), env), 1) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test('研究目录里没被引用的 json / py / csv：跳过；被 src 引用的 json：构建', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['docs/research/x/results.json', 'docs/research/x/run.py', 'docs/research/x/daily.csv'])), 0) } finally { rmSync(r.dir, { recursive: true, force: true }) }
  const s = repo()
  try { assert.equal(s.run(s.commit(['docs/research/bundled/forward.json'])), 1) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test('研究登记簿和短线明细表是页面数据的来源：单独改也要构建，其他 docs 不放宽', () => {
  for (const file of ['docs/research/LEDGER.md', 'docs/research/short-term-studies.csv']) {
    const r = repo()
    try { assert.equal(r.run(r.commit([file])), 1, file) } finally { rmSync(r.dir, { recursive: true, force: true }) }
  }
  const s = repo()
  try { assert.equal(s.run(s.commit(['docs/research/LEDGER-notes.md', 'docs/research/x/LEDGER.md', 'docs/research/short-term-groups.csv'])), 0) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})
