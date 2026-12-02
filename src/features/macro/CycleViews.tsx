import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { clientXToSvgX } from '../macro-posture/composite/timeline/chartMath'
import { CN_MID, HK_MID, KONDRATIEFF, US_SECULAR, inventoryPhase, type Band, type BandKind, type CycleView, type InventoryPhase } from './cycles'
import { percentileOf, type MacroSnapshot } from './indicators'
import type { CnKey } from './china'
import type { HkKey } from './hk'
import { SIGNALS } from './stages'
import LongHistoryChart from './LongHistoryChart'
import { EMPTY_EXTRAS, useCycleExtras, type CycleExtras } from './cycleData'
import { inventoryReading, pairSameMonth, phaseRuns, phaseStats, shortRuns, type InventoryMonth } from './inventoryCycle'
import './macro.css'

const W = 640
const H = 74
const PAD = 8
const KIND_LABEL: Record<BandKind, string> = { up: '上行', peak: '繁荣', flat: '横盘/过渡', down: '下行', turn: '新一轮' }
const NOT_SIGNAL = '不是买卖信号'

/** 阶段起止：整数年写年份；带小数的按「年.月」写（2007.8 → 2007.10），避免把 2008 年 11 月结束的阶段写成到 2009 年 */
const yearMonth = (t: number) => `${Math.floor(t)}.${Math.floor((t - Math.floor(t)) * 12 + 1e-9) + 1}`
export const yearSpan = (b: Pick<Band, 'from' | 'to'>): string =>
  (Number.isInteger(b.from) && Number.isInteger(b.to) ? `${b.from}–${b.to}` : `${yearMonth(b.from)}–${yearMonth(b.to)}`)
