// 研究持仓批量添加：粘贴清单 → 预览（交易地 / 币种、名称、主题、公司库与候选池核对、重复与解析失败）→ 确认后一次写入。
// 写入走和「添加研究持仓」同一条 onPatch（本机保存 + 云同步冲突处理不变）；金额留空，照常逐条填写。
import React, { useEffect, useMemo, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import type { CandidateItem } from '../../candidates/validation'
import { MARKET_LABEL as CANDIDATE_MARKET_LABEL } from '../../candidates/markets'
import { CURRENCY_LABEL, resolveExposure } from '../exposure'
import type { PlanPatchFn } from '../patchTypes'
import {
  buildCompanyBook,
  buildResearchRows,
  IMPORT_LIMITS,
  parseResearchPaste,
  selectImportLines,
  type CompanyBook,
  type CompanyRef,
  type ImportLine,
} from '../researchImport'
import type { PlanDocument, Venue } from '../types'
import { writeReasonLabel } from '../uiLabels'

const VENUE_LABEL: Record<Venue, string> = { cn: 'A股', hk: '港股', us: '美股' }
const KIND_LABEL = { crypto: '加密资产', gold: '黄金', silver: '白银' } as const
const STATUS_LABEL: Record<ImportLine['status'], string> = {
  new: '添加',
  duplicate: '重复，默认跳过',
  repeat: '清单内重复，跳过',
  error: '无法解析',
}

const NO_CANDIDATES: CandidateItem[] = []
const EXAMPLE = 'MSFT 微软 | 云计算\n00700 腾讯控股 | 互联网\n600519 贵州茅台 | 消费\n黄金 | 防守'

function newId(i: number): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${i}`
  return `research-${uuid}`
}

function marketText(l: ImportLine): string {
  const e = resolveExposure({
    label: l.label,
    exposure: l.exposure,
    instrument: l.venue && l.code ? { market: l.venue, code: l.code } : null,
    candidateRef: l.candidateRef,
  })
  const ccy = e.currency ? CURRENCY_LABEL[e.currency] : '未标注'
  if (l.kind === 'security' && l.venue) return `${VENUE_LABEL[l.venue]} · ${ccy}`
  if (l.kind && l.kind !== 'security') return `${KIND_LABEL[l.kind]}（非证券）· ${ccy}`
  return '—'
}

export function ResearchImportPanel({
  doc,
  onPatch,
  candidates = NO_CANDIDATES,
}: {
  doc: PlanDocument
  onPatch: PlanPatchFn
  candidates?: CandidateItem[]
}): JSX.Element {
  const [text, setText] = useState('')
  const [includeDuplicates, setIncludeDuplicates] = useState(false)
  const [book, setBook] = useState<CompanyBook | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const hasText = text.trim().length > 0

  useEffect(() => {
    if (!hasText || book !== undefined) return
    let cancelled = false
    loadDataJson<{ items?: CompanyRef[] }>('company-index.json').then(
      d => {
        if (!cancelled) setBook(buildCompanyBook(d.items ?? []))
      },
      () => {
        if (!cancelled) setBook(null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [hasText, book])

  const parsed = useMemo(
    () => (hasText ? parseResearchPaste(text, { companies: book ?? null, candidates, existing: doc.research }) : null),
    [hasText, text, book, candidates, doc.research],
  )
  const room = IMPORT_LIMITS.maxRows - doc.core.length - doc.research.length
  const wanted = parsed ? selectImportLines(parsed.lines, includeDuplicates) : []
  const addCount = Math.min(wanted.length, Math.max(0, room))
  const overflow = wanted.length - addCount
  const counts = parsed
    ? {
        dup: parsed.lines.filter(l => l.status === 'duplicate').length,
        repeat: parsed.lines.filter(l => l.status === 'repeat').length,
        error: parsed.lines.filter(l => l.status === 'error').length,
        adjusted: parsed.lines.filter(l => l.adjustments.length > 0).length,
      }
    : null

  const add = async (): Promise<void> => {
    if (!parsed || addCount === 0 || busy) return
    if (doc.researchTotalOnly?.value) {
      if (!window.confirm('切换后将不再计入研究合计金额，确认替换？')) return
    }
    setError('')
    setStatus('')
    setBusy(true)
    try {
      let added = 0
      const r = await onPatch(latest => {
        const latestRoom = IMPORT_LIMITS.maxRows - latest.core.length - latest.research.length
        const { rows } = buildResearchRows(parsed.lines, { includeDuplicates, room: latestRoom, makeId: newId })
        added = rows.length
        return {
          ...latest,
          researchTotalOnly: null,
          research: [...latest.research, ...rows],
          researchCompleteAt: null,
        }
      }, doc.localRevision)
      if (!r.ok) {
        setError(writeReasonLabel(r.reason ?? 'invalid'))
        return
      }
      setText('')
      setStatus(`已添加 ${added} 条研究持仓。金额、估值日期在下面各条里填写；主题可在每条的「主题标签」里改。`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ip-import" data-testid="ip-research-import">
      <h3 className="ip-h3">批量添加研究持仓（粘贴清单）</h3>
      <p className="ip-muted">
        每行一只：<code>代码 名称 | 主题</code>，名称可省略，主题用 <code>|</code> 或 Tab 隔开，多个主题用逗号。
        代码写美股代码、港股代码（00700 / 0700.HK）或 6 位 A 股代码；比特币、没有代码的黄金 / 白银直接写名称。
        先看预览，确认后才保存；金额留空，之后逐条填写。清单只保存在这台设备（及你自己开启的云同步）里。
      </p>
      <label className="ip-field">
        <span>持仓清单</span>
        <textarea
          rows={6}
          value={text}
          placeholder={EXAMPLE}
          spellCheck={false}
          onChange={e => {
            setText(e.target.value)
            setStatus('')
            setError('')
          }}
        />
      </label>

      {parsed && (
        <>
          {book === undefined && <p className="ip-muted">正在载入公司库，用来核对代码和名称…</p>}
          {book === null && <p className="ip-muted">公司库没有载入，代码和名称无法核对；仍可添加，请自己检查。</p>}
          <div className="ip-table-wrap">
            <table className="ip-table ip-import-table ip-stack-table">
              <caption>预览（还没保存）</caption>
              <thead>
                <tr>
                  <th scope="col">行</th>
                  <th scope="col">代码</th>
                  <th scope="col">市场 · 币种</th>
                  <th scope="col">名称</th>
                  <th scope="col">主题</th>
                  <th scope="col">核对</th>
                  <th scope="col">处理</th>
                </tr>
              </thead>
              <tbody>
                {parsed.lines.map(l => (
                  <tr key={l.line} className={`is-${l.status}`}>
                    <td className="ip-num" data-label="行">{l.line}</td>
                    <td className="ip-code" data-label="代码">{l.code ?? (l.kind && l.kind !== 'security' ? '—' : l.raw)}</td>
                    <td data-label="市场 · 币种">{marketText(l)}</td>
                    <td data-label="名称">
                      {l.name ?? '—'}
                      {l.nameSource === 'company' && <span className="ip-muted">（公司库）</span>}
                    </td>
                    <td data-label="主题">{l.themes.length ? l.themes.join('、') : <span className="ip-muted">未标</span>}</td>
                    <td data-label="核对">
                      {l.kind === 'security' ? (
                        <>
                          {l.company ? `公司库：${l.company.s ?? '有'}` : book ? '公司库：无' : '—'}
                          {l.candidateRef && (
                            <>
                              <br />
                              {`候选池：${CANDIDATE_MARKET_LABEL[l.candidateRef.market]}（自动关联）`}
                            </>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label="处理">
                      <strong>{STATUS_LABEL[l.status]}</strong>
                      {l.error && <span className="ip-import-note">{l.error}</span>}
                      {l.warnings.map(w => (
                        <span key={w} className="ip-import-note">
                          {w}
                        </span>
                      ))}
                      {l.adjustments.map(a => (
                        <span key={a} className="ip-import-note is-adjusted">
                          已调整：{a}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {counts && (
            <p className="ip-muted" role="status">
              共 {parsed.lines.length} 行：将添加 {addCount} 条
              {counts.dup ? `，与已有研究持仓重复 ${counts.dup} 条${includeDuplicates ? '（已选择照样添加）' : '（默认跳过）'}` : ''}
              {counts.repeat ? `，清单内重复 ${counts.repeat} 条（跳过）` : ''}
              {counts.error ? `，无法解析 ${counts.error} 行（不添加）` : ''}
              {counts.adjusted ? `，${counts.adjusted} 行为满足长度 / 个数上限做了调整` : ''}
              {parsed.truncatedLines ? `，超过 ${IMPORT_LIMITS.maxLines} 行的 ${parsed.truncatedLines} 行没有解析` : ''}。
              {overflow > 0 ? ` 配置类别与研究持仓合计最多 ${IMPORT_LIMITS.maxRows} 行，还能加 ${Math.max(0, room)} 行，多出的 ${overflow} 条不会添加。` : ''}
            </p>
          )}
          {counts && counts.dup > 0 && (
            <label className="ip-check">
              <input type="checkbox" checked={includeDuplicates} onChange={e => setIncludeDuplicates(e.target.checked)} />
              <span>重复的也添加（默认跳过已有的同一代码 / 同一类非证券）</span>
            </label>
          )}
          {doc.researchTotalOnly?.value && (
            <p className="ip-muted">现在只记了研究合计金额；添加明细后不再计入合计，添加时会再确认一次。</p>
          )}
          <div className="ip-actions">
            <button type="button" className="tool-btn ip-btn" disabled={addCount === 0 || busy} onClick={() => void add()}>
              添加 {addCount} 条
            </button>
            <button
              type="button"
              className="tool-btn ip-btn"
              onClick={() => {
                setText('')
                setStatus('')
                setError('')
              }}
            >
              清空
            </button>
          </div>
        </>
      )}
      {status && (
        <p className="ip-muted" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="ip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
