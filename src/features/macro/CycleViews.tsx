import PlainFold from '../../components/PlainFold'
import React, { useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { clientXToSvgX } from '../macro-posture/composite/timeline/chartMath'
import { CN_MID, HK_MID, KONDRATIEFF, US_SECULAR, inventoryPhase, type Band, type BandKind, type CycleView, type InventoryPhase } from './cycles'
import { percentileOf, type MacroSnapshot } from './indicators'
import type { CnKey } from './china'
import type { HkKey } from './hk'
import { SIGNALS } from './stages'
import LongHistoryChart from './LongHistoryChart'
import CapeScatter from './CapeScatter'
import { bucketOf, bucketStat, capePercentile } from './capeStats'
import { EMPTY_EXTRAS, useCycleExtras, type CycleExtras } from './cycleData'
import { priceRegime, type Close } from './priceRegime'
import { useElementWidth } from '../../hooks/useElementWidth'
import { inventoryReading, pairSameMonth, phaseRuns, phaseStats, shortRuns, type InventoryMonth } from './inventoryCycle'
import './macro.css'

const KIND_LABEL: Record<BandKind, string> = { up: '上行', peak: '繁荣', flat: '横盘/过渡', down: '下行', turn: '新一轮' }
const NOT_SIGNAL = '不是买卖信号'

/** 阶段起止：整数年写年份；带小数的按「年/月」写（2007.8 → 2007/10），避免把 2008 年 11 月结束的阶段写成到 2009 年，也不会读成小数年份 */
const yearMonth = (t: number) => `${Math.floor(t)}/${Math.floor((t - Math.floor(t)) * 12 + 1e-9) + 1}`
export const yearSpan = (b: Pick<Band, 'from' | 'to'>): string =>
  (Number.isInteger(b.from) && Number.isInteger(b.to) ? `${b.from}–${b.to}` : `${yearMonth(b.from)}–${yearMonth(b.to)}`)
/** 阶段的可见起止：还没结束的阶段只写起点（结束时间是推断，不写成精确月份） */
export const bandSpan = (b: Pick<Band, 'from' | 'to'>, today: number): string =>
  (b.to > today ? `${Number.isInteger(b.from) ? b.from : yearMonth(b.from)} 起` : yearSpan(b))
const fmtNum = (v: number, d = 1) => v.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${fmtNum(v, d)}`
const ym = (date: string) => date.slice(0, 7)
const todayLabel = (t: number) => `${Math.floor(t)}-${String(Math.floor((t - Math.floor(t)) * 12 + 1e-9) + 1).padStart(2, '0')}`

// ───────────────────────── 读数（每项都带数据日期与来源）

export interface ReadingItem { label: string; value: React.ReactNode; date?: string | null; source: string; note?: React.ReactNode }

function Readings({ items, title = '本站读数' }: { items: ReadingItem[]; title?: string }): JSX.Element {
  return (
    <div className="macro-cycle__readings">
      <h4>{title}</h4>
      <ul>
        {items.map(it => (
          <li key={it.label}>
            <span className="macro-cycle__rlabel">{it.label}</span>
            <b className="macro-cycle__rvalue">{it.value}</b>
            {it.note && <span className="macro-cycle__rnote">{it.note}</span>}
            <span className="macro-cycle__rmeta">{it.date ? `数据日期 ${it.date}` : '数据日期未知'} · 来源：{it.source}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const missing = (label: string, source: string, why = '这份读数现在拿不到'): ReadingItem => ({ label, value: '暂缺', source, note: why })

/** 待接入的维度：写明为什么还没有，而不是编一个读数 */
function Pending({ items }: { items: { label: string; why: string }[] }): JSX.Element {
  return (
    <div className="macro-cycle__pending">
      <h4>待接入</h4>
      <ul>{items.map(it => <li key={it.label}><b>{it.label}</b>：{it.why}</li>)}</ul>
    </div>
  )
}

// ───────────────────────── 价格阶段：按 20% 规则从周收盘算（描述，不预测）

const REGIME_SOURCE_NOTE = 'Lunde & Timmermann (2004) 的 20% 规则，完整周收盘'

/** 价格阶段读数：本段从哪个转折点开始、涨跌了多少、离规则上的转段价位还有多远 */
export function regimeReading(label: string, closes: Close[] | undefined, source: string, digits = 0): ReadingItem {
  const r = closes ? priceRegime(closes) : null
  if (!r) return missing(label, source, closes ? '这段历史里还没有出现过 20% 的涨跌，规则无法划分' : '周线数据现在拿不到')
  const up = r.regime === 'up'
  const gap = Math.abs((r.flipLevel / r.last.close - 1) * 100)
  return {
    label, source: `${source}；${REGIME_SOURCE_NOTE}`, date: r.last.date,
    value: up ? '上行段' : '下行段',
    note: (
      <>
        自 {r.start.date} 的{up ? '低点' : '高点'} {fmtNum(r.start.close, digits)} 起{up ? '上涨' : '下跌'} {fmtNum(Math.abs(r.sinceStart))}%，已 {r.weeks} 周；这个{up ? '低点' : '高点'}要到 {r.start.confirmedAt} 那周{up ? '涨满' : '跌满'} 20% 才被规则认出。
        本段{up ? '最高' : '最低'}收盘 {fmtNum(r.extreme.close, digits)}（{r.extreme.date}），现在{up ? '比它低' : '比它高'} {fmtNum(Math.abs(r.fromExtreme))}%；
        周收盘{up ? '跌破' : '高于'} {fmtNum(r.flipLevel, digits)}（距现价 {fmtNum(gap)}%）时，规则记为转入{up ? '下行' : '上行'}段。
        规则只描述已经发生的涨跌，转折总是事后确认，没有做过交易检验。
      </>
    ),
  }
}

// ───────────────────────── 静态周期卡：阶段时间轴可点选

/** 今天落在哪一段；都不在则取最近开始的一段 */
export function bandIndexAt(bands: Band[], t: number): number {
  const i = bands.findIndex(b => t >= b.from && t < b.to)
  if (i >= 0) return i
  const before = bands.map((b, k) => [b.from, k] as const).filter(([from]) => from <= t)
  return before.length ? before[before.length - 1][1] : 0
}

/** 年份刻度：按可用宽度挑 1/2/5/10/20 年的间隔，每个刻度至少约 52px */
function axisYears(start: number, end: number, width: number): number[] {
  const span = end - start
  const maxTicks = Math.max(2, Math.floor(width / 52))
  const step = [1, 2, 5, 10, 20].find(s => span / s <= maxTicks) ?? 20
  const out: number[] = []
  for (let y = Math.ceil(start / step) * step; y <= end; y += step) out.push(y)
  return out
}

/** 贴边的文字向内对齐，避免被裁掉：halfPx 为文字半宽，width 为时间轴像素宽 */
const anchorAt = (pct: number, halfPx: number, width: number): 'start' | 'middle' | 'end' => {
  const edge = (halfPx / Math.max(1, width)) * 100
  return pct < edge ? 'start' : pct > 100 - edge ? 'end' : 'middle'
}
const P = (v: number) => `${v.toFixed(3)}%`
// 纵向布局（像素）：今天标签 → 色带 → 年份 → 大致范围括号
const TL = { label: 12, top: 20, h: 40, axis: 76, bracket: 86, rangeText: 104, height: 110 }

function Timeline({ cycle, today, selected, onSelect }: { cycle: CycleView; today: number; selected: number; onSelect: (i: number) => void }): JSX.Element {
  // 百分比坐标、不设 viewBox：色带随宽度伸缩，文字保持真实像素；宽度只用来决定哪些文字放得下
  const [boxRef, width] = useElementWidth<HTMLDivElement>(640)
  const svgRef = useRef<SVGSVGElement>(null)
  const hatch = `tl-hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const span = cycle.end - cycle.start
  const pct = (t: number) => (Math.min(cycle.end, Math.max(cycle.start, t)) - cycle.start) / span * 100
  const todayPct = pct(today)
  const from = pct(cycle.now.from), to = pct(cycle.now.to), mid = (from + to) / 2
  const last = cycle.bands.length - 1
  const focusBand = (i: number) => svgRef.current?.querySelectorAll<SVGGElement>('[role="button"]')[i]?.focus()
  const onKeyDown = (e: React.KeyboardEvent<SVGGElement>, i: number) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(i); return }
    const next = e.key === 'ArrowLeft' ? Math.max(0, i - 1) : e.key === 'ArrowRight' ? Math.min(last, i + 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null
    if (next === null) return
    e.preventDefault()
    onSelect(next)
    focusBand(next)
  }
  return (
    <div className="macro-tl" ref={boxRef}>
      <svg ref={svgRef} className="macro-tl__svg" width="100%" height={TL.height} role="group" aria-label={`${cycle.title}各阶段：点选或用左右方向键查看说明；今天以后的部分是推演`}>
        <defs>
          <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="macro-tl__hatch-bg" width="7" height="7" />
            <line className="macro-tl__hatch-line" x1="0" y1="0" x2="0" y2="7" />
          </pattern>
        </defs>
        <text className="macro-tl__today-label" x={P(todayPct)} y={TL.label} textAnchor={anchorAt(todayPct, 42, width)} aria-hidden="true">今天 {todayLabel(today)}</text>
        <rect className="macro-tl__track" x="0" y={TL.top} width="100%" height={TL.h} rx="6" />
        {cycle.bands.map((b, i) => {
          const future = b.from >= today
          // 还没结束的阶段画到今天为止：今天以后留空并加斜线，结束时间是推断
          const x0 = pct(b.from), w = (future ? pct(b.to) : pct(Math.min(b.to, today))) - x0
          const showLabel = !future && (w / 100) * width >= b.label.length * 13 + 14
          const name = `${bandSpan(b, today)} ${b.label}${future ? '（推演）' : b.to > today ? '（尚未结束）' : ''}`
          return (
            <g key={b.label + b.from} role="button" className={`macro-tl__band${i === selected ? ' is-on' : ''}`}
              tabIndex={i === selected ? 0 : -1} aria-pressed={i === selected} aria-label={name}
              onClick={() => onSelect(i)} onKeyDown={e => onKeyDown(e, i)}>
              <title>{name}</title>
              <rect className={`macro-cycle__band macro-cycle__band--${b.kind}`} x={P(x0)} y={TL.top} width={P(Math.max(0.2, w))} height={TL.h} />
              {showLabel && <text className="macro-tl__band-label" x={P(x0 + w / 2)} y={TL.top + TL.h / 2 + 4} textAnchor="middle">{b.label}</text>}
            </g>
          )
        })}
        {todayPct < 100 && <rect className="macro-tl__future" x={P(todayPct)} y={TL.top} width={P(100 - todayPct)} height={TL.h} fill={`url(#${hatch})`} aria-hidden="true" />}
        <line className="macro-tl__now" x1={P(todayPct)} x2={P(todayPct)} y1={TL.top - 4} y2={TL.top + TL.h + 4} aria-hidden="true" />
        <g aria-hidden="true">
          {axisYears(cycle.start, cycle.end, width).map(y => <text key={y} className="macro-tl__tick" x={P(pct(y))} y={TL.axis} textAnchor={anchorAt(pct(y), 16, width)}>{y}</text>)}
        </g>
        <g className="macro-tl__bracket" aria-hidden="true">
          <line x1={P(from)} x2={P(to)} y1={TL.bracket + 6} y2={TL.bracket + 6} />
          <line x1={P(from)} x2={P(from)} y1={TL.bracket} y2={TL.bracket + 6} />
          <line x1={P(to)} x2={P(to)} y1={TL.bracket} y2={TL.bracket + 6} />
          <text className="macro-tl__range-label" x={P(mid)} y={TL.rangeText} textAnchor={anchorAt(mid, 64, width)}>大致范围 {yearSpan(cycle.now)}</text>
        </g>
      </svg>
    </div>
  )
}

