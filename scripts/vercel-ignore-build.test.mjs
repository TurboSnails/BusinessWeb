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
  const run = (cur) => spawnSync('bash', [SCRIPT], { cwd: dir, encoding: 'utf8', env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: base, VERCEL_GIT_COMMIT_SHA: cur } }).status
  return { dir, commit, run }
}

test('只改不进构建产物的研究文档：跳过（不受 60 分钟限制）', () => {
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

test('数据 + 研究文档：按数据规则（60 分钟内跳过，满 60 分钟构建）', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['public/data/a.json', 'docs/research/x/RESULTS.md'], 10)), 0) } finally { rmSync(r.dir, { recursive: true, force: true }) }
  const s = repo()
  try { assert.equal(s.run(s.commit(['public/data/a.json', 'docs/research/x/RESULTS.md'], 61)), 1) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test('研究目录里没被引用的 json / py / csv：跳过；被 src 引用的 json：构建', () => {
  const r = repo()
  try { assert.equal(r.run(r.commit(['docs/research/x/results.json', 'docs/research/x/run.py', 'docs/research/x/daily.csv'])), 0) } finally { rmSync(r.dir, { recursive: true, force: true }) }
  const s = repo()
  try { assert.equal(s.run(s.commit(['docs/research/bundled/forward.json'])), 1) } finally { rmSync(s.dir, { recursive: true, force: true }) }
})
