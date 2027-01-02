const LAST_EXPORT = 'businessweb.backup.requested.v1'
const MONTH = 30 * 24 * 60 * 60 * 1000

// 仅记录手动触发，不把恢复前快照视为定期备份，也不将本机时间带到其他设备。
export function recordExport(storage: Storage, iso: string) {
  try { storage.setItem(LAST_EXPORT, iso) } catch { /* 下载已触发，存储受限时下次仍提醒 */ }
}

export function backupReminder(hasRecords: boolean, now = Date.now()): string | null {
  try {
    const last = Date.parse(localStorage.getItem(LAST_EXPORT) ?? '')
    if (last <= now && now - last < MONTH) return null
    if (!hasRecords) {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith('businessweb.valuation.report.v2:')) { hasRecords = true; break }
      }
      if (!hasRecords && !localStorage.getItem('businessweb.valuation.v1')?.trim().startsWith('[{')) return null
    }
    return last <= now ? '已满 30 天，更新备份' : '备份本机记录'
  } catch { return null }
}
