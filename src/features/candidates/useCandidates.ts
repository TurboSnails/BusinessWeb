import { useCallback, useEffect, useRef, useState } from 'react'
import { addDecision, archiveCandidate, CANDIDATE_CORRUPT_MESSAGE, clearToken, markAlertSeen, restoreCandidate, setCandidateAlert, snoozeAlert, loadToken, mergeCandidates, moveCandidate, readCloud, readLocal, removeCandidate, saveLocal, saveToken, setCandidateNote, toggleCandidate, writeCloud } from './store'
import type { CloudError } from './store'
import type { ArchiveReason, CandidateAlertRule, CandidateItem, CandidateMarket, DecisionRecord } from './validation'

export type SyncState = 'no-token' | 'syncing' | 'synced' | 'error'
export type CandidateWriteResult = { localSaved: boolean; cloudError: CloudError | null }
const LOCAL_SAVE_ERROR = '本次修改未保存到本机；当前内容仅保留在本页，刷新可能丢失，请恢复浏览器存储后重试。'

// 本机先尝试写入（内存立即可见），有 token 时再同步到云端；写入串行化，版本冲突时用云端最新数据覆盖本机并提示。
export function useCandidates(enabled: boolean) {
  const [initial] = useState(readLocal)
  const [items, setItems] = useState<CandidateItem[]>(initial.items)
  const [token, setToken] = useState<string | null>(loadToken)
  const [state, setState] = useState<SyncState>(token ? 'syncing' : 'no-token')
  const [message, setMessage] = useState('')
  const [localError, setLocalError] = useState(initial.corrupt ? CANDIDATE_CORRUPT_MESSAGE : '')
  const [corrupt, setCorrupt] = useState(initial.corrupt)
  const [corruptRaw, setCorruptRaw] = useState(initial.corrupt ? initial.raw : '')
  const itemsRef = useRef(items)
  const corruptRef = useRef(initial.corrupt)
  const revision = useRef<number | null>(null)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const dirty = useRef(false) // 上次写入失败：本机有未上传改动，下次拉取要合并而不是被云端覆盖

  const fail = useCallback((e: unknown): void => {
    const err = e as CloudError
    if (err?.kind === 'auth') { clearToken(); setToken(null); setState('no-token'); setMessage('Token 无效，请重新输入'); return }
    setState('error'); setMessage(err?.message ?? '同步失败')
  }, [])
  const apply = (next: CandidateItem[], recover = false): boolean => {
    if (corruptRef.current && !recover) {
      setLocalError(CANDIDATE_CORRUPT_MESSAGE)
      return false
    }
    itemsRef.current = next
    setItems(next)
    const saved = saveLocal(next, recover ? { recover: true } : undefined)
    setLocalError(saved ? '' : (corruptRef.current ? CANDIDATE_CORRUPT_MESSAGE : LOCAL_SAVE_ERROR))
    if (saved && recover) {
      corruptRef.current = false
      setCorrupt(false)
      setCorruptRaw('')
    }
    return saved
  }

  // 拉取云端并与本机合并；首次连接（revision 未知）时把本机独有项补传
  const pull = useCallback((tk: string): Promise<void> => {
    queue.current = queue.current.then(async () => {
      if (corruptRef.current) {
        setLocalError(CANDIDATE_CORRUPT_MESSAGE)
        setState(s => (s === 'no-token' ? s : 'error'))
        return
      }
      setState('syncing')
      try {
        const cloud = await readCloud(tk)
        const first = revision.current === null || dirty.current
        const merged = first ? mergeCandidates(cloud.items, itemsRef.current) : cloud.items
        revision.current = cloud.revision
        apply(merged)
        if (first && JSON.stringify(merged) !== JSON.stringify(cloud.items)) { await writeCloud(tk, merged, cloud.revision); revision.current = cloud.revision + 1 }
        dirty.current = false
        setState('synced'); setMessage('')
      } catch (e) { fail(e) }
    })
    return queue.current
  }, [fail])

  useEffect(() => { if (enabled && token && !corruptRef.current) void pull(token) }, [enabled, token, pull])

  // 本机与云端结果分开返回；冲突时仍会换成云端最新数据，调用方不能把这次操作报为成功。
  const push = (next: CandidateItem[]): Promise<CandidateWriteResult> => {
    if (corruptRef.current) {
      setLocalError(CANDIDATE_CORRUPT_MESSAGE)
      return Promise.resolve({ localSaved: false, cloudError: null })
    }
    const localSaved = apply(next)
    const tk = token
    if (!tk) return Promise.resolve({ localSaved, cloudError: null })
    let result: CloudError | null = null
    queue.current = queue.current.then(async () => {
      if (revision.current === null) return
      setState('syncing')
      try {
        await writeCloud(tk, next, revision.current)
        revision.current += 1; setState('synced'); setMessage('')
      } catch (e) {
        dirty.current = true
        result = (e as CloudError) ?? { kind: 'unavailable', message: '同步失败' }
        if ((e as CloudError)?.kind === 'conflict') {
          try { const cloud = await readCloud(tk); revision.current = cloud.revision; apply(cloud.items); dirty.current = false; setState('synced'); setMessage('其他设备已更新候选池，已刷新为最新，请重新操作') } catch (e2) { fail(e2) }
        } else fail(e)
      }
    })
    return queue.current.then(() => ({ localSaved, cloudError: result }))
  }

  const toggleWithResult = (market: CandidateMarket, code: string): Promise<CandidateWriteResult> => {
    const next = toggleCandidate(itemsRef.current, market, code)
    if (next === itemsRef.current) {
      setMessage('这家公司已有决策记录，如需归档请到候选池操作')
      return Promise.resolve({ localSaved: true, cloudError: null })
    }
    return push(next)
  }

  return {
    items, state, message, localError, corrupt, corruptRaw,
    toggle: (market: CandidateMarket, code: string): void => { void toggleWithResult(market, code) },
    toggleWithResult,
    remove: (market: CandidateMarket, code: string): Promise<CandidateWriteResult> => push(removeCandidate(itemsRef.current, market, code)),
    archive: (market: CandidateMarket, code: string, reason: ArchiveReason, note?: string): Promise<CandidateWriteResult> => push(archiveCandidate(itemsRef.current, market, code, reason, note)),
    restore: (market: CandidateMarket, code: string): Promise<CandidateWriteResult> => push(restoreCandidate(itemsRef.current, market, code)),
    addDecision: (market: CandidateMarket, code: string, record: DecisionRecord): Promise<CandidateWriteResult> => push(addDecision(itemsRef.current, market, code, record)),
    /** 本机或云端任一失败都保留输入并返回错误；云端冲突仍会换成最新数据 */
    setAlert: async (market: CandidateMarket, code: string, alert: CandidateAlertRule | undefined): Promise<{ synced: boolean; message?: string }> => {
      const next = setCandidateAlert(itemsRef.current, market, code, alert)
      if (next === itemsRef.current) throw new Error('提醒设置无效，请检查条件价')
      const { localSaved, cloudError } = await push(next)
      if (cloudError?.kind === 'conflict') throw new Error('其他设备刚更新了候选池，已刷新为最新，请再保存一次')
      const problems = [
        !localSaved && LOCAL_SAVE_ERROR,
        cloudError && `${localSaved ? '已保存在本机；' : ''}云端同步失败：${cloudError.message}`,
      ].filter(Boolean)
      return problems.length ? { synced: false, message: problems.join(' ') } : { synced: true }
    },
    markAlertSeen: (market: CandidateMarket, code: string): Promise<CandidateWriteResult> => push(markAlertSeen(itemsRef.current, market, code)),
    snoozeAlert: (market: CandidateMarket, code: string, until: string): Promise<CandidateWriteResult> => push(snoozeAlert(itemsRef.current, market, code, until)),
    move: (from: number, to: number): Promise<CandidateWriteResult> => push(moveCandidate(itemsRef.current, from, to)),
    setNote: (market: CandidateMarket, code: string, note: string): Promise<CandidateWriteResult> => push(setCandidateNote(itemsRef.current, market, code, note)),
    clear: (): Promise<CandidateWriteResult> => push([]),
    connect: (value: string): boolean => { if (!saveToken(value)) return false; revision.current = null; setToken(value.trim()); return true },
    retry: (): void => { if (token) void pull(token) },
    retryLocal: (): boolean => {
      if (corruptRef.current) {
        setLocalError(CANDIDATE_CORRUPT_MESSAGE)
        return false
      }
      const saved = saveLocal(itemsRef.current)
      setLocalError(saved ? '' : LOCAL_SAVE_ERROR)
      return saved
    },
    importList: (next: CandidateItem[]): boolean => {
      const saved = apply(next, true)
      if (saved && token) {
        dirty.current = true
        void push(next)
      }
      return saved
    },
  }
}
