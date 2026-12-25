import React, { useEffect, useRef, useState } from 'react'
import { canUseValuationPage, isOwnerHere } from './research/ownerAccess'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import type { ListCompany as Company } from '../data/companyList'
import { researchAlertReliable } from '../features/company-valuation/model'
import type { SyncState } from '../features/candidates/useCandidates'
import { ARCHIVE_REASONS, DECISION_ACTIONS, MAX_ARCHIVE_NOTE, MAX_NOTE, isArchived } from '../features/candidates/validation'
import type { ArchiveReason, CandidateAlertRule, CandidateItem, DecisionRecord, DecisionSnapshot } from '../features/candidates/validation'
import { CANDIDATE_CORRUPT_MESSAGE, isReviewDue, latestDecision, parseCandidateBackup, snapshotCandidatesRaw } from '../features/candidates/store'
import { lookupByResearchKey } from '../features/candidates/identity'
import { COOLING_DAYS, coolingStatus, coolingText, loadCoolingEnabled, saveCoolingEnabled } from '../features/candidates/cooling'
import DecisionDialog, { localDay } from './DecisionDialog'
import { autoDcfOf, comprehensiveValuationLink, dcfOf, MARKET_LABEL, dcfLink, gridLink, toolProgress, valuationLink, venueOf, type ToolProgress, type ToolSources } from '../features/candidates/links'
import { anchorOptions, DIRECTION_TEXT, pickObservation, priceObservations, SKIP_TEXT, VENUE_CURRENCY, type AnchorOption, type PriceAlertEvaluation, type PriceObservation } from '../features/candidates/priceAlert'
import CandidateAlertDialog, { type AlertSaveResult } from './CandidateAlertDialog'
import { matchDcfFilter, type DcfFilterId } from '../features/dcf/filter'
import { DcfFilterChips } from './DcfCell'
import { Badge, Card, TableWrap } from './ui'
import { fmtMoney, fmtNum, fmtPct } from '../utils/format'
import '../styles/research.css'
import '../styles/candidates.css'

interface Props {
  items: CandidateItem[]
  companies: Company[]
  /** 池内市场公司库仍在加载时为 true：此时不拉研究索引做名称回退，避免误下整包 */
  companiesLoading?: boolean
  /** 本机已保存的 DCF、估值报告与网格记录，用来显示每家公司做到哪一步 */
  tools?: ToolSources
  state: SyncState
  message: string
  localError?: string
  onRetryLocal?: () => boolean | void
  onMove: (from: number, to: number) => void
  onArchive?: (item: CandidateItem, reason: ArchiveReason, note?: string) => void
  onRestore?: (item: CandidateItem) => void
  onRemove: (item: CandidateItem) => void
  onDecision: (item: CandidateItem, record: DecisionRecord) => void
  onNote: (item: CandidateItem, note: string) => void
  onClear: () => void
  onConnect: (token: string) => boolean
  onRetry: () => void
  /** 保存或删除价位提醒（不传则不显示「提醒」入口） */
  onAlert?: (item: CandidateItem, rule: CandidateAlertRule | undefined) => Promise<AlertSaveResult | void> | AlertSaveResult | void
  /** 每家设了提醒的候选当前的判断结果（market:code → 结果），用来说明暂停原因 */
  alertStates?: Map<string, PriceAlertEvaluation>
  /** 本机候选池原文损坏：禁止改写，提供复制原文与导入恢复 */
  corrupt?: boolean
  corruptRaw?: string
  onImport?: (items: CandidateItem[]) => boolean
}

const NO_TOOLS: ToolSources = { dcf: [], valuation: [], grid: [] }

/** 手机断点：与 candidates.css 里的 640px 保持一致。窄屏只渲染摘要列表，宽屏只渲染表格，两者不同时出现在 DOM 里 */
export const NARROW_QUERY = '(max-width: 640px)'
function useNarrow(): boolean {
  const query = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches
  const [narrow, setNarrow] = useState(query)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(NARROW_QUERY)
    const onChange = (): void => setNarrow(mql.matches)
    onChange()
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])
  return narrow
}

function NoteEditor({ code, value, onSave }: { code: string; value: string; onSave: (text: string) => void }): JSX.Element {
  const [draft, setDraft] = useState(value)
  const discard = useRef(false)
  const commit = (): void => { if (discard.current) { discard.current = false; return }; if (draft.trim() !== value) onSave(draft) }
  return (
    <textarea aria-label={`备注 ${code}`} value={draft} rows={2} maxLength={MAX_NOTE} placeholder="写下你的判断：等什么、什么情况放弃…"
      onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur() } else if (e.key === 'Escape') { discard.current = true; setDraft(value); e.currentTarget.blur() } }}
      className="rn-note" />
  )
}

