// company-refresh：QDII / 公司行动必须拆成独立步骤，任一非零退出不得挡住后续 Validate / Publish。
// 统一汇率表 fx.json 已移到 fx-rates.yml（北京 09:40，当天中间价公布后），company-refresh 不再生产它（唯一生产者）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const YML = readFileSync(join(ROOT, '.github/workflows/company-refresh.yml'), 'utf8')

test('QDII、公司行动是独立步骤，各自 continue-on-error，且不共用 set -e 串联；FX 不在本工作流', () => {
  const steps = [
    { name: 'Refresh QDII / cross-border funds', script: 'scripts/qdii-funds.mjs' },
    { name: 'Refresh corporate actions', script: 'scripts/corporate-actions.mjs' },
  ]
  for (const s of steps) {
    assert.match(YML, new RegExp(`- name: ${s.name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}`))
    const block = YML.split(`- name: ${s.name}`)[1]?.split(/\n {2}- name:/)[0] ?? ''
    assert.match(block, /continue-on-error:\s*true/, `${s.name} 必须 continue-on-error`)
    assert.match(block, /timeout-minutes:\s*\d+/, `${s.name} 必须设 timeout-minutes`)
    assert.match(block, new RegExp(`node ${s.script.replace(/\./g, '\\.')}`))
    assert.doesNotMatch(block, /set -euo pipefail[\s\S]*node scripts\/fx-rates[\s\S]*node scripts\/qdii/)
  }
  // 旧写法：三个脚本塞进同一个 set -e 步骤
  assert.doesNotMatch(YML, /set -euo pipefail\s+node scripts\/fx-rates\.mjs\s+node scripts\/qdii-funds\.mjs\s+node scripts\/corporate-actions\.mjs/)
  // Validate / Publish 仍在其后，且不依赖这三步的 success
  assert.doesNotMatch(YML, /node scripts\/fx-rates\.mjs/, 'fx.json 只由 fx-rates.yml 生产')
  const fxIdx = YML.indexOf('- name: Refresh QDII / cross-border funds')
  const validateIdx = YML.indexOf('- name: Validate research data')
  const publishIdx = YML.indexOf('- name: Publish')
  assert.ok(fxIdx > 0 && validateIdx > fxIdx && publishIdx > validateIdx)

  // job 超时须大于三步合计，并给 Validate/Publish 留时间（CA 不得再占满 30 分钟）
  const jobTimeout = Number(/jobs:\s*\n\s*refresh:\s*\n(?:.*\n)*?\s*timeout-minutes:\s*(\d+)/.exec(YML)?.[1] ?? 0)
  const stepTimeouts = steps.map(s => {
    const block = YML.split(`- name: ${s.name}`)[1]?.split(/\n {2}- name:/)[0] ?? ''
    return Number(/timeout-minutes:\s*(\d+)/.exec(block)?.[1] ?? 0)
  })
  assert.ok(jobTimeout >= 45, `job timeout-minutes 应 ≥ 45，实际 ${jobTimeout}`)
  assert.ok(stepTimeouts.every(t => t > 0 && t <= 15), `QDII/CA 单步应 ≤ 15 分钟：${stepTimeouts}`)
  assert.ok(stepTimeouts.reduce((a, b) => a + b, 0) + 10 <= jobTimeout, '各步合计 + 10 分钟余量不得超过 job 时限')
})

test('fx-rates.yml：中间价公布后（北京 09:40 / Vercel 10 点档）跑，唯一提交 fx.json，Vercel Cron 准点派发', () => {
  const fx = readFileSync(join(ROOT, '.github/workflows/fx-rates.yml'), 'utf8')
  assert.match(fx, /cron: '40 1 \* \* 1-5'/)
  assert.match(fx, /node scripts\/fx-rates\.mjs/)
  assert.match(fx, /git add public\/data\/fx\.json\n/)
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))
  assert.ok(vercel.crons.some(c => c.path.endsWith('workflow=fx-rates.yml') && c.schedule === '0 2 * * 1-5'))
  // 其他工作流不得再写 fx.json（避免双写）
  for (const f of ['company-refresh.yml', 'dcf-prefill.yml', 'ths-tabs.yml']) {
    assert.doesNotMatch(readFileSync(join(ROOT, '.github/workflows', f), 'utf8'), /fx-rates\.mjs|public\/data\/fx\.json/, f)
  }
})