function PhasePicker({ cycle, today }: { cycle: CycleView; today: number }): JSX.Element {
  const current = bandIndexAt(cycle.bands, today)
  const [selected, setSelected] = useState(current)
  const b = cycle.bands[selected]
  const future = b.from >= today
  const last = cycle.bands.length - 1
  return (
    <>
      <Timeline cycle={cycle} today={today} selected={selected} onSelect={setSelected} />
      <div className="macro-tl__detail">
        <button type="button" className="macro-tl__step" aria-label="上一段" disabled={selected === 0} onClick={() => setSelected(selected - 1)}>‹</button>
        <div className="macro-tl__note">
          <p className="macro-cycle__band-note" aria-live="polite">
            <b>{bandSpan(b, today)} {b.label}</b>（{KIND_LABEL[b.kind]}{future ? '，推演' : selected === current ? '，今天所在，尚未结束' : ''}）：{b.note}
          </p>
          {selected !== current && <button type="button" className="macro-tl__back" onClick={() => setSelected(current)}>回到今天所在的阶段</button>}
        </div>
        <button type="button" className="macro-tl__step" aria-label="下一段" disabled={selected === last} onClick={() => setSelected(selected + 1)}>›</button>
      </div>
      <ul className="macro-cycle__legend">
        {(Object.keys(KIND_LABEL) as BandKind[]).filter(k => cycle.bands.some(x => x.kind === k)).map(k => <li key={k}><i className={`macro-cycle__swatch macro-cycle__band--${k}`} />{KIND_LABEL[k]}</li>)}
        <li><i className="macro-cycle__swatch macro-cycle__swatch--future" />今天以后：没有数据，不画阶段</li>
        <li><i className="macro-cycle__swatch macro-cycle__swatch--range" />本站判断的大致范围</li>
      </ul>
    </>
  )
}

