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
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const code = useRef<HTMLInputElement>(null)
  const { data, warning, save, cloud, remote, hasLocal } = history
  const busy = saving || cloud?.status === 'loading'
  function connect() {
    const token = code.current?.value.trim()
    if (!token || !cloud || busy) return
    if (code.current) code.current.value = ''
    setSyncing(false)
    setError('')
    void cloud.run('connect', token)
  }
  async function change(file: File | null) {
    setSaving(true)
    setError('')
    try {
      if (file && file.size > 1_000_000) throw new Error('请选择小于 1 MB 的 Equibles CSV。')
      save(file ? await file.text() : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '文件读取失败。')
    } finally { setSaving(false) }
  }
  return (
    <section className="mm-ccc" aria-label="CCC 利差十年历史">
      <div className="mm-ccc__line">
        <strong>CCC 利差 · 近 10 年</strong>
        <div className="mm-ccc__actions">
          {cloud && cloud.status !== 'ready' && <button type="button" className="mm-compare__chip is-active"
            disabled={busy} aria-expanded={syncing} onClick={() => { setSyncing(!syncing); setError('') }}>
            {syncing ? '取消' : '连接私有存档'}
          </button>}
          {cloud && (cloud.status === 'ready' || cloud.status === 'error') && <>
            <button type="button" className="mm-panel__jump" disabled={busy} onClick={() => void cloud.run('read')}>重新读取</button>
            <button type="button" className="mm-panel__jump" disabled={busy} onClick={() => void cloud.run('disconnect')}>断开连接</button>
          </>}
        </div>
      </div>
      {syncing && <form className="mm-ccc__sync" onSubmit={e => { e.preventDefault(); connect() }}>
        <label>CCC 私有同步码 <input type="password" autoComplete="off" required ref={code} disabled={busy}/></label>
        <button type="submit" className="mm-compare__chip is-active" disabled={busy}>授权此浏览器</button>
        <span>仅在私人设备上授权。授权有效期 180 天，期间打开页面自动读取，可随时断开。</span>
      </form>}
      <div role="status">
        {cloud?.status === 'loading' && '正在连接私有存档… '}
        {cloud?.status === 'locked' && '首次连接需输入一次同步码，之后自动读取。 '}
        {data && <><strong>{remote ? '云端直读' : '本机副本'}</strong>
          {` · 第 ${data.percentile} 百分位 · ${data.weeks.length} 周样本 · 已与 FRED 核对 ${data.matches} 个重叠读数。`}</>}
        {!data && !cloud && '导入 Equibles 同一序列的原始 CSV 即可计算十年分位。'}
      </div>
      {(error || cloud?.error || warning) && <p role="alert">{error || cloud?.error || warning}</p>}
      {data && <WeeklyChart weeks={data.weeks} />}
      <details className="mm-ccc__local">
        <summary>本机 CSV 备用数据{hasLocal && ' · 已保存'}</summary>
        <p>优先读取云端，无法读取时使用本机副本。导入和移除只影响此浏览器。</p>
        <div className="mm-ccc__actions">
          <a href="https://equibles.com/economicdata/bamlh0a3hyc.csv" rel="noreferrer" target="_blank">下载 Equibles CSV ↗</a>
          <input hidden type="file" ref={input} accept=".csv,text/csv" aria-label="选择 CCC 历史文件" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void change(file)
          }} />
          <button type="button" className="mm-compare__chip is-active" disabled={busy} onClick={() => input.current?.click()}>
            {hasLocal ? '更新本机数据' : '导入本机 CSV'}
          </button>
          {hasLocal && <button type="button" className="mm-panel__jump" disabled={busy} onClick={() => void change(null)}>移除本机副本</button>}
        </div>
      </details>
    </section>
  )
}
