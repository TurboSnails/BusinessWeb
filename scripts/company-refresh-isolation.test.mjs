// company-refresh：FX / QDII / 公司行动必须拆成独立步骤，任一非零退出不得挡住后续 Validate / Publish。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const YML = readFileSync(join(ROOT, '.github/workflows/company-refresh.yml'), 'utf8')

test('FX、QDII、公司行动是三个独立步骤，各自 continue-on-error，且不共用 set -e 串联', () => {
  const steps = [
    { name: 'Refresh FX rates', script: 'scripts/fx-rates.mjs' },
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
  const fxIdx = YML.indexOf('- name: Refresh FX rates')
  const validateIdx = YML.indexOf('- name: Validate research data')
  const publishIdx = YML.indexOf('- name: Publish')
  assert.ok(fxIdx > 0 && validateIdx > fxIdx && publishIdx > validateIdx)
})