/** 一张卡里多张图时用页签切换，手机上不至于太长 */
function ChartTabs({ charts }: { charts: { id: string; label: string; node: React.ReactNode }[] }): JSX.Element | null {
  const list = charts.filter(c => c.node)
  const [on, setOn] = useState(0)
  if (!list.length) return null
  const cur = list[Math.min(on, list.length - 1)]
  return (
    <div className="macro-cycle__charts">
      {list.length > 1 && (
        <div className="macro-long__bar" role="group" aria-label="走势图">
          {list.map((c, i) => <button key={c.id} type="button" className={`macro-long__tab${c === cur ? ' is-on' : ''}`} aria-pressed={c === cur} onClick={() => setOn(i)}>{c.label}</button>)}
        </div>
      )}
      {cur.node}
    </div>
  )
}

function CycleCard({ cycle, today, basis, readings, charts, after }: {
  cycle: CycleView
  today: number
  /** 卡头徽章：依据类型（有站内读数 / 仅文献框架） */
  basis: string
  readings?: React.ReactNode
  charts?: { id: string; label: string; node: React.ReactNode }[]
  after?: React.ReactNode
}): JSX.Element {
  return (
    <article className="macro-card macro-cycle" aria-label={cycle.title} id={`cycle-${cycle.id}`}>
      <div className="macro-card__head">
        <h3>{cycle.title}</h3>
        <span className="macro-cycle__badges"><span className="macro-badge macro-badge--gray">{basis} · 置信度{cycle.now.confidence}</span><span className="macro-badge macro-badge--gray">{NOT_SIGNAL}</span></span>
      </div>
      <p className="macro-cycle__verdict"><b>现在（大致 {yearSpan(cycle.now)}）：</b>{cycle.now.verdict}</p>
      <p className="macro-muted">{cycle.length}</p>
      <PhasePicker cycle={cycle} today={today} />
      {readings}
      {charts && <ChartTabs charts={charts} />}
      <div className="macro-two">
        <div><h4>判断理由</h4><ul>{cycle.reasons.map(t => <li key={t}>{t}</li>)}</ul></div>
        <div><h4>反证与局限</h4><ul>{cycle.counter.map(t => <li key={t}>{t}</li>)}</ul></div>
      </div>
      {after}
    </article>
  )
}

const todayYear = (d = new Date()): number => d.getFullYear() + d.getMonth() / 12

// ───────────────────────── 各卡读数

type Pt = [string, number]
const maxPoint = (pts: Pt[]): Pt | null => pts.reduce<Pt | null>((a, b) => (!a || b[1] > a[1] ? b : a), null)

/** 美国保证金债务 ÷ GDP：1997 年起是 FINRA 月度；之前是美联储 Z.1 券商应收客户款项按 1997 年比值缩放的季度代理 */
export const US_MARGIN_SPLICE = '1997-01'
export function usMarginStats(us: MacroSnapshot): { latest: Pt; pct?: number; high: Pt; finra: Pt[] } | null {
  const d = us.series.marginGdp
  if (!d?.long?.length) return null
  const finra = d.long.filter(([t]) => t >= US_MARGIN_SPLICE)
  const high = maxPoint(d.long)!
  return { latest: [d.latest.date, d.latest.value], pct: percentileOf(finra, d.latest.value), high, finra }
}

function quarterly(us: MacroSnapshot, key: 'buffett' | 'equityShare', label: string, digits: number, source: string): ReadingItem {
  const d = us.series[key]
  if (!d?.long?.length) return missing(label, source)
  const p = percentileOf(d.long, d.latest.value)
  const high = maxPoint(d.long)!
  return {
    label, source, date: `${ym(d.latest.date)}（季度）`,
    value: `${fmtNum(d.latest.value, digits)}%`,
    note: `${d.long[0][0].slice(0, 4)} 年以来 ${p ?? '—'}% 分位；最高 ${fmtNum(high[1], digits)}%（${ym(high[0])}）`,
  }
}

const pctText = (v: number | null) => (v === null ? '—' : `${signed(v * 100)}%`)
const yearsText = (e: { from: string; to: string }) => (e.from.slice(0, 4) === e.to.slice(0, 4) ? `${e.from.slice(0, 4)} 年` : `${e.from.slice(0, 4)}–${e.to.slice(0, 4)} 年`)

/** CAPE 读数：分位 + 同一估值档此后 10 年实际回报的分布，并写明这些月份只来自几段时期 */
export function capeReading(cape: CycleExtras['cape']): ReadingItem {
  if (!cape) return missing('周期调整市盈率（CAPE）', 'Robert Shiller ie_data', 'CAPE 历史文件现在拿不到')
  const cur = cape.points[cape.points.length - 1]
  const [lo, hi] = bucketOf(cur[1])
  const same = bucketStat(cape.points, lo, hi)
  const cheap = bucketStat(cape.points, 10, 15)
  const band = hi === Infinity ? `不低于 ${lo}` : `在 ${lo}–${hi}`
  return {
    label: '周期调整市盈率（CAPE）', value: `${fmtNum(cur[1])} 倍`,
    date: `${cur[0]}（席勒的盈利数据晚几个月公布）`,
    source: `${cape.source}；本站按 Campbell & Shiller (1998) 的方法计算`,
    note: (
      <>
        {cape.points[0][0].slice(0, 4)} 年以来 {Math.round(capePercentile(cape.points))}% 分位。
        历史上 CAPE {band} 的 {same.n} 个月（只分属 {same.episodes.map(yearsText).join('、')} 这 {same.episodes.length} 段时期），此后 10 年扣除通胀的年化总回报中位 {pctText(same.median)}，最低 {pctText(same.min)}，最高 {pctText(same.max)}；
        对照 CAPE 在 10–15 的月份，中位 {pctText(cheap.median)}。
        相邻月份的窗口几乎重叠、独立经历很少，只能说明估值高时长期回报预期偏低，不能说明何时下跌——高估值可能持续多年。最新月份的读数见 <Link to="/invest/market-radar">市场雷达</Link>（Multpl）。
      </>
    ),
  }
}

