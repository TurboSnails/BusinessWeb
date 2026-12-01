// 研究持仓（「我的持仓」）的录入与逐条调整：批量粘贴、逐条添加、每条的市值 / 主题 / 关联候选 / 原币明细，
// 以及「只记合计」「声明记录完整」。首页「我的持仓与收益」和向导第 3 步共用；只改 research / researchTotalOnly / researchCompleteAt。
import React, { useState } from 'react'
import { normalizeYuanInput } from '../money'
import type { PlanPatchFn } from '../patchTypes'
import type { Day, Instant, PlanDocument, ResearchPosition } from '../types'
import { FX_HINT, writeReasonLabel } from '../uiLabels'
import type { CandidateItem } from '../../candidates/validation'
import { CandidateLinkField, ExposureFields, HoldingDetailFields, linkCandidate } from './HoldingFields'
import { useCandidateNames } from './useCandidateNames'
import { ResearchImportPanel } from './ResearchImportPanel'

function freshId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID?.() ?? Date.now()}`
}

function emptyResearch(id: string): ResearchPosition {
  return {
    id,
    label: '研究持仓',
    mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
    instrument: null,
    candidateRef: null,
    riskTags: [],
    exposure: { currency: null, market: null, sector: null },
    holding: null,
  }
}

/** 标签输入：逗号（含全角）或顿号分隔，去重，每个 1–32 字，最多 8 个（与校验上限一致） */
export function parseTagInput(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,，、]/)
        .map(s => s.trim())
        .filter(s => s.length >= 1 && s.length <= 32),
    ),
  ].slice(0, 8)
}

export function ResearchHoldingsEditor({
  doc,
  today,
  now,
  onPatch,
  candidates = [],
  loadNames = false,
}: {
  doc: PlanDocument
  today: Day
  now: Instant
  onPatch: PlanPatchFn
  /** 本机候选池（只读），「关联候选」用 */
  candidates?: CandidateItem[]
  /** 编辑区已展开：载入公司名给「关联候选」下拉（没展开时点到下拉也会载入） */
  loadNames?: boolean
}): JSX.Element {
  const [wantNames, setWantNames] = useState(false)
  const candidateNames = useCandidateNames((loadNames || wantNames) && candidates.length > 0 && doc.research.length > 0)
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({})
  const [draftAsOf, setDraftAsOf] = useState<Record<string, string>>({})
  const [verifyIds, setVerifyIds] = useState<Record<string, boolean>>({})
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [total, setTotal] = useState(doc.researchTotalOnly?.value?.amount ?? '')
  const [totalAsOf, setTotalAsOf] = useState(doc.researchTotalOnly?.asOf ?? '')
  const [totalVerify, setTotalVerify] = useState(false)
  const [error, setError] = useState('')
  // 页内两步确认（不弹窗）：正在确认删除的那一行 / 全部清空
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const clearRowError = (id: string): void =>
    setRowError(e => {
      const next = { ...e }
      delete next[id]
      return next
    })

  const saveTotal = async (): Promise<void> => {
    const amount = normalizeYuanInput(total)
    if (total.trim() && !amount) {
      setError('研究合计金额无效')
      return
    }
    if (amount && !totalAsOf) {
      setError('请填写研究合计估值日期')
      return
    }
    if (amount && !totalVerify) {
      setError('请勾选研究合计「已按该日核对」')
      return
    }
    if (doc.research.length > 0) {
      if (!window.confirm(`切换后将不再计入已记的 ${doc.research.length} 条研究持仓，确认替换？`)) return
    }
    setError('')
    const r = await onPatch(
      latest => ({
        ...latest,
        research: [],
        researchTotalOnly: amount
          ? {
              value: { currency: 'CNY', amount },
              asOf: totalAsOf,
              source: 'manual',
              verifiedAt: now,
            }
          : null,
        researchCompleteAt: null,
      }),
      doc.localRevision,
    )
    if (!r.ok) setError(writeReasonLabel(r.reason ?? 'invalid'))
  }

  const addOne = async (): Promise<void> => {
    if (doc.researchTotalOnly?.value) {
      if (!window.confirm('切换后将不再计入研究合计金额，确认替换？')) return
    }
    const id = freshId('research')
    const r = await onPatch(
      latest => ({
        ...latest,
        researchTotalOnly: null,
        research: [...latest.research, emptyResearch(id)],
        researchCompleteAt: null,
      }),
      doc.localRevision,
    )
    if (!r.ok) setError(writeReasonLabel(r.reason ?? 'invalid'))
  }

  const saveMark = async (id: string): Promise<void> => {
    const amountRaw = draftAmounts[id] ?? doc.research.find(r => r.id === id)?.mark.value?.amount ?? ''
    const asOf = draftAsOf[id] ?? doc.research.find(r => r.id === id)?.mark.asOf ?? ''
    const yuan = normalizeYuanInput(amountRaw)
    if (amountRaw.trim() && !yuan) {
      setRowError(e => ({ ...e, [id]: '金额无效' }))
      return
    }
    if (yuan && !asOf) {
      setRowError(e => ({ ...e, [id]: '请填写估值日期' }))
      return
    }
    if (yuan && asOf > today) {
      setRowError(e => ({ ...e, [id]: '估值日期不能晚于今天' }))
      return
    }
    if (yuan && !verifyIds[id]) {
      setRowError(e => ({ ...e, [id]: '请勾选「这些金额已按该日核对」' }))
      return
    }
    clearRowError(id)
    const r = await onPatch(
      latest => ({
        ...latest,
        researchCompleteAt: null,
        research: latest.research.map(row => {
          if (row.id !== id) return row
          if (!amountRaw.trim()) {
            return { ...row, mark: { value: null, asOf: null, source: 'manual', verifiedAt: null } }
          }
          return {
            ...row,
            mark: {
              value: { currency: 'CNY', amount: yuan! },
              asOf,
              source: 'manual',
              verifiedAt: now,
            },
          }
        }),
      }),
      doc.localRevision,
    )
    if (!r.ok) setRowError(e => ({ ...e, [id]: writeReasonLabel(r.reason ?? 'invalid') }))
  }

  const updateRow = async (id: string, change: (row: ResearchPosition) => ResearchPosition): Promise<void> => {
    clearRowError(id)
    const r = await onPatch(
      latest => ({
        ...latest,
        research: latest.research.map(row => (row.id === id ? change(row) : row)),
      }),
      doc.localRevision,
    )
    if (!r.ok) setRowError(e => ({ ...e, [id]: writeReasonLabel(r.reason ?? 'invalid') }))
  }

  const dropDrafts = (ids: string[]): void => {
    const strip = <T,>(m: Record<string, T>): Record<string, T> => {
      const next = { ...m }
      for (const id of ids) delete next[id]
      return next
    }
    setDraftAmounts(strip)
    setDraftAsOf(strip)
    setVerifyIds(strip)
    setRowError(strip)
  }

  const removeRow = async (id: string): Promise<void> => {
    clearRowError(id)
    const r = await onPatch(
      latest => ({
        ...latest,
        research: latest.research.filter(row => row.id !== id),
        researchCompleteAt: null,
      }),
      doc.localRevision,
    )
    setConfirmDelete(null)
    if (!r.ok) {
      setRowError(e => ({ ...e, [id]: writeReasonLabel(r.reason ?? 'invalid') }))
      return
    }
    dropDrafts([id])
  }

  const clearAll = async (): Promise<void> => {
    setError('')
    const ids = doc.research.map(row => row.id)
    const r = await onPatch(
      latest => ({
        ...latest,
        research: [],
        researchCompleteAt: null,
      }),
      doc.localRevision,
    )
    setConfirmClear(false)
    if (!r.ok) {
      setError(writeReasonLabel(r.reason ?? 'invalid'))
      return
    }
    setConfirmDelete(null)
    dropDrafts(ids)
  }

  return (
    <div className="ip-research" data-testid="ip-research-editor">
      <ResearchImportPanel doc={doc} onPatch={onPatch} candidates={candidates} />
      <div className="ip-actions">
        <button type="button" className="tool-btn ip-btn" onClick={() => void addOne()}>
          逐条添加研究持仓
        </button>
      </div>
      {doc.research.length > 0 && (
        <>
          <h3 className="ip-h3">逐条调整（{doc.research.length} 条）</h3>
          <p className="ip-muted">{FX_HINT}</p>
          <div className="ip-actions" role="group" aria-label="全部清空持仓">
            {confirmClear ? (
              <>
                <span className="ip-warn-inline" role="status">
                  清空全部 {doc.research.length} 条持仓？配置类别和预算不受影响，清空前可先在「计划工具」里备份。
                </span>
                <button type="button" className="tool-btn tool-btn--danger ip-btn" onClick={() => void clearAll()}>
                  确认清空
                </button>
                <button type="button" className="tool-btn ip-btn" onClick={() => setConfirmClear(false)} autoFocus>
                  取消
                </button>
              </>
            ) : (
              <button type="button" className="tool-btn ip-btn" onClick={() => setConfirmClear(true)}>
                全部清空
              </button>
            )}
          </div>
        </>
      )}
      <ul className="ip-rows">
        {doc.research.map(row => {
          const amountVal = draftAmounts[row.id] ?? row.mark.value?.amount ?? ''
          const asOfVal = draftAsOf[row.id] ?? row.mark.asOf ?? ''
          return (
            <li key={row.id} className="ip-row">
              <label className="ip-field">
                <span>标签</span>
                <input value={row.label} onChange={e => void updateRow(row.id, r => ({ ...r, label: e.target.value.slice(0, 80) }))} />
              </label>
              <label className="ip-field">
                <span>市值（元）</span>
                <input
                  inputMode="decimal"
                  value={amountVal}
                  onChange={e => setDraftAmounts(d => ({ ...d, [row.id]: e.target.value }))}
                />
              </label>
              <label className="ip-field">
                <span>估值日期</span>
                <input
                  type="date"
                  value={asOfVal}
                  max={today}
                  onChange={e => setDraftAsOf(d => ({ ...d, [row.id]: e.target.value }))}
                />
              </label>
              <label className="ip-check">
                <input
                  type="checkbox"
                  checked={!!verifyIds[row.id]}
                  onChange={e => setVerifyIds(v => ({ ...v, [row.id]: e.target.checked }))}
                />
                <span>这些金额已按该日核对</span>
              </label>
              <button type="button" className="tool-btn ip-btn" onClick={() => void saveMark(row.id)}>
                保存本条市值
              </button>
              <label className="ip-field">
                <span>主题标签（逗号分隔，最多 8 个，用于「仓位分布与风险」分组）</span>
                <input
                  key={row.riskTags.join('\u0000')}
                  defaultValue={row.riskTags.join(',')}
                  onBlur={e => {
                    const tags = parseTagInput(e.target.value)
                    if (tags.join('\u0000') === row.riskTags.join('\u0000')) return
                    void updateRow(row.id, r => ({ ...r, riskTags: tags }))
                  }}
                />
              </label>
              <CandidateLinkField
                row={row}
                candidates={candidates}
                today={today}
                names={candidateNames}
                onWantNames={() => setWantNames(true)}
                onLink={item => void updateRow(row.id, r => linkCandidate(r, item))}
              />
              <ExposureFields row={row} onChange={exposure => void updateRow(row.id, r => ({ ...r, exposure }))} />
              <HoldingDetailFields
                row={row}
                today={today}
                now={now}
                onSave={async (holding, mark) => {
                  const r = await onPatch(
                    latest => ({
                      ...latest,
                      research: latest.research.map(x => (x.id === row.id ? { ...x, holding, mark } : x)),
                    }),
                    doc.localRevision,
                  )
                  if (!r.ok) setRowError(e => ({ ...e, [row.id]: writeReasonLabel(r.reason ?? 'invalid') }))
                }}
              />
              <div className="ip-actions" role="group" aria-label={`删除「${row.label}」`}>
                {confirmDelete === row.id ? (
                  <>
                    <span className="ip-warn-inline" role="status">
                      删除后收益对比和仓位分布都不再计入这条。
                    </span>
                    <button type="button" className="tool-btn tool-btn--danger ip-btn" onClick={() => void removeRow(row.id)}>
                      确认删除
                    </button>
                    <button type="button" className="tool-btn ip-btn" onClick={() => setConfirmDelete(null)} autoFocus>
                      取消
                    </button>
                  </>
                ) : (
                  <button type="button" className="tool-btn ip-btn" onClick={() => setConfirmDelete(row.id)}>
                    删除
                  </button>
                )}
              </div>
              {rowError[row.id] && (
                <p className="ip-error" role="alert">
                  {rowError[row.id]}
                </p>
              )}
            </li>
          )
        })}
      </ul>

      <details className="ip-details">
        <summary>其他记法：只记合计金额、声明记录完整</summary>
        <label className="ip-field">
          <span>或仅填主动合计（元）</span>
          <input inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} />
        </label>
        <label className="ip-field">
          <span>合计估值日期</span>
          <input type="date" value={totalAsOf} max={today} onChange={e => setTotalAsOf(e.target.value)} />
        </label>
        <label className="ip-check">
          <input type="checkbox" checked={totalVerify} onChange={e => setTotalVerify(e.target.checked)} />
          <span>这些金额已按该日核对</span>
        </label>
        <button type="button" className="tool-btn ip-btn" onClick={() => void saveTotal()}>
          保存研究合计
        </button>
        <label className="ip-check">
          <input
            type="checkbox"
            checked={!!doc.researchCompleteAt}
            onChange={e => {
              void onPatch(
                latest => ({
                  ...latest,
                  researchCompleteAt: e.target.checked ? now : null,
                }),
                doc.localRevision,
              )
            }}
          />
          <span>我声明研究持仓记录完整（未声明不得说额度内）</span>
        </label>
      </details>
      {error && (
        <p className="ip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
