import React, { useEffect, useState } from 'react'
import type { MonitorStatus } from './monitor/freshness'
import { loadDataJson } from '../../utils/dataJson'

// 「本月小结」：每月初由定时任务（scripts/forward-digest.mjs）把监控页全部记录读一遍存档，这里显示最新一份，可切换历史月份。
// 取不到时只显示一句提示，不影响下面的监控卡片。

export type DigestLevel = 'alert' | 'warn' | 'info'
export interface DigestAttention { level: DigestLevel; kind: string; recordId: string; record: string; text: string }
export interface DigestRecord {
  id: string
  name: string
  status: MonitorStatus
  statusText: string
  latest: string
  reviewText: string
  nextReview: { date: string; label: string; until: string } | null
}
export interface Digest { month: string; generatedAt: string; asOf: string; attention: DigestAttention[]; records: DigestRecord[] }
export interface DigestIndex { latest: string; months: { month: string; generatedAt: string; alerts: number; attention: number }[] }

const LEVEL_TEXT: Record<DigestLevel, string> = { alert: '需处理', warn: '留意', info: '提醒' }

const monthLabel = (ym: string): string => {
  const [y, m] = ym.split('-')
  return `${y} 年 ${Number(m)} 月`
}
const dateLabel = (d: string): string => {
  const [y, m, day] = d.split('-')
  return `${y} 年 ${Number(m)} 月 ${Number(day)} 日`
}

type State<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T }

export default function ForwardDigest(): JSX.Element {
  const [index, setIndex] = useState<State<DigestIndex>>({ status: 'loading' })
  const [month, setMonth] = useState<string | null>(null)
  const [digest, setDigest] = useState<State<Digest>>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<DigestIndex>('forward-digest/index.json', { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      if (!data || !Array.isArray(data.months) || !data.months.length) { setIndex({ status: 'error' }); return }
      setIndex({ status: 'ready', data })
      setMonth(data.latest ?? data.months[0].month)
    }).catch(() => { if (!controller.signal.aborted) setIndex({ status: 'error' }) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!month) return
    const controller = new AbortController()
    setDigest({ status: 'loading' })
    loadDataJson<Digest>(`forward-digest/${month}.json`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      setDigest(data && Array.isArray(data.records) && Array.isArray(data.attention) ? { status: 'ready', data } : { status: 'error' })
    }).catch(() => { if (!controller.signal.aborted) setDigest({ status: 'error' }) })
    return () => controller.abort()
  }, [month])

  const unavailable = index.status === 'error' || (index.status === 'ready' && digest.status === 'error')

  return (
    <section className="mon-digest" aria-labelledby="mon-digest-title" data-testid="forward-digest">
      <header className="mon-digest__head">
        <h3 id="mon-digest-title" className="mon-digest__title">本月小结</h3>
        {index.status === 'ready' && index.data.months.length > 1 && month ? (
          <label className="mon-digest__pick">
            查看月份
            <select value={month} onChange={e => setMonth(e.target.value)} data-testid="forward-digest-month">
              {index.data.months.map(m => <option key={m.month} value={m.month}>{monthLabel(m.month)}</option>)}
            </select>
          </label>
        ) : null}
      </header>

      {unavailable ? (
        <p className="mon-digest__empty" data-testid="forward-digest-empty">本月小结暂时取不到，可以直接看下面每条记录的实时状态。</p>
      ) : index.status === 'loading' || digest.status !== 'ready' ? (
        <p className="mon-loading" role="status">小结加载中…</p>
      ) : (
        <DigestBody digest={digest.data} />
      )}
    </section>
  )
}

function DigestBody({ digest }: { digest: Digest }): JSX.Element {
  const actionable = digest.attention.filter(a => a.level !== 'info')
  const reminders = digest.attention.filter(a => a.level === 'info')
  return (
    <>
      <p className="mon-digest__meta" data-testid="forward-digest-meta">
        {monthLabel(digest.month)}小结，按 {dateLabel(digest.asOf)} 的数据自动生成（每月初更新一次）。
      </p>
      <div className="mon-digest__attention" data-testid="forward-digest-attention">
        <h4 className="mon-digest__sub">需要注意</h4>
        {actionable.length ? (
          <ul className="mon-digest__list">
            {actionable.map(a => (
              <li key={`${a.recordId}-${a.kind}-${a.text}`} data-level={a.level}>
                <span className="mon-digest__level" data-level={a.level}>{LEVEL_TEXT[a.level]}</span>
                <strong>{a.record}</strong>：{a.text}
              </li>
            ))}
          </ul>
        ) : <p className="mon-digest__ok">没有需要处理的事项：各条记录按时写入，没有漏记、读取失败或本月到期的判定。</p>}
        {reminders.length ? (
          <ul className="mon-digest__list mon-digest__list--info">
            {reminders.map(a => (
              <li key={`${a.recordId}-${a.kind}-${a.text}`} data-level="info">
                <span className="mon-digest__level" data-level="info">{LEVEL_TEXT.info}</span>
                <strong>{a.record}</strong>：{a.text}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="mon-digest__table-wrap">
        <table className="mon-digest__table" data-testid="forward-digest-table">
          <thead>
            <tr><th scope="col">记录</th><th scope="col">状态</th><th scope="col">最新读数</th><th scope="col">离判定</th></tr>
          </thead>
          <tbody>
            {digest.records.map(r => (
              <tr key={r.id} data-status={r.status}>
                <th scope="row">{r.name}</th>
                <td><span className="mon-pill" data-status={r.status}>{r.statusText}</span></td>
                <td>{r.latest}</td>
                <td title={r.nextReview?.label}>{r.reviewText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
