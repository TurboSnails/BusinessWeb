import { Details } from '../../../components/ui/Details'
import type { OwnerMarks } from '../ownerMarks'
// 作者持仓区的「仓位控制建议」：一、半凯利 + 仓位硬上限（逐只试算，以档位目标为准）；二、彼得·林奇真实的仓位配置。
// 只给参考上限，不是买卖指令。事实与引文只用 docs/research/position-sizing-2026-12-02/SOURCES.md 核对过的内容。
// 胜率是访客的主观输入，连同手填的赔率只存在组件状态和本机浏览器（localStorage，读写失败就只在本次有效）。
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { companyPath } from '../../../data/siteMap'
import { isCashRow } from '../tracking'
import { priceSymbolOf } from '../volatility'
import type { PlanDocument } from '../types'
import { loadHoldingResearch, type HoldingResearch } from '../holdingResearch'
import { EXIT_MISSING, exitMissing, OWNER_THESES } from '../ownerTheses'
import {
  ABOVE_BASE,
  breakEvenWinRate,
  excessOverSuggested,
  lynchClassRows,
  oddsFromScenarios,
  sizePositions,
  UNCLASSIFIED,
  weightsByClass,
  type Odds,
  type SizingInput,
  type SizingRow,
} from '../positionSizing'
import { useStressCheck } from './StressSection'
import { TableWrap } from '../../../components/ui'
import { SlidersHorizontal } from 'lucide-react'
import { OwnerFold } from './OwnerFold'

export type SizingLine = { code: string; name: string; theme: string; label: string; target: number; kind?: 'crypto' | 'silver' }

const STORE_KEY = 'ip-position-sizing-v1'
type Stored = { p: Record<string, number>; b: Record<string, number> }
const EMPTY: Stored = { p: {}, b: {} }

function readStored(): Stored {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return EMPTY
    const v = JSON.parse(raw) as Partial<Stored>
    const clean = (o: unknown): Record<string, number> => {
      const out: Record<string, number> = {}
      if (o && typeof o === 'object') for (const [k, n] of Object.entries(o)) if (typeof n === 'number' && Number.isFinite(n)) out[k] = n
      return out
    }
    return { p: clean(v.p), b: clean(v.b) }
  } catch {
    return EMPTY
  }
}
function writeStored(s: Stored): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s))
  } catch {
    // 浏览器存储不可用：只在本次打开期间有效
  }
}

const pct = (n: number | null | undefined): string => (n == null ? '—' : `${(n * 100).toFixed(1)}%`)
const pct0 = (n: number): string => `${Math.round(n * 100)}%`
const num2 = (n: number): string => (n >= 10 ? n.toFixed(1) : n.toFixed(2))
const signedInt = (n: number): string => (n < 0 ? `−${Math.abs(n)}` : String(n))
const price = (n: number | null): string => (n == null ? '—' : String(Number(n.toFixed(2))))

/** 当前占比：股数 × 最新复权收盘价；没有价格的按成本；现金按金额。返回占比与价格日期 */
function currentWeights(doc: PlanDocument, book: Record<string, { dates: readonly string[]; adjClose: readonly number[] }>): {
  byLabel: Map<string, number>
  asOf: string | null
  costOnly: string[]
} {
  const values: [string, number][] = []
  const costOnly: string[] = []
  let asOf: string | null = null
  for (const r of doc.research) {
    const amount = Number(r.holding?.amount ?? NaN)
    if (isCashRow(r)) {
      if (Number.isFinite(amount)) values.push([r.label, amount])
      continue
    }
    const sym = priceSymbolOf(r)
    const ser = sym ? book[sym] : undefined
    const shares = Number(r.holding?.shares ?? NaN)
    if (ser && ser.adjClose.length && Number.isFinite(shares)) {
      values.push([r.label, shares * ser.adjClose[ser.adjClose.length - 1]])
      const d = ser.dates[ser.dates.length - 1]
      if (!asOf || d > asOf) asOf = d
    } else if (Number.isFinite(amount)) {
      values.push([r.label, amount])
      costOnly.push(r.label.split(' ')[0])
    }
  }
  const total = values.reduce((s, [, v]) => s + v, 0)
  return { byLabel: new Map(values.map(([k, v]) => [k, total > 0 ? v / total : 0])), asOf, costOnly }
}