const money = (n: number, currency: string): string => fmtMoney(n, { symbol: currency ? `${currency} ` : '', trim: true })
const day = (iso: string): string => iso.slice(0, 10)

/** 工具进度：做过的显示结论，没做过的明确说「未估值」 */
function Progress({ p }: { p: ToolProgress }): JSX.Element {
  if (!p.dcf && !p.valuation && !p.grid) return <span className="cand-progress cand-progress--empty">尚未估值</span>
  return (
    <ul className="cand-progress">
      {p.valuation && <li><span>估值</span>基准 {money(p.valuation.low, p.valuation.currency)}{p.valuation.high !== p.valuation.low && ` – ${fmtNum(p.valuation.high, { group: true, trim: true })}`}<small>{day(p.valuation.createdAt)}</small></li>}
      {p.dcf && <li><span>DCF</span>{p.dcf.price === null ? '未算出' : money(p.dcf.price, p.dcf.currency)}{p.dcf.mos !== null && <em className={p.dcf.mos >= 0 ? 'is-good' : 'is-bad'}> 安全边际 {fmtPct(p.dcf.mos, { ratio: true, digits: 0 })}</em>}<small>{day(p.dcf.savedAt)}</small></li>}
      {p.grid && <li><span>网格</span><Link to={`/grid-trading/records/${encodeURIComponent(p.grid.id)}`} className="rn-link">盈亏 {money(p.grid.pnl, '¥')}</Link><small>{day(p.grid.savedAt)}</small></li>}
    </ul>
  )
}

/** 记录决策时自动带上的依据：研究评级、最新价格、本机 DCF */
function snapshotOf(company: Company | undefined, rating: string, p: ToolProgress): DecisionSnapshot {
  const s: DecisionSnapshot = {}
  if (rating && rating !== '—') s.rating = rating.slice(0, 100)
  const refresh = company?.marketRefresh
  if (refresh && Number.isFinite(refresh.price)) { s.price = refresh.price; if (/^\d{4}-\d{2}-\d{2}$/.test(refresh.priceDate)) s.priceDate = refresh.priceDate }
  if (p.dcf && p.dcf.price !== null && Number.isFinite(p.dcf.price)) {
    s.dcfPrice = p.dcf.price; s.dcfCurrency = p.dcf.currency.slice(0, 8); s.dcfDate = p.dcf.savedAt.slice(0, 10)
    if (p.dcf.mos !== null && Number.isFinite(p.dcf.mos)) s.dcfMos = p.dcf.mos
  }
  return s
}

/** 一家候选可用的收盘价与条件价来源（纯计算，供提醒对话框与决策记录预填） */
function alertContext(item: CandidateItem, company: Company | undefined, tools: ToolSources, today: string): { anchors: AnchorOption[]; conflictNote?: string; timingNote?: string; dcfNote?: string; price?: PriceObservation; currency: 'CNY' | 'HKD' | 'USD' } {
  const currency = VENUE_CURRENCY[venueOf(item.market)]
  const auto = autoDcfOf(item.market, item.code, tools)
  const refreshed = company?.marketRefresh?.tradability === 'unverified' ? undefined : company?.marketRefresh
  const reliable = company?.valuation ? researchAlertReliable(company.valuation, refreshed) : undefined
  const observations = priceObservations({ venueCurrency: currency, autoDcf: auto, marketRefresh: company?.marketRefresh })
  const price = pickObservation(observations, currency, today) ?? pickObservation(observations, observations[0]?.currency ?? currency, today)
  const bundle = anchorOptions({
    valuation: company?.valuation, valuationReliable: reliable, autoDcf: auto,
    price: price?.price, today,
  })
  const wanted = bundle.options[0]?.currency ?? currency
  return {
    anchors: bundle.options,
    conflictNote: bundle.conflictNote,
    timingNote: bundle.timingNote,
    dcfNote: bundle.dcfNote,
    currency,
    price: pickObservation(observations, wanted, today) ?? price,
  }
}

