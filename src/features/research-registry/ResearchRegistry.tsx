import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Details, LoadError } from '../../components/ui'
import {
  MARKETS, NATURES, NO_FILTERS, VERDICTS, filterRows, newestFirst, readFilters, writeFilters, type Filters, type RegistryRow, type Verdict,
} from './model'
import { reviewNatures, reviewStagedFindings, reviewText, type NatureReview } from './nature'
import { CandidateFindings } from './CandidateFindings'
import { useRegistryList, useRegistryTexts } from './useRegistry'
import './research-registry.css'

const BLOB_BASE = 'https://github.com/TurboSnails/BusinessWeb/blob/main/'
const VERDICT_LABEL: Record<Verdict, string> = {
  通过类: '历史过线类', 部分成立: '部分成立', 不通过: '不通过', 样本不足: '样本不足', 线索: '只是线索', 进行中: '进行中', 未能归类: '未能归类',
}
const PILL: Partial<Record<Verdict, string>> = { 通过类: 'pass', 部分成立: 'partial', 不通过: 'fail' }

const HISTORY_SCOPE = {
  历史未证伪: '在已用过的历史样本上达到预设门槛。',
  历史通过: '在登记为未看过的历史样本上达到预设门槛，仍待前推验证。',
}

function historicalGrade(row: RegistryRow): keyof typeof HISTORY_SCOPE | undefined {
  if (row.verdict !== '通过类') return
  const headline = row.conclusion.split(/[：:。]|（20\d\d-/)[0]
    .replace(/^(?:[A-Z]+\d+(?:、[A-Z]+\d+)*\s*)?(?:都\s*)?/, '')
  return (Object.keys(HISTORY_SCOPE) as (keyof typeof HISTORY_SCOPE)[])
    .find(grade => headline === grade || headline === `「${grade}」`)
}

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

