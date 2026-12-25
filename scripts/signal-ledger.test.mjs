import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

test('元旦不重复记账，首个交易日按年写入，损坏的原件保留', () => {
  const repo = fileURLToPath(new URL('..', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'signal-year-'))
  try {
    const data = join(dir, 'public/data')
    mkdirSync(data, { recursive: true })
    mkdirSync(join(dir, 'scripts'))
    copyFileSync(join(repo, 'scripts/signal-ledger.mjs'), join(dir, 'scripts/signal-ledger.mjs'))
    symlinkSync(join(repo, 'scripts/lib'), join(dir, 'scripts/lib'))
    for (const name of ['src', 'node_modules']) symlinkSync(join(repo, name), join(dir, name))
    for (const name of ['us', 'adr', 'cn', 'hk', 'ndx', 'dcf-prefill', 'lynch']) {
      symlinkSync(join(repo, 'public/data', name + '.json'), join(data, name + '.json'))
    }
    const run = day => spawnSync(process.execPath, ['scripts/signal-ledger.mjs', day], { cwd: dir, encoding: 'utf8' })
    const previous = join(data, 'signal-ledger-2026.json'), current = join(data, 'signal-ledger-2027.json')
    const december = run('2026-12-31')
    assert.equal(december.status, 0, december.stderr)
    const old = readFileSync(previous, 'utf8')
    for (const day of ['01', '02', '03']) {
      const result = run('2027-01-' + day)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(existsSync(current), false)
    }
    const january = run('2027-01-04')
    assert.equal(january.status, 0, january.stderr)
    const saved = readFileSync(current, 'utf8')
    assert.deepEqual(Object.keys(JSON.parse(saved).snapshots), ['2027-01-04'])
    assert.equal(readFileSync(previous, 'utf8'), old)
    writeFileSync(current, '{')
    assert.notEqual(run('2027-01-05').status, 0)
    assert.equal(readFileSync(current, 'utf8'), '{')
    writeFileSync(current, saved)
    // 空输入走相同的快照、合并和落盘入口，只替换公司库与 DCF 读数。
    renameSync(join(dir, 'src'), join(dir, 'actual-src'))
    mkdirSync(join(dir, 'src/data'), { recursive: true })
    mkdirSync(join(dir, 'src/features/dcf'), { recursive: true })
    symlinkSync(join(repo, 'src/features/signals'), join(dir, 'src/features/signals'))
    writeFileSync(join(dir, 'src/data/companies.ts'), 'export const loadCompanies = async () => []')
    writeFileSync(join(dir, 'src/features/dcf/autoDcf.ts'), 'export const buildAutoDcf = () => new Map()')
    writeFileSync(join(dir, 'src/features/dcf/radar.ts'), 'export const RADAR_VERSION = 2, buildRadar = () => [], radarLedgerMap = () => new Map()')
    const empty = run('2027-01-05')
    assert.notEqual(empty.status, 0)
    assert.match(empty.stderr, /没有行情/)
    assert.equal(readFileSync(current, 'utf8'), saved)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
