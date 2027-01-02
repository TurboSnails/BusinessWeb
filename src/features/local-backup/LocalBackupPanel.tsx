import React, { useRef, useState } from 'react'
import { recordExport } from './reminder'
import { labelForKey } from './keys'
import {
  applyRestore,
  collectPersonalItems,
  backupFilename,
  buildLocalBackup,
  downloadJson,
  parseLocalBackup,
  planRestore,
  serializeLocalBackup,
  type LocalBackupFile,
  type RestoreRow,
} from './backup'
import './LocalBackupPanel.css'

const ACTION_TEXT: Record<RestoreRow['action'], string> = {
  overwrite: '将覆盖',
  add: '新增',
  keep: '本机有而备份无（保留不删）',
}

function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

export default function LocalBackupPanel(): JSX.Element {
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<{ backup: LocalBackupFile; rows: RestoreRow[]; before: Record<string, string> } | null>(null)

  const exportNow = (): void => {
    setError(''); setNotice('')
    const storage = safeStorage()
    if (!storage) { setError('本机存储不可用'); return }
    try {
      const backup = buildLocalBackup(storage, window.location.origin)
      downloadJson(backupFilename(), serializeLocalBackup(backup))
      recordExport(storage, backup.exportedAt)
      setNotice(`已请求下载 ${Object.keys(backup.items).length} 项记录，请确认文件已保存。备份含个人记录，请妥善保管。`)
    } catch { setError('无法导出本机记录，请检查浏览器存储及下载权限。') }
  }

  const onPick = async (file: File | undefined): Promise<void> => {
    setError(''); setNotice(''); setPending(null)
    if (!file) return
    try {
      const parsed = parseLocalBackup(await file.text())
      if (!parsed.ok) { setError(parsed.message); return }
      const storage = safeStorage()
      if (!storage) { setError('本机存储不可用'); return }
      setPending({ backup: parsed.backup, rows: planRestore(parsed.backup, storage), before: collectPersonalItems(storage) })
    } catch { setError('无法读取备份文件或本机记录。') }
  }

  const confirmRestore = (): void => {
    if (!pending) return
    const storage = safeStorage()
    if (!storage) { setError('本机存储不可用'); return }
    setPending(null)
    setError(''); setNotice('')
    try {
      const snapshot = buildLocalBackup(storage, window.location.origin)
      if (Object.keys(pending.backup.items).some(key => snapshot.items[key] !== pending.before[key])) {
        setError('预览后本机记录发生变化，未恢复。请重新选择备份核对。')
        return
      }
      downloadJson('before-restore-' + backupFilename(), serializeLocalBackup(snapshot))
      const { failed, rollbackFailed } = applyRestore(storage, pending.backup)
      if (rollbackFailed.length) setError('恢复中断，以下记录未能还原，请核对恢复前快照：' + rollbackFailed.join('、'))
      else if (failed.length) setError('恢复失败，已撤销本次写入。请检查存储空间和权限：' + failed.join('、'))
      else setNotice('已按备份恢复。本机多出来的键未删除。请刷新已打开的页面。')
    } catch { setError('无法生成恢复前快照，已停止恢复。') }
  }

  return (
    <div className="local-backup">
      <p className="local-backup__lead">
        个人数据只在这台浏览器里读写，不会上传。Vercel 主站与 GitHub Pages 镜像的本机数据互不相通，可用此功能把记录搬到另一处。
      </p>
      <div className="local-backup__actions">
        <button type="button" className="tool-btn tool-btn--primary" onClick={exportNow}>导出本机备份</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="选择本机备份文件" onChange={e => { void onPick(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" className="tool-btn" onClick={() => fileRef.current?.click()}>选择备份恢复</button>
      </div>
      {pending && (
        <div className="local-backup__preview">
          <p>确认恢复时会请求下载当前快照。若有重要记录，请先单独导出并确认文件已保存。</p>
          <ul>
            {pending.rows.map(row => (
              <li key={`${row.action}:${row.key}`}>
                <strong>{ACTION_TEXT[row.action]}</strong>
                <span>{labelForKey(row.key)}</span>
                <code>{row.key}</code>
              </li>
            ))}
          </ul>
          <div className="local-backup__actions">
            <button type="button" className="tool-btn tool-btn--danger" onClick={confirmRestore}>确认恢复</button>
            <button type="button" className="tool-btn" onClick={() => setPending(null)}>取消</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="local-backup__error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}
