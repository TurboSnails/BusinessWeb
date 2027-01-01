import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import process from 'node:process'

test('HA sync previews, preserves edits, skips project-only skills and is idempotent', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-sync-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const run = (...args) => execFileSync(process.execPath, ['scripts/sync-ha.mjs', ...args], {
    env: { HOME: home, PATH: process.env.PATH }, encoding: 'utf8', stdio: 'pipe',
  })
  const agent = path.join(home, '.claude/skills')
  const shared = path.join(home, '.agents/skills')
  fs.mkdirSync(agent, { recursive: true })
  run()
  assert.ok(!fs.existsSync(shared))
  fs.mkdirSync(path.join(agent, 'ha'))
  assert.throws(() => run('--apply'), /冲突/)
  assert.ok(!fs.existsSync(shared))
  fs.rmdirSync(path.join(agent, 'ha'))
  fs.mkdirSync(path.join(shared, 'dev-team'), { recursive: true })
  const custom = path.join(shared, 'dev-team/SKILL.md')
  fs.writeFileSync(custom, '---\nname: unrelated\n---\nlocal edits')
  assert.throws(() => run('--apply', '--update-commands'), /冲突/)
  assert.deepEqual(fs.readdirSync(shared), ['dev-team'])
  assert.equal(fs.readdirSync(agent).length, 0)
  fs.writeFileSync(custom, '---\nname: dev-team\n---\nlocal edits')
  run('--apply')
  assert.equal(fs.readdirSync(agent).length, 21)
  assert.equal(fs.realpathSync(path.join(agent, 'ha-stock')), fs.realpathSync(path.join(shared, 'ha-stock')))
  const repeat = run('--apply')
  assert.match(repeat, /新增链接 0/)
  assert.match(repeat, /--only dev-team --no-link/)
  assert.match(fs.readFileSync(custom, 'utf8'), /local edits/)
  for (const name of ['ha-business', 'strategy-mining', 'weekly-market-review', 'ha-strategy', 'ha-weekly', 'opportunity-mining']) {
    assert.ok(!fs.existsSync(path.join(shared, name)))
  }
  const entry = path.join(shared, 'ha-review/SKILL.md')
  fs.appendFileSync(entry, 'manual edit')
  assert.throws(() => run('--apply'), /冲突/)
  assert.match(fs.readFileSync(entry, 'utf8'), /manual edit/)
  run('--apply', '--update-commands')
  assert.doesNotMatch(fs.readFileSync(entry, 'utf8'), /manual edit/)
  const backups = path.join(home, '.agents/skill-backups')
  assert.match(fs.readFileSync(path.join(backups, fs.readdirSync(backups)[0], 'ha-review/SKILL.md'), 'utf8'), /manual edit/)
})
