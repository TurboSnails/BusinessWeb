import React, { useState } from 'react'
import { type Book, money, validateBook } from './book'
import { parseBackup } from './storage'
import { type Ledger, type Entry, type Position, type Kind, kindLabels } from './types'

function download(raw: string, name: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Backup({ book, today, save, cancel }: {
  book: Book; today: string; save: (ledger: Ledger) => string | null; cancel: () => void
}) {
  const [candidate, setCandidate] = useState<{ ledger: Ledger; profit: bigint | null }>()
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  async function preview(file?: File) {
    setError('')
    setCandidate(undefined)
    if (!file) return
    setReading(true)
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('文件超过 10 MB。')
      const ledger = parseBackup(await file.text())
      const report = validateBook(ledger, today)
      setCandidate({ ledger, profit: report.totals?.profit ?? null })
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法读取备份。')
    } finally {
      setReading(false)
    }
  }
  return <section className="ra-box ra-stack">
    <h2>备份与恢复</h2>
    <p>备份含完整交易和备注，请妥善保存。恢复会替换此浏览器中的收益账本，本机计划不受影响。</p>
    {book.raw !== null && <button className="ra-btn" onClick={() => download(book.raw ?? '', 'returns-' + today)}>
      {book.error ? '下载异常账本原文' : '下载 JSON 备份'}</button>}
    <label>选择 JSON 备份 <input type="file" disabled={reading} accept=".json,application/json"
      onChange={e => { void preview(e.target.files?.[0]); e.target.value = '' }} /></label>
    {candidate && <div className="ra-warn ra-stack">
      <p>将用 {candidate.ledger.entries.length} 笔流水替换当前{book.error ? '异常账本' : book.ledger.entries.length + ' 笔流水'}。
        截至 {candidate.ledger.asOf}，{candidate.profit === null ? '估值待补' : '累计净收益 ¥' + money(candidate.profit, true)}。</p>
      <button className="ra-btn ra-danger" onClick={() => setError(save(candidate.ledger) ?? '')}>确认替换账本</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <button className="ra-btn" onClick={cancel}>返回账本</button>
  </section>
}

const categories: Record<Kind, string> = {
  deposit: '资金进出', withdraw: '资金进出', opening: '期初持仓', buy: '买卖', sell: '买卖',
  dividend: '分红', exchange: '换汇', fee: '独立税费', tax: '独立税费',
}
const groups = [...new Set(Object.values(categories))]

export function Journal({ entries, edit, remove, security, clearSecurity }: {
  security?: Position; clearSecurity: () => void
  entries: Entry[]; edit?: (row: Entry) => void; remove: (row: Entry) => string | null
}) {
  const [limit, setLimit] = useState(20)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [group, setGroup] = useState('全部')
  const scoped = security ? entries.filter(e => e.currency === security.currency && e.symbol === security.symbol) : entries
  const key = filter.trim().toUpperCase()
  const matches = scoped.filter(e => [e.date, e.symbol, e.currency, e.toCurrency, e.note, kindLabels[e.kind]]
    .some(x => x?.toUpperCase().includes(key)))
  const rows = group === '全部' ? matches : matches.filter(e => categories[e.kind] === group)
  function reset(next: string, query: string) {
    setGroup(next)
    setFilter(query)
    setLimit(20)
    setPending('')
    setError('')
  }
  return <section id="journal" className="ra-box ra-stack" aria-label="交易流水">
    <div className="ra-line">
      <h2>交易流水 · {rows.length} 笔</h2>
      <input type="search" aria-label="查找流水" placeholder="代码、类型、日期或备注" value={filter}
        onChange={e => reset(group, e.target.value)} />
    </div>
    {security && <div className="ra-line ra-scope">
      <b>{security.symbol} · {security.currency}</b>
      <button type="button" className="ra-text" onClick={clearSecurity}>查看全账本流水</button>
    </div>}
    <div className="ra-choices" role="group" aria-label="按流水类型筛选">
      {['全部', ...groups].map(g => {
        const count = g === '全部' ? matches.length : matches.filter(e => categories[e.kind] === g).length
        if (g !== '全部' && g !== group && !scoped.some(e => categories[e.kind] === g)) return null
        return <button type="button" key={g} aria-pressed={group === g} onClick={() => reset(g, filter)}>{g} {count}</button>
      })}
    </div>
    <p className="ra-muted">最新记录在前，按原币列出毛额。随交易记入的税费在该笔下方显示。筛选不改变收益。</p>
    {!rows.length && <p role="status">没有匹配的流水。<button type="button" className="ra-text" onClick={() => reset('全部', '')}>清除筛选</button></p>}
    {rows.slice(-limit).reverse().map(e => <div key={e.id} className="ra-item">
      <div><b><span className="ra-kind" data-kind={e.kind}>{kindLabels[e.kind]}</span> {e.symbol}</b><small>{e.date}</small></div>
      <div><b>{e.currency} {e.amount}{e.toCurrency && ' → ' + e.toCurrency + ' ' + e.toAmount}</b>
        <small>{e.shares && e.shares + ' 份 · '}汇率 {e.rate}{e.toRate && ' → ' + e.toRate}
          {e.fee !== '0.00' && ' · 费 ' + e.fee}{e.tax !== '0.00' && ' · 税 ' + e.tax}</small>
        {e.note && <span>{e.note}</span>}</div>
      {edit && (pending === e.id ? <div>
        <button className="ra-text ra-danger" onClick={() => {
          const message = remove(e)
          if (message) setError(message)
          else { setPending(''); setError('') }
        }}>确认删除</button>
        <button className="ra-text" onClick={() => { setPending(''); setError('') }}>取消</button>
        {error && <p role="alert">{error}</p>}
      </div> : <div>
        <button className="ra-text" onClick={() => edit(e)}>编辑</button>
        <button className="ra-text ra-danger" onClick={() => { setPending(e.id); setError('') }}>删除</button>
      </div>)}
    </div>)}
    {rows.length > limit && <button className="ra-btn" onClick={() => setLimit(limit + 50)}>显示更早流水</button>}
  </section>
}
