// 研究持仓批量添加：粘贴清单 → 预览（交易地 / 币种、名称、主题、公司库与候选池核对、重复与解析失败）→ 确认后一次写入。
// 写入走和「逐条添加研究持仓」同一条 onPatch（本机保存 + 云同步冲突处理不变）。
// 行尾写了比例（15%）或美元金额（$15000）并填了总资金时，按建仓日收盘价算股数、成本与人民币市值；否则金额留空，照常逐条填写。
import React, { useEffect, useMemo, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { cnyPer, fxSourceLabel } from '../../../utils/fx'
import type { CandidateItem } from '../../candidates/validation'
import { MARKET_LABEL as CANDIDATE_MARKET_LABEL } from '../../candidates/markets'
import { CURRENCY_LABEL, resolveExposure } from '../exposure'
import { formatFxRate, holdingFxFromRate, markFromHolding } from '../holdingMath'
import { bpsToPercent } from '../money'
import {
  centsToUsd,
  latestCommonDate,
  parseCapital,
  planAllocation,
  usdText,
  type AllocPlan,
  type AllocResult,
  type PriceSeries,
} from '../modelPortfolio'
import { BENCHMARKS, CASH_LABEL } from '../tracking'
import type { PlanPatchFn } from '../patchTypes'
import {
  buildCompanyBook,
  buildResearchRows,
  IMPORT_LIMITS,
  parseResearchPaste,
  selectImportLines,
  type CompanyBook,
  type CompanyRef,
  type ImportFill,
  type ImportLine,
} from '../researchImport'
import type { Day, Holding, HoldingFx, Instant, PlanDocument, ResearchPosition, Venue } from '../types'
import { useFxTable, usePriceData } from './usePriceData'
import { writeReasonLabel } from '../uiLabels'
import { TableWrap } from '../../../components/ui'

const VENUE_LABEL: Record<Venue, string> = { cn: 'A股', hk: '港股', us: '美股' }
const KIND_LABEL = { crypto: '加密资产', gold: '黄金', silver: '白银' } as const
const STATUS_LABEL: Record<ImportLine['status'], string> = {
  new: '添加',
  duplicate: '重复，默认跳过',
  repeat: '清单内重复，跳过',
  error: '无法解析',
}

const NO_CANDIDATES: CandidateItem[] = []
const EXAMPLE = 'MSFT 微软 | 云计算 | 40%\n00700 腾讯控股 | 互联网\n600519 贵州茅台 | 消费\n黄金 | 防守'

function newId(i: number): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${i}`
  return `research-${uuid}`
}

function marketText(l: ImportLine): string {
  const e = resolveExposure({
    label: l.label,
    exposure: l.exposure,
    instrument: l.venue && l.code ? { market: l.venue, code: l.code } : null,
    candidateRef: l.candidateRef,
  })
  const ccy = e.currency ? CURRENCY_LABEL[e.currency] : '未标注'
  if (l.kind === 'security' && l.venue) return `${VENUE_LABEL[l.venue]} · ${ccy}`
  if (l.kind && l.kind !== 'security') return `${KIND_LABEL[l.kind]}（非证券）· ${ccy}`
  return '—'
}

function allocText(l: ImportLine, r: AllocResult | undefined): React.ReactNode {
  if (!l.alloc) return <span className="ip-muted">—</span>
  const head = l.alloc.kind === 'weight' ? `${bpsToPercent(l.alloc.bps)}%` : usdText(BigInt(l.alloc.usd.replace('.', '')))
  if (!r || r.state === 'no-alloc') return head
  if (r.state === 'ok')
    return (
      <>
        {head}
        <span className="ip-import-note">
          {r.shares} {r.fractional ? '份' : '股'} × ${r.price} = {usdText(r.costCents)}
        </span>
      </>
    )
  if (r.state === 'no-capital') return <>{head}<span className="ip-import-note">填总资金后才能按比例算</span></>
  if (r.state === 'too-small') return <>{head}<span className="ip-import-note">不够买 1 {l.priceSymbol && /-USD$/.test(l.priceSymbol) ? '份' : '股'}（价格 ${r.price}），金额留空</span></>
  return <>{head}<span className="ip-import-note">暂无价格，金额留空</span></>
}

type FxQuote = { fx: HoldingFx; text: string } | null

/** 建仓明细：原币美元（市值 = 成本 = 股数 × 建仓日收盘价）+ 折算汇率；有汇率才写人民币市值 */
function makeFills(plan: AllocPlan, quote: FxQuote, date: Day, now: Instant): Map<number, ImportFill> {
  const fills = new Map<number, ImportFill>()
  for (const [line, r] of plan.byLine) {
    if (r.state !== 'ok') continue
    const cost = centsToUsd(r.costCents)
    const holding: Holding = { currency: 'USD', amount: quote ? cost : null, cost, shares: r.shares, fx: quote?.fx ?? null }
    const marked = markFromHolding(holding, date, now)
    if (!marked.ok) continue
    fills.set(line, { holding, mark: marked.mark })
  }
  return fills
}

function cashRow(cents: bigint, quote: FxQuote, date: Day, now: Instant): Omit<ResearchPosition, 'id'> | null {
  if (!quote || cents <= 0n) return null
  const usd = centsToUsd(cents)
  const holding: Holding = { currency: 'USD', amount: usd, cost: usd, shares: null, fx: quote.fx }
  const marked = markFromHolding(holding, date, now)
  if (!marked.ok) return null
  return {
    label: CASH_LABEL,
    mark: marked.mark,
    instrument: null,
    candidateRef: null,
    riskTags: ['现金'],
    exposure: { currency: 'USD', market: 'other', sector: '现金' },
    holding,
  }
}

export function ResearchImportPanel({
  doc,
  onPatch,
  candidates = NO_CANDIDATES,
}: {
  doc: PlanDocument
  onPatch: PlanPatchFn
  candidates?: CandidateItem[]
}): JSX.Element {
  const [text, setText] = useState('')
  const [includeDuplicates, setIncludeDuplicates] = useState(false)
  const [book, setBook] = useState<CompanyBook | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [capital, setCapital] = useState('')
  const [startInput, setStartInput] = useState('')
  const [includeCash, setIncludeCash] = useState(true)
  const hasText = text.trim().length > 0

  useEffect(() => {
    if (!hasText || book !== undefined) return
    let cancelled = false
    loadDataJson<{ items?: CompanyRef[] }>('company-index.json').then(
      d => {
        if (!cancelled) setBook(buildCompanyBook(d.items ?? []))
      },
      () => {
        if (!cancelled) setBook(null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [hasText, book])

  const parsed = useMemo(
    () => (hasText ? parseResearchPaste(text, { companies: book ?? null, candidates, existing: doc.research }) : null),
    [hasText, text, book, candidates, doc.research],
  )
  const room = IMPORT_LIMITS.maxRows - doc.core.length - doc.research.length
  const wanted = parsed ? selectImportLines(parsed.lines, includeDuplicates) : []

  // ---- 建仓：比例 / 金额 → 股数（只在写了比例或金额时才拉价格与汇率）
  const allocLines = wanted.filter(l => l.alloc)
  const capitalCents = parseCapital(capital)
  const capitalInvalid = capital.trim() !== '' && capitalCents === null
  const wantPrices = allocLines.length > 0
  const priceSymbols = useMemo(
    () => (wantPrices ? [...allocLines.map(l => l.priceSymbol).filter((x): x is string => !!x), ...BENCHMARKS] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wantPrices, allocLines.map(l => l.priceSymbol ?? '').join(',')],
  )
  const prices = usePriceData(priceSymbols, wantPrices)
  const fxTable = useFxTable(wantPrices)
  const pricedSeries = useMemo(
    () => priceSymbols.map(s => prices.book[s]).filter((x): x is PriceSeries => !!x),
    [priceSymbols, prices.book],
  )
  const defaultDate = useMemo(() => latestCommonDate(pricedSeries), [pricedSeries])
  const buyDate = startInput ? latestCommonDate(pricedSeries, startInput) : defaultDate
  const plan = useMemo(
    () =>
      wantPrices
        ? planAllocation(
            allocLines.map(l => ({ line: l.line, symbol: l.priceSymbol, alloc: l.alloc })),
            { capitalCents, date: buyDate, prices: prices.book },
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wantPrices, allocLines.map(l => `${l.line}:${l.priceSymbol}:${l.alloc?.text}`).join('|'), capitalCents, buyDate, prices.book],
  )
  const quote: FxQuote = useMemo(() => {
    if (!buyDate || !fxTable.data) return null
    const q = cnyPer(fxTable.data, 'USD', buyDate)
    const rate = q ? formatFxRate(q.cny) : null
    const fx = q && rate ? holdingFxFromRate(rate, (q.date ?? buyDate) as Day, q.source === 'identity' ? 'manual' : (q.source as HoldingFx['source'])) : null
    return fx ? { fx, text: `1 美元 = ${fx.rate} 元（${fxSourceLabel(fx.source)}，${fx.asOf}）` } : null
  }, [buyDate, fxTable.data])
  const okCount = plan ? [...plan.byLine.values()].filter(r => r.state === 'ok').length : 0
  const cashCents = plan?.leftoverCents ?? null
  const willAddCash = includeCash && cashCents !== null && cashCents > 0n && !!quote && okCount > 0
  const addCount = Math.min(wanted.length, Math.max(0, room))
  const overflow = wanted.length - addCount
  const counts = parsed
    ? {
        dup: parsed.lines.filter(l => l.status === 'duplicate').length,
        repeat: parsed.lines.filter(l => l.status === 'repeat').length,
        error: parsed.lines.filter(l => l.status === 'error').length,
        adjusted: parsed.lines.filter(l => l.adjustments.length > 0).length,
      }
    : null

  const add = async (): Promise<void> => {
    if (!parsed || addCount === 0 || busy) return
    if (doc.researchTotalOnly?.value) {
      if (!window.confirm('切换后将不再计入研究合计金额，确认替换？')) return
    }
    setError('')
    setStatus('')
    setBusy(true)
    try {
      let added = 0
      const r = await onPatch(latest => {
        const latestRoom = IMPORT_LIMITS.maxRows - latest.core.length - latest.research.length
        const now = new Date().toISOString()
        const fills = plan && buyDate ? makeFills(plan, quote, buyDate as Day, now) : undefined
        const tail = willAddCash && buyDate ? [cashRow(cashCents!, quote, buyDate as Day, now)].filter((x): x is Omit<ResearchPosition, 'id'> => !!x) : []
        const { rows } = buildResearchRows(parsed.lines, { includeDuplicates, room: latestRoom, makeId: newId, fills, tail })
        added = rows.length
        return {
          ...latest,
          researchTotalOnly: null,
          research: [...latest.research, ...rows],
          researchCompleteAt: null,
        }
      }, doc.localRevision)
      if (!r.ok) {
        setError(writeReasonLabel(r.reason ?? 'invalid'))
        return
      }
      setText('')
      setStatus(
        okCount > 0
          ? `已添加 ${added} 条研究持仓，其中 ${okCount} 条按 ${buyDate} 收盘价记了股数与成本。之后的收益见「我的持仓与收益」里的 QQQ / SPY 对比。`
          : `已添加 ${added} 条研究持仓。金额、估值日期在下面各条里填写；主题可在每条的「主题标签」里改。`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ip-import" data-testid="ip-research-import">
      <h3 className="ip-h3">批量添加研究持仓（粘贴清单）</h3>
      <p className="ip-muted">
        每行一只：<code>代码 名称 | 主题 | 比例</code>，名称、主题、比例都可省略，用 <code>|</code> 或 Tab 隔开，多个主题用逗号。
        代码写美股代码、港股代码（00700 / 0700.HK）或 6 位 A 股代码；比特币、没有代码的黄金 / 白银直接写名称。
        比例写 <code>15%</code>，也可以直接写美元金额 <code>$15000</code>：填上总资金后，按建仓日收盘价算整股（比特币可买零碎份额）。
        没写比例的照旧金额留空、之后逐条填写。先看预览，确认后才保存；清单只保存在这台设备（及你自己开启的云同步）里。
      </p>
      <label className="ip-field">
        <span>持仓清单</span>
        <textarea
          rows={6}
          value={text}
          placeholder={EXAMPLE}
          spellCheck={false}
          onChange={e => {
            setText(e.target.value)
            setStatus('')
            setError('')
          }}
        />
      </label>

      {parsed && (
        <>
          {wantPrices && (
            <div className="ip-import-alloc" data-testid="ip-import-alloc">
              <label className="ip-field">
                <span>总资金（美元）</span>
                <input inputMode="decimal" value={capital} placeholder="例如 100000" onChange={e => setCapital(e.target.value)} />
              </label>
              <label className="ip-field">
                <span>建仓日</span>
                <input
                  type="date"
                  value={startInput || defaultDate || ''}
                  max={defaultDate ?? undefined}
                  onChange={e => setStartInput(e.target.value === defaultDate ? '' : e.target.value)}
                />
              </label>
            </div>
          )}
          {wantPrices && (
            <p className="ip-muted" role="status">
              {prices.status === 'loading' || prices.status === 'idle'
                ? '正在载入收盘价…'
                : prices.status === 'error'
                  ? '价格清单没有载入，暂时算不了股数；仍可添加，金额留空。'
                  : buyDate
                    ? `按 ${buyDate} 的收盘价（本站复权收盘价，最近一天即当天收盘）算股数${startInput && buyDate !== startInput ? `（${startInput} 不是共同交易日，改用之前最近的一天）` : ''}。`
                    : '所选日期之前没有共同的收盘价。'}
              {capitalInvalid ? ' 总资金请填正数，例如 100000。' : ''}
              {fxTable.data === null ? ' 汇率表没有载入：只记股数和成本，人民币市值之后在各条里「保存并折算」。' : ''}
              {quote ? ` 折算汇率 ${quote.text}${fxTable.stale ? '，汇率表已过期，请核对' : ''}。` : ''}
              {fxTable.data && buyDate && !quote
                ? ` 汇率表里没有不晚于 ${buyDate} 的美元中间价（最早 ${fxTable.data.history?.dates[0] ?? '—'}）：只记股数和成本，不写人民币市值；组合跟踪要自己选起点。换晚一点的建仓日即可自动折算。`
                : ''}
            </p>
          )}
          {book === undefined && <p className="ip-muted">正在载入公司库，用来核对代码和名称…</p>}
          {book === null && <p className="ip-muted">公司库没有载入，代码和名称无法核对；仍可添加，请自己检查。</p>}
          <TableWrap label="批量添加预览" className="ip-table-wrap">
            <table className="ip-table ip-import-table ip-stack-table">
              <caption>预览（还没保存）</caption>
              <thead>
                <tr>
                  <th scope="col">行</th>
                  <th scope="col">代码</th>
                  <th scope="col">市场 · 币种</th>
                  <th scope="col">名称</th>
                  <th scope="col">主题</th>
                  {wantPrices && <th scope="col">建仓（美元）</th>}
                  <th scope="col">核对</th>
                  <th scope="col">处理</th>
                </tr>
              </thead>
              <tbody>
                {parsed.lines.map(l => (
                  <tr key={l.line} className={`is-${l.status}`}>
                    <td className="ip-num" data-label="行">{l.line}</td>
                    <td className="ip-code" data-label="代码">{l.code ?? (l.kind && l.kind !== 'security' ? '—' : l.raw)}</td>
                    <td data-label="市场 · 币种">{marketText(l)}</td>
                    <td data-label="名称">
                      {l.name ?? '—'}
                      {l.nameSource === 'company' && <span className="ip-muted">（公司库）</span>}
                    </td>
                    <td data-label="主题">{l.themes.length ? l.themes.join('、') : <span className="ip-muted">未标</span>}</td>
                    {wantPrices && (
                      <td className="ip-num-cell" data-label="建仓（美元）">
                        {allocText(l, plan?.byLine.get(l.line))}
                      </td>
                    )}
                    <td data-label="核对">
                      {l.kind === 'security' ? (
                        <>
                          {l.company ? `公司库：${l.company.s ?? '有'}` : book ? '公司库：无' : '—'}
                          {l.candidateRef && (
                            <>
                              <br />
                              {`候选池：${CANDIDATE_MARKET_LABEL[l.candidateRef.market]}（自动关联）`}
                            </>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label="处理">
                      <strong>{STATUS_LABEL[l.status]}</strong>
                      {l.error && <span className="ip-import-note">{l.error}</span>}
                      {l.warnings.map(w => (
                        <span key={w} className="ip-import-note">
                          {w}
                        </span>
                      ))}
                      {l.adjustments.map(a => (
                        <span key={a} className="ip-import-note is-adjusted">
                          已调整：{a}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {counts && (
            <p className="ip-muted" role="status">
              共 {parsed.lines.length} 行：将添加 {addCount} 条
              {counts.dup ? `，与已有研究持仓重复 ${counts.dup} 条${includeDuplicates ? '（已选择照样添加）' : '（默认跳过）'}` : ''}
              {counts.repeat ? `，清单内重复 ${counts.repeat} 条（跳过）` : ''}
              {counts.error ? `，无法解析 ${counts.error} 行（不添加）` : ''}
              {counts.adjusted ? `，${counts.adjusted} 行为满足长度 / 个数上限做了调整` : ''}
              {parsed.truncatedLines ? `，超过 ${IMPORT_LIMITS.maxLines} 行的 ${parsed.truncatedLines} 行没有解析` : ''}。
              {overflow > 0 ? ` 配置类别与研究持仓合计最多 ${IMPORT_LIMITS.maxRows} 行，还能加 ${Math.max(0, room)} 行，多出的 ${overflow} 条不会添加。` : ''}
            </p>
          )}
          {plan && (
            <div className="ip-import-sum" data-testid="ip-import-sum">
              <p>
                {plan.weightBps > 0 ? `比例合计 ${bpsToPercent(plan.weightBps)}%` : ''}
                {plan.weightBps > 0 && plan.amountCents > 0n ? '，' : ''}
                {plan.amountCents > 0n ? `金额合计 ${usdText(plan.amountCents)}` : ''}
                {okCount > 0 ? `；${okCount} 条按收盘价买入 ${usdText(plan.investedCents)}` : ''}
                {cashCents !== null && okCount > 0 ? `，剩余现金 ${usdText(cashCents)}` : ''}。
              </p>
              {plan.overAllocated && (
                <p className="ip-warn" role="alert">
                  比例合计超过 100%{capitalCents !== null ? '（含金额折算）' : ''}，请核对；照样添加的话剩余现金会是负数，不会记现金行。
                </p>
              )}
              {plan.weightBps > 0 && capitalCents === null && !capitalInvalid && (
                <p className="ip-muted">写了比例的行要填总资金才能算股数。</p>
              )}
              {[...plan.byLine.values()].some(r => r.state === 'no-price') && (
                <p className="ip-muted">本站没有价格的（港股、A 股、未收录的美股、比特币以外的加密资产等）照旧金额留空。</p>
              )}
              {cashCents !== null && cashCents > 0n && okCount > 0 && (
                <label className="ip-check">
                  <input type="checkbox" checked={includeCash} disabled={!quote} onChange={e => setIncludeCash(e.target.checked)} />
                  <span>剩余现金也记一行「{CASH_LABEL}」（组合跟踪会把它算进组合）</span>
                </label>
              )}
            </div>
          )}
          {counts && counts.dup > 0 && (
            <label className="ip-check">
              <input type="checkbox" checked={includeDuplicates} onChange={e => setIncludeDuplicates(e.target.checked)} />
              <span>重复的也添加（默认跳过已有的同一代码 / 同一类非证券）</span>
            </label>
          )}
          {doc.researchTotalOnly?.value && (
            <p className="ip-muted">现在只记了研究合计金额；添加明细后不再计入合计，添加时会再确认一次。</p>
          )}
          <div className="ip-actions">
            <button type="button" className="tool-btn ip-btn" disabled={addCount === 0 || busy} onClick={() => void add()}>
              添加 {addCount} 条{willAddCash && addCount < Math.max(0, room) ? ' + 现金' : ''}
            </button>
            <button
              type="button"
              className="tool-btn ip-btn"
              onClick={() => {
                setText('')
                setStatus('')
                setError('')
              }}
            >
              清空
            </button>
          </div>
        </>
      )}
      {status && (
        <p className="ip-muted" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="ip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