const money4 = (n: number): string => fmtNum(n, { digits: 4, group: true, trim: true })
/** 提醒入口：没有提醒时写「提醒」，有提醒时显示条件和暂停原因 */
function AlertCell({ item, state, onOpen }: { item: CandidateItem; state?: PriceAlertEvaluation; onOpen: () => void }): JSX.Element {
  const rule = item.alert
  if (!rule) return <button type="button" className="tool-btn cand-alert-btn" onClick={onOpen} aria-label={`设置价位提醒 ${item.code}`}><Bell size={14} aria-hidden="true" /> 提醒</button>
  const why = state?.status === 'skipped' ? (state.reason === 'snoozed' ? `暂停至 ${rule.snoozedUntil}` : SKIP_TEXT[state.reason]) : state?.status === 'hit' ? '已触及，见今日待处理' : ''
  return (
    <span className="cand-alert-set">
      <button type="button" className="tool-btn cand-alert-btn" onClick={onOpen} aria-label={`修改价位提醒 ${item.code}`}><Bell size={14} aria-hidden="true" /> 提醒 {DIRECTION_TEXT[rule.kind]} {money4(rule.threshold)}</button>
      {why && <small>{why}</small>}
    </span>
  )
}

/** 处在「准备买入」时的冷静期说明；冷静期关闭或不在准备买入时为空 */
const coolingLine = (item: CandidateItem, cooling: boolean): string => (cooling && latestDecision(item)?.action === 'plan-buy' ? coolingText(coolingStatus(item.decisions)) : '')

/** 决策记录列：最新动作与下次检查日，到期标出待复查 */
function DecisionCell({ item, today, cooling, onOpen }: { item: CandidateItem; today: string; cooling: boolean; onOpen: () => void }): JSX.Element {
  const latest = latestDecision(item)
  if (!latest) return <button type="button" className="tool-btn" onClick={onOpen} aria-label={`写决策记录 ${item.code}`}>写决策记录</button>
  const due = isReviewDue(item, today)
  const calm = coolingLine(item, cooling)
  return (
    <div className="cand-decision">
      <span><Badge tone="accent">{DECISION_ACTIONS[latest.action]}</Badge>{due && <Badge tone="warm">待复查</Badge>}</span>
      <small className={due ? 'is-due' : undefined}>下次检查 {latest.nextCheck}</small>
      {calm && <small className="cand-cooling">{calm}</small>}
      <button type="button" className="tool-btn" onClick={onOpen} aria-label={`查看与更新决策记录 ${item.code}`}>{due ? '复查' : '更新'} · {item.decisions?.length}</button>
    </div>
  )
}

/** 手机摘要里的「下次复查 + 原因」：没有决策记录时提示先写一条 */
function ReviewSummary({ item, today, cooling }: { item: CandidateItem; today: string; cooling: boolean }): JSX.Element {
  const latest = latestDecision(item)
  if (!latest) return <p className="cand-m-review cand-m-review--empty">还没有决策记录：写下为什么买、什么情况说明错了、下次检查日。</p>
  const due = isReviewDue(item, today)
  const calm = coolingLine(item, cooling)
  return (
    <div className="cand-m-review">
      <p className="cand-m-review__line">
        <Badge tone="accent">{DECISION_ACTIONS[latest.action]}</Badge>
        {due && <Badge tone="warm">待复查</Badge>}
        <span className={due ? 'is-due' : undefined}>下次复查 {latest.nextCheck}</span>
      </p>
      <p className="cand-m-review__why"><span>原因</span>{latest.why}</p>
      {calm && <p className="cand-m-review__cooling cand-cooling">{calm}</p>}
    </div>
  )
}

