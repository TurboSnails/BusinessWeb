import React, { useState } from 'react'
import type { PlanPatchFn } from '../patchTypes'
import type { Instant, PlanDocument } from '../types'
import { ReviewSimulationSummary } from './ReviewSimulationSummary'
import { outcomeLabel } from '../uiLabels'

export function HistoryPanel({
  doc,
  now: _now,
  onPatch,
}: {
  doc: PlanDocument
  now: Instant
  onPatch: PlanPatchFn
}): JSX.Element {
  void _now
  const [followed, setFollowed] = useState('')
  const [changed, setChanged] = useState('')
  const [next, setNext] = useState('')
  const [openAnnual, setOpenAnnual] = useState<string | null>(null)
  // 复盘的是哪一年，和哪天填写分开：一到三月补写多半是上一年，默认选上一年
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(() => (new Date().getMonth() < 3 ? thisYear - 1 : thisYear))
  const [annualMsg, setAnnualMsg] = useState('')
  const [saving, setSaving] = useState(false)

  const addAnnual = async (): Promise<void> => {
    if (saving) return
    const at = new Date().toISOString()
    setSaving(true)
    const result = await onPatch(
      latest => ({
        ...latest,
        annualReviews: [
          ...latest.annualReviews,
          {
            id: `annual-${year}-${crypto.randomUUID?.() ?? Date.now()}`,
            year,
            at,
            followedRules: followed.slice(0, 1000),
            changedNeeds: changed.slice(0, 1000),
            nextVerification: next.slice(0, 1000),
          },
        ].slice(-20),
      }),
      doc.localRevision,
    )
    setSaving(false)
    // 只有保存成功才清空；失败时保留草稿，免得辛苦写的复盘丢掉
    if (!result.ok) {
      setAnnualMsg('没有保存成功，草稿还在，可以稍后再试或先复制留底。')
      return
    }
    setFollowed('')
    setChanged('')
    setNext('')
    setAnnualMsg(`已保存 ${year} 年复盘。`)
  }
  const annualSorted = [...doc.annualReviews].sort((a, b) => b.year - a.year || b.at.localeCompare(a.at))

  return (
    <section className="ip-history" aria-labelledby="ip-history-title">
      <h2 id="ip-history-title" className="ip-h2">
        检查记录与年度复盘
      </h2>
      <h3 className="ip-h3">检查记录</h3>
      {doc.history.length === 0 ? (
        <p className="ip-muted">还没有检查记录。浏览不会自动生成快照。</p>
      ) : (
        <ul className="ip-list">
          {[...doc.history].reverse().slice(0, 20).map(h => (
            <li key={h.id}>
              {h.asOf} · {outcomeLabel(h.outcome)}
              {h.scheduledDate ? ` · 计划日 ${h.scheduledDate}` : ''}
              {h.simulation && <details><summary>当时的模拟方案</summary><ReviewSimulationSummary simulation={h.simulation} /></details>}
              {h.note ? ` · ${h.note.slice(0, 80)}` : ''}
            </li>
          ))}
        </ul>
      )}

      <h3 className="ip-h3">简单年度复盘（三个问题）</h3>
      <label className="ip-field">
        <span>复盘哪一年</span>
        <select value={year} onChange={e => setYear(Number(e.target.value))}>
          {[thisYear, thisYear - 1].map(y => <option key={y} value={y}>{y} 年</option>)}
        </select>
      </label>
      <label className="ip-field">
        <span>是否遵守了事先规则</span>
        <textarea value={followed} onChange={e => setFollowed(e.target.value)} rows={2} />
      </label>
      <label className="ip-field">
        <span>家庭用款与需求有何变化</span>
        <textarea value={changed} onChange={e => setChanged(e.target.value)} rows={2} />
      </label>
      <label className="ip-field">
        <span>下一年要核对什么</span>
        <textarea value={next} onChange={e => setNext(e.target.value)} rows={2} />
      </label>
      <div className="ip-actions">
        <button type="button" className="tool-btn ip-btn" disabled={saving} onClick={() => void addAnnual()}>
          保存 {year} 年复盘
        </button>
      </div>
      <p className="ip-muted" aria-live="polite">{annualMsg}</p>
      <ul className="ip-list">
        {annualSorted.map(a => (
          <li key={a.id}>
            <button type="button" className="tool-btn ip-btn" onClick={() => setOpenAnnual(openAnnual === a.id ? null : a.id)}>
              {a.year} 年 · 填写于 {a.at.slice(0, 10)}
            </button>
            {openAnnual === a.id && (
              <div className="ip-muted">
                <p>是否遵守：{a.followedRules || '（空）'}</p>
                <p>需求变化：{a.changedNeeds || '（空）'}</p>
                <p>下年核对：{a.nextVerification || '（空）'}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