/** 利润增速为负、收入却在较快增长：林奇分类可能被利润口径带偏，标出来但不改数据 */
const oddClass = (l: HoldingResearch['lynch']): boolean => !!l && l.g != null && l.g < 0 && l.rg != null && l.rg > 15

/** 高于上限和「比正常价贵」都算要留意 */
const flagged = (r: SizingRow): boolean => r.status === 'over' || r.status === 'above-base'
const statusText = (r: SizingRow): string =>
  r.status === 'above-base' ? ABOVE_BASE : r.status === 'over' ? '高于上限' : r.status === 'within' ? '在范围内' : '—'

type SortMode = 'excess' | 'holdings'
type ViewRow = { line: SizingLine; row: SizingRow; index: number }

function WeightBar({ weight, suggested, code }: { weight: number | null; suggested: number; code: string }): JSX.Element {
  const cur = weight ?? 0
  const scale = Math.max(cur, suggested, 0.05)
  const curPct = Math.min(100, (cur / scale) * 100)
  const sugPct = Math.min(100, (suggested / scale) * 100)
  const label = `当前占比 ${pct(weight)}，建议上限 ${pct(suggested)}`
  return (
    <div className="ip-sizing-bar" role="img" aria-label={`${code} ${label}`}>
      <svg className="ip-sizing-bar-svg" viewBox="0 0 100 8" width="100%" height="8" aria-hidden="true" focusable="false">
        <rect className="ip-sizing-bar-track" x="0" y="0" width="100" height="8" rx="4" />
        <rect className="ip-sizing-bar-sug" x="0" y="0" width={sugPct} height="8" rx="4" />
        <rect className="ip-sizing-bar-cur" x="0" y="0" width={curPct} height="8" rx="4" />
      </svg>
      <span className="ip-sr-only">{label}</span>
    </div>
  )
}

function OddsCell({
  line,
  odds,
  research,
  bDraft,
  onB,
  be,
}: {
  line: SizingLine
  odds: Odds
  research: HoldingResearch | undefined
  bDraft: string | undefined
  onB: (raw: string) => void
  be: number | null
}): JSX.Element {
  const sc = research?.scenario
  return (
    <>
      {odds.ok ? (
        <>
          {num2(odds.b)}
          <small>
            现价 {price(sc?.price ?? null)}，悲观 {price(sc?.bear ?? null)}，基准 {price(sc?.base ?? null)}
          </small>
        </>
      ) : odds.aboveBase ? (
        <>
          <span>没有上涨空间</span>
          <small>
            现价 {price(sc?.price ?? null)}，已不低于估的正常价 {price(sc?.base ?? null)}；悲观 {price(sc?.bear ?? null)}
          </small>
        </>
      ) : (
        <>
          <span>没有可用情景</span>
          <small>{odds.reason}</small>
          <input
            className="ip-sizing-input"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            placeholder="手填 b"
            aria-label={`${line.code} 赔率 b（手填）`}
            value={bDraft ?? ''}
            onChange={e => onB(e.target.value)}
          />
        </>
      )}
      {sc?.draft && <small>这家的估值是初稿，还没认证</small>}
      {be != null && <small>胜率要高于 {pct0(be)} 凯利才大于 0</small>}
    </>
  )
}

function WinRateInput({ code, p, onP }: { code: string; p: number; onP: (raw: string) => void }): JSX.Element {
  return (
    <span className="ip-sizing-p">
      <input
        className="ip-sizing-input"
        type="number"
        inputMode="numeric"
        min="1"
        max="99"
        step="1"
        aria-label={`${code} 胜率 p（%，主观判断）`}
        value={Math.round(p * 100)}
        onChange={e => onP(e.target.value)}
      />
      %
    </span>
  )
}