const fmtNum = (v: number, d = 1) => v.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${fmtNum(v, d)}`
const ym = (date: string) => date.slice(0, 7)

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

// ───────────────────────── 静态周期卡：阶段时间轴可点选

/** 今天落在哪一段；都不在则取最近开始的一段 */
export function bandIndexAt(bands: Band[], t: number): number {
  const i = bands.findIndex(b => t >= b.from && t < b.to)
  if (i >= 0) return i
  const before = bands.map((b, k) => [b.from, k] as const).filter(([from]) => from <= t)
  return before.length ? before[before.length - 1][1] : 0
}

function Timeline({ cycle, today, selected, onSelect }: { cycle: CycleView; today: number; selected: number; onSelect: (i: number) => void }): JSX.Element {
  const x = (t: number) => PAD + ((t - cycle.start) / (cycle.end - cycle.start)) * (W - PAD * 2)
  const ticks = Array.from({ length: Math.floor((cycle.end - cycle.start) / 10) + 1 }, (_, i) => Math.ceil(cycle.start / 10) * 10 + i * 10).filter(t => t >= cycle.start && t <= cycle.end)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="macro-cycle__svg" role="img"
      aria-label={`${cycle.title}时间轴：${cycle.bands.map(b => `${yearSpan(b)} 年${b.label}`).join('，')}；当前大致范围 ${cycle.now.from}–${cycle.now.to} 年，${cycle.now.verdict}`}>
      {cycle.bands.map((b: Band, i) => (
        <g key={b.label + b.from} className="macro-cycle__hit" onClick={() => onSelect(i)}>
          <rect className={`macro-cycle__band macro-cycle__band--${b.kind}${i === selected ? ' is-on' : ''}`} x={x(b.from)} y={18} width={Math.max(1, x(b.to) - x(b.from) - 1)} height={28}><title>{`${b.label}（${yearSpan(b)}）：${b.note}`}</title></rect>
          {x(b.to) - x(b.from) > 46 && <text className="macro-cycle__text" x={(x(b.from) + x(b.to)) / 2} y={36} textAnchor="middle">{b.label}</text>}
        </g>
      ))}
      <rect className="macro-cycle__range" x={x(cycle.now.from)} y={13} width={x(cycle.now.to) - x(cycle.now.from)} height={38} rx={3} />
      <line className="macro-cycle__today" x1={x(today)} x2={x(today)} y1={6} y2={56} />
      <text className="macro-cycle__today-label" x={x(today)} y={H - 18} textAnchor="middle">现在</text>
      {ticks.map(t => <text key={t} className="macro-cycle__tick" x={x(t)} y={H - 4} textAnchor="middle">{t}</text>)}
    </svg>
  )
}

function PhasePicker({ cycle, today }: { cycle: CycleView; today: number }): JSX.Element {
  const [selected, setSelected] = useState(() => bandIndexAt(cycle.bands, today))
  const b = cycle.bands[selected]
  return (
    <>
      <Timeline cycle={cycle} today={today} selected={selected} onSelect={setSelected} />
      <div className="macro-cycle__chips" role="group" aria-label={`${cycle.title}：点选阶段看说明`}>
        {cycle.bands.map((band, i) => (
          <button key={band.label + band.from} type="button" aria-pressed={i === selected}
            className={`macro-cycle__chip${i === selected ? ' is-on' : ''}`} onClick={() => setSelected(i)}>
            <i className={`macro-cycle__swatch macro-cycle__band--${band.kind}`} />{yearSpan(band)} {band.label}
          </button>
        ))}
      </div>
      <p className="macro-cycle__band-note" aria-live="polite"><b>{yearSpan(b)} {b.label}</b>（{KIND_LABEL[b.kind]}）：{b.note}</p>
      <ul className="macro-cycle__legend">
        {(Object.keys(KIND_LABEL) as BandKind[]).filter(k => cycle.bands.some(x => x.kind === k)).map(k => <li key={k}><i className={`macro-cycle__swatch macro-cycle__band--${k}`} />{KIND_LABEL[k]}</li>)}
        <li><i className="macro-cycle__swatch macro-cycle__swatch--range" />当前大致范围</li>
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

function CycleCard({ cycle, today, readings, charts, after }: {
  cycle: CycleView
  today: number
  readings?: React.ReactNode
  charts?: { id: string; label: string; node: React.ReactNode }[]
  after?: React.ReactNode
}): JSX.Element {
  return (
    <article className="macro-card macro-cycle" aria-label={cycle.title}>
      <div className="macro-card__head">
        <h3>{cycle.title}</h3>
        <span className="macro-cycle__badges"><span className="macro-badge macro-badge--gray">置信度：{cycle.now.confidence}</span><span className="macro-badge macro-badge--gray">{NOT_SIGNAL}</span></span>
      </div>
      <p className="macro-muted">{cycle.length}</p>
      <PhasePicker cycle={cycle} today={today} />
      <p className="macro-cycle__verdict"><b>{yearSpan(cycle.now)}（大致范围）：</b>{cycle.now.verdict}</p>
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

function usReadings(us: MacroSnapshot): ReadingItem[] {
  const m = usMarginStats(us)
  return [
    m ? {
      label: '保证金债务 ÷ GDP', source: 'FINRA 保证金统计 ÷ FRED 名义 GDP', date: ym(m.latest[0]),
      value: `${fmtNum(m.latest[1], 2)}%`,
      note: `1997 年以来（FINRA 同口径）${m.pct ?? '—'}% 分位；有记录以来最高 ${fmtNum(m.high[1], 2)}%（${ym(m.high[0])}）`,
    } : missing('保证金债务 ÷ GDP', 'FINRA ÷ FRED'),
    quarterly(us, 'buffett', '非金融企业股票市值 ÷ GDP', 0, '美联储 Z.1 NCBEILQ027S ÷ FRED GDP'),
    quarterly(us, 'equityShare', '股票占家庭金融资产比重', 1, '美联储 Z.1 BOGZ1FL153064486Q'),
  ]
}

function usCharts(us: MacroSnapshot) {
  const m = usMarginStats(us)
  const long = us.series.marginGdp?.long
  return [{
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
  const out: ReadingItem[] = []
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
  return [{ id: 'cn-margin', label: '融资余额 ÷ GDP', node: long?.length ? <LongHistoryChart points={long} digits={2} unit="%" label="A 股融资余额占 GDP" percentileLabel="2010 年以来分位" /> : null }]
}

/** 恒指距近 24 个月月末最高点的回撤（最后一根可能是未走完的当月，用的是月内最新收盘） */
export function hsiDrawdown(points: Pt[]): { last: Pt; high: Pt; dd: number } | null {
  if (points.length < 2) return null
  const win = points.slice(-25)
  const high = maxPoint(win)!, last = points[points.length - 1]
  return { last, high, dd: (last[1] / high[1] - 1) * 100 }
}

function hkReadings(hk: MacroSnapshot<HkKey> | null, x: CycleExtras): ReadingItem[] {
  const out: ReadingItem[] = []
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
const IW = 640, IH = 64, IPAD = { l: 6, r: 6 }

function InventoryTimeline({ months }: { months: InventoryMonth[] }): JSX.Element | null {
  const runs = useMemo(() => phaseRuns(months), [months])
  const [hover, setHover] = useState<number | null>(null)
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
  const years = Array.from(new Set(months.map(m => m.month.slice(0, 4)))).filter(y => Number(y) % 2 === 0)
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
    <figure className="macro-long macro-inv">
      <div className="macro-long__bar">
        <span className="macro-long__pct macro-inv__readout" aria-live="polite">
          {mo.month} · PMI {fmtNum(mo.pmi)} · PPI {signed(mo.ppi)}% · <b>{mo.phase}</b>（这一段 {run.from}{run.to !== run.from ? `–${run.to}` : ''}，{run.months} 个月）
        </span>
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
        <li>悬停或点按看某个月；键盘 ← → 移动</li>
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
  return (
    <article className="macro-card macro-cycle" aria-label="库存周期">
      <div className="macro-card__head">
        <h3>库存周期（基钦周期，约 3–4 年）</h3>
        <span className="macro-cycle__badges"><span className="macro-badge macro-badge--blue">按规则计算，非预测</span><span className="macro-badge macro-badge--gray">{NOT_SIGNAL}</span></span>
      </div>
      <p className="macro-cycle__verdict">
        <b>{r.latest.month}：{r.latest.phase}</b>，{r.stoppedByGap ? `往前数到缺月为止已有 ${r.months} 个月（自 ${r.since}）` : `已持续 ${r.months} 个月（自 ${r.since}）`}。{text}
      </p>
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

export function CyclesView({ us, cn, hk = null }: { us: MacroSnapshot; cn: MacroSnapshot<CnKey> | null; hk?: MacroSnapshot<HkKey> | null }): JSX.Element {
  const today = todayYear()
  const extras = useCycleExtras()
  return (
    <div className="macro-stack">
      <section className="macro-card macro-card--note" role="note">
        <h3>怎么读这一页</h3>
        <p>周期没有精确日期，也没有可靠的预测能力。下面画的是<b>大致范围</b>，每项都写了理由和反证。用法只有一个：帮你判断<b>长期回报预期和风险预算</b>，不是买卖信号，也不要拿它判断下个月的涨跌。</p>
        <p className="macro-muted">点时间轴上的色块或下方的阶段按钮，可以看每段的说明；走势图悬停或点按读数。每个读数都标了数据日期和来源；阶段划分与阈值是本站口径、未经检验。图上不叠加之后的涨跌。</p>
      </section>
      <CycleCard cycle={KONDRATIEFF} today={today}
        readings={<p className="macro-cycle__live">本站没有康波的读数：康波只有 4–5 个完整样本，也没有能按月更新、可以拿来对照的数据。这一卡只是文献框架加本站判断，不要把它当成有数据支撑的结论。</p>} />
      <CycleCard cycle={US_SECULAR} today={today} readings={<Readings items={usReadings(us)} />} charts={usCharts(us)} />
      <CycleCard cycle={CN_MID} today={today} readings={<Readings items={cnReadings(cn, extras)} />} charts={cnCharts(cn)} />
      <CycleCard cycle={HK_MID} today={today} readings={<Readings items={hkReadings(hk, extras)} />} charts={hkCharts(extras)}
        after={<Pending items={[{ label: '南向成交占港股总成交比例（长历史）', why: '分子分母的币种、是否含 ETF、深港通开通前后口径都还没核实。' }]} />} />
      <InventoryCard cn={cn} extras={extras} />
      <CreditCard us={us} extras={extras} />
    </div>
  )
}

/** 总览页的一句话摘要，点击进入周期页 */
export function CycleSummary({ cn }: { cn: MacroSnapshot<CnKey> | null }): JSX.Element {
  const pmi = cn?.series.pmi?.history, ppi = cn?.series.ppi?.history
  const inv = pmi?.length && ppi?.length ? inventoryReading(pmi, ppi) : null
  return (
    <section className="macro-card" aria-label="周期位置">
      <div className="macro-card__head"><h3>周期位置（大致范围）</h3><Link to="/monitor?tab=cycles">看理由与时间轴 →</Link></div>
      <ul className="macro-mini">
        <li><span className="macro-mini__row macro-mini__row--static"><span>康波</span><b>{KONDRATIEFF.now.verdict}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>美股长周期</span><b>{US_SECULAR.now.verdict.split('：')[0]}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>A 股牛熊</span><b>{CN_MID.now.verdict.split('，')[0]}</b></span></li>
        <li><span className="macro-mini__row macro-mini__row--static"><span>港股牛熊</span><b>{HK_MID.now.verdict.split('，')[0]}</b></span></li>
        {inv && <li><span className="macro-mini__row macro-mini__row--static"><span>库存周期（{inv.latest.month}）</span><b>{inv.latest.phase}</b></span></li>}
      </ul>
      <p className="macro-muted">经验框架，置信度低，不用于择时，不是买卖信号。</p>
    </section>
  )
}