function downloadJson(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a'); a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function CandidatePool({ items, companies, companiesLoading = false, tools = NO_TOOLS, state, message, localError = '', onRetryLocal, onMove, onArchive, onRestore, onRemove, onDecision, onNote, onClear, onConnect, onRetry, onAlert, alertStates, corrupt = false, corruptRaw = '', onImport }: Props): JSX.Element {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [token, setToken] = useState('')
  const [tokenError, setTokenError] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [dcfF, setDcfF] = useState<DcfFilterId>('all')
  const [editing, setEditing] = useState<string | null>(null)
  const [alerting, setAlerting] = useState<string | null>(null)
  const [confirmArchive, setConfirmArchive] = useState<string | null>(null)
  const [archiveReason, setArchiveReason] = useState<ArchiveReason>('other')
  const [archiveNote, setArchiveNote] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  useEffect(() => { if (showArchived && !items.some(isArchived)) setShowArchived(false) }, [items, showArchived])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [cooling, setCooling] = useState(loadCoolingEnabled)
  const changeCooling = (on: boolean): void => { setCooling(on); saveCoolingEnabled(on) }
  const [importError, setImportError] = useState('')
  const [pendingImport, setPendingImport] = useState<CandidateItem[] | null>(null)
  const [copied, setCopied] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const narrow = useNarrow()
  const today = localDay()
  const activeItems = items.filter(i => !isArchived(i))
  const archivedItems = items.filter(isArchived)
  const visible = showArchived ? archivedItems : activeItems
  const recordCount = items.reduce((n, i) => n + (i.decisions?.length ?? 0), 0)
  const storeIndex = (item: CandidateItem): number => items.indexOf(item)
  const byKey = new Map(companies.map(c => [`${c.market}:${c.code}`, c]))
  // 按同一证券找公司：美股条目记的分组（us / ndx / adr）可能与研究池不同，标签与链接以研究池里的分组为准
  const companyOf = (i: CandidateItem): Company | undefined => lookupByResearchKey(byKey, i)
  const groupOf = (i: CandidateItem): CandidateItem['market'] => companyOf(i)?.market ?? i.market
  // 研究索引按需动态加载：等公司库就绪后再判断缺口，避免加载中误拉整包
  const [researchLookup, setResearchLookup] = useState<typeof import('../data/futureTrendsResearch') | null>()
  const needsResearch = !companiesLoading && items.some(i => !companyOf(i))
  useEffect(() => {
    if (!needsResearch || researchLookup) return
    let alive = true
    void import('../data/futureTrendsResearch').then(
      research => { if (alive) setResearchLookup(research) },
      () => { if (alive) setResearchLookup(null) },
    )
    return () => { alive = false }
  }, [needsResearch, researchLookup])

  // 公司库优先；不在公司库的（从研究筛出加入的）用主题研究的结论
  const describe = (i: CandidateItem): { name: string; href: string | null; rating: string; headline: string } => {
    const c = companyOf(i)
    if (c) return { name: c.name, href: `/research-notes/${c.market}/${encodeURIComponent(c.code)}`, rating: c.rating, headline: c.headline }
    if (researchLookup) {
      const r = researchLookup.researchForCode(i.market === 'hk' ? `${Number(i.code).toString().padStart(4, '0')}.HK` : i.code)
      if (r) return { name: r.name, href: researchLookup.researchPath(r.key), rating: r.rating, headline: r.headline }
    }
    const headline = companiesLoading || researchLookup === undefined
      ? '正在加载公司资料…'
      : researchLookup === null ? '暂时无法读取研究资料' : '公司已不在列表'
    return { name: '', href: null, rating: '—', headline }
  }

  const exportJson = (): void => {
    const rows = items.map((i, n) => { const d = describe(i); return { 序号: n + 1, 市场: MARKET_LABEL[groupOf(i)], 代码: i.code, 公司: d.name, 备注: i.note ?? '', 评级: d.rating, 结论: d.headline, 加入时间: i.addedAt, 决策记录: i.decisions ?? [] } })
    downloadJson(`候选池-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(rows, null, 2))
  }
  const exportBackup = (): void => {
    downloadJson(`候选池备份-${new Date().toISOString().slice(0, 10)}.json`, snapshotCandidatesRaw())
  }
  const copyCorruptRaw = (): void => {
    void navigator.clipboard?.writeText(corruptRaw).then(() => setCopied(true), () => setCopied(false))
  }
  const onPickImport = async (file: File | undefined): Promise<void> => {
    setImportError(''); setPendingImport(null)
    if (!file) return
    const parsed = parseCandidateBackup(await file.text())
    if (!parsed.ok) { setImportError(parsed.message); return }
    setPendingImport(parsed.items)
  }
  const confirmImport = (): void => {
    if (!pendingImport || !onImport) return
    downloadJson(`候选池备份-${new Date().toISOString().slice(0, 10)}.json`, snapshotCandidatesRaw())
    const ok = onImport(pendingImport)
    setPendingImport(null)
    if (!ok) setImportError('导入未写入本机')
  }
  const backupBar = (
    <div className="ui-cluster cand-backup">
      {corrupt && (
        <span role="alert" className="rn-pool-msg">{CANDIDATE_CORRUPT_MESSAGE}
          <button type="button" className="tool-btn" onClick={copyCorruptRaw}>复制原始数据</button>
          {copied && <small>已复制</small>}
        </span>
      )}
      <button type="button" className="tool-btn" onClick={exportBackup}>导出备份</button>
      {onImport && (
        <>
          <input ref={importRef} type="file" accept="application/json,.json" hidden aria-label="选择候选池备份文件" onChange={e => { void onPickImport(e.target.files?.[0]); e.target.value = '' }} />
          <button type="button" className="tool-btn" onClick={() => importRef.current?.click()}>导入备份</button>
        </>
      )}
      {pendingImport && (
        <span className="cand-confirm" role="group" aria-label="确认导入">
          <span>导入会覆盖当前候选池。确认后会先下载当前快照。</span>
          <button type="button" className="tool-btn tool-btn--danger" onClick={confirmImport}>确认导入</button>
          <button type="button" className="tool-btn" onClick={() => setPendingImport(null)}>取消</button>
        </span>
      )}
      {importError && <span role="alert" className="rn-error-text">{importError}</span>}
    </div>
  )
  const toggleExpanded = (key: string): void => setExpanded(prev => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const moveVisible = (from: number, to: number): void => {
    const a = visible[from], b = visible[to]
    if (!a || !b) return
    onMove(storeIndex(a), storeIndex(b))
  }
  /** 排序、归档、恢复与永久删除：表格与手机摘要共用同一组按钮和确认流程 */
  const rowActions = (i: CandidateItem, n: number): JSX.Element => {
    const key = `${i.market}:${i.code}`
    const archived = isArchived(i)
    return (
    <div className="rn-row-actions">
      {!archived && <>
        <button type="button" className="tool-btn" aria-label={`上移 ${i.code}`} disabled={dcfF !== 'all' || n === 0} onClick={() => moveVisible(n, n - 1)}>↑</button>
        <button type="button" className="tool-btn" aria-label={`下移 ${i.code}`} disabled={dcfF !== 'all' || n === visible.length - 1} onClick={() => moveVisible(n, n + 1)}>↓</button>
        <button type="button" className="tool-btn" aria-label={`置顶 ${i.code}`} disabled={dcfF !== 'all' || n === 0} onClick={() => moveVisible(n, 0)}>置顶</button>
      </>}
      {archived ? (
        <button type="button" className="tool-btn" aria-label={`恢复 ${i.code}`} onClick={() => { onRestore?.(i); setShowArchived(false) }}>恢复</button>
      ) : confirmArchive === key ? (
        <span className="cand-confirm" role="group" aria-label={`确认归档 ${i.code}`}>
          <label>原因
            <select aria-label={`归档原因 ${i.code}`} value={archiveReason} onChange={e => setArchiveReason(e.target.value as ArchiveReason)}>
              {(Object.keys(ARCHIVE_REASONS) as ArchiveReason[]).map(r => <option key={r} value={r}>{ARCHIVE_REASONS[r]}</option>)}
            </select>
          </label>
          <input aria-label={`归档备注 ${i.code}`} value={archiveNote} maxLength={MAX_ARCHIVE_NOTE} placeholder="可选备注" onChange={e => setArchiveNote(e.target.value)} />
          <button type="button" className="tool-btn" onClick={() => { setConfirmArchive(null); onArchive?.(i, archiveReason, archiveNote); setArchiveNote('') }}>确认归档</button>
          <button type="button" className="tool-btn" onClick={() => { setConfirmArchive(null); setArchiveNote('') }}>取消</button>
        </span>
      ) : (
        <button type="button" className="tool-btn" aria-label={`归档 ${i.code}`} onClick={() => { setConfirmArchive(key); setConfirmDelete(null); setArchiveReason('other'); setArchiveNote('') }}>归档</button>
      )}
      {confirmDelete === key ? (
        <span className="cand-confirm" role="group" aria-label={`确认永久删除 ${i.code}`}>
          <span>永久删除会连同 {i.decisions?.length ?? 0} 条判断一起删掉，无法从归档恢复。</span>
          <button type="button" className="tool-btn tool-btn--danger" onClick={() => { setConfirmDelete(null); onRemove(i) }}>确认永久删除</button>
          <button type="button" className="tool-btn" onClick={() => setConfirmDelete(null)}>取消</button>
        </span>
      ) : (
        <button type="button" className="tool-btn tool-btn--danger" aria-label={`永久删除 ${i.code}`} onClick={() => { setConfirmDelete(key); setConfirmArchive(null) }}>永久删除</button>
      )}
    </div>
    )
  }
  const progressCell = (i: CandidateItem, name: string): JSX.Element => {
    const grid = gridLink(i.market, i.code, name)
    return (
      <>
        <Progress p={toolProgress(i.market, i.code, tools)} />
        <div className="cand-tools">
          {canUseValuationPage() && <Link className="tool-btn" to={valuationLink(i.market, i.code)} aria-label={`估值工作台 ${i.code}`}>估值</Link>}
          <Link className="tool-btn" to={dcfLink(i.market, i.code, name)} aria-label={`DCF ${i.code}`}>DCF</Link>
          <Link className="tool-btn" to={comprehensiveValuationLink(i.market, i.code)} aria-label={`综合估值 ${i.code}`}>综合估值</Link>
          {grid && <Link className="tool-btn" to={grid} aria-label={`网格 ${i.code}`}>网格</Link>}
        </div>
      </>
    )
  }
  const drop = (to: number): void => { if (dragFrom !== null) moveVisible(dragFrom, to); setDragFrom(null); setOver(null) }

  const status = state === 'synced' ? '☁ 已同步到云端' : state === 'syncing' ? '☁ 同步中…' : state === 'error' ? `⚠ 云端同步失败${localError ? '' : '，数据暂存本机'}` : localError ? '未开启云端同步' : '未开启同步：数据仅保存在本机'
  const syncStatus = (
    <>
      <span aria-live="polite" className={state === 'error' || localError ? 'rn-pool-status is-error' : 'rn-pool-status'}>{status}</span>
      {localError && <span role="alert" className="rn-pool-msg">{localError} {onRetryLocal && !corrupt && <button type="button" className="tool-btn" onClick={onRetryLocal}>重试本机保存</button>}</span>}
      {message && <span className="rn-pool-msg">{message}</span>}
      {state === 'error' && <button type="button" className="tool-btn" onClick={onRetry}>重试云端同步</button>}
    </>
  )
  const syncDetails = (
    <details className="cand-sync">
      <summary className="summary-plain">跨设备同步</summary>
      <div className="cand-sync__body">
        <p>不填则只保存在本机；在另一台设备填入同一口令即可同步。</p>
        {state === 'no-token' && (
          <form onSubmit={e => { e.preventDefault(); setTokenError(!onConnect(token)); setToken('') }} className="ui-cluster rn-pool-form">
            <label htmlFor="candidate-sync-passphrase">同步口令</label>
            <input id="candidate-sync-passphrase" type="password" autoComplete="new-password" value={token} onChange={e => setToken(e.target.value)}
              className="rn-input" />
            <button type="submit" className="tool-btn tool-btn--primary">验证并同步</button>
            {tokenError && <span className="rn-error-text">同步口令至少 32 位</span>}
          </form>
        )}
      </div>
    </details>
  )
  if (!items.length) return (
    <section className="cand-sync-only" aria-label="候选池同步">
      {backupBar}
      <div className="ui-cluster rn-filters">{syncStatus}</div>
      {syncDetails}
    </section>
  )
  return (
    <Card as="section" label="我的候选池" title={`我的候选池 · ${activeItems.length} 家`} className="rn-card cand-pool">
      <div className="ui-cluster rn-filters">
        {syncStatus}
        <DcfFilterChips value={dcfF} onChange={setDcfF} className="ui-cluster" />
        <button type="button" className="tool-btn" aria-pressed={showArchived} onClick={() => setShowArchived(v => !v)}>已归档 {archivedItems.length}</button>
        <label className="cand-cooling-pref" title="只在这台设备生效；关闭后记「买入」不再要求先过冷静期">
          <input type="checkbox" checked={cooling} onChange={e => changeCooling(e.target.checked)} /> 买入前冷静期 {COOLING_DAYS} 天
        </label>
        <span className="rn-spacer" />
        <button type="button" className="tool-btn" onClick={exportJson}>⬇ 导出 JSON</button>
        <button type="button" className="tool-btn" onClick={exportBackup}>导出备份</button>
        {onImport && (
          <>
            <input ref={importRef} type="file" accept="application/json,.json" hidden aria-label="选择候选池备份文件" onChange={e => { void onPickImport(e.target.files?.[0]); e.target.value = '' }} />
            <button type="button" className="tool-btn" onClick={() => importRef.current?.click()}>导入备份</button>
          </>
        )}
        {confirmClear ? (
          <span className="cand-confirm" role="group" aria-label="确认清空">
            <span>清空全部 {items.length} 家{recordCount ? `（含 ${recordCount} 条决策记录）` : ''}？会同步到云端。</span>
            <button type="button" className="tool-btn tool-btn--danger" onClick={() => { setConfirmClear(false); onClear() }}>确认清空</button>
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(false)}>取消</button>
          </span>
        ) : (
          <button type="button" className="tool-btn" onClick={() => setConfirmClear(true)}>清空</button>
        )}
      </div>
      {corrupt && (
        <p role="alert" className="rn-pool-msg">{CANDIDATE_CORRUPT_MESSAGE}
          <button type="button" className="tool-btn" onClick={copyCorruptRaw}>复制原始数据</button>
          {copied && <small>已复制</small>}
        </p>
      )}
      {pendingImport && (
        <p className="cand-confirm" role="group" aria-label="确认导入">
          <span>导入会覆盖当前候选池。确认后会先下载当前快照。</span>
          <button type="button" className="tool-btn tool-btn--danger" onClick={confirmImport}>确认导入</button>
          <button type="button" className="tool-btn" onClick={() => setPendingImport(null)}>取消</button>
        </p>
      )}
      {importError && <p role="alert" className="rn-error-text">{importError}</p>}
      {syncDetails}
      {narrow ? (
        <ol className="cand-m-list" aria-label="候选池列表">{visible.map((i, n) => {
          if (!matchDcfFilter(dcfF, dcfOf(i.market, i.code, tools))) return null
          const key = `${i.market}:${i.code}`
          const d = describe(i)
          const open = expanded.has(key)
          const panelId = `cand-m-more-${i.market}-${i.code.replace(/[^\w-]/g, '_')}`
          const latest = latestDecision(i)
          const due = isReviewDue(i, today)
          return (
            <li key={key} className={due ? 'cand-m-item is-due' : 'cand-m-item'}>
              <div className="cand-m-head">
                <span className="cand-m-rank" aria-hidden="true">{n + 1}</span>
                <div className="cand-m-company">
                  {d.href ? <Link to={d.href} className="rn-link">{d.name || i.code} {i.code}</Link> : <span>{i.code}</span>}
                  <small>{MARKET_LABEL[groupOf(i)]} · {d.rating}{isArchived(i) ? ` · 已归档${i.archiveReason ? ` · ${ARCHIVE_REASONS[i.archiveReason]}` : ''}` : ''}</small>
                </div>
              </div>
              <ReviewSummary item={i} today={today} cooling={cooling} />
              <div className="cand-m-actions">
                <button type="button" className={due || !latest ? 'tool-btn tool-btn--primary' : 'tool-btn'} onClick={() => setEditing(key)}
                  aria-label={latest ? `${due ? '写复查' : '更新决策记录'} ${i.code}` : `写决策记录 ${i.code}`}>
                  {latest ? (due ? '写复查' : '更新记录') : '写决策记录'}
                </button>
                <button type="button" className="tool-btn cand-m-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => toggleExpanded(key)}
                  aria-label={`${open ? '收起' : '展开'} ${i.code} 详情`}>
                  {open ? '收起' : '展开'}
                </button>
              </div>
              {open && (
                <div id={panelId} className="cand-m-more">
                  <section aria-label={`我的备注 ${i.code}`}>
                    <h4>我的备注</h4>
                    <NoteEditor key={`${i.note ?? ''}`} code={i.code} value={i.note ?? ''} onSave={text => onNote(i, text)} />
                  </section>
                  {latest && (
                    <section aria-label={`决策记录 ${i.code}`}>
                      <h4>决策记录</h4>
                      <p className="cand-m-meta">什么情况说明我错了：{latest.wrong}</p>
                      <button type="button" className="tool-btn" onClick={() => setEditing(key)} aria-label={`查看与更新决策记录 ${i.code}`}>查看全部 · {i.decisions?.length}</button>
                    </section>
                  )}
                  {onAlert && (
                    <section aria-label={`价位提醒 ${i.code}`}>
                      <h4>价位提醒</h4>
                      <AlertCell item={i} state={alertStates?.get(key)} onOpen={() => setAlerting(key)} />
                    </section>
                  )}
                  <section aria-label={`研究结论 ${i.code}`} className="cand-verdict">
                    <h4>研究结论</h4>
                    <strong>{d.rating}</strong><span>{d.headline}</span>
                    {isOwnerHere() && <small><Link to={`/research-notes/company/${i.market}/${encodeURIComponent(i.code)}/notes`} className="rn-link">研究笔记</Link></small>}
                  </section>
                  <section aria-label={`估值 ${i.code}`}>
                    <h4>估值</h4>
                    {progressCell(i, d.name)}
                  </section>
                  <section aria-label={`排序 ${i.code}`}>
                    <h4>排序</h4>
                    {rowActions(i, n)}
                  </section>
                </div>
              )}
            </li>
          )
        })}</ol>
      ) : (
        <TableWrap label="候选池列表">
          <table className="ui-table rn-table--top cand-table">
            <thead><tr>{['#', '公司', '决策记录', '我的备注', '研究结论', '估值', '排序'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{visible.map((i, n) => {
              if (!matchDcfFilter(dcfF, dcfOf(i.market, i.code, tools))) return null
              const d = describe(i)
              const archived = isArchived(i)
              return (
                <tr key={`${i.market}:${i.code}`} onDragOver={e => { e.preventDefault(); setOver(n) }} onDrop={() => drop(n)}
                  className={dragFrom === n ? 'rn-row-dragging' : over === n && dragFrom !== null ? 'rn-row-over' : undefined}>
                  <td className="rn-drag" draggable={dcfF === 'all' && !archived} title={dcfF === 'all' && !archived ? '拖动调整顺序' : '筛选时不能调整顺序'} onDragStart={() => dcfF === 'all' && !archived && setDragFrom(n)} onDragEnd={() => { setDragFrom(null); setOver(null) }}>⠿ {n + 1}</td>
                  <td className="cand-company">
                    {d.href ? <Link to={d.href} className="rn-link">{d.name || i.code} {i.code}</Link> : <span>{i.code}</span>}
                    <small>{MARKET_LABEL[groupOf(i)]}{isOwnerHere() && <> · <Link to={`/research-notes/company/${groupOf(i)}/${encodeURIComponent(i.code)}/notes`} className="rn-link">研究笔记</Link></>}{archived ? ` · 已归档${i.archiveReason ? ` · ${ARCHIVE_REASONS[i.archiveReason]}` : ''}` : ''}</small>
                  </td>
                  <td className="cand-decision-cell">
                    <DecisionCell item={i} today={today} cooling={cooling} onOpen={() => setEditing(`${i.market}:${i.code}`)} />
                    {onAlert && <AlertCell item={i} state={alertStates?.get(`${i.market}:${i.code}`)} onOpen={() => setAlerting(`${i.market}:${i.code}`)} />}
                  </td>
                  <td className="rn-wide"><NoteEditor key={`${i.note ?? ''}`} code={i.code} value={i.note ?? ''} onSave={text => onNote(i, text)} /></td>
                  <td className="cand-verdict"><strong>{d.rating}</strong><span>{d.headline}</span></td>
                  <td className="cand-progress-cell">{progressCell(i, d.name)}</td>
                  <td>
                    {rowActions(i, n)}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        </TableWrap>
      )}
      {(() => {
        const item = items.find(i => `${i.market}:${i.code}` === editing)
        if (!item) return null
        const d = describe(item)
        const company = companyOf(item)
        const ctx = onAlert ? alertContext(item, company, tools, today) : null
        return <DecisionDialog key={editing ?? ''} open onClose={() => setEditing(null)} name={`${d.name || item.code} ${item.code}`} records={item.decisions ?? []}
          snapshot={snapshotOf(company, d.rating, toolProgress(item.market, item.code, tools))} onSave={record => onDecision(item, record)} cooling={cooling}
          alert={ctx && onAlert ? { option: ctx.anchors[0], price: ctx.price, currency: ctx.currency, today, hasRule: !!item.alert, onSet: rule => onAlert(item, rule) } : undefined} />
      })()}
      {(() => {
        const item = onAlert ? items.find(i => `${i.market}:${i.code}` === alerting) : undefined
        if (!item || !onAlert) return null
        const d = describe(item)
        const ctx = alertContext(item, companyOf(item), tools, today)
        return <CandidateAlertDialog key={alerting ?? ''} open onClose={() => setAlerting(null)} name={`${d.name || item.code} ${item.code}`} rule={item.alert}
          anchors={ctx.anchors} conflictNote={ctx.conflictNote} timingNote={ctx.timingNote} dcfNote={ctx.dcfNote} price={ctx.price} currency={ctx.currency} cloud={state === 'synced' || state === 'syncing'} today={today} onSave={rule => onAlert(item, rule)} />
      })()}
      {narrow
        ? <p className="cand-foot">点「展开」看备注、研究结论、估值与排序；备注 Enter 或点别处保存，Esc 放弃。仅为个人研究清单，不构成投资建议。</p>
        : <p className="cand-foot">拖动 ⠿ 序号或用 ↑ ↓ / 置顶调整优先级；备注 Enter 或点别处保存，Shift+Enter 换行，Esc 放弃。仅为个人研究清单，不构成投资建议。</p>}
    </Card>
  )
}