function Item({ row, review, exact, open, full, problem, onToggle, onRetry }: {
  row: RegistryRow; review?: NatureReview; exact: boolean; open: boolean; full?: string; problem: string | null; onToggle(): void; onRetry(): void
}): JSX.Element {
  const bodyId = `rr-full-${row.key}`
  const grade = historicalGrade(row)
  return (
    <li className="rr-item" data-testid={`rr-row-${row.key}`}>
      <div className="rr-item__meta">
        <span className="rr-item__id">{row.id}</span>
        <span className="lab-pill" data-status={PILL[row.verdict]}>{grade ?? VERDICT_LABEL[row.verdict]}</span>
        <span>{row.market}</span>
        <span>{row.date}</span>
        {grade ? <span className="rr-item__nature">{HISTORY_SCOPE[grade]}</span> : null}
        {review ? <span className="rr-item__nature"><strong>{review.nature}</strong> · {review.reason}</span> : null}
      </div>
      <h3 className="rr-item__title">{row.title}</h3>
      {!open || full == null ? <p className="rr-item__text">{row.conclusion}</p> : null}
      {(exact || open) && review?.breakdown && <CandidateFindings id={row.key} review={review.breakdown} />}
      <div id={bodyId} hidden={!open}>
        {!open ? null : full != null ? <p className="rr-item__text">{full}</p>
          : problem ? <p className="rr-item__text" role="alert">{problem}<button type="button" className="rr-link" onClick={onRetry}>重试</button></p>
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

  const texts = useRegistryTexts(Boolean(q) || open.size > 0, list.data)
  const reviews = useMemo(() => reviewNatures(rows, texts.data), [rows, texts.data])
  const staged = useMemo(() => reviewStagedFindings(rows, texts.data), [rows, texts.data])
  const textProblem = texts.mismatch ? '研究列表与全文未能对应。' : texts.error ? '全文没取到。' : null
  const retryTexts = (): void => {
    list.retry()
    texts.retry()
  }
  const filters: Filters = { ...url, q }

  const apply = (next: Filters, replace = false): void => {
    written.current = next.q
    setQ(next.q)
    setParams(writeFilters(params, next), { replace })
  }

  // 计数表只受搜索和年份影响，选中某一格后别的格子仍然看得到数
  const counted = filterRows(rows, { ...filters, market: '', verdict: '' }, texts.data, row => reviewText(staged.get(row.key) ?? reviews.get(row.key)))
  const natureRows = counted.filter(row => !filters.market || row.market === filters.market)
  const matchingRows = filterRows(counted, { ...filters, q: '', year: '' }, texts.data)
  const shown = filters.nature ? matchingRows.filter(row => reviews.get(row.key)?.nature === filters.nature) : matchingRows
  const filtered = Object.values(filters).some(Boolean)

  const toggle = (key: string): void => setOpen(prev => {
    const next = new Set(prev)
    if (!next.delete(key)) next.add(key)
    return next
  })

  const pickVerdict = (market: string, verdict: string): void => {
    apply({ ...filters, market, verdict, nature: verdict === '未能归类' ? filters.nature : '' })
  }

  const select = (label: string, key: 'market' | 'verdict' | 'year' | 'nature', options: readonly string[], text: (v: string) => string = v => v) => (
    <label className="rr-field">
      <span>{label}</span>
      <select value={filters[key]} onChange={e => {
        const value = e.target.value
        if (key === 'verdict') pickVerdict(filters.market, value)
        else if (key === 'nature' && value) apply({ ...filters, nature: value, verdict: '未能归类' })
        else apply({ ...filters, [key]: value })
      }}>
        <option value="">全部</option>
        {options.map(o => <option key={o} value={o}>{text(o)}</option>)}
      </select>
    </label>
  )

  return (
    <section className="rr" aria-label="查研究">
      <p className="rr-lead" data-testid="rr-lead">
        试一个想法之前，先查查有没有做过。这里是历史检验记录，不是买卖建议。结论类别由程序按原文归纳，「历史过线类」合计多种历史判词。判定范围见全文和报告。
      </p>
      {!list.data ? (list.error ? <LoadError detail={list.error} onRetry={list.retry} /> : <p role="status">正在加载研究记录…</p>) : (
          <>
            <div className="rr-filters">
              <label className="rr-field rr-field--search">
                <span>搜索</span>
                <input ref={search} type="search" value={q} placeholder="编号、题目、候选或结论" onChange={e => apply({ ...filters, q: e.target.value }, Boolean(q))} />
              </label>
              {select('市场', 'market', MARKETS)}
              {select('结论', 'verdict', VERDICTS, v => VERDICT_LABEL[v as Verdict])}
              {select('年份', 'year', years)}
              {select('未归类记录性质', 'nature', NATURES, kind =>
                kind + '（' + natureRows.filter(row => reviews.get(row.key)?.nature === kind).length + '）')}
            </div>
            <div className="rr-body">
              <Details foldId="research-registry-counts" className="rr-overview">
                <summary>按市场和结论看数量<span className="rr-overview__sum" data-testid="rr-sum">{tally(counted)}</span></summary>
                <CountTable rows={counted} filters={filters} onPick={pickVerdict} />
              </Details>
              <div className="rr-results">
                <p className="rr-count" data-testid="rr-count" aria-live="polite">
                  {shown.length} 条
                  {filtered ? <button type="button" className="rr-link" onClick={() => { apply(NO_FILTERS); search.current?.focus() }}>清除筛选</button> : null}
                </p>
                {q && !texts.data && !textProblem ? <p role="status">正在读全文，结果可能还不全…</p> : null}
                {q && textProblem ? <p role="alert">{textProblem}当前搜索范围为编号、题目和结论开头。<button type="button" className="rr-link" onClick={retryTexts}>重试</button></p> : null}
                {shown.length ? (
                  <ol className="rr-list">
                    {shown.map(r => (
                      <Item key={r.key} row={r} review={staged.get(r.key) ?? reviews.get(r.key)} exact={q.trim().toLowerCase() === '=' + r.key.toLowerCase()} open={open.has(r.key)} full={texts.data?.[r.key]} problem={textProblem} onToggle={() => toggle(r.key)} onRetry={retryTexts} />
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