function usReadings(us: MacroSnapshot, x: CycleExtras): ReadingItem[] {
  const m = usMarginStats(us)
  return [
    regimeReading('标普 500 价格阶段', x.weekly?.markets.spx, x.weekly?.source ?? 'market-cycle.json'),
    capeReading(x.cape),
    m ? {
      label: '保证金债务 ÷ GDP', source: 'FINRA 保证金统计 ÷ FRED 名义 GDP', date: ym(m.latest[0]),
      value: `${fmtNum(m.latest[1], 2)}%`,
      note: `1997 年以来（FINRA 同口径）${m.pct ?? '—'}% 分位；有记录以来最高 ${fmtNum(m.high[1], 2)}%（${ym(m.high[0])}）`,
    } : missing('保证金债务 ÷ GDP', 'FINRA ÷ FRED'),
    quarterly(us, 'buffett', '非金融企业股票市值 ÷ GDP', 0, '美联储 Z.1 NCBEILQ027S ÷ FRED GDP'),
    quarterly(us, 'equityShare', '股票占家庭金融资产比重', 1, '美联储 Z.1 BOGZ1FL153064486Q'),
  ]
}

function usCharts(us: MacroSnapshot, x: CycleExtras) {
  const m = usMarginStats(us)
  const long = us.series.marginGdp?.long
  const capeLine = x.cape?.points.map(p => [`${p[0]}-01`, p[1]] as Pt) ?? []
  return [{
    id: 'us-cape-fwd', label: 'CAPE 与此后 10 年回报',
    node: x.cape ? <CapeScatter points={x.cape.points} /> : null,
  }, {
    id: 'us-cape', label: 'CAPE 走势',
    node: capeLine.length >= 24 ? <LongHistoryChart points={capeLine} digits={1} unit="倍" label="标普 500 周期调整市盈率" percentileLabel={`${capeLine[0][0].slice(0, 4)} 年以来分位`} defaultRange="all" /> : null,
  }, {
    id: 'us-margin', label: '保证金债务 ÷ GDP',
    node: m && long ? (
      <>
        <LongHistoryChart points={long} digits={2} unit="%" label="美国保证金债务占 GDP" timeAxis
          marks={[{ date: '1997-01-01', label: '← Z.1 代理 | FINRA →' }]} percentileBase={m.finra} percentileLabel="1997 年以来分位" />
        <p className="macro-muted macro-cycle__chart-note">1947–1996 年是美联储资金流量表 Z.1「券商应收客户款项」按 1997 年两者比值缩放后的季度代理，只作量级参照，不参与分位计算；1997 年起是 FINRA 月度统计。悬停或点按读数，键盘 ← → 移动。</p>
      </>
    ) : null,
  }]
}

function cnReadings(cn: MacroSnapshot<CnKey> | null, x: CycleExtras): ReadingItem[] {
  const d = cn?.series.marginGdp
  const out: ReadingItem[] = [regimeReading('沪深 300 价格阶段', x.weekly?.markets.csi300, x.weekly?.source ?? 'market-cycle.json')]
  if (d?.long?.length) {
    const p = percentileOf(d.long, d.latest.value), high = maxPoint(d.long)!
    out.push({
      label: '融资余额 ÷ GDP', source: '沪深交易所融资余额 ÷ 国家统计局 GDP（经东方财富）', date: d.latest.date,
      value: `${fmtNum(d.latest.value, 2)}%`,
      note: `2010 年以来 ${p ?? '—'}% 分位；最高 ${fmtNum(high[1], 2)}%（${ym(high[0])}），当前约为最高点的 ${Math.round((d.latest.value / high[1]) * 100)}%。2010–2012 年两融刚起步、读数偏低，会抬高分位`,
    })
  } else out.push(missing('融资余额 ÷ GDP', '沪深交易所 ÷ 国家统计局'))
  const a = x.votes?.A
  if (a?.inputs.pe.value != null) {
    out.push({ label: '沪深 300 滚动 PE', source: '乐咕乐股（L-117 三地四票输入）', date: a.inputs.pe.date, value: `${fmtNum(a.inputs.pe.value, 2)} 倍`, note: a.inputs.pe.percentile != null ? `近 10 年 ${Math.round(a.inputs.pe.percentile * 100)}% 分位` : undefined })
  } else out.push(missing('沪深 300 滚动 PE', 'L-117 三地四票输入'))
  if (a?.inputs.rate.value != null) {
    const prev = a.inputs.ratePrev3.value
    out.push({ label: 'Shibor 3 个月', source: '中国货币网（cn-market-data.json）', date: a.inputs.rate.date, value: `${fmtNum(a.inputs.rate.value, 2)}%`, note: prev != null ? `3 个月前 ${fmtNum(prev, 2)}%（${a.inputs.ratePrev3.date}），变化 ${signed(a.inputs.rate.value - prev, 2)} 个百分点` : undefined })
  } else out.push(missing('Shibor 3 个月', '中国货币网'))
  return out
}

function cnCharts(cn: MacroSnapshot<CnKey> | null) {
  const long = cn?.series.marginGdp?.long
  return [{ id: 'cn-margin', label: '融资余额 ÷ GDP', node: long?.length ? <LongHistoryChart points={long} digits={2} unit="%" label="A 股融资余额占 GDP" percentileLabel="2010 年以来分位" defaultRange="all" /> : null }]
}

/** 恒指距近 24 个月月末最高点的回撤（最后一根可能是未走完的当月，用的是月内最新收盘） */
export function hsiDrawdown(points: Pt[]): { last: Pt; high: Pt; dd: number } | null {
  if (points.length < 2) return null
  const win = points.slice(-25)
  const high = maxPoint(win)!, last = points[points.length - 1]
  return { last, high, dd: (last[1] / high[1] - 1) * 100 }
}

