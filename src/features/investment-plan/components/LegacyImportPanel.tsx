// 已有计划时「复制旧投资计划页的记录」：只填空着的项，已有的保留本页的；对不上的列出来并可下载原文。
import React, { useMemo, useState } from 'react'
import { downloadTextFile } from '../backup'
import {
  confirmLegacyIntoExistingPlan,
  legacyExportJson,
  planLegacyMerge,
  readLegacyUnmapped,
  type LegacyMergeId,
} from '../legacyImport'
import { buildMigrationPreview, legacyHoldingWarningMessage } from '../migration'
import type { PlanRepository, StorageLike } from '../repository'
import type { Day, Instant, PlanDocument } from '../types'
import { writeReasonLabel } from '../uiLabels'

/** 旧页里对不上「我的计划」的部分 + 下载原文（两种复制流程共用） */
export function LegacyUnmappedNote({ storage, now }: { storage: StorageLike | null; now: Instant }): JSX.Element | null {
  const unmapped = useMemo(() => readLegacyUnmapped(storage), [storage])
  return (
    <div className="ip-legacy-unmapped">
      {unmapped.length > 0 ? (
        <>
          <p>
            <strong>这些带不过去：</strong>
          </p>
          <ul className="ip-list">
            {unmapped.map(u => (
              <li key={u.key}>
                {u.label}：{u.detail}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="ip-muted">旧页没有其他需要另存的内容。</p>
      )}
      <div className="ip-actions">
        <button
          type="button"
          className="tool-btn ip-btn"
          onClick={() => downloadTextFile(`plan2026-原记录-${now.slice(0, 10)}.json`, legacyExportJson(storage, now), 'application/json')}
        >
          下载旧页原记录（JSON）
        </button>
      </div>
      <p className="ip-muted">旧页原记录仍留在这台设备上，复制不会改动或删除它。</p>
    </div>
  )
}

export function LegacyImportPanel({
  storage,
  repository,
  doc,
  today,
  now,
  onDone,
  onCancel,
}: {
  storage: StorageLike | null
  repository: PlanRepository
  doc: PlanDocument
  today: Day
  now: Instant
  onDone: (message: string) => void
  onCancel: () => void
}): JSX.Element {
  const [preview, setPreview] = useState(() => buildMigrationPreview(storage, today, { includeCashflow: true }))
  const items = planLegacyMerge(preview, doc)
  const importable = items.filter(i => i.status === 'import')
  const [selected, setSelected] = useState<Set<LegacyMergeId>>(() => new Set(importable.map(i => i.id)))
  const [owned, setOwned] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const toggle = (id: LegacyMergeId, on: boolean): void =>
    setSelected(s => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const confirm = async (): Promise<void> => {
    if (!owned) {
      setError('请先确认「这是我在旧页填的记录」。')
      return
    }
    setBusy(true)
    setError('')
    const r = await confirmLegacyIntoExistingPlan(preview, selected, {
      storage,
      repository,
      expectedLocalRevision: doc.localRevision,
      now,
      today,
    })
    setBusy(false)
    if (!r.ok) {
      if (r.reason === 'stale') {
        setPreview(buildMigrationPreview(storage, today, { includeCashflow: true }))
        setError('旧页记录在预览后变了，已重新读取，请再核对一遍。')
      } else if (r.reason === 'nothing') setError('没有选中可复制的项。')
      else setError(writeReasonLabel(r.detail ?? 'patch-failed'))
      return
    }
    const names = items.filter(i => r.applied.includes(i.id)).map(i => i.label)
    const tail = !r.persisted ? '；本机写入失败，计划在内存中，请立刻备份' : r.receiptWritten ? '' : '；「已复制」标记没写入，之后再提示请勿重复复制'
    onDone(`已复制：${names.join('、')}${tail}`)
  }

  return (
    <section className="ip-migrate" aria-labelledby="ip-legacy-title">
      <h2 id="ip-legacy-title" className="ip-h2">
        复制旧投资计划页的记录
      </h2>
      <p className="ip-muted">
        旧投资计划页现在是作者示例，不再保存填写。你以前在那里存下的记录还在这台设备上，这里把能对上的复制进本页计划。
        本页计划已经有的项保留本页的，不覆盖。
      </p>
      {importable.length > 0 ? (
        <fieldset className="ip-fieldset">
          <legend>可以复制</legend>
          {importable.map(i => (
            <label key={i.id} className="ip-check">
              <input type="checkbox" checked={selected.has(i.id)} onChange={e => toggle(i.id, e.target.checked)} />
              <span>
                {i.label}：{i.detail}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p role="status">旧页没有能复制进本页计划的项。</p>
      )}
      {preview.candidates.holdingsWarnings.map(warning => (
        <p key={`${warning.index}-${warning.field}`} className="ip-muted" role="status">
          {legacyHoldingWarningMessage(warning)}
        </p>
      ))}
      {items.some(i => i.status !== 'import') && (
        <ul className="ip-list ip-muted">
          {items
            .filter(i => i.status !== 'import')
            .map(i => (
              <li key={i.id}>
                {i.label}：{i.detail}
              </li>
            ))}
        </ul>
      )}
      <LegacyUnmappedNote storage={storage} now={now} />
      {importable.length > 0 && (
        <label className="ip-check ip-check--required">
          <input type="checkbox" checked={owned} onChange={e => setOwned(e.target.checked)} />
          <span>这是我在旧页填的记录；我确认这些字段的来源与单位</span>
        </label>
      )}
      {error && (
        <p className="ip-error" role="alert">
          {error}
        </p>
      )}
      <div className="ip-actions">
        {importable.length > 0 && (
          <button type="button" className="tool-btn ip-btn" disabled={busy} onClick={() => void confirm()}>
            复制到本页计划
          </button>
        )}
        <button type="button" className="tool-btn ip-btn" onClick={onCancel}>
          {importable.length > 0 ? '取消' : '返回'}
        </button>
      </div>
    </section>
  )
}
