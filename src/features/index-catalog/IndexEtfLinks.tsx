import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { relationsFor, validCatalog, type EtfCatalog } from './catalog'
import { loadDataJson } from '../../utils/dataJson'
import './index-catalog.css'

let catalogRequest: Promise<EtfCatalog> | null = null
export function clearIndexEtfCatalogCache(): void { catalogRequest = null }
function loadCatalog(fresh: boolean): Promise<EtfCatalog> {
  // 共享读取器负责请求去重与会话缓存（失败不缓存）；这里只记一份校验后的结果。
  // 「重试目录」时跳过会话缓存：格式不对的文件已被解析缓存，不跳过会一直读到同一份
  catalogRequest ??= loadDataJson<unknown>('index-etf-catalog.json', { timeoutMs: 15_000, fresh })
    .then(body => { if (!validCatalog(body)) throw new Error(); return body })
    .catch(error => { catalogRequest = null; throw error })
  return catalogRequest
}

export default function IndexEtfLinks({ indexKey }: { indexKey: string }): JSX.Element {
  const [catalog, setCatalog] = useState<EtfCatalog | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setStatus('loading')
    loadCatalog(attempt > 0)
      .then(body => { if (active) { setCatalog(body); setStatus('ready') } })
      .catch(() => { if (active) setStatus('error') })
    return () => { active = false }
  }, [attempt])
  const relations = relationsFor(catalog, indexKey)
  const count = relations.filter(r => r.relationship === 'tracks').length
  return <section className="index-related" aria-label="关联 ETF">
    <h4>关联 ETF</h4>
    {status === 'loading' ? <p role="status">正在读取已核验的跟踪关系…</p> : status === 'error' ? <p role="status">关系目录暂时无法读取。<button type="button" onClick={() => setAttempt(n => n + 1)}>重试目录</button></p> : <>
      <p className="macro-muted">已核验直接跟踪产品 {count} 只。这里只列少量代表产品，不代表全市场覆盖或推荐顺序。</p>
      {!relations.length ? <p>暂无已核实映射；不代表市场上没有相关产品。</p> : <ul>{relations.map(r => <li key={`${r.exchange}${r.code}`}>
        <strong>{r.name} · {r.exchange}{r.code}</strong> — {r.relationship === 'tracks' ? '直接跟踪' : '相关主题，非直接跟踪'} {r.benchmarkName}（{r.benchmarkCode}）
        {r.relationNote && <p>{r.relationNote}</p>}
        <div><Link to={`/grid-trading?${new URLSearchParams({ code: r.code, name: r.name })}`}>查看网格工具</Link><a href={r.evidenceUrl} target="_blank" rel="noreferrer noopener">{r.evidenceLabel}</a></div>
        <small className="macro-muted">资料日期 {r.disclosureDate} · 人工核验 {r.verifiedAt}</small>
      </li>)}</ul>}
    </>}
  </section>
}
