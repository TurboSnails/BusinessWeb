/** 整库本机备份：只导出清单内原文，不联网。 */
import { isForbiddenBackupKey, isPersonalDataKey, listStorageKeys } from './keys'

export const BACKUP_APP = 'businessweb' as const
export const BACKUP_KIND = 'local-backup' as const
export const BACKUP_VERSION = 1 as const

export type LocalBackupFile = {
  app: typeof BACKUP_APP
  kind: typeof BACKUP_KIND
  version: typeof BACKUP_VERSION
  exportedAt: string
  origin: string
  items: Record<string, string>
}

export type BackupParseResult =
  | { ok: true; backup: LocalBackupFile }
  | { ok: false; message: string }

export type RestoreAction = 'overwrite' | 'add' | 'keep'

export type RestoreRow = {
  key: string
  action: RestoreAction
}

const WRAPPER_KEYS = new Set(['app', 'kind', 'version', 'exportedAt', 'origin', 'items'])
const DANGEROUS = new Set(['__proto__', 'constructor', 'prototype'])

export function backupFilename(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `businessweb-local-backup-${y}-${m}-${d}.json`
}

export function downloadJson(filename: string, text: string, doc: Document = document): void {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = doc.createElement('a')
  a.href = url
  a.download = filename
  doc.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function collectPersonalItems(storage: Storage): Record<string, string> {
  const items: Record<string, string> = {}
  for (const key of listStorageKeys(storage)) {
    if (!isPersonalDataKey(key)) continue
    const raw = storage.getItem(key)
    if (raw !== null) items[key] = raw
  }
  return items
}

export function buildLocalBackup(storage: Storage, origin: string, now = new Date()): LocalBackupFile {
  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    origin,
    items: collectPersonalItems(storage),
  }
}

export function serializeLocalBackup(backup: LocalBackupFile): string {
  return JSON.stringify(backup, null, 2)
}

export function parseLocalBackup(text: string): BackupParseResult {
  let parsed: unknown
  try { parsed = JSON.parse(text) as unknown } catch { return { ok: false, message: '备份不是合法 JSON' } }
  if (!isPlainObject(parsed)) return { ok: false, message: '备份结构无效' }
  for (const key of Object.keys(parsed)) {
    if (DANGEROUS.has(key) || !WRAPPER_KEYS.has(key)) return { ok: false, message: '备份含有未知字段' }
  }
  if (parsed.app !== BACKUP_APP || parsed.kind !== BACKUP_KIND) return { ok: false, message: '不是本站本机备份文件' }
  if (parsed.version !== BACKUP_VERSION) return { ok: false, message: '备份版本不支持' }
  if (typeof parsed.exportedAt !== 'string' || typeof parsed.origin !== 'string') return { ok: false, message: '备份缺少导出时间或来源' }
  if (!isPlainObject(parsed.items)) return { ok: false, message: '备份条目无效' }
  const items: Record<string, string> = {}
  for (const key of Object.keys(parsed.items)) {
    if (DANGEROUS.has(key)) return { ok: false, message: '备份含有非法键' }
    if (isForbiddenBackupKey(key)) return { ok: false, message: `备份含有凭据键 ${key}，已拒绝` }
    if (!isPersonalDataKey(key)) return { ok: false, message: `备份含有未列入清单的键 ${key}` }
    const value = parsed.items[key]
    if (typeof value !== 'string') return { ok: false, message: `键 ${key} 的值必须是原文` }
    items[key] = value
  }
  return {
    ok: true,
    backup: {
      app: BACKUP_APP,
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      exportedAt: parsed.exportedAt,
      origin: parsed.origin,
      items,
    },
  }
}

export function planRestore(backup: LocalBackupFile, storage: Storage): RestoreRow[] {
  const rows: RestoreRow[] = []
  const backupKeys = new Set(Object.keys(backup.items))
  for (const key of Object.keys(backup.items).sort()) {
    rows.push({ key, action: storage.getItem(key) === null ? 'add' : 'overwrite' })
  }
  for (const key of listStorageKeys(storage).sort()) {
    if (!isPersonalDataKey(key) || backupKeys.has(key)) continue
    if (storage.getItem(key) !== null) rows.push({ key, action: 'keep' })
  }
  return rows
}

// localStorage 没有事务。先检查全部键，写入失败后逆序补偿，避免悄悄留下半份账本。
export function applyRestore(storage: Storage, backup: LocalBackupFile) {
  const failed: string[] = []
  const rollbackFailed: string[] = []
  const before = new Map<string, string | null>()
  for (const key of Object.keys(backup.items)) {
    if (!isPersonalDataKey(key)) { failed.push(key); continue }
    try { before.set(key, storage.getItem(key)) } catch { failed.push(key) }
  }
  if (failed.length) return { failed, rollbackFailed }

  const written: string[] = []
  for (const [key, old] of before) {
    const raw = backup.items[key]
    try {
      if (storage.getItem(key) !== old) throw new Error('本机数据有变化')
      if (raw === old) continue
      storage.setItem(key, raw)
      written.push(key)
    } catch {
      failed.push(key)
      for (const changed of written.reverse()) {
        try {
          if (storage.getItem(changed) !== backup.items[changed]) { rollbackFailed.push(changed); continue }
          const original = before.get(changed)
          if (original == null) storage.removeItem(changed)
          else storage.setItem(changed, original)
        } catch { rollbackFailed.push(changed) }
      }
      break
    }
  }
  return { failed, rollbackFailed }
}
