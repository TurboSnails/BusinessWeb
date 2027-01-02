import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { saveReport } from '../../features/valuation/storage'
import { disagreements } from '../../features/valuation/compareValues'
import { diffReports } from '../../features/valuation/diffReports'
import type { ValuationReport } from '../../features/valuation/types'

export function ReportDifferences({ previous, current, adjusted }: {
  previous: ValuationReport; current: ValuationReport; adjusted: boolean
}) {
  const differences = disagreements(previous, current)
  const { facts, estimates, skipped } = diffReports(previous, current)
  return <div className="valuation-review">
    <p>所选报告 → 当前报告{adjusted && '（本机调整）'}。下列差异不能单独解释估值变化。</p>
    {differences.length > 0 && <ul>{differences.map(text => <li key={text}>{text}</li>)}</ul>}
    {([['财务数据与来源', facts], ['主要假设', estimates], ['暂不比较', skipped]] as const).map(([title, items]) =>
      items.length > 0 && <details key={title}>
        <summary>{title} · {items.length} 项</summary>
        <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </details>)}
    {!differences.length && !facts.length && !estimates.length && <p>{skipped.length ? '除上列无法核对的项目外，未检测到其他差异。' : '未检测到所列数据或主要假设的变化。'}</p>}
  </div>
}

export function ReviewNote({ report, onSaved }: { report: ValuationReport; onSaved?: () => void }) {
  const { market, code } = report.snapshot.security
  const key = `businessweb.valuation.review.v1:${market}:${code}:${report.createdAt}`
  const [note, setNote] = useState(() => {
    try { return localStorage.getItem(key) ?? '' } catch { return null }
  })
  const lastRead = useRef(new Map([[key, note]]))
  const [message, setMessage] = useState({ key, text: '' })
  const setStatus = (text: string) => setMessage({ key, text })
  const status = key === message.key ? message.text : note ? '假设已调整，笔记尚未保存到当前版本。' : ''
  if (note === null) return <p role="status">无法读取本机复盘记录，暂不写入。</p>
  return <div className="valuation-review">
    <label>下次复查 {code} 时要验证什么？
      <textarea rows={3} maxLength={3000} placeholder="记下最不确定的假设、能推翻它的证据和下次核对日期。"
        value={note} onChange={e => { setNote(e.target.value); setStatus('尚未保存') }} />
    </label>
    <div className="valuation-actions">
      <button type="button" onClick={() => {
        try {
          const expected = lastRead.current.get(key) ?? ''
          if ((localStorage.getItem(key) ?? '') !== expected) {
            setStatus('本机笔记已在别处更改。请先复制文字，再重新打开报告。')
            return
          }
          if (note.trim()) {
            const result = saveReport(report)
            if (!result.ok) { setStatus('笔记写入失败。' + result.error); return }
            onSaved?.()
            try { localStorage.setItem(key, note) }
            catch { setStatus('报告已保存，笔记写入失败，请复制笔记。'); return }
          } else localStorage.removeItem(key)
          lastRead.current.set(key, note.trim() ? note : '')
          setStatus(note.trim() ? '复查笔记已保存到本机' : '本机笔记已清空')
        } catch { setStatus('写入失败，请先复制笔记再离开。') }
      }}>保存复查笔记</button>
      <Link to="/about#local-backup">备份本机记录</Link>
      <span role="status">{status}</span>
    </div>
    <small>笔记按这份报告单独保存在当前浏览器，不会发给模型。保存笔记会一并保存报告，清空笔记会保留报告。</small>
  </div>
}
