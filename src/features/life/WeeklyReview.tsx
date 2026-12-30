import React, { useMemo, useState } from 'react'
import { Details } from '../../components/ui/Details'
import { ClipboardPen } from 'lucide-react'
import './weeklyReviewForm.css'
import {
  STATUS_LABEL,
  STORAGE_KEY,
  TEXT_LIMIT,
  clearWeeklyReview,
  emptyStore,
  exportText,
  formatSavedClock,
  monthSummary,
  previousWeekStart,
  readWeeklyReview,
  recentWeeks,
  saveWeek,
  weekStart,
  type WeekRecord,
  type WeekStatus,
  type StoreV1,
} from './weeklyReviewStore'

const EMPTY_DRAFT = {
  delivered: '',
  hours: '',
  feedback: '',
  next: '',
  status: null as WeekStatus | null,
}

type Draft = typeof EMPTY_DRAFT

function draftFrom(record: WeekRecord | undefined): Draft {
  if (!record) return { ...EMPTY_DRAFT }
  return {
    delivered: record.delivered,
    hours: record.hours === null ? '' : String(record.hours),
    feedback: record.feedback,
    next: record.next,
    status: record.status,
  }
}

function loadView(today: string) {
  const read = readWeeklyReview()
  const current = read.store.weeks[weekStart(today)]
  return {
    broken: read.broken,
    store: read.store,
    draft: draftFrom(current),
    savedAt: current?.savedAt ?? '',
  }
}