export function PositionSizingSection({
  doc,
  marks,
  lines,
  themeCap,
  drawdownLine,
  loadResearch = loadHoldingResearch,
}: {
  doc: PlanDocument
  marks?: OwnerMarks
  lines: readonly SizingLine[]
  /** 主题上限（占组合，0~1） */
  themeCap?: number
  /** 回撤线（如 0.25）：给了就按压力测试最深一次粗算组合层上限；不给（作者持仓 2026-12-06 起）组合层不另设 */
  drawdownLine?: number
  loadResearch?: (codes: readonly string[]) => Promise<Record<string, HoldingResearch>>
}): JSX.Element {
  const { line, prices } = useStressCheck(doc, drawdownLine)
  const [rawResearch, setResearch] = useState<Record<string, HoldingResearch> | null | undefined>(undefined)
  const [stored, setStored] = useState<Stored>(readStored)
  const [bDraft, setBDraft] = useState<Record<string, string>>(() => {
    const s = readStored()
    return Object.fromEntries(Object.entries(s.b).map(([k, v]) => [k, String(v)]))
  })
  const [onlyOver, setOnlyOver] = useState(false)
  const [sortMode, setSortMode] = useState<SortMode>('excess')
  const [batchP, setBatchP] = useState('50')
  const [narrow, setNarrow] = useState(false)
  const codes = useMemo(() => lines.map(l => l.code), [lines])

  useEffect(() => {
    let alive = true
    loadResearch(codes).then(
      r => alive && setResearch(r),
      () => alive && setResearch(null),
    )
    return () => {
      alive = false
    }
  }, [codes, loadResearch])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 640px)')
    const sync = () => setNarrow(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const update = (next: Stored): void => {
    setStored(next)
    writeStored(next)
  }
  const setP = (code: string, raw: string): void => {
    const n = Number(raw)
    if (!Number.isFinite(n) || raw.trim() === '') return
    update({ ...stored, p: { ...stored.p, [code]: Math.min(99, Math.max(1, Math.round(n))) } })
  }
  const setB = (code: string, raw: string): void => {
    setBDraft(d => ({ ...d, [code]: raw }))
    const n = Number(raw)
    const b = { ...stored.b }
    if (raw.trim() !== '' && Number.isFinite(n) && n > 0) b[code] = n
    else delete b[code]
    update({ ...stored, b })
  }
  const applyBatchP = (): void => {
    const n = Number(batchP)
    if (!Number.isFinite(n)) return
    const v = Math.min(99, Math.max(1, Math.round(n)))
    const p = { ...stored.p }
    for (const l of lines) p[l.code] = v
    update({ ...stored, p })
    setBatchP(String(v))
  }
  const resetP = (): void => {
    update({ ...stored, p: {} })
    setBatchP('50')
  }

  const research = useMemo(() => {
    if (!rawResearch || !marks) return rawResearch
    const updated = { ...rawResearch }
    for (const [code, item] of Object.entries(rawResearch)) {
      if (item.scenario && marks.prices[code]) updated[code] = {
        ...item, scenario: { ...item.scenario, price: marks.prices[code], priceDate: marks.asOf },
      }
    }
    return updated
  }, [rawResearch, marks])
  const weights = currentWeights(doc, marks?.book ?? prices.book)
  // 组合层上限：最深一次历史情景要守住回撤线时，股票 + 加密合计约需不超过的比例；已在线内则不另设
  const portfolioCap = line ? line.riskyShareForLine : null
  const odds: Record<string, Odds> = {}
  for (const l of lines) {
    const sc = research?.[l.code]?.scenario
    odds[l.code] = l.kind
      ? { ok: false, reason: '不是公司，没有研究页情景' }
      : !sc
        ? { ok: false, reason: research === undefined ? '研究数据载入中' : '站内没有这家公司的研究页情景' }
        : oddsFromScenarios(sc.price, sc.bear, sc.base)
  }
  const inputs: SizingInput[] = lines.map(l => {
    const o = odds[l.code]
    return {
      code: l.code,
      theme: l.theme,
      tierCap: l.target / 100,
      weight: weights.byLabel.get(l.label) ?? null,
      b: o.ok ? o.b : stored.b[l.code] ?? null,
      p: (stored.p[l.code] ?? 50) / 100,
      aboveBase: !o.ok && !!o.aboveBase,
    }
  })
  const sized = sizePositions(inputs, { themeCap, portfolioCap })
  const overCount = sized.rows.filter(flagged).length
  const pricey = lines.filter((_, i) => sized.rows[i].status === 'above-base')
  const priceDate = Object.values(research ?? {}).map(r => r.scenario?.priceDate).filter((d): d is string => !!d).sort().pop()
  const riskyNow = lines.reduce((s, l) => s + (weights.byLabel.get(l.label) ?? 0), 0)

  const allView: ViewRow[] = sized.rows.map((row, index) => ({ line: lines[index], row, index }))
  const filteredView = onlyOver ? allView.filter(x => flagged(x.row)) : allView
  const viewRows =
    sortMode === 'holdings'
      ? filteredView
      : [...filteredView].sort(
          (a, b) => excessOverSuggested(b.row.weight, b.row.suggested) - excessOverSuggested(a.row.weight, a.row.suggested),
        )

  // 林奇类别
  const classOf = (code: string): string | null => research?.[code]?.lynch?.t ?? null
  const classItems = lines.map(l => ({ code: l.code, cls: classOf(l.code), weight: weights.byLabel.get(l.label) ?? null }))
  const classWeights = weightsByClass(classItems)
  const classRows = lynchClassRows(classItems)
  const odd = lines.filter(l => oddClass(research?.[l.code]?.lynch ?? null))
  const biggest = lines
    .map(l => ({ l, w: weights.byLabel.get(l.label) ?? 0 }))
    .sort((a, b) => b.w - a.w)[0]
  const fast = classWeights.find(c => c.cls === '快速增长型')
  const stalwart = classWeights.find(c => c.cls === '稳健型')
  const unclassified = classWeights.find(c => c.cls === UNCLASSIFIED)

  const portfolioKpi =
    drawdownLine == null
      ? `不另设，股票 + 加密当前 ${pct(riskyNow)}`
      : line == null
      ? '载入中'
      : portfolioCap != null
        ? `组合上限 ${pct0(portfolioCap)}，股票 + 加密当前 ${pct(riskyNow)}`
        : `组合层不另设，股票 + 加密当前 ${pct(riskyNow)}`

  const renderHoldingHead = (l: SizingLine): JSX.Element => {
    const sc = research?.[l.code]?.scenario
    return (
      <>
        {sc ? <Link to={companyPath({ c: l.code, m: sc.market })}>{l.code}</Link> : l.code}{' '}
        <span className="ip-holding-name">{l.name}</span>
        <small>{l.theme}</small>
      </>
    )
  }

  const overText = `${sized.rows.length} 只里有 ${overCount} 只高于建议上限${pricey.length ? `，其中 ${pricey.length} 只${ABOVE_BASE}` : ''}`
  const note = research === undefined ? '正在载入研究情景…'
    : research === null ? `公司研究数据没有载入，暂按目标比例核对：${overText}`
      : `按半凯利和目标比例试算，${overText}`

  return (
    <OwnerFold id="ip-sizing-title" icon={SlidersHorizontal} title="仓位控制" note={note} className="ip-sizing">
      <p className="ip-muted">逐只用半凯利试算，结果以各自的目标比例为限。下方另列彼得·林奇的配置作对照。</p>

      <div className="ip-kpis ip-sizing-kpis" data-testid="ip-sizing-kpis">
        <div className="ip-kpi">
          <span>高于建议上限</span>
          <strong data-testid="ip-sizing-kpi-over">
            {overCount} / 共 {sized.rows.length} 只
          </strong>
        </div>
        <div className="ip-kpi">
          <span>组合上限</span>
          <strong data-testid="ip-sizing-kpi-cap">{portfolioKpi}</strong>
        </div>
        <div className="ip-kpi">
          <span>林奇对照</span>
          <strong data-testid="ip-sizing-kpi-lynch">
            快速增长 {pct(fast?.weight ?? 0)}（他 ≤30–40%）、稳健 {pct(stalwart?.weight ?? 0)}（他 10–20%）
          </strong>
        </div>
      </div>

      {pricey.length > 0 && (
        <p className="ip-stress-line is-breached" data-testid="ip-sizing-above-base">
          {pricey.map(l => l.name).join('、')}：{ABOVE_BASE}。正常价是本站研究页的估计，可能估错；这里只限制加仓，不是叫你卖出。
        </p>
      )}
      <p className="ip-muted" data-testid="ip-sizing-summary">
        这里用研究情景和自填胜率做独立试算，不改动「半凯利测算」里的周收益模型。按当前输入，{sized.rows.length} 只里有 {overCount} 只的当前占比高于建议上限。
        {marks ? `当前占比与持仓表同步（${marks.label}）` : weights.asOf ? `当前占比按 ${weights.asOf} 收盘价计` : '当前占比在价格载入前按成本计'}
        {weights.costOnly.length ? `，${weights.costOnly.join('、')} 没有价格数据、按成本计` : ''}。
        胜率 50% 时，赔率低于 1 的持仓全凯利为 0；这说明研究页的悲观情景离现价比基准情景更远，不等于必须卖出。
      </p>
      <Details foldId="sizing-each" className="ip-details ip-sizing-fold ip-sizing-section" data-testid="ip-sizing-kelly">
        <summary>逐只看：半凯利 + 硬上限的建议上限（{overCount} / {sized.rows.length} 只高于上限）</summary>
      <details className="ip-details ip-sizing-fold">
        <summary>计算步骤：赔率、胜率、半凯利与{themeCap == null ? '' : '三道'}硬上限怎么来的</summary>
        <ul className="ip-sizing-steps">
          <li>
            赔率 b =（基准情景价 − 现价）÷（现价 − 悲观情景价），悲观与基准情景取自本站公司研究页
            {priceDate ? `（现价为 ${priceDate} 行情）` : ''}。这是把三情景压成「涨到基准」「跌到悲观」两种结果的粗算。
          </li>
          <li>
            胜率 p 是<strong>你的主观判断，不是统计结果</strong>，默认 50%，每只可改；只存在这台设备的浏览器里。
          </li>
          <li>现价已不低于基准情景价的，赔率没有意义，建议上限直接记 0：不加仓，不要求卖出。</li>
          <li>全凯利 f* = p − (1 − p) ÷ b，算出负数记为 0（不下注）；半凯利 = f* ÷ 2。</li>
          <li>
            每只的硬上限以目标比例为准。{themeCap != null && <>同一主题合计上限为 {pct0(themeCap)}。</>}组合上限
            {drawdownLine == null
              ? '不另设——不设回撤上限，股票和加密合计对应的 2008 级别回撤见上面的读数表'
              : portfolioCap != null
              ? ` ${pct0(portfolioCap)}——按上面压力测试最深一次粗算，股票和加密资产合计不超过这个比例，回撤才大致守住 ${pct0(drawdownLine)} 线`
              : line
                ? `：各历史情景都在 ${pct0(drawdownLine)} 回撤线以内，组合层不另设`
                : '：压力测试载入中'}
            。
          </li>
        </ul>
      </details>
      {sized.scale < 1 && sized.portfolioCap != null && (
        <p className="ip-stress-line is-breached" data-testid="ip-sizing-scale">
          {lines.length} 只的参考上限合计 {pct(sized.capSum)}，超过组合上限 {pct0(sized.portfolioCap)}，所以每只的硬上限都按同一比例缩到原来的 {sized.scale.toFixed(2)} 倍；建议上限加起来不会超过 {pct0(sized.portfolioCap)}。
        </p>
      )}
      {research === null && (
        <p className="ip-muted" role="status">
          公司研究数据没有载入，赔率可以手填。
        </p>
      )}

      <div className="ip-sizing-toolbar" data-testid="ip-sizing-toolbar">
        <label className="ip-check ip-sizing-toggle">
          <input type="checkbox" checked={onlyOver} onChange={e => setOnlyOver(e.target.checked)} data-testid="ip-sizing-only-over" />
          只看高于上限
        </label>
        <label className="ip-sizing-sort">
          排序
          <select value={sortMode} onChange={e => setSortMode(e.target.value as SortMode)} data-testid="ip-sizing-sort" aria-label="半凯利表排序">
            <option value="excess">按超出多少（从大到小）</option>
            <option value="holdings">按持仓顺序</option>
          </select>
        </label>
        <div className="ip-sizing-batch">
          <label>
            全部胜率设为
            <input
              className="ip-sizing-input"
              type="number"
              inputMode="numeric"
              min="1"
              max="99"
              step="1"
              value={batchP}
              onChange={e => setBatchP(e.target.value)}
              aria-label="批量胜率百分比"
              data-testid="ip-sizing-batch-p"
            />
            %
          </label>
          <button type="button" className="tool-btn ip-btn" onClick={applyBatchP} data-testid="ip-sizing-batch-apply">
            应用
          </button>
          <button type="button" className="tool-btn ip-btn" onClick={resetP} data-testid="ip-sizing-reset-p">
            恢复默认 50%
          </button>
        </div>
      </div>

      {!narrow ? (
        <TableWrap label="半凯利仓位上限" className="ip-table-wrap ip-sizing-desktop">
          <table className="ip-table ip-sizing-table" data-testid="ip-sizing-table">
            <caption className="ip-sr-only">半凯利与硬上限：每只持仓的参考上限</caption>
            <thead>
              <tr>
                <th scope="col">持仓</th>
                <th scope="col">当前占比</th>
                <th scope="col">赔率 b</th>
                <th scope="col">
                  胜率 p<small>你的主观判断，不是统计结果</small>
                </th>
                <th scope="col" className="ip-sizing-col-detail">
                  全凯利
                </th>
                <th scope="col" className="ip-sizing-col-detail">
                  半凯利
                </th>
                <th scope="col" className="ip-sizing-col-detail">
                  硬上限
                </th>
                <th scope="col">建议上限</th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              {viewRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="ip-muted">
                    没有高于建议上限的持仓。
                  </td>
                </tr>
              ) : (
                viewRows.map(({ line: l, row: r }) => {
                  const o = odds[l.code]
                  const be = r.b != null ? breakEvenWinRate(r.b) : null
                  return (
                    <tr key={l.code} className={flagged(r) ? 'is-over' : undefined}>
                      <th scope="row">{renderHoldingHead(l)}</th>
                      <td>
                        {pct(r.weight)}
                        <WeightBar weight={r.weight} suggested={r.suggested} code={l.code} />
                      </td>
                      <td>
                        <OddsCell line={l} odds={o} research={research?.[l.code]} bDraft={bDraft[l.code]} onB={raw => setB(l.code, raw)} be={be} />
                      </td>
                      <td>
                        <WinRateInput code={l.code} p={r.p} onP={raw => setP(l.code, raw)} />
                      </td>
                      <td className="ip-sizing-col-detail">{r.fullKelly == null ? '—' : pct(r.fullKelly)}</td>
                      <td className="ip-sizing-col-detail">{r.halfKelly == null ? '—' : pct(r.halfKelly)}</td>
                      <td className="ip-sizing-col-detail">
                        {pct(r.hardCap)}
                        <small>
                          目标 {Number((r.tierCap * 100).toFixed(2))}%
                          {r.themeCap < r.tierCap ? `，主题分摊 ${pct(r.themeCap)}` : ''}
                        </small>
                      </td>
                      <td>
                        <strong>{pct(r.suggested)}</strong>
                        {r.halfKelly == null && r.status !== 'above-base' && <small>没有赔率，只按硬上限</small>}
                      </td>
                      <td className={flagged(r) ? 'ip-stress-breach' : undefined}>
                        {statusText(r)}
                        {exitMissing(OWNER_THESES[l.code]) && <small>{EXIT_MISSING}</small>}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </TableWrap>
      ) : (
        <ul className="ip-sizing-cards" data-testid="ip-sizing-cards">
          {viewRows.length === 0 ? (
            <li className="ip-muted">没有高于建议上限的持仓。</li>
          ) : (
            viewRows.map(({ line: l, row: r }) => {
              const o = odds[l.code]
              const be = r.b != null ? breakEvenWinRate(r.b) : null
              return (
                <li key={l.code} className={flagged(r) ? 'ip-sizing-card is-over' : 'ip-sizing-card'} data-testid={`ip-sizing-card-${l.code}`}>
                  <div className="ip-sizing-card-head">
                    <div>{renderHoldingHead(l)}</div>
                    <span className={flagged(r) ? 'ip-stress-breach' : undefined}>
                      {statusText(r)}
                    </span>
                  </div>
                  {exitMissing(OWNER_THESES[l.code]) && <small>{EXIT_MISSING}</small>}
                  <div className="ip-sizing-card-main">
                    <div>
                      <span className="ip-muted">当前</span> {pct(r.weight)}
                      <span className="ip-muted"> / 建议上限 </span>
                      <strong>{pct(r.suggested)}</strong>
                      {r.halfKelly == null && r.status !== 'above-base' && <small>没有赔率，只按硬上限</small>}
                      <WeightBar weight={r.weight} suggested={r.suggested} code={l.code} />
                    </div>
                    <div>
                      <span className="ip-muted">赔率 b</span>
                      <OddsCell line={l} odds={o} research={research?.[l.code]} bDraft={bDraft[l.code]} onB={raw => setB(l.code, raw)} be={be} />
                    </div>
                    <div>
                      <span className="ip-muted">胜率 p</span>
                      <WinRateInput code={l.code} p={r.p} onP={raw => setP(l.code, raw)} />
                    </div>
                  </div>
                  <details className="ip-sizing-card-more">
                    <summary>展开明细：全凯利 / 半凯利 / 硬上限</summary>
                    <dl>
                      <div>
                        <dt>全凯利</dt>
                        <dd>{r.fullKelly == null ? '—' : pct(r.fullKelly)}</dd>
                      </div>
                      <div>
                        <dt>半凯利</dt>
                        <dd>{r.halfKelly == null ? '—' : pct(r.halfKelly)}</dd>
                      </div>
                      <div>
                        <dt>硬上限</dt>
                        <dd>
                          {pct(r.hardCap)}
                          <small>
                            目标 {Number((r.tierCap * 100).toFixed(2))}%
                            {r.themeCap < r.tierCap ? `，主题分摊 ${pct(r.themeCap)}` : ''}
                          </small>
                        </dd>
                      </div>
                    </dl>
                  </details>
                </li>
              )
            })
          )}
        </ul>
      )}


      <details className="ip-details ip-sizing-fold ip-sizing-why">
        <summary>为什么用半凯利，为什么还要硬上限</summary>
        <ul>
          <li>
            半凯利：在 Thorp 的连续模型里，增长率约为全凯利的 3/4，增长率的标准差约为一半（方差约 1/4）；资本曾经跌掉一半的概率，全凯利是 1/2，半凯利是 1/8。
            <cite>Thorp 2006，pp.408–409、415</cite>
          </li>
          <li>
            高估优势的代价远大于低估：对超额收益的估计更可能偏高；如果真实优势只有估计的一半，按估计值下全凯利，增长率就是 0（下注 2 倍凯利时增长率降到 0）。所以凯利只当上限用。
            <cite>Thorp 2006，pp.402、409、411</cite>
          </li>
          <li>
            逐只算的凯利不考虑相关性：多资产时 F* = C⁻¹(M − R)，相关性通过协方差矩阵进入，不能每只单独算完再相加。同主题的持仓可能一起涨跌，可在集中度和压力测试中查看共同风险。
            <cite>Thorp 2006，p.418</cite>
          </li>
          <li>
            Pabrai 用凯利定上限（“let the Kelly Formula dictate the upper bounds”），实际每笔约下 10%，并承认这样 “suboptimal”，理由是概率估计容易出错。
            <cite>Pabrai《The Dhandho Investor》第 10 章，pp.83–84</cite>
          </li>
        </ul>
      </details>
      </Details>

      <details className="ip-details ip-sizing-fold ip-sizing-section" data-testid="ip-sizing-lynch">
        <summary>彼得·林奇怎么配仓位：对照表与出处</summary>
      <p className="ip-muted" data-testid="ip-sizing-lynch-lead">
        他 1977–1990 年管理麦哲伦基金，年化回报常被引用为约 29.2%（不同来源约 26%–29%）。下面是他管基金时的做法，以及给个人投资者的建议——两组不是同一回事。
      </p>
      <div className="ip-sizing-lynch">
        <details className="ip-details ip-sizing-fold">
          <summary>他管麦哲伦基金时（持股只数、集中度、单只上限）</summary>
          <ul>
            <li>
              持股只数：第一年 41 只（换手率 343%），头两年 50–60 只，1980 年中 130 只，1983 年秋 900 只，约 1989 年 1,400 只。
              <cite>BTS pp.90、99、117–118；OUWS 第 16 章</cite>
            </li>
            <li>
              持股虽多，钱很集中：一半资产在前 100 只，三分之二在前 200 只；另有 500 只观察仓合计只占 1%。
              <cite>OUWS 第 16 章</cite>
            </li>
            <li>
              单只上限：基金规定买入时单只不超过 5%（涨价导致超限可以保留，但不准再加）；对一家公司最多持有其 10% 股份。书中提到的最大单只约 3%–5%（Chrysler 5%、IBM 3%）。
              <cite>BTS pp.116、118–119</cite>
            </li>
            <li>
              小仓起步：先持有少量股份，以便收到公司资料、持续跟踪，故事变好再升为主仓。
              <cite>BTS p.118；OUWS 第 16 章</cite>
            </li>
            <li>
              现金：平时不择时，只留够应付赎回的现金。
              <cite>OUWS 第 16 章</cite>
            </li>
          </ul>
        </details>
        <details className="ip-details ip-sizing-fold">
          <summary>他给个人投资者的建议（只数、稳健股、没有百分比配方）</summary>
          <ul>
            <li>
              小组合持有 3–10 只就可以，前提是每只都有你的优势、都研究过；不要为了分散而买不了解的公司。
              <cite>OUWS 第 16 章</cite>
            </li>
            <li>
              业余投资者大约能跟踪 8–12 家公司，同一时间持有不必超过 5 家；持股太多会失去集中的优势。
              <cite>BTS p.306</cite>
            </li>
            <li>
              组合里总留一些稳健股，衰退和艰难时期有较好的保护；稳健股涨了约 40%、又没有新利好，就换成没涨的同类。
              <cite>OUWS 第 7、16 章</cite>
            </li>
            <li>
              <strong>他没有给个人开过百分比配方</strong>（“There's no pat way to quantify these risks and rewards”）。上面 30–40% 那组数字说的是他自己的基金。
              <cite>OUWS 第 16 章</cite>
            </li>
          </ul>
        </details>
      </div>

      <TableWrap label="林奇类别对照" className="ip-table-wrap">
        <table className="ip-table ip-sizing-class" data-testid="ip-sizing-class">
          <caption>
            林奇类别对照表
            <small>他管理基金时的配置习惯，不是给个人的配方</small>
          </caption>
          <thead>
            <tr>
              <th scope="col">类型</th>
              <th scope="col">他基金里的比例</th>
              <th scope="col">用途</th>
              <th scope="col">作者持仓</th>
              <th scope="col">作者当前占比</th>
              <th scope="col">对照</th>
            </tr>
          </thead>
          <tbody>
            {classRows.map(c => (
              <tr key={c.cls} data-lynch-cls={c.cls}>
                <th scope="row">{c.label}</th>
                <td data-label="他基金里的比例">{c.mix}</td>
                <td data-label="用途">{c.purpose ?? '—'}</td>
                <td data-label="作者持仓">{c.codes.length ? c.codes.join('、') : '—'}</td>
                <td data-label="作者当前占比">{pct(c.weight)}</td>
                <td
                  data-label="对照"
                  data-testid={
                    c.cls === '快速增长型' || c.cls === '稳健型' || c.cls === '周期型' || c.cls === '困境反转型'
                      ? `ip-sizing-compare-${c.cls}`
                      : undefined
                  }
                >
                  {c.compare}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {research === undefined && (
        <p className="ip-muted" role="status">
          正在载入林奇分类…
        </p>
      )}
      {odd.length > 0 && (
        <p className="ip-muted" data-testid="ip-sizing-odd">
          分类存疑：
          {odd
            .map(l => {
              const x = research![l.code]!.lynch!
              return `${l.code} 显示为${x.t}，但利润增速 ${signedInt(x.g!)}%、收入增速 ${signedInt(x.rg!)}%${x.pe != null ? `、PE ${Math.round(x.pe)}` : ''}，分类可能被利润口径异常带偏`
            })
            .join('；')}
          。这里照数据显示，没有改动。
        </p>
      )}
      {unclassified && (
        <p className="ip-muted">
          未分类：{unclassified.codes.join('、')}——本站没有它们的林奇分类{lines.some(l => l.kind === 'silver') ? '。白银不适用公司分类' : ''}{lines.some(l => l.kind === 'crypto') ? '；比特币不是公司，六类不适用' : ''}。
        </p>
      )}

      <h3 className="ip-sizing-h4">对照作者的持仓</h3>
      <ul className="ip-sizing-compare" data-testid="ip-sizing-compare">
        <li>
          持仓 {lines.length} 只{lines.some(l => l.kind === 'crypto') ? '（含比特币）' : ''}。林奇说小组合 3–10
          只就可以，业余投资者同时持有不必超过 5 家；超出多少，要看每只是否都跟踪得过来。
        </li>
        {biggest && (
          <li>
            最大单只是 {biggest.l.code}（当前约 {pct(biggest.w)}）。林奇的 5% 单只上限是给持股上千只的基金定的；他对个人的建议是集中在研究透的少数几家，不是照搬 5%。
          </li>
        )}
        <li>
          类别：快速增长型合计 {pct(fast?.weight ?? 0)}（他自己基金的成长股不超过 30–40%）；稳健型合计 {pct(stalwart?.weight ?? 0)}
          {stalwart ? '，他会留一些稳健股做缓冲' : '，他总会留一些稳健股做缓冲'}
          {unclassified ? `；未分类 ${pct(unclassified.weight)}` : ''}。这是对照，不是要求按他的比例调。
        </li>
      </ul>
      <p className="ip-muted ip-sizing-sources">
        来源：OUWS = Lynch《One Up on Wall Street》（按章）；BTS = Lynch《Beating the Street》（1994 Fireside 平装本页码）；Thorp 2006 =《The Kelly Criterion in Blackjack, Sports Betting, and the Stock Market》，
        Handbook of Asset and Liability Management 第 1 卷第 9 章；Pabrai《The Dhandho Investor》（2007）。
      </p>
      </details>
    </OwnerFold>
  )
}
