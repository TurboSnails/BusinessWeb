// 2026-10-07 的两个复核生成器已冻结：重跑会改写之后手工补入、迁移或刷新过的文件（原因见各脚本开头）。
// 这里守两件事：直接运行即退出并说明原因、不碰任何输出；守卫写在第一次读写文件之前。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const FROZEN = [
  {
    script: 'scripts/review-hk-2026-10-07.py',
    outputs: ['src/data/details/hk.ts', 'public/data/hk.json'],
    outDir: 'public/research/hk-2026-10-07',
  },
  {
    script: 'scripts/review-cn-sectors-2026-10-07.py',
    outputs: ['src/data/details/cnSectorResearch.ts'],
    outDir: 'public/research/cn-sectors-2026-10-07',
  },
]

const digest = files => {
  const h = createHash('sha256')
  for (const f of files) {
    const p = join(ROOT, f)
    h.update(f)
    h.update(existsSync(p) ? readFileSync(p) : 'missing')
  }
  return h.digest('hex')
}
const outputsOf = g => [...g.outputs, ...readdirSync(join(ROOT, g.outDir)).sort().map(n => `${g.outDir}/${n}`)]

for (const g of FROZEN) {
  test(`${g.script}：直接运行即退出，不改写任何输出`, () => {
    const files = outputsOf(g)
    const before = digest(files)
    const env = { ...process.env }
    delete env.RUN_FROZEN_GENERATOR
    const r = spawnSync('python3', [g.script], { cwd: ROOT, encoding: 'utf8', env })
    assert.notEqual(r.status, 0, '冻结生成器不应成功运行')
    assert.match(r.stderr, /已冻结，不要重跑/)
    assert.equal(digest(files), before, '输出文件被改写')
  })

  test(`${g.script}：守卫在第一次读写文件之前`, () => {
    const src = readFileSync(join(ROOT, g.script), 'utf8')
    const guard = src.indexOf("os.environ.get('RUN_FROZEN_GENERATOR') != '1'")
    assert.ok(guard > 0, '缺守卫')
    for (const io of ['read_text(', 'write_text(', 'read_dataset(', 'write_json(', '.open(']) {
      const at = src.indexOf(io)
      if (at >= 0) assert.ok(guard < at, `守卫应在第一次 ${io} 之前`)
    }
    assert.match(src.slice(0, guard), /已冻结/, '脚本开头应写明已冻结')
  })
}