export function WeeklyReview({ today }: { today: string }): JSX.Element {
  const initial = useMemo(() => loadView(today), [today])
  const [broken, setBroken] = useState(initial.broken)
  const [store, setStore] = useState<StoreV1>(initial.store)
  const [draft, setDraft] = useState<Draft>(initial.draft)
  const [status, setStatus] = useState(initial.savedAt ? `已保存 ${formatSavedClock(initial.savedAt)}` : '')
  const [confirmClear, setConfirmClear] = useState(false)
  const [copyFallback, setCopyFallback] = useState('')

  const monday = weekStart(today)
  const lastMonday = previousWeekStart(today)
  const lastRecord = store.weeks[lastMonday]
  const lastNext = lastRecord?.next.trim() ?? ''
  const month = today.slice(0, 7)
  const summary = monthSummary(store.weeks, month)
  const past = recentWeeks(store.weeks, 8, monday)

  const applyStore = (next: StoreV1, nextBroken: boolean) => {
    setBroken(nextBroken)
    setStore(next)
    const current = next.weeks[monday]
    setDraft(draftFrom(current))
  }

  const onSave = (event: React.FormEvent) => {
    event.preventDefault()
    if (broken) {
      setStatus('本机记录损坏，没有覆盖。清空后才能再保存。')
      return
    }
    const result = saveWeek(today, {
      delivered: draft.delivered,
      hours: draft.hours,
      feedback: draft.feedback,
      next: draft.next,
      status: draft.status,
    })
    if (!result.ok) {
      setStatus(result.error)
      return
    }
    setStore(result.store)
    setDraft(draftFrom(result.record))
    setStatus(`已保存 ${formatSavedClock(result.record.savedAt)}`)
  }

  const copyText = async (text: string, done: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      setCopyFallback('')
      setStatus(done)
    } catch {
      setCopyFallback(text)
      setStatus('浏览器不允许写入剪贴板，请手动复制。')
    }
  }

  const onCopy = () => copyText(exportText(store.weeks), '已复制全部记录。')

  // 记录损坏时先让人把原文拿走，再决定要不要清空
  const onCopyRaw = () => {
    let raw = ''
    try { raw = localStorage.getItem(STORAGE_KEY) ?? '' } catch { /* 读不到就给空 */ }
    return copyText(raw, '已复制原始数据。')
  }

  const onClear = () => {
    if (!clearWeeklyReview()) {
      setStatus('清空失败，本机存储不可写。')
      return
    }
    applyStore(emptyStore(), false)
    setConfirmClear(false)
    setCopyFallback('')
    setStatus('已清空本机记录。')
  }

  return (
    <section className="weekly-review life-panel" aria-labelledby="weekly-review-title">
      <header>
        <div className="life-head">
          <h2 id="weekly-review-title"><ClipboardPen aria-hidden="true" />本周复盘</h2>
          <p className="weekly-review__sub">本周从 {monday}（周一）开始</p>
        </div>
        <p className="weekly-review__sub">只存在这台设备的浏览器里，不上传、不发给 AI。</p>
      </header>

      {broken && (
        <div className="weekly-review__warn" role="alert">
          本机周复盘数据读不出来，页面不会覆盖它。可以先复制原始数据留底，确认不再需要后再清空重来。
        </div>
      )}

      {lastRecord && lastNext && (
        <p className="weekly-review__remind">上周说这周要做：{lastNext}</p>
      )}

      <form onSubmit={onSave}>
        <div className="weekly-review__field">
          <label htmlFor="wr-delivered">本周交付了什么（或暂停原因）</label>
          <textarea
            id="wr-delivered"
            rows={2}
            name="delivered"
            maxLength={TEXT_LIMIT}
            value={draft.delivered}
            disabled={broken}
            onChange={e => setDraft(d => ({ ...d, delivered: e.target.value }))}
          />
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-feedback">收到什么反馈（没有就写没有）</label>
          <textarea
            id="wr-feedback"
            rows={2}
            name="feedback"
            maxLength={TEXT_LIMIT}
            value={draft.feedback}
            disabled={broken}
            onChange={e => setDraft(d => ({ ...d, feedback: e.target.value }))}
          />
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-next">下周唯一动作</label>
          <textarea
            id="wr-next"
            rows={2}
            name="next"
            maxLength={TEXT_LIMIT}
            value={draft.next}
            disabled={broken}
            onChange={e => setDraft(d => ({ ...d, next: e.target.value }))}
          />
        </div>
        <div className="weekly-review__field weekly-review__hours">
          <label htmlFor="wr-hours">实际用时（小时）</label>
          <input
            id="wr-hours"
            name="hours"
            type="number"
            inputMode="decimal"
            min={0}
            max={80}
            step="any"
            value={draft.hours}
            disabled={broken}
            onChange={e => setDraft(d => ({ ...d, hours: e.target.value }))}
          />
        </div>
        <fieldset className="weekly-review__status" disabled={broken}>
          <legend>这周结论</legend>
          <div className="weekly-review__radios">
            {(['continue', 'adjust', 'pause'] as const).map(value => (
              <label key={value}>
                <input
                  type="radio"
                  name="wr-status"
                  value={value}
                  checked={draft.status === value}
                  onChange={() => setDraft(d => ({ ...d, status: value }))}
                />
                {STATUS_LABEL[value]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="weekly-review__actions">
          <button type="submit" className="tool-btn tool-btn--primary" disabled={broken}>保存</button>
          {broken
            ? <button type="button" className="tool-btn" onClick={() => void onCopyRaw()}>复制原始数据</button>
            : <button type="button" className="tool-btn" onClick={() => void onCopy()}>复制全部记录</button>}
          {broken && !confirmClear && (
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(true)}>清空重来</button>
          )}
        </div>
        <p className="weekly-review__status-line" aria-live="polite">{status}</p>
      </form>

      {broken && confirmClear && (
        <div className="weekly-review__confirm" role="group" aria-label="确认清空">
          <p>确定清空本机周复盘？坏数据也会一起去掉，这一步不能撤回。</p>
          <div className="weekly-review__actions">
            <button type="button" className="tool-btn tool-btn--primary" onClick={onClear}>确认清空</button>
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(false)}>取消</button>
          </div>
        </div>
      )}

      {copyFallback && (
        <label className="weekly-review__field">
          请手动复制下面的记录
          <textarea className="weekly-review__copybox" readOnly value={copyFallback} />
        </label>
      )}

      <div className="weekly-review__history">
        <Details foldId="month">
          <summary>本月小结</summary>
          <div className="weekly-review__fold">
            {summary.weekCount === 0 ? (
              <p className="weekly-review__empty">这个月还没有周记录。</p>
            ) : (
              <>
                <p className="weekly-review__stat">已有 {summary.weekCount} 周 · 总用时 {summary.totalHours} 小时</p>
                <p className="weekly-review__stat">
                  继续 {summary.counts.continue} · 调整 {summary.counts.adjust} · 暂停 {summary.counts.pause}
                  {summary.counts.unset ? ` · 未选 ${summary.counts.unset}` : ''}
                </p>
                <p className="weekly-review__stat">最近一条下周唯一动作：{summary.latestNext || '（空）'}</p>
              </>
            )}
          </div>
        </Details>

        <Details foldId="past">
          <summary>往期记录</summary>
          <div className="weekly-review__fold">
            {past.length === 0 ? (
              <p className="weekly-review__empty">还没有往期记录。</p>
            ) : (
              <ul className="weekly-review__past">
                {past.map(({ key, record }) => (
                  <li key={key}>
                    <strong>{key} 这一周</strong>
                    <p>交付：{record.delivered || '（空）'}</p>
                    <p>用时：{record.hours === null ? '未记' : `${record.hours} 小时`}</p>
                    <p>反馈：{record.feedback || '（空）'}</p>
                    <p>下周：{record.next || '（空）'}</p>
                    <p>结论：{record.status ? STATUS_LABEL[record.status] : '未选'}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Details>
      </div>
    </section>
  )
}
