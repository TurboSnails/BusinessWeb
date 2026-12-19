import React, { useRef, useState } from 'react'
import type { CccHistory } from './cccHistory'
import type { Point } from '../us-market/model'

function WeeklyChart({ weeks }: { weeks: Point[] }) {
  const [cursor, setCursor] = useState<number>()
  const last = weeks.length - 1
  const index = Math.min(cursor ?? last, last)
  const [date, value] = weeks[index]
  const values = weeks.map(([, bp]) => bp)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const x = (i: number) => i / last * 1000
  const y = (bp: number) => 95 - (bp - low) / (high - low || 1) * 90
  return (
    <div className="mm-ccc__chart">
      <div className="mm-ccc__line">
        <strong>{date} · {value.toLocaleString('en-US')} 个基点</strong>
        <span>周度范围 {low} – {high} 个基点</span>
      </div>
      <div className="mm-ccc__plot">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2="1000" y1={y(values[last])} y2={y(values[last])} stroke="currentColor" strokeDasharray="4 5" opacity=".4" />
          <polyline points={values.map((bp, i) => `${x(i)},${y(bp)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
          <line x1={x(index)} x2={x(index)} y1="0" y2="100" stroke="currentColor" vectorEffect="non-scaling-stroke" />
        </svg>
        <input type="range" min="0" max={last} value={index} aria-label="按周查看 CCC 利差"
          aria-valuetext={`${date}，${value} 个基点`} onChange={e => setCursor(e.target.valueAsNumber)}
          onPointerMove={e => {
            if (e.pointerType !== 'mouse') return
            const rect = e.currentTarget.getBoundingClientRect()
            setCursor(Math.max(0, Math.round((e.clientX - rect.left) / rect.width * last)))
          }} />
      </div>
      <div className="mm-ccc__line"><span>{weeks[0][0]}</span><span>虚线为最新值</span><span>{weeks[last][0]}</span></div>
    </div>
  )
}

export default function CccHistoryPanel({ history }: { history: CccHistory }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState('')
  const code = useRef<HTMLInputElement>(null)
  async function restore() {
    const token = code.current?.value.trim()
    if (!token || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch('/api/market-data/ccc-sync', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(20000),
      })
      if (response.status === 401) throw new Error('同步码无效，请核对后重试。')
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('私有存档暂时不可用，请稍后重试。')
      }
      const result = await response.json()
      if (result.series !== 'BAMLH0A3HYC' || result.unit !== 'bp' || !Array.isArray(result.observations)
        || result.observations.at(-1)?.[0] !== result.asOf) throw new Error('云端存档格式错误。')
      const rows = result.observations.map(([date,bp]: Point) => `BAMLH0A3HYC,${date},${(bp/100).toFixed(2)},Percent`)
      save(['Series ID,Date,Value,Units', ...rows].join('\n'))
      setMessage(`已从私有存档恢复至 ${result.asOf}。`)
      setSyncing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '云端恢复失败。')
    } finally {
      if (code.current) code.current.value = ''
      setBusy(false)
    }
  }
  const { data, warning, save } = history
  async function change(file: File | null) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (file && file.size > 1_000_000) throw new Error('请选择小于 1 MB 的 Equibles CSV。')
      save(file ? await file.text() : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '文件读取失败。')
    } finally { setBusy(false) }
  }
  return (
    <section className="mm-ccc" aria-label="CCC 利差十年历史">
      <div className="mm-ccc__line">
        <strong>CCC 利差 · 近 10 年</strong>
        <div className="mm-ccc__actions">
          {window.location.hostname === 'business-web-black.vercel.app' &&
            <button type="button" className="mm-panel__jump" disabled={busy} aria-expanded={syncing}
              onClick={() => { setSyncing(!syncing); setError('') }}>从云端恢复</button>}
          <a href="https://equibles.com/economicdata/bamlh0a3hyc.csv" rel="noreferrer" target="_blank">下载 Equibles CSV ↗</a>
          <input hidden type="file" ref={input} accept=".csv,text/csv" aria-label="选择 CCC 历史文件" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void change(file)
          }} />
          <button type="button" className="mm-compare__chip is-active" disabled={busy} onClick={() => input.current?.click()}>
            {data ? '更新本机数据' : '导入本机 CSV'}
          </button>
          {(data || warning) && <button type="button" className="mm-panel__jump" disabled={busy} onClick={() => void change(null)}>移除补档</button>}
        </div>
      </div>
      {syncing && <form className="mm-ccc__sync" onSubmit={e => { e.preventDefault(); void restore() }}>
        <label>CCC 私有同步码 <input type="password" autoComplete="off" required ref={code} disabled={busy}/></label>
        <button type="submit" className="mm-compare__chip is-active" disabled={busy}>{busy ? '正在核验…' : '恢复十年历史'}</button>
        <span>仅本次使用同步码，校验通过后更新本机副本。</span>
      </form>}
      <div role="status">{message}{data
        ? `第 ${data.percentile} 百分位 · ${data.weeks.length} 周样本 · 已与 FRED 核对 ${data.matches} 个重叠读数。移除补档只清除本机副本。`
        : '导入 Equibles 同一序列的原始 CSV 即可计算十年分位。本机导入不会上传文件。'}</div>
      {(error || warning) && <p role="alert">{error || warning}</p>}
      {data && <WeeklyChart weeks={data.weeks} />}
    </section>
  )
}
