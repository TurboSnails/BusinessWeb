// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { FORBIDDEN_BACKUP_KEYS, isPersonalDataKey, PERSONAL_DATA_KEYS } from './keys'
import { applyRestore, buildLocalBackup, parseLocalBackup, planRestore, serializeLocalBackup } from './backup'

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = { ...initial }
  return {
    get length() { return Object.keys(data).length },
    clear() { for (const k of Object.keys(data)) delete data[k] },
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null },
    setItem(k, v) { data[k] = String(v) },
    removeItem(k) { delete data[k] },
    key(i) { return Object.keys(data)[i] ?? null },
  }
}

describe('local backup keys', () => {
  it('清单含任务点名的个人键，不含 token', () => {
    const keys = PERSONAL_DATA_KEYS.map(item => item.key)
    for (const key of ['rn-candidates', 'rn-decision-quality-v1', 'businessweb:return-attribution:v1', 'life-weekly-review-v1', 'businessweb:investment-plan:v1', 'businessweb:investment-plan:theme-caps:v1', 'businessweb:return-attribution:benchmark']) {
      expect(keys).toContain(key)
    }
    for (const key of FORBIDDEN_BACKUP_KEYS) expect(isPersonalDataKey(key)).toBe(false)
    expect(isPersonalDataKey('businessweb:decision-desk:v1:us:1')).toBe(true)
    expect(isPersonalDataKey('watch-quotes')).toBe(false)
  })
})

describe('export / parse / restore', () => {
  it('导出只含清单键原文，不含 token', () => {
    const storage = memoryStorage({
      'rn-candidates': '[]',
      'rn-candidates-token': 'secret-token-value-0123456789abcd',
      'pulse_sync_config': '{"token":"x"}',
      'watch-quotes': '{}',
      'businessweb:decision-desk:v1:us:9': '{"ok":true}',
    })
    const backup = buildLocalBackup(storage, 'https://example.test', new Date('2026-12-21T00:00:00.000Z'))
    expect(backup).toMatchObject({ app: 'businessweb', kind: 'local-backup', version: 1, origin: 'https://example.test' })
    expect(backup.items).toEqual({ 'rn-candidates': '[]', 'businessweb:decision-desk:v1:us:9': '{"ok":true}' })
    expect(JSON.stringify(backup)).not.toContain('secret-token')
  })

  it('拒绝坏结构、未知键和凭据键', () => {
    expect(parseLocalBackup('{').ok).toBe(false)
    expect(parseLocalBackup(JSON.stringify({ app: 'businessweb', kind: 'local-backup', version: 1, exportedAt: 't', origin: 'o', items: { 'watch-quotes': '{}' } })).ok).toBe(false)
    expect(parseLocalBackup(JSON.stringify({ app: 'businessweb', kind: 'local-backup', version: 1, exportedAt: 't', origin: 'o', items: { 'rn-candidates-token': 'abc' } })).ok).toBe(false)
  })

  it('恢复计划标出覆盖、新增、本机独有；写入失败报告键名', () => {
    const storage = memoryStorage({ 'rn-candidates': '[]', 'life-weekly-review-v1': '{"version":1,"weeks":{}}' })
    const parsed = parseLocalBackup(serializeLocalBackup({
      app: 'businessweb', kind: 'local-backup', version: 1, exportedAt: 't', origin: 'o',
      items: { 'rn-candidates': '[{"x":1}]', 'rn-decision-quality-v1': '{"version":1,"reviews":[]}' },
    }))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(planRestore(parsed.backup, storage)).toEqual([
      { key: 'rn-candidates', action: 'overwrite' },
      { key: 'rn-decision-quality-v1', action: 'add' },
      { key: 'life-weekly-review-v1', action: 'keep' },
    ])
    const original = storage.setItem.bind(storage)
    storage.setItem = (key, value) => { if (key === 'rn-decision-quality-v1') throw new Error('quota'); original(key, value) }
    expect(applyRestore(storage, parsed.backup).failed).toEqual(['rn-decision-quality-v1'])
    expect(storage.getItem('rn-candidates')).toBe('[]')
    expect(storage.getItem('life-weekly-review-v1')).toBe('{"version":1,"weeks":{}}')
  })
})

it('中途失败移除新增项，回滚被阻止时列出受影响的记录', () => {
  const storage = memoryStorage()
  const backup = buildLocalBackup(memoryStorage({ 'rn-candidates': '[1]', 'life-weekly-review-v1': '{}' }), 'origin')
  const set = storage.setItem.bind(storage)
  storage.setItem = (k, v) => { if (k === 'life-weekly-review-v1') throw Error(); set(k,v) }
  expect(applyRestore(storage, backup)).toEqual({ failed: ['life-weekly-review-v1'], rollbackFailed: [] })
  expect(storage.length).toBe(0)
  storage.removeItem = () => { throw Error() }
  expect(applyRestore(storage, backup).rollbackFailed).toEqual(['rn-candidates'])
})

import { backupReminder, recordExport } from './reminder'
it('仅有记录才提醒，手动导出后 30 天再提示，导出时间不随备份迁移', () => {
  localStorage.clear()
  expect(backupReminder(false)).toBeNull()
  localStorage.setItem('businessweb.valuation.report.v2:one', '{}')
  expect(backupReminder(false)).toBeTruthy()
  recordExport(localStorage, '2026-01-01T00:00:00Z')
  expect(backupReminder(true, Date.parse('2026-01-30'))).toBeNull()
  expect(backupReminder(true, Date.parse('2026-01-31'))).toMatch(/30 天/)
  expect(Object.keys(buildLocalBackup(localStorage, '').items)).toEqual(['businessweb.valuation.report.v2:one'])
  localStorage.clear()
})