function hkReadings(hk: MacroSnapshot<HkKey> | null, x: CycleExtras): ReadingItem[] {
  const out: ReadingItem[] = [regimeReading('恒指价格阶段', x.weekly?.markets.hsi, x.weekly?.source ?? 'market-cycle.json')]
  const dd = x.hsi ? hsiDrawdown(x.hsi.points) : null
  out.push(dd ? {
    label: '恒指距近两年月末高点', source: '恒生指数月线（index-history.json）', date: `${ym(dd.last[0])}（当月未走完时为月内最新）`,
    value: `${signed(dd.dd)}%`, note: `${fmtNum(dd.last[1], 0)} 点；近 24 个月月末最高 ${fmtNum(dd.high[1], 0)} 点（${ym(dd.high[0])}）`,
  } : missing('恒指距近两年月末高点', 'index-history.json'))
  const pe = x.hkPe
  const h = x.votes?.H
  if (pe) {
    const latest = pe.points.at(-1)!
    out.push({
      label: '恒指 PE（官方月末）', source: '恒生指数公司 Monthly Roundup', date: latest[0],
      value: `${fmtNum(latest[1], 2)} 倍`, note: `${ym(pe.points[0][0])} 以来 ${percentileOf(pe.points, latest[1]) ?? '—'}% 分位（${pe.points.length} 个月，样本短）`,
    })
  } else out.push(missing('恒指 PE（官方月末）', '恒生指数公司'))
  if (h?.inputs.pe.value != null) {
    out.push({
      label: '恒指 PE（近 10 年分位口径）', source: '亿牛网长史 + 恒指官方日报拼接（L-117 输入）', date: h.inputs.pe.date,
      value: `${fmtNum(h.inputs.pe.value, 2)} 倍`,
      note: `${h.inputs.pe.percentile != null ? `近 10 年 ${Math.round(h.inputs.pe.percentile * 100)}% 分位；` : ''}亿牛网长史（1973 年起）已停更，只作研究参照，新数据靠官方日报续接`,
    })
  }
  if (h?.inputs.rate.value != null) {
    const prev = h.inputs.ratePrev3.value
    out.push({ label: 'HIBOR 1 个月', source: '香港金管局每日银行同业流动资金（L-117 输入）', date: h.inputs.rate.date, value: `${fmtNum(h.inputs.rate.value, 2)}%`, note: prev != null ? `3 个月前 ${fmtNum(prev, 2)}%（${h.inputs.ratePrev3.date}），变化 ${signed(h.inputs.rate.value - prev, 2)} 个百分点；本站没有 HIBOR 长历史` : '本站没有 HIBOR 长历史' })
  } else out.push(missing('HIBOR 1 个月', '香港金管局'))
  const s = x.south
  if (s) {
    const last = s.months.at(-1)!
    const avg = s.months.filter(m => m.avgDaily !== null).map(m => [m.month, m.avgDaily!] as Pt)
    const y12 = s.months.slice(-12)
    const net12 = y12.reduce((sum, m) => sum + (m.net ?? 0), 0)
    out.push({
      label: `南向成交（${last.month}）`, source: '东方财富港股通成交历史（沪深合计）', date: last.lastDate,
      value: `${fmtNum(last.turnover, 0)} 亿港元`,
      note: `日均 ${fmtNum(last.avgDaily ?? 0, 0)} 亿港元，${avg[0][0]} 以来 ${percentileOf(avg, last.avgDaily ?? 0) ?? '—'}% 分位；当月净买入 ${signed(last.net ?? 0, 0)} 亿港元，近 12 个月合计 ${signed(net12, 0)} 亿港元`,
    })
  } else out.push(missing('南向成交', '东方财富港股通成交历史'))
  if (!s && hk?.series.south) out.push({ label: '南向近 20 日净买入', source: hk.series.south.source ?? '东方财富', date: hk.series.south.latest.date, value: `${fmtNum(hk.series.south.latest.value, 1)} 亿元` })
  return out
}

function hkCharts(x: CycleExtras) {
  const south = x.south?.months.filter(m => m.avgDaily !== null).map(m => [`${m.month}-01`, m.avgDaily!] as Pt) ?? []
  return [
    { id: 'hk-pe', label: '恒指 PE（官方月末）', node: x.hkPe && x.hkPe.points.length >= 24 ? <LongHistoryChart points={x.hkPe.points} digits={2} unit="倍" label="恒指官方月末 PE" percentileLabel={`${ym(x.hkPe.points[0][0])} 以来分位`} /> : null },
    { id: 'hk-south', label: '南向日均成交', node: south.length >= 24 ? (
      <>
        <LongHistoryChart points={south} digits={0} unit="亿" label="南向月度日均成交额（亿港元）" percentileLabel="2014-11 以来分位" />
        <p className="macro-muted macro-cycle__chart-note">每月日均成交额（买入 + 卖出），亿港元。只描述规模；占港股总成交的比例口径未核实，不画。</p>
      </>
    ) : null },
  ]
}

// ───────────────────────── 库存周期

const PHASE_KIND: Record<InventoryPhase, BandKind> = { 主动补库: 'up', 被动补库: 'peak', 主动去库: 'down', 被动去库: 'turn' }
const PHASE_ORDER: InventoryPhase[] = ['被动去库', '主动补库', '被动补库', '主动去库']
const IH = 64, IPAD = { l: 6, r: 6 }

