import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Details, LoadError } from '../../components/ui'
import {
  MARKETS, NO_FILTERS, VERDICTS, filterRows, newestFirst, readFilters, writeFilters, type Filters, type RegistryRow, type Verdict,
} from './model'
import { useRegistryList, useRegistryTexts } from './useRegistry'
import './research-registry.css'

const BLOB_BASE = 'https://github.com/TurboSnails/BusinessWeb/blob/main/'
const VERDICT_LABEL: Record<Verdict, string> = {
  通过类: '通过', 部分成立: '部分成立', 不通过: '不通过', 样本不足: '样本不足', 线索: '只是线索', 进行中: '进行中', 未能归类: '未能归类',
}
const PILL: Partial<Record<Verdict, string>> = { 通过类: 'pass', 部分成立: 'partial', 不通过: 'fail' }

function CountTable({ rows, filters, onPick }: { rows: RegistryRow[]; filters: Filters; onPick(market: string, verdict: string): void }): JSX.Element {
  const count = new Map<string, number>()
  for (const r of rows) count.set(`${r.market}|${r.verdict}`, (count.get(`${r.market}|${r.verdict}`) ?? 0) + 1)
  const markets = MARKETS.filter(m => rows.some(r => r.market === m) || filters.market === m)
  return (
    <div className="rr-counts">
      <table className="cs-table rr-table" aria-label="按市场和结论计数">
        <thead>
          <tr>
            <th scope="col">结论</th>
            {markets.map(m => <th key={m} scope="col">{m}</th>)}
          </tr>
        </thead>
        <tbody>
          {VERDICTS.map(v => (
            <tr key={v}>
              <th scope="row">{VERDICT_LABEL[v]}</th>
              {markets.map(m => {
                const n = count.get(`${m}|${v}`) ?? 0
                const on = filters.market === m && filters.verdict === v
                return (
                  <td key={m}>
                    {n || on ? (
                      <button type="button" className="rr-cell" aria-pressed={on} aria-label={`${m} ${VERDICT_LABEL[v]} ${n} 条`} onClick={() => onPick(on ? '' : m, on ? '' : v)}>{n}</button>
                    ) : <span className="rr-none" aria-label="0 条">—</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 表格收着时也看得到的一行汇总 */
function tally(rows: RegistryRow[]): string {
  return VERDICTS.map(v => [v, rows.filter(r => r.verdict === v).length] as const)
    .filter(([, n]) => n)
    .map(([v, n]) => `${VERDICT_LABEL[v]} ${n}`)
    .join(' · ')
}

function Item({ row, open, full, failed, onToggle, onRetry }: {
  row: RegistryRow; open: boolean; full?: string; failed: boolean; onToggle(): void; onRetry(): void
}): JSX.Element {
  const bodyId = `rr-full-${row.key}`
  return (
    <li className="rr-item" data-testid={`rr-row-${row.key}`}>
      <div className="rr-item__meta">
        <span className="rr-item__id">{row.id}</span>
        <span className="lab-pill" data-status={PILL[row.verdict]}>{VERDICT_LABEL[row.verdict]}</span>
        <span>{row.market}</span>
        <span>{row.date}</span>
      </div>
      <h3 className="rr-item__title">{row.title}</h3>
      {open ? null : <p className="rr-item__text">{row.conclusion}</p>}
      <div id={bodyId} hidden={!open}>
        {!open ? null : full != null ? <p className="rr-item__text">{full}</p>
          : failed ? <p className="rr-item__text" role="alert">全文没取到。<button type="button" className="rr-link" onClick={onRetry}>重试</button></p>
            : <p className="rr-item__text" role="status">全文加载中…</p>}
      </div>
      <div className="rr-item__actions">
        <button type="button" className="rr-link" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          {open ? '收起' : '看全文'}<span className="visually-hidden">：{row.id}</span>
        </button>
        {open ? row.links.map(l => (
          <a key={l.path} href={`${BLOB_BASE}${l.path}`} target="_blank" rel="noreferrer">{l.label}</a>
        )) : null}
      </div>
    </li>
  )
}

export default function ResearchRegistry(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const list = useRegistryList()
  const rows = useMemo(() => newestFirst(list.data?.rows ?? []), [list.data])
  const years = [...new Set(rows.map(r => r.date.slice(0, 4)).filter(Boolean))]
  const url = readFilters(params, years)
  const search = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())

  // 输入框自己存一份：直接绑地址栏会打断中文输入法
  const [q, setQ] = useState(url.q)
  const written = useRef(url.q)
  useEffect(() => {
    if (url.q === written.current) return
    written.current = url.q
    setQ(url.q)
  }, [url.q])

  const texts = useRegistryTexts(Boolean(q) || open.size > 0)
  const filters: Filters = { ...url, q }

  const apply = (next: Filters, replace = false): void => {
    written.current = next.q
    setQ(next.q)
    setParams(writeFilters(params, next), { replace })
  }

  // 计数表只受搜索和年份影响，选中某一格后别的格子仍然看得到数
  const counted = filterRows(rows, { ...filters, market: '', verdict: '' }, texts.data)
  const shown = filterRows(counted, { ...filters, q: '', year: '' }, texts.data)
  const filtered = Object.values(filters).some(Boolean)

  const toggle = (key: string): void => setOpen(prev => {
    const next = new Set(prev)
    if (!next.delete(key)) next.add(key)
    return next
  })

  const select = (label: string, key: 'market' | 'verdict' | 'year', options: readonly string[], text: (v: string) => string = v => v) => (
    <label className="rr-field">
      <span>{label}</span>
      <select value={filters[key]} onChange={e => apply({ ...filters, [key]: e.target.value })}>
        <option value="">全部</option>
        {options.map(o => <option key={o} value={o}>{text(o)}</option>)}
      </select>
    </label>
  )

  return (
    <section className="rr" aria-label="查研究">
      <p className="rr-lead" data-testid="rr-lead">
        试一个想法之前，先查查有没有做过。这里是历史检验记录，不是买卖建议。结论类别由程序按原文归纳，以全文和报告为准。
      </p>
      {list.error ? <LoadError detail={list.error} onRetry={list.retry} />
        : !list.data ? <p role="status">正在加载研究记录…</p> : (
          <>
            <div className="rr-filters">
              <label className="rr-field rr-field--search">
                <span>搜索</span>
                <input ref={search} type="search" value={q} placeholder="编号、题目或结论，如：可转债" onChange={e => apply({ ...filters, q: e.target.value }, Boolean(q))} />
              </label>
              {select('市场', 'market', MARKETS)}
              {select('结论', 'verdict', VERDICTS, v => VERDICT_LABEL[v as Verdict])}
              {select('年份', 'year', years)}
            </div>
            <div className="rr-body">
              <Details foldId="research-registry-counts" className="rr-overview">
                <summary>按市场和结论看数量<span className="rr-overview__sum" data-testid="rr-sum">{tally(counted)}</span></summary>
                <CountTable rows={counted} filters={filters} onPick={(market, verdict) => apply({ ...filters, market, verdict })} />
              </Details>
              <div className="rr-results">
                <p className="rr-count" data-testid="rr-count" aria-live="polite">
                  {shown.length} 条
                  {filtered ? <button type="button" className="rr-link" onClick={() => { apply(NO_FILTERS); search.current?.focus() }}>清除筛选</button> : null}
                </p>
                {q && !texts.data && !texts.error ? <p role="status">正在读全文，结果可能还不全…</p> : null}
                {q && texts.error ? <p role="alert">全文没取到，现在只搜了题目和结论开头。<button type="button" className="rr-link" onClick={texts.retry}>重试</button></p> : null}
                {shown.length ? (
                  <ol className="rr-list">
                    {shown.map(r => (
                      <Item key={r.key} row={r} open={open.has(r.key)} full={texts.data?.[r.key]} failed={Boolean(texts.error)} onToggle={() => toggle(r.key)} onRetry={texts.retry} />
                    ))}
                  </ol>
                ) : <p className="rr-empty" data-testid="rr-empty">没有找到匹配的研究。换个词，或清除筛选再看。没找到不代表一定没做过。</p>}
              </div>
            </div>
          </>
        )}
    </section>
  )
}
