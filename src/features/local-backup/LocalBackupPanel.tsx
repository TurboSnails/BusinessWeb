import React, { useRef, useState } from 'react'
import { labelForKey } from './keys'
import {
  applyRestore,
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
  const [pending, setPending] = useState<{ backup: LocalBackupFile; rows: RestoreRow[] } | null>(null)

  const exportNow = (): void => {
    setError(''); setNotice('')
    const storage = safeStorage()
    if (!storage) { setError('本机存储不可用'); return }
    const backup = buildLocalBackup(storage, window.location.origin)
    downloadJson(backupFilename(), serializeLocalBackup(backup))
    setNotice(`已导出 ${Object.keys(backup.items).length} 个键`)
  }

  const onPick = async (file: File | undefined): Promise<void> => {
    setError(''); setNotice(''); setPending(null)
    if (!file) return
    const parsed = parseLocalBackup(await file.text())
    if (!parsed.ok) { setError(parsed.message); return }
    const storage = safeStorage()
    if (!storage) { setError('本机存储不可用'); return }
    setPending({ backup: parsed.backup, rows: planRestore(parsed.backup, storage) })
  }

  const confirmRestore = (): void => {
    if (!pending) return
    const storage = safeStorage()
    if (!storage) { setError('本机存储不可用'); return }
    const snapshot = buildLocalBackup(storage, window.location.origin)
    downloadJson(backupFilename(), serializeLocalBackup(snapshot))
    const { failed } = applyRestore(storage, pending.backup)
    setPending(null)
    if (failed.length) setError(`以下键写入失败：${failed.join('、')}`)
    else setNotice('已按备份恢复。本机多出来的键未删除。')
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
          <p>恢复前会先自动下载当前快照。请核对每个键：</p>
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