function InventoryTimeline({ months }: { months: InventoryMonth[] }): JSX.Element | null {
  const runs = useMemo(() => phaseRuns(months), [months])
  const [hover, setHover] = useState<number | null>(null)
  // 按容器真实宽度画，刻度文字保持真实像素
  const [boxRef, IW] = useElementWidth<HTMLElement>(640)
  if (months.length < 2) return null
  // 横轴按日历月等距（缺月留空）
  const first = months[0].month, last = months[months.length - 1].month
  const idx = (m: string) => (Number(m.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(m.slice(5, 7)) - Number(first.slice(5, 7))
  const total = idx(last) + 1
  const cw = (IW - IPAD.l - IPAD.r) / total
  const x = (m: string) => IPAD.l + idx(m) * cw
  const cur = hover ?? months.length - 1
  const mo = months[cur]
  const run = runs.find(r => r.from <= mo.month && mo.month <= r.to)!
  const allYears = Array.from(new Set(months.map(m => m.month.slice(0, 4))))
  const yearStep = [1, 2, 5, 10].find(st => allYears.length / st <= Math.max(2, Math.floor(IW / 52))) ?? 10
  const years = allYears.filter(y => Number(y) % yearStep === 0 && x(`${y}-01`) <= IW - 16)
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const sx = clientXToSvgX(e.currentTarget, e.clientX)
    const k = Math.max(0, Math.min(total - 1, Math.floor((sx - IPAD.l) / cw)))
    // 找到不晚于该日历月的最近一个有读数的月份
    let best = 0
    for (let i = 0; i < months.length; i++) if (idx(months[i].month) <= k) best = i
    setHover(best)
  }
  const onKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const keys: Record<string, number> = { ArrowLeft: Math.max(0, cur - 1), ArrowRight: Math.min(months.length - 1, cur + 1), Home: 0, End: months.length - 1 }
    if (e.key === 'Escape') { setHover(null); return }
    if (!(e.key in keys)) return
    e.preventDefault(); setHover(keys[e.key])
  }
  return (
    <figure className="macro-long macro-inv" ref={boxRef}>
      <div className="macro-long__bar">
        <button type="button" className="macro-tl__step" aria-label="上个月" disabled={cur === 0} onClick={() => setHover(Math.max(0, cur - 1))}>‹</button>
        <span className="macro-long__pct macro-inv__readout" aria-live="polite">
          {mo.month} · PMI {fmtNum(mo.pmi)} · PPI {signed(mo.ppi)}% · <b>{mo.phase}</b>（这一段 {run.from}{run.to !== run.from ? `–${run.to}` : ''}，{run.months} 个月）
        </span>
        <button type="button" className="macro-tl__step" aria-label="下个月" disabled={cur === months.length - 1} onClick={() => setHover(cur + 1 >= months.length - 1 ? null : cur + 1)}>›</button>
      </div>
      <svg viewBox={`0 0 ${IW} ${IH}`} role="img" tabIndex={0}
        aria-label={`库存周期逐月阶段 ${first} 至 ${last}，共 ${runs.length} 段；当前 ${months[months.length - 1].phase}`}
        onPointerDown={e => { if (e.pointerType === 'mouse' && e.button !== 0) return; pick(e) }}
        onPointerMove={pick} onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null) }}
        onKeyDown={onKeyDown} onBlur={() => setHover(null)}>
        {runs.map(r => (
          <rect key={r.from} className={`macro-cycle__band macro-cycle__band--${PHASE_KIND[r.phase]}`} x={x(r.from)} y={6} width={Math.max(0.8, (idx(r.to) - idx(r.from) + 1) * cw)} height={34}>
            <title>{`${r.phase}：${r.from}–${r.to}，${r.months} 个月`}</title>
          </rect>
        ))}
        <rect className="macro-inv__cursor" x={x(mo.month) - 0.5} y={2} width={Math.max(2, cw + 1)} height={42} />
        {years.map(y => <text key={y} className="macro-cycle__tick" x={x(`${y}-01`)} y={IH - 6} textAnchor={y === first.slice(0, 4) ? 'start' : 'middle'}>{y}</text>)}
      </svg>
      <ul className="macro-cycle__legend">
        {PHASE_ORDER.map(p => <li key={p}><i className={`macro-cycle__swatch macro-cycle__band--${PHASE_KIND[p]}`} />{p}</li>)}
        <li>悬停、点按或用 ‹ › 看某个月；键盘 ← → 移动</li>
      </ul>
    </figure>
  )
}

const INVENTORY_PENDING = [
  { label: '工业企业产成品库存同比（国家统计局）', why: '这是更直接的库存读法；统计局月度发布已核对过单期，但能连续抓取的历史还没核实（统计局数据库接口拒绝自动请求），接入前不画、不和 PMI/PPI 版对比。' },
]

/** 从 macro-cn 快照的 24 个月历史或 cn-market-data 的长历史取 PMI / PPI */
function inventoryInputs(cn: MacroSnapshot<CnKey> | null, x: CycleExtras): { pmi: Pt[]; ppi: Pt[]; long: boolean; source: string } | null {
  if (x.cnPmi && x.cnPpi) return { pmi: x.cnPmi.points, ppi: x.cnPpi.points, long: true, source: x.cnPmi.source }
  const pmi = cn?.series.pmi?.history, ppi = cn?.series.ppi?.history
  return pmi?.length && ppi?.length ? { pmi, ppi, long: false, source: '国家统计局（macro-cn.json 近 24 个月）' } : null
}

