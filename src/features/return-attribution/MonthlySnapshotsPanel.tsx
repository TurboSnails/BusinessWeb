import { useEffect, useMemo, useState } from 'react'
import { money, type Book } from './book'
import { ClosingMarks } from './ClosingMarks'
import { calculate } from './engine'
import { historicalLedger, monthlyReturns, readSnapshots, saveSnapshot, SNAPSHOT_KEY, type MonthSnapshot } from './monthlySnapshots'
import { percent } from './performance'
import type { Ledger, Report } from './types'

function loadArchive() {
  try { return { ...readSnapshots(window.localStorage), error: '' } }
  catch (e) { return { snapshots: [], raw: null, error: e instanceof Error ? e.message : '无法读取本机月末快照。' } }
}

export function MonthlySnapshotsPanel({ book, report, today, stale, cancel }: {
  book: Book; report: Report; today: string; stale: boolean; cancel: () => void
}) {
  const [archive, setArchive] = useState(loadArchive)
  const [changed, setChanged] = useState(false)
  const [showAmounts, setShowAmounts] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [review, setReview] = useState<MonthSnapshot | null>(null)
  const month = book.ledger.asOf.slice(0, 7)
  const existing = archive.snapshots.find(s => s.month === month)
  const rows = useMemo(() => monthlyReturns(book.ledger, archive.snapshots, report.flows), [book.ledger, archive.snapshots, report.flows])
  const firstPeriod = rows[rows.length - 1]
  const priorReview = firstPeriod.staleStart ? firstPeriod.start : undefined
  const blocked = stale || changed || !!book.error || !!archive.error

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SNAPSHOT_KEY) setChanged(true)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  function save(ledger: Ledger, overwrite: boolean) {
    if (blocked) return '请先重新读取本机数据。'
    try {
      const saved = saveSnapshot(window.localStorage, ledger, {
        ledgerRaw: book.raw, archiveRaw: archive.raw, today, overwrite,
      })
      setArchive({ ...saved, error: '' })
      setConfirm(false)
      setReview(null)
      setError('')
      setMessage('已保存 ' + ledger.asOf + ' 的月末快照。')
      return null
    } catch (e) {
      return e instanceof Error ? e.message : '快照保存失败。'
    }
  }

  function saveCurrent() {
    setMessage('')
    if (existing && !confirm) { setConfirm(true); return }
    setError(save(book.ledger, confirm) ?? '')
  }

  const historical = review && historicalLedger(book.ledger, review)
  return <section className="ra-box ra-stack" aria-label="月末快照与收益">
    <div className="ra-line"><h2>月末快照与收益</h2><button className="ra-text" onClick={cancel}>返回账本</button></div>
    {(changed || archive.error) && <div className="ra-warn" role="alert">
      {archive.error || '其他页面已更改快照。'}
      <button className="ra-text" onClick={() => {
        setArchive(loadArchive()); setChanged(false); setConfirm(false); setReview(null); setError(''); setMessage('')
      }}>重新读取快照</button>
    </div>}
    {historical && review ? <>
      <p>核对 {review.asOf} 的持仓市值与汇率。保存会覆盖 {review.month} 的已存快照。</p>
      <ClosingMarks ledger={historical} report={calculate(historical)} today={today} snapshotReview
        onSave={next => save(next, true)} onCancel={() => setReview(null)} />
    </> : <>
      <p>当前估值日为 {book.ledger.asOf}。与当日券商对账单核对后，可将这份估值作为 {month} 的期末记录。</p>
      {confirm && <p className="ra-warn">已有 {existing?.asOf} 的快照，确认后将用 {book.ledger.asOf} 的估值覆盖。</p>}
      <div className="ra-actions">
        <button className="ra-btn ra-primary" disabled={blocked || !report.totals || !book.ledger.entries.length} onClick={saveCurrent}>
          {confirm ? '确认覆盖 ' + month + ' 快照' : '存为 ' + month + ' 月末快照'}</button>
        {confirm && <button className="ra-btn" onClick={() => setConfirm(false)}>取消覆盖</button>}
      </div>
      {!report.totals && <p className="ra-muted">补齐期末市值与汇率后即可保存。</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!archive.error && <>
        <div className="ra-line"><h3>近 12 个月</h3>
          <button className="ra-text" aria-pressed={showAmounts} onClick={() => setShowAmounts(v => !v)}>{showAmounts ? '隐藏金额' : '显示金额'}</button>
        </div>
        <p className="ra-muted">按相邻两个月的实际估值日计算。Modified Dietz 按期内每笔外部资金进出后剩余的自然日加权，估值日当天的资金进出按日末处理。</p>
        <div className="ra-scroll" role="region" tabIndex={0} aria-label="月度收益表">
          <table><thead><tr><th scope="col">月份</th><th scope="col">期末估值日</th>
            {showAmounts && <><th scope="col">期初（元）</th><th scope="col">净投入（元）</th><th scope="col">期末（元）</th></>}
            <th scope="col">当月收益率</th><th scope="col">核对情况</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.month}><th scope="row">{r.month}</th><td>{r.end?.asOf ?? '缺'}</td>
              {showAmounts && [r.beginning, r.net, r.ending].map((v, i) => <td key={i}>{v === null ? '缺' : money(v, i === 1)}</td>)}
              <td>{r.rate === null ? r.status : percent(r.rate)}</td><td>{r.staleEnd && r.end
                ? <button className="ra-text" disabled={blocked} onClick={() => setReview(r.end!)}>查看估值并重核 {r.month}</button>
                : r.end ? '期末已核对' : '缺期末快照'}</td></tr>)}</tbody>
          </table>
        </div>
        {priorReview && <button className="ra-text" disabled={blocked} onClick={() => setReview(priorReview)}>
          查看估值并重核 {priorReview.month} 期初来源
        </button>}
      </>}
    </>}
  </section>
}