export function InventoryCard({ cn, extras = EMPTY_EXTRAS }: { cn: MacroSnapshot<CnKey> | null; extras?: CycleExtras }): JSX.Element | null {
  const input = inventoryInputs(cn, extras)
  const r = input ? inventoryReading(input.pmi, input.ppi) : null
  if (!input || !r) return null
  const months = pairSameMonth(input.pmi, input.ppi)
  const text = inventoryPhase(r.latest.pmi, r.latest.ppi).text
  const stats = phaseStats(months)
  const recent = months.slice(-6)
  const flips = recent.filter((m, i) => i > 0 && m.phase !== recent[i - 1].phase).length
  return (
    <article className="macro-card macro-cycle" aria-label="库存周期" id="cycle-inventory">
      <div className="macro-card__head">
        <h3>库存周期（基钦周期，约 3–4 年）</h3>
        <span className="macro-cycle__badges"><span className="macro-badge macro-badge--blue">按规则计算，非预测</span><span className="macro-badge macro-badge--gray">{NOT_SIGNAL}</span></span>
      </div>
      <p className="macro-cycle__verdict">
        <b>{r.latest.month}：{r.latest.phase}</b>，{r.stoppedByGap ? `往前数到缺月为止已有 ${r.months} 个月（自 ${r.since}）` : `已持续 ${r.months} 个月（自 ${r.since}）`}。{text}
      </p>
      {flips >= 2 && <p className="macro-cycle__live">近 6 个月（{recent[0].month} 至 {recent.at(-1)!.month}）阶段换了 {flips} 次，PMI 在 {fmtNum(Math.min(...recent.map(m => m.pmi)))}–{fmtNum(Math.max(...recent.map(m => m.pmi)))} 之间贴着 50 来回。单月切换不要当成拐点，至少看两三个月。</p>}
      <p className="macro-muted">这里没有库存数据：用制造业 PMI（需求）和 PPI 同比（价格）两个代理组合成四个阶段，是常见的近似读法，不是库存本身。</p>
      <Readings items={[
        { label: '制造业 PMI（需求代理）', value: fmtNum(r.latest.pmi), date: r.latest.month, source: input.source, note: r.latest.pmi >= 50 ? '≥ 50，按扩张计' : '< 50，按收缩计' },
        { label: 'PPI 同比（价格代理）', value: `${signed(r.latest.ppi)}%`, date: r.latest.month, source: input.source, note: r.latest.ppi >= 0 ? '≥ 0，价格上行' : '< 0，价格下行' },
        ...r.pending.map(p => ({
          label: `${p.month} 已公布一项`, source: input.source, date: p.month,
          value: p.pmi !== undefined ? `PMI ${fmtNum(p.pmi)}` : `PPI ${signed(p.ppi ?? 0)}%`,
          note: `${p.pmi !== undefined ? 'PPI' : 'PMI'} 还没公布，这个月暂不归入阶段（不拿 ${p.month} 的一项去配上个月的另一项）`,
        })),
      ]} />
      {input.long && <InventoryTimeline months={months} />}
      {input.long && (
        <details className="macro-cycle__bands" open>
          <summary>{months[0].month} 以来各阶段的历史（只描述，不代表下一段会持续多久）</summary>
          <div className="macro-cycle__table-wrap">
            <table className="macro-cycle__table">
              <thead><tr><th>阶段</th><th>段数</th><th>中位月数</th><th>最长月数</th><th>月份占比</th></tr></thead>
              <tbody>{stats.map(s => <tr key={s.phase}><td><i className={`macro-cycle__swatch macro-cycle__band--${PHASE_KIND[s.phase]}`} /> {s.phase}</td><td>{s.runs}</td><td>{s.median}</td><td>{s.longest}</td><td>{Math.round(s.share * 100)}%</td></tr>)}</tbody>
            </table>
          </div>
          <p className="macro-muted">共 {months.length} 个月、{phaseRuns(months).length} 段，其中 {shortRuns(months)} 段只持续 1–2 个月：PMI 贴着 50 来回时阶段会频繁跳变，单月切换不要当成拐点。教科书顺序是 被动去库 → 主动补库 → 被动补库 → 主动去库，实际经常跳步或回头。</p>
        </details>
      )}
      <p className="macro-muted">规则（本站口径、未经检验）：同一个月的制造业 PMI ≥ 50 记为需求扩张，PPI 同比 ≥ 0 记为价格上行，组合成四个阶段。PMI 月末公布、PPI 次月中旬公布，所以只用两项都已公布的月份；中间缺月时持续月数在缺口处停止计数。</p>
      <p className="macro-muted">局限：PMI 是调查数据、PPI 受大宗商品价格驱动，两者都只是需求和价格的代理，不是库存本身；PMI 春节前后有季节性。</p>
      <Pending items={INVENTORY_PENDING} />
    </article>
  )
}

// ───────────────────────── 信用

function CreditCard({ us, extras }: { us: MacroSnapshot; extras: CycleExtras }): JSX.Element {
  const hy = us.series.hy
  const hySig = SIGNALS.find(s => s.id === 'hy')
  const items: ReadingItem[] = []
  if (hy) {
    const long = hy.long ?? hy.history
    const yearAgo = [...long].reverse().find(([d]) => d <= `${Number(hy.latest.date.slice(0, 4)) - 1}${hy.latest.date.slice(4)}`)
    const lo = long.reduce((a, b) => (b[1] < a[1] ? b : a)), hi = long.reduce((a, b) => (b[1] > a[1] ? b : a))
    items.push({
      label: '美国高收益债利差（HY OAS）', source: 'FRED BAMLH0A0HYM2（ICE BofA）', date: hy.latest.date, value: `${fmtNum(hy.latest.value, 0)} bp`,
      note: `${yearAgo ? `一年前 ${fmtNum(yearAgo[1], 0)} bp（${ym(yearAgo[0])}）；` : ''}本站可得的 ${ym(long[0][0])} 以来区间 ${fmtNum(lo[1], 0)}–${fmtNum(hi[1], 0)} bp（FRED 现只提供约 3 年历史，没有长期分位）${hySig ? `；本站风险阶段沿用的经验线是 ${hySig.yellow} / ${hySig.red} bp` : ''}`,
    })
  } else items.push(missing('美国高收益债利差', 'FRED'))
  const m = extras.cnM1M2
  if (m) {
    const latest = m.points.at(-1)!
    items.push({ label: '中国 M1 − M2 剪刀差', source: m.source, date: ym(latest[0]), value: `${signed(latest[1])} 个百分点`, note: `${ym(m.points[0][0])} 以来 ${percentileOf(m.points, latest[1]) ?? '—'}% 分位；2025 年起 M1 统计口径调整，前后不完全可比` })
  } else items.push(missing('中国 M1 − M2 剪刀差', 'cn-market-data.json'))
  return (
    <article className="macro-card macro-cycle" aria-label="信用周期">
      <div className="macro-card__head">
        <h3>信用环境（中周期背景）</h3>
        <span className="macro-cycle__badges"><span className="macro-badge macro-badge--gray">只描述</span><span className="macro-badge macro-badge--gray">{NOT_SIGNAL}</span></span>
      </div>
      <p className="macro-muted">信用扩张和收缩比股市牛熊慢，常被放在「朱格拉 / 中周期」里看。这里只列读数，不划阶段，也不加新的阈值。</p>
      <Readings items={items} />
      <ChartTabs charts={[{ id: 'm1m2', label: 'M1 − M2', node: m && m.points.length >= 24 ? <LongHistoryChart points={m.points} digits={1} unit="pp" label="中国 M1 − M2 剪刀差" marks={[{ date: '2025-01-31', label: 'M1 新口径' }]} percentileLabel={`${ym(m.points[0][0])} 以来分位`} /> : null }]} />
      <Pending items={[
        { label: '中国社融增量（人民银行）', why: '仓库里只有研究用的商务部镜像（未进生产数据），而且停在 2026-04；人民银行原始发布还没有接入采集，所以先不展示。' },
        { label: '美国高收益债利差长历史', why: 'FRED 的 ICE 序列只开放近 3 年，长历史需要授权数据源。' },
      ]} />
    </article>
  )
}

// ───────────────────────── 页面

/** 总览表里的一句话价格阶段 */
function regimeShort(closes: Close[] | undefined): string {
  const r = closes ? priceRegime(closes) : null
  if (!r) return '暂缺'
  return r.regime === 'up'
    ? `上行段（自 ${ym(r.start.date)} 低点），距本段高点 ${signed(r.fromExtreme)}%`
    : `下行段（自 ${ym(r.start.date)} 高点），距本段低点 ${signed(r.fromExtreme)}%`
}

function jump(id: string) {
  return (e: React.MouseEvent<HTMLAnchorElement>) => {
    const el = document.getElementById(id)
    if (!el) return
    e.preventDefault()
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

/** 页首：几条周期现在各在哪，一张表看完 */
function WhereNow({ cn, extras }: { cn: MacroSnapshot<CnKey> | null; extras: CycleExtras }): JSX.Element {
  const input = inventoryInputs(cn, extras)
  const inv = input ? inventoryReading(input.pmi, input.ppi) : null
  const w = extras.weekly?.markets
  const rows: { id: string; name: string; judge: string; price: string; basis: string }[] = [
    { id: `cycle-${US_SECULAR.id}`, name: '美股长周期', judge: US_SECULAR.now.verdict.split('：')[0], price: `标普 500：${regimeShort(w?.spx)}`, basis: '人工判断 + 站内读数' },
    { id: `cycle-${CN_MID.id}`, name: 'A 股牛熊', judge: CN_MID.now.verdict.split('，')[0], price: `沪深 300：${regimeShort(w?.csi300)}`, basis: '人工判断 + 站内读数' },
    { id: `cycle-${HK_MID.id}`, name: '港股牛熊', judge: HK_MID.now.verdict.split('，')[0], price: `恒指：${regimeShort(w?.hsi)}`, basis: '人工判断 + 站内读数' },
    { id: 'cycle-inventory', name: '库存周期', judge: inv ? `${inv.latest.phase}（${inv.latest.month}）` : '暂缺', price: '—', basis: '按规则计算（PMI × PPI）' },
    { id: `cycle-${KONDRATIEFF.id}`, name: '康波', judge: KONDRATIEFF.now.verdict, price: '—', basis: '仅文献框架，无站内读数' },
  ]
  return (
    <section className="macro-card macro-where" aria-labelledby="cycle-where-title">
      <div className="macro-card__head"><h3 id="cycle-where-title">现在在哪</h3></div>
      <div className="macro-cycle__table-wrap">
        <table className="macro-where__table">
          <thead><tr><th scope="col">周期</th><th scope="col">本站判断（大致）</th><th scope="col">价格规则（周收盘，涨跌 20% 转段）</th><th scope="col">依据</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <th scope="row"><a href={`#${r.id}`} onClick={jump(r.id)}>{r.name}</a></th>
                <td>{r.judge}</td>
                <td>{r.price}</td>
                <td className="macro-muted">{r.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="macro-muted">
        三种尺度可以同时成立：「本站判断」是几年尺度的人工划分；「价格规则」只描述已经发生的涨跌（Lunde &amp; Timmermann 2004 的 20% 规则，转折要事后确认）；
        最近几周的趋势看 <Link to="/monitor?tab=market-cycle">牛熊周期</Link> 的 20 周线。三者不一致时，本页不改变任何仓位规则。
      </p>
    </section>
  )
}

export function CyclesView({ us, cn, hk = null }: { us: MacroSnapshot; cn: MacroSnapshot<CnKey> | null; hk?: MacroSnapshot<HkKey> | null }): JSX.Element {
  const today = todayYear()
  const extras = useCycleExtras()
  return (
    <div className="macro-stack">
      <section className="macro-card macro-card--note" role="note">
        <h3>怎么读这一页</h3>
        <p>周期没有精确日期，也没有可靠的预测能力。时间轴上的阶段是本站参考公开研究的人工划分，只画<b>大致范围</b>；今天以后的部分是推演，用斜线标出。用法只有一个：帮你判断<b>长期回报预期和风险预算</b>，不是买卖信号，也不要拿它判断下个月的涨跌。</p>
        <p className="macro-muted">点色块、用 ‹ › 或左右方向键看各阶段的说明。每个读数都标了数据日期和来源；阶段划分与阈值是本站口径，未经检验。</p>
      </section>
      <WhereNow cn={cn} extras={extras} />
      <CycleCard cycle={US_SECULAR} today={today} basis="有站内读数" readings={<Readings items={usReadings(us, extras)} />} charts={usCharts(us, extras)} />
      <CycleCard cycle={CN_MID} today={today} basis="有站内读数" readings={<Readings items={cnReadings(cn, extras)} />} charts={cnCharts(cn)} />
      <CycleCard cycle={HK_MID} today={today} basis="有站内读数" readings={<Readings items={hkReadings(hk, extras)} />} charts={hkCharts(extras)}
        after={<Pending items={[{ label: '南向成交占港股总成交比例（长历史）', why: '分子分母的币种、是否含 ETF、深港通开通前后口径都还没核实。' }]} />} />
      <InventoryCard cn={cn} extras={extras} />
      <CreditCard us={us} extras={extras} />
      <CycleCard cycle={KONDRATIEFF} today={today} basis="仅文献框架"
        readings={<p className="macro-cycle__live">本站没有康波的读数：康波只有 4–5 个完整样本，也没有能按月更新、可以拿来对照的数据。这一卡只是文献框架加本站判断，不要把它当成有数据支撑的结论。</p>} />
    </div>
  )
}

/** 总览页的一句话摘要，点击进入周期页 */
export function CycleSummary({ cn }: { cn: MacroSnapshot<CnKey> | null }): JSX.Element {
  const pmi = cn?.series.pmi?.history, ppi = cn?.series.ppi?.history
  const inv = pmi?.length && ppi?.length ? inventoryReading(pmi, ppi) : null
  return (
    <PlainFold id="cycle-summary" title="周期位置（大致范围）" plain={`A 股：${CN_MID.now.verdict.split('，')[0]}。只看几年里的大概位置，不管现在买不买。`}>
      <p className="macro-muted"><Link to="/monitor?tab=cycles">看理由与时间轴 →</Link></p>
      <ul className="macro-mini">
        <li><span className="macro-mini__row macro-mini__row--static"><span>康波</span><b>{KONDRATIEFF.now.verdict}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>美股长周期</span><b>{US_SECULAR.now.verdict.split('：')[0]}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>A 股牛熊</span><b>{CN_MID.now.verdict.split('，')[0]}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>港股牛熊</span><b>{HK_MID.now.verdict.split('，')[0]}</b></span></li>
        {inv && <li><span className="macro-mini__row macro-mini__row--static"><span>库存周期（{inv.latest.month}）</span><b>{inv.latest.phase}</b></span></li>}
      </ul>
      <p className="macro-muted">经验框架，置信度低，不用于择时，不是买卖信号。</p>
    </PlainFold>
  )
}

