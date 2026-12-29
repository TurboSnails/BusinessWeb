import { useEffect, useState, type ReactNode } from 'react'
import { isWide, useWide } from '../../../hooks/useWide'
import { CompanyIcon } from '../../../components/CompanyIcon'
import { useListReturn } from '../../../hooks/useListReturn'
import { sumProfit, type Profit, type ProfitRow } from '../ownerProfit'
import { ProfitValue } from './ProfitValue'
import { rfTone, usd } from './profitFormat'
import type { OwnerMarks } from '../ownerMarks'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, BarChart3, Binoculars, ChevronDown, ChevronRight, Search, Wallet, X, Percent } from 'lucide-react'
import type { HoldingsTools } from './ModelTrackingView'
import { OwnerFold } from './OwnerFold'
import { CHINA_RESERVE, CHINA_OPTIONS, OBSERVATION_ROOM, OWNER_CAPITAL_USD, OWNER_CASH_USD, OWNER_CUTOFF, OWNER_LINES, OWNER_SLOTS, OWNER_TIER_LABEL } from '../ownerPortfolio'
import { SEAT_CAP_NOTE, TIER_TARGET_PCT } from '../ownerKelly'
import { ASSET_CAP_PCT, SINGLE_CAP } from '../../plan/decisionLines'
import { EXIT_MISSING, exitMissing, OWNER_THESES } from '../ownerTheses'
import '../../../styles/owner-seats.css'

const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: Math.round(n * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })
const pct = (n: number) => (n * 100).toFixed(1) + '%'
type Lookup = (code: string) => { href: string; title: string } | null

function SeatProfit({ period, profit }: { period: '当天' | '累计'; profit: Profit | null }) {
  if (!profit) return <small>{period}盈亏待更新</small>
  if (profit.amount === 0) return <small>{period}持平</small>
  const amount = Math.abs(profit.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return <span className={rfTone(profit.amount)}>
    <span>{period}{profit.amount > 0 ? '赚了' : '亏了'} </span>
    <b className="hf-profit-amount">{amount} 美元</b>
    {period === '累计' && <span className="hf-profit-rate">（{Math.abs(profit.rate * 100).toFixed(2)}%）</span>}
  </span>
}

function seatMetrics(codes: string[], target: number, holdings: ProfitRow[]) {
  const rows = holdings.filter(row => row.code && codes.includes(row.code))
  const pending = codes.length === 0
  const complete = rows.length === codes.length
  // 明细行的权重都以含现金的组合总市值为分母，先合并未舍入的权重，再显示百分比。
  const value = complete && rows.every(r => r.value !== null) ? rows.reduce((sum, r) => sum + Math.round(r.value! * 100), 0) / 100 : null
  const weight = complete && rows.every(r => r.weight !== null) ? rows.reduce((sum, r) => sum + r.weight!, 0) : null
  // 与实际占比共用两位小数，避免显示 15.00% 却标为低配 0.00 个百分点。
  const actualPct = weight === null ? null : (weight * 100).toFixed(2)
  const drift = actualPct === null ? null : Number(actualPct) - target
  const direction = drift === null || pending ? undefined : drift > 0 ? '超配' : drift < 0 ? '低配' : '持平'
  const daily = complete ? sumProfit(rows, 'daily') : null
  const cumulative = complete ? sumProfit(rows, 'cumulative') : null
  return { value, weight, actualPct, drift, direction, daily, cumulative, pending }
}

type Metrics = ReturnType<typeof seatMetrics>

/** 仓位合计；只有一只证券时盈亏已在上一行，不再重复 */
function SeatMetrics({ label, target, metrics, profit = true }: { label: string; target: number; metrics: Metrics; profit?: boolean }) {
  const { value, actualPct, drift, direction, daily, cumulative, pending } = metrics
  return (
    <div className="hf-seat-metrics">
      <dl aria-label={label + '市值与占比'}>
        <div><dt>当前市值</dt><dd>{value === null ? '—' : usd(value, 2)}</dd></div>
        <div><dt>实际占比</dt><dd>{actualPct === null ? '—' : actualPct + '%'}</dd></div>
      </dl>
      <dl>
        <dt>目标偏差</dt>
        <dd data-direction={direction}>
          {drift === null ? '—' : pending ? `−${target.toFixed(2)} 个百分点（已预留）` : `${direction} ${Math.abs(drift).toFixed(2)} 个百分点`}
        </dd>
      </dl>
      {pending ? <p>未建仓，暂不计算盈亏</p> : profit && (
        <dl aria-label={label + '盈亏'}>
          <div><dt>当日盈亏</dt><dd className={rfTone(daily?.amount)}><ProfitValue profit={daily} /></dd></div>
          <div><dt>累计盈亏</dt><dd className={rfTone(cumulative?.amount)}><ProfitValue profit={cumulative} /></dd></div>
        </dl>
      )}
    </div>
  )
}

function asset(linkFor: Lookup, code: string, label: string) {
  if (code === 'SLV') return <a href="https://www.ishares.com/us/products/239855/ishares-silver-trust-fund" target="_blank" rel="noopener noreferrer" title="查看 iShares 白银信托">{label}</a>
  const link = linkFor(code)
  return link ? <Link to={link.href} title={link.title}>{label}</Link> : <span>{label}</span>
}

const cash = Number(OWNER_CASH_USD)
const freeCash = cash - CHINA_RESERVE.budgetUsd
const investedTarget = OWNER_SLOTS.reduce((sum, s) => sum + s.target, 0)
const freeTarget = 100 - investedTarget - CHINA_RESERVE.target

function difference(points: number): string {
  return (points > 0 ? '+' : points < 0 ? '−' : '') + Math.abs(points).toFixed(2)
}

/** 资金分配：一条比例条加三项实际、目标、偏差与金额，放在深色块下面，不随标签切换 */
export function FundAllocation({ holdings }: { holdings: ProfitRow[] }) {
  const metrics = OWNER_SLOTS.map(slot => seatMetrics(slot.lines.map(l => l.code), slot.target, holdings))
  const total = metrics.length && metrics.every(m => m.value !== null)
    ? metrics.reduce((sum, m) => sum + m.value!, cash) : null
  const allocation = [
    { label: '已投入', amount: total === null ? null : total - cash, target: investedTarget },
    { label: '中概股预留', amount: CHINA_RESERVE.budgetUsd, target: CHINA_RESERVE.target },
    { label: '可用现金', amount: freeCash, target: freeTarget },
  ]
  return (
    <div className="rf-panel rf-panel--pad hf-funds" role="group" aria-label="资金分配">
      <h3 className="rf-panel__head"><Wallet className="rf-icon" aria-hidden="true" />资金分配</h3>
      {total !== null && total > 0 && <svg className="hf-funds__bar" aria-hidden="true">
        {allocation.map(({ label, amount }, i) => {
          const prior = allocation.slice(0, i).reduce((sum, a) => sum + (a.amount ?? 0), 0)
          return <rect key={label} x={prior / total * 99 + i * 0.5 + '%'} width={(amount ?? 0) / total * 99 + '%'} height="100%" rx="4" />
        })}
      </svg>}
      <dl>{allocation.map(({ label, amount, target }) => {
        const actual = total && amount !== null ? (amount / total * 100).toFixed(2) : null
        return <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span className="rf-sub">{amount === null ? '—' : usd(amount, 2)}</span>
            <b>{actual === null ? '—' : actual + '%'}</b>
            <span className="rf-sub">目标 {target}% · 偏差 {actual === null ? '—' : difference(Number(actual) - target) + ' 个百分点'}</span>
          </dd>
        </div>
      })}</dl>
    </div>
  )
}

/** 各仓当日盈亏，从赚得最多排到亏得最多；零轴位置按实际最大涨跌定 */
export function DailyDrivers({ holdings, marks }: { holdings: ProfitRow[]; marks?: OwnerMarks }) {
  const seats = OWNER_SLOTS.map(slot => ({ label: slot.label, daily: seatMetrics(slot.lines.map(l => l.code), slot.target, holdings).daily }))
  const rows = seats.flatMap(s => s.daily ? [{ label: s.label, amount: s.daily.amount }] : []).sort((a, b) => b.amount - a.amount)
  const top = Math.max(0, ...rows.map(r => r.amount))
  const bottom = Math.min(0, ...rows.map(r => r.amount))
  const span = top - bottom || 1
  const zero = -bottom / span * 100
  const missing = seats.length - rows.length
  return (
    <div className="rf-panel rf-panel--pad hf-drivers" role="group" aria-label="当天谁在拉动">
      <h3 className="rf-panel__head"><BarChart3 className="rf-icon" aria-hidden="true" />当天谁在拉动
        <span className="rf-sub">{marks?.hasMark && marks.asOf.slice(0, 10) + ' · '}美元</span></h3>
      {rows.length > 0 && <ul>{rows.map(r => {
        const width = Math.abs(r.amount) / span * 100
        return <li key={r.label}>
          <span>{r.label}</span>
          <svg aria-hidden="true">
            <rect className={r.amount < 0 ? 'is-loss' : 'is-gain'} x={(r.amount < 0 ? zero - width : zero) + '%'} y="2" width={width + '%'} height="8" rx="3" />
            <rect className="is-axis" x={zero + '%'} width="1" height="12" />
          </svg>
          <b className={rfTone(r.amount)}>{r.amount > 0 ? '+' : ''}{usd(r.amount)}</b>
        </li>
      })}</ul>}
      {missing > 0 && <p className="rf-sub">{rows.length ? `${missing} 个仓位缺少当日报价或昨收价，未列出。` : '等待当日报价和昨收价，读到后显示各仓盈亏。'}</p>}
    </div>
  )
}

/** 不用点开就要看到的提醒：手动调高的档位、没写退出办法的波段 */
function seatWarning(s: (typeof OWNER_SLOTS)[number]): string | null {
  const theses = s.lines.map(l => OWNER_THESES[l.code])
  if (s.manualTier != null && s.halfKelly === 0) return '作者手动给的，公式算出来是 0' + (theses.some(t => t?.thesis.includes('证据最弱')) ? '，证据最弱' : '')
  return theses.some(exitMissing) ? EXIT_MISSING : null
}

/** 单只不超过全部资产的 5%：由最大一只的实际占比倒推这个账户最多占全部资产多少 */
function AccountShare({ holdings }: { holdings: ProfitRow[] }) {
  const top = Math.max(0, ...holdings.filter(r => !r.cash).map(r => r.weight ?? 0)) * 100
  if (top <= ASSET_CAP_PCT) return null
  return <p className="rf-sub hf-account" data-testid="hf-account-share">
    这里的比例是股票账户里的。单只还不能超过全部资产的 {ASSET_CAP_PCT}%：最大一只现在占 {top.toFixed(1)}%，所以这个账户最好不超过全部资产的约 {Math.floor(ASSET_CAP_PCT / top * 100)}%。
  </p>
}

/** 占比条：绿条是实际占比，金色竖线是目标 */
function WeightLine({ actual, target, scale }: { actual: number | null; target: number; scale: number }) {
  const at = (n: number) => Math.min(100, n / scale * 100) + '%'
  return (
    <svg className="hf-weight" aria-hidden="true">
      <rect className="hf-weight__track" y="4" width="100%" height="6" rx="3" />
      {actual !== null && <rect className="hf-weight__fill" y="4" width={at(actual)} height="6" rx="3" />}
      <rect className="hf-weight__mark" x={at(target)} width="2" height="14" rx="1" />
    </svg>
  )
}

const DRIFT_ALERT_PTS = 1.5
const points = (n: number) => difference(n * 100)

/** 展开后每只证券一行：股数、成本 / 现价、市值、占比与目标、当日、累计、贡献 */
function SecurityRow({ line, row, marks, linkFor }: {
  line: (typeof OWNER_LINES)[number]; row?: ProfitRow; marks?: OwnerMarks; linkFor: Lookup
}) {
  const price = row?.price ?? marks?.prices[line.code] ?? null
  const weight = row?.weight == null ? null : row.weight * 100
  const drift = weight === null ? 0 : weight - line.target
  return (
    <div className="hf-security">
      <div className="hf-security__name">{asset(linkFor, line.code, line.code)}<small>{line.name} · {line.theme}</small></div>
      <dl>
        <div><dt>股数</dt><dd>{line.shares} {line.kind === 'silver' ? '份' : '股'}</dd></div>
        <div><dt>成本 / 现价</dt><dd>${line.price} / {price === null ? '—' : usd(price, 2)}</dd></div>
        <div><dt>市值</dt><dd>{row?.value == null ? '—' : usd(row.value, 2)}</dd></div>
        <div><dt>占比 / 目标</dt><dd>{weight === null ? '—' : weight.toFixed(1) + '%'} / {line.target}%{Math.abs(drift) >= DRIFT_ALERT_PTS && <span className="is-drift"> {drift > 0 ? '↑' : '↓'}{Math.abs(drift).toFixed(1)}</span>}</dd></div>
        <div><dt>当日盈亏</dt><dd className={rfTone(row?.daily?.amount)}><ProfitValue profit={row?.daily ?? null} /></dd></div>
        <div><dt>累计盈亏</dt><dd className={rfTone(row?.cumulative?.amount)}><ProfitValue profit={row?.cumulative ?? null} /></dd></div>
        <div><dt>贡献（百分点）</dt><dd>{row?.contrib == null ? '—' : points(row.contrib)}</dd></div>
      </dl>
    </div>
  )
}

/** 电脑上直接列在仓位下面，不用点开：股数、成本、现价、市值、占比；一仓多只时再给每只的盈亏 */
function SeatLines({ lines, holdings, marks, linkFor }: {
  lines: (typeof OWNER_LINES)[number][]; holdings: ProfitRow[]; marks?: OwnerMarks; linkFor: Lookup
}) {
  return (
    <ul className="hf-lines">{lines.map(line => {
      const row = holdings.find(r => r.code === line.code)
      const price = row?.price ?? marks?.prices[line.code] ?? null
      return <li key={line.code}>
        <b>{asset(linkFor, line.code, line.code)}</b>
        <span>{line.shares} {line.kind === 'silver' ? '份' : '股'}</span>
        <span>成本 ${line.price}</span>
        <span>现价 {price === null ? '—' : usd(price, 2)}</span>
        <span>市值 {row?.value == null ? '—' : usd(row.value)}</span>
        {lines.length > 1 && <>
          <span>占 {row?.weight == null ? '—' : (row.weight * 100).toFixed(1) + '%'}，目标 {line.target}%</span>
          <span className="hf-lines__gain">当天 <i className={rfTone(row?.daily?.amount)}><ProfitValue profit={row?.daily ?? null} /></i></span>
          <span className="hf-lines__gain">累计 <i className={rfTone(row?.cumulative?.amount)}><ProfitValue profit={row?.cumulative ?? null} /></i></span>
        </>}
      </li>
    })}</ul>
  )
}

const CN = ['零', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十']
const cn = (n: number) => CN[n] ?? n + ' '

const seatOrders = { tier: '按档位', contribution: '按当日贡献', drift: '按偏离' }
type SeatOrder = keyof typeof seatOrders
const outcomes = ['全部', '盈利', '亏损', '持平', '待报价', '待选'] as const
type Outcome = typeof outcomes[number]
function outcome(metrics: Metrics): Outcome {
  const amount = metrics.daily?.amount
  if (amount == null) return '待报价'
  return amount > 0 ? '盈利' : amount < 0 ? '亏损' : '持平'
}

type SeatView = { order: SeatOrder; filter: Outcome; query: string; open: string[]; full?: boolean; all?: boolean }
/** 没在搜、没在筛时先露这么多个仓位 */
const SHOWN_SEATS = 3

export function OwnerSeats({ linkFor, marks, holdings, tools }: { linkFor: Lookup; marks?: OwnerMarks; holdings: ProfitRow[]; tools?: HoldingsTools }) {
  const list = useListReturn<SeatView, HTMLDivElement>()
  const [order, setOrder] = useState<SeatOrder>(list.view?.order ?? 'tier')
  const [filter, setFilter] = useState<Outcome>(list.view?.filter ?? '全部')
  const [query, setQuery] = useState(list.view?.query ?? '')
  const [open, setOpen] = useState<string[]>(list.view?.open ?? [])
  const [full, setFull] = useState(list.view?.full ?? false)
  const [more, setMore] = useState(false)
  const [all, setAll] = useState(list.view?.all ?? isWide())
  const wide = useWide()
  const { hash, key: visit } = useLocation()
  const theme = tools?.theme ?? null
  // 直接链到筛选栏时把它展开；从风险标签带着主题过来时只看结果，不用再展开
  useEffect(() => {
    if (hash === '#ip-holdings-filter' && !theme) setMore(true)
    // 只在进入锚点时响应一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, visit])

  const byTier = order === 'tier'
  const seats = OWNER_SLOTS.map(slot => ({
    slot, metrics: seatMetrics(slot.lines.map(l => l.code), slot.target, holdings),
  }))
  const scale = Math.max(CHINA_RESERVE.target, 1, ...seats.map(s => Math.max(s.slot.target, Number(s.metrics.actualPct ?? 0)))) * 1.14
  // 每档合计按全部仓位算，不随筛选变化
  const tiers = [...new Set([...OWNER_SLOTS.map(s => s.tier), CHINA_RESERVE.tier])].sort().map(tier => {
    const own = seats.filter(s => s.slot.tier === tier)
    const known = own.length > 0 && own.every(s => s.metrics.weight !== null)
    return {
      tier, slots: own.length, securities: own.reduce((n, s) => n + s.slot.lines.length, 0),
      target: Number(own.reduce((n, s) => n + s.slot.target, 0).toFixed(2)),
      weight: known ? own.reduce((n, s) => n + s.metrics.weight!, 0) * 100 : null,
    }
  })
  seats.sort((a, b) => {
    if (byTier) return a.slot.tier - b.slot.tier
    if (order === 'drift') {
      const magnitude = (m: Metrics) => m.drift === null ? -1 : Math.round(Math.abs(m.drift) * 100)
      return magnitude(b.metrics) - magnitude(a.metrics)
    }
    const left = a.metrics.daily, right = b.metrics.daily
    if (!left || !right) return Number(!left) - Number(!right)
    return right.amount - left.amount
  })
  const key = query.trim().toUpperCase()
  const tier = tools?.tier ?? null
  const visible = seats.filter(({ slot, metrics }) =>
    (!theme || slot.theme === theme) && (tier === null || slot.tier === tier) &&
    (filter === '全部' || outcome(metrics) === filter) &&
    [slot.label, ...slot.lines.flatMap(l => [l.code, l.name])].some(text => text.toUpperCase().includes(key)))
  const reserveVisible = (!theme || theme === '现金') && (tier === null || tier === CHINA_RESERVE.tier) && (filter === '全部' || filter === '待选') &&
    [CHINA_RESERVE.label, ...CHINA_OPTIONS.flatMap(c => [c.code, c.name])].some(text => text.toUpperCase().includes(key))
  const found = visible.length + Number(reserveVisible)
  const reset = () => { setQuery(''); setFilter('全部'); tools?.clear() }
  const toggle = (label: string) => setOpen(all => all.includes(label) ? all.filter(l => l !== label) : [...all, label])
  // 展开状态放在组件里：换排序会重排分组，靠浏览器自己记会丢
  const fold = (label: string) => ({
    'data-seat': label, open: open.includes(label),
    onToggle: (e: { currentTarget: HTMLDetailsElement }) => { if (e.currentTarget.open !== open.includes(label)) toggle(label) },
  })
  const summary = (label: string) => ({
    className: 'rf-row hf-seat summary-plain',
    onClick: (e: { preventDefault: () => void }) => { e.preventDefault(); toggle(label) },
  })

  const items: { tier: number; node: ReactNode }[] = visible.map(({ slot: s, metrics }) => ({ tier: s.tier, node: (
    <li key={s.label} data-tier={s.tier}>
      <details {...fold(s.label)}>
        <summary {...summary(s.label)}>
          {s.lines[0] && <CompanyIcon market="us" code={s.lines[0].code} />}
          <span className="hf-seat__name"><strong>{s.label}</strong><small>{s.lines.map(l => l.code + ' ' + l.name).join(' · ')}</small>{seatWarning(s) && <small className="is-drift">{seatWarning(s)}</small>}</span>
          <span className="hf-seat__weight">
            <WeightLine actual={metrics.actualPct === null ? null : Number(metrics.actualPct)} target={s.target} scale={scale} />
            <small>{metrics.actualPct === null ? '—' : metrics.actualPct + '%'} · 目标 {s.target}% · <span>偏离 {metrics.drift === null ? '—' : difference(metrics.drift)}</span></small>
          </span>
          <span className="hf-seat__day">
            <SeatProfit period="当天" profit={metrics.daily} />
          </span>
          <span className="hf-seat__total">
            <SeatProfit period="累计" profit={metrics.cumulative} />
          </span>
          <ChevronRight className="rf-chevron" aria-hidden="true" size={16} />
        </summary>
        <div className="hf-detail">
          {s.lines.map(l => <SecurityRow key={l.code} line={l} row={holdings.find(r => r.code === l.code)} marks={marks} linkFor={linkFor} />)}
          <div className="hf-detail__plan">
            <small>{OWNER_TIER_LABEL[s.tier]}</small>
            <b>目标 {s.target}%</b>
            {s.members.map(m => <span key={m.code}>{m.code}{m.portion < 100 && ' ' + m.portion + '%'}</span>)}
            <span>预算 {money(OWNER_CAPITAL_USD * s.target / 100)}</span>
            {s.lines.length > 1 && <span>{s.lines.map(l => l.code + ' ' + money(OWNER_CAPITAL_USD * l.target / 100)).join(' · ')}</span>}
          </div>
          <SeatMetrics label={s.label} target={s.target} metrics={metrics} profit={s.lines.length > 1} />
          {s.manualTier != null && s.halfKelly === 0 && <p>{OWNER_TIER_LABEL[s.tier]}是作者手动给的，不代表最有把握。公式只看过去 {s.wins + s.losses} 周的涨跌，算出来是 {pct(s.halfKelly)}。</p>}
          {s.label === '白银' && <p>观察金银比反转，提前布局降息周期。</p>}
        </div>
      </details>
      {wide && !open.includes(s.label) && <SeatLines lines={s.lines} holdings={holdings} marks={marks} linkFor={linkFor} />}
    </li>
  ) }))
  if (reserveVisible) items.push({ tier: CHINA_RESERVE.tier, node: (
    <li key={CHINA_RESERVE.label} data-tier={CHINA_RESERVE.tier}>
      <details {...fold(CHINA_RESERVE.label)}>
        <summary {...summary(CHINA_RESERVE.label)}>
          <span className="rf-mono" aria-hidden="true">待选</span>
          <span className="hf-seat__name"><strong>{CHINA_RESERVE.label}</strong><small>四选一 · 待选</small></span>
          <span className="hf-seat__weight">
            <WeightLine actual={0} target={CHINA_RESERVE.target} scale={scale} />
            <small>0.00% · 目标 {CHINA_RESERVE.target}% · <span>偏离 {difference(-CHINA_RESERVE.target)}</span></small>
          </span>
          <span className="hf-seat__day"><b>已预留</b></span>
          <span className="hf-seat__total"><b>{money(CHINA_RESERVE.budgetUsd)}</b><small>未建仓</small></span>
          <ChevronRight className="rf-chevron" aria-hidden="true" size={16} />
        </summary>
        <div className="hf-detail">
          <div className="hf-detail__plan">
            <small>{OWNER_TIER_LABEL[CHINA_RESERVE.tier]}</small>
            <b>预留 {CHINA_RESERVE.target}%</b>
            {CHINA_OPTIONS.map(c => <Link key={c.code} to={'/research-notes/' + c.market + '/' + c.code}>{c.name}</Link>)}
          </div>
          <SeatMetrics label={CHINA_RESERVE.label} target={CHINA_RESERVE.target} metrics={seatMetrics([], CHINA_RESERVE.target, holdings)} />
          <p>四选一 · 待选，预留 {money(CHINA_RESERVE.budgetUsd)} 计入现金。</p>
        </div>
      </details>
    </li>
  ) })

  const narrowed = filter !== '全部' || key !== ''
  const clipped = !wide && !narrowed && !theme && tier === null && items.length > SHOWN_SEATS
  const shown = clipped && !all ? items.slice(0, SHOWN_SEATS) : items
  return (
    <section className="rf-section hf-holdings" aria-labelledby="ip-holdings-title">
      <div className="rf-head">
        <h2 id="ip-holdings-title" className="rf-h2">{cn(OWNER_SLOTS.length + 1)}个仓位，{cn(OWNER_LINES.length)}只证券</h2>
        <div className="rf-seg">
          {full
            ? <button type="button" onClick={() => setFull(false)}>返回仓位列表</button>
            : <div className="rf-seg" role="group" aria-label="仓位排序">
                {(Object.keys(seatOrders) as SeatOrder[]).map(k =>
                  <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)}>{seatOrders[k]}</button>)}
              </div>}
          <button type="button" className="hf-more" aria-expanded={more} aria-controls="ip-holdings-more" onClick={() => setMore(v => !v)}>
            筛选与更多 <ChevronDown aria-hidden="true" size={14} />
          </button>
        </div>
      </div>
      <p className="rf-sub hf-account">{SEAT_CAP_NOTE}</p>
      <AccountShare holdings={holdings} />
      <div id="ip-holdings-filter" className="hf-filter" tabIndex={-1} role="group" aria-label="筛选与显示方式">
        <div id="ip-holdings-more" className="rf-panel hf-panel" hidden={!more}>
          {!full && <>
            <div className="hf-panel__row">
              <span aria-hidden="true">当日盈亏</span>
              <div className="rf-seg" role="group" aria-label="按当日盈亏筛选仓位">
                {outcomes.map(label => {
                  const count = label === '全部' ? seats.length + 1 : label === '待选' ? 1 :
                    seats.filter(({ metrics }) => outcome(metrics) === label).length
                  return (count > 0 || filter === label) && <button key={label} type="button"
                    aria-pressed={filter === label} onClick={() => setFilter(label)}>{label} {count}</button>
                })}
              </div>
            </div>
            <div className="hf-panel__row">
              <span aria-hidden="true">搜索</span>
              <div className="hf-search"><Search aria-hidden="true" size={16} />
                <input type="search" placeholder="仓位、代码或公司" aria-label="搜索模拟持仓" value={query}
                  onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
                {query && <button type="button" aria-label="清空仓位搜索" onClick={() => setQuery('')}><X size={16} /></button>}
              </div>
            </div>
          </>}
          {tools && <>
            {tools.filters}
            <div className="hf-panel__row">
              <span aria-hidden="true">显示</span>
              <div className="rf-seg" role="group" aria-label="持仓显示方式">
                <button type="button" aria-pressed={!full} onClick={() => setFull(false)}>仓位列表</button>
                <button type="button" aria-pressed={full} onClick={() => setFull(true)}>完整表格</button>
              </div>
            </div>
          </>}
        </div>
        {tools?.status}
        {!full && theme === '现金' && <p className="rf-sub">合计含可用现金；列表只列预留的仓位，可用现金见上方「资金分配」。</p>}
        {!full && narrowed && found > 0 && <div className="hf-status">
          <p>{filter !== '全部' && filter}{filter !== '全部' && key && ' · '}{key && `搜索「${query.trim()}」`}：{found} 个仓位</p>
          <button type="button" onClick={reset}>重置筛选</button>
        </div>}
      </div>
      <div role="group" aria-label={full ? '持仓完整表格' : '仓位列表'} ref={list.root}
        onClickCapture={e => list.remember(e, { order, filter, query, open, full, all })}>
        {full ? <div className="rf-panel rf-panel--pad">{tools?.table}</div> : byTier
          ? tiers.filter(t => shown.some(i => i.tier === t.tier)).map(t => {
              const drift = t.weight === null ? 0 : t.weight - t.target
              return <div key={t.tier} className="rf-panel hf-tier">
                <div className="rf-panel__bar">
                  <h3>{OWNER_TIER_LABEL[t.tier]}<small>{t.slots} 仓 · {t.securities} 只证券</small></h3>
                  <span className="rf-sub">
                    合计 {t.weight === null ? '—' : t.weight.toFixed(1) + '%'} · 目标 {t.target}%
                    {Math.abs(drift) >= 0.5 && <span className={Math.abs(drift) >= DRIFT_ALERT_PTS ? 'is-drift' : undefined}>（{drift > 0 ? '+' : '−'}{Math.abs(drift).toFixed(1)}）</span>}
                    {t.tier === CHINA_RESERVE.tier && `，另预留${CHINA_RESERVE.label} ${CHINA_RESERVE.target}%`}
                  </span>
                </div>
                <ol>{shown.filter(i => i.tier === t.tier).map(i => i.node)}</ol>
              </div>
            })
          : shown.length > 0 && <ol className="rf-panel">{shown.map(i => i.node)}</ol>}
      </div>
      {!full && clipped && <button type="button" className="rf-btn hf-all" aria-expanded={all} onClick={() => setAll(v => !v)}>
        {all ? `收起，只看前 ${SHOWN_SEATS} 个` : `再看 ${items.length - SHOWN_SEATS} 个仓位`}
      </button>}
      {!full && found === 0 && <p role="status" className="hf-empty">未找到匹配的仓位。
        <button type="button" onClick={reset}>重置筛选</button>
      </p>}
      {!full && <p className="rf-sub hf-guide">
        {wide ? '点开任一仓位，还能看贡献和预算。' : '点开任一仓位看股数、成本、市值和贡献。'}竖线是目标占比，偏离单位为百分点。
        {marks?.hasMark && <>报价日 <time>{marks.asOf.slice(0, 10)}</time>。</>}
        {marks && '美元报价可能延迟，页面打开时每分钟检查更新。'}主题筛选、搜索和完整表格在「筛选与更多」里。
      </p>}
      <details className="ip-note">
        <summary>仓位目标与计算口径</summary>
        <p>每仓目标 · {tiers.map(({ tier: t }) => OWNER_TIER_LABEL[t] + ' ' + TIER_TARGET_PCT[t] + '%').join('　')}</p>
        <p>同档每仓预算相同，代码旁的比例为组内分配。实际占比按各仓当前市值除以组合总市值计算，组合总市值含全部现金。目标偏差为实际占比减去目标占比，单位为百分点。各项占比独立四舍五入，合计可能略有出入。模拟持仓成本 <b>{money(OWNER_CAPITAL_USD - cash)}</b>，现金 <b>{money(cash)}</b>。扣除中概股预留后，可用现金 <b>{money(freeCash)}</b>，占建仓时本金的 {(freeCash / OWNER_CAPITAL_USD * 100).toFixed(2)}%（页头那个比例是按现在的总钱数算的）。</p>
      </details>
    </section>
  )
}

export function OwnerKellyDetails() {
  const { hash } = useLocation()
  const values = OWNER_SLOTS.map(s => s.halfKelly * 100)
  return (
    <OwnerFold id="ip-kelly-title" icon={Percent} detailsId="ip-kelly" title="半凯利测算" defaultOpen={hash === '#ip-kelly'}
      note={values.length
        ? `${values.length} 个仓位的原始半凯利在 ${Math.min(...values).toFixed(1)}%–${Math.max(...values).toFixed(1)}%，用来分档；附各仓胜率与盈亏比`
        : '还没有可测算的仓位'}>
      <p>截至 {OWNER_CUTOFF}，最多取 156 个完整周。按复权收盘价计算周收益，排除平周。定制芯片和 AI 云按组内目标比例合成每周收益，每组只算一次。</p>
      <div className="hf-scroll">
        <table className="ip-table" aria-label="各仓凯利测算">
          <thead><tr><th>仓位</th><th>上涨周 / 样本</th><th>周胜率</th><th>平均涨幅</th><th>平均跌幅</th><th>盈亏比</th><th>原始半凯利</th><th>档位</th><th>每仓目标</th></tr></thead>
          <tbody>{OWNER_SLOTS.map(s => <tr key={s.label}>
            <th scope="row">{s.label}</th><td>{s.wins} / {s.wins + s.losses}</td><td>{pct(s.p)}</td>
            <td>{pct(s.gain)}</td><td>{pct(s.loss)}</td><td>{s.odds.toFixed(2)}</td><td>{(s.halfKelly * 100).toFixed(2)}%</td><td>{OWNER_TIER_LABEL[s.tier]}</td><td>{s.target}%</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>盈亏比 b = 平均涨幅 ÷ 平均跌幅。周胜率 p = 上涨周数 ÷ 有涨跌的周数。半凯利按 max(0, p − (1 − p) ÷ b) ÷ 2 估算。历史周频统计仅用于模拟，未来胜率未知，未计交易费用及税费。</p>
      <p>半凯利用于分档。每档目标按资金计划统一设定，可能高于或低于半凯利测算值。CBRS 的 30 周样本对应模型值为零，按指定第一档配置。定制芯片和中概股指定为第二档，中概股选定前只预留现金。</p>
      <p>新买入不许手动调高档位，买入时还要看总上限：{SINGLE_CAP}。已有持仓不因此强制卖出。</p>
      <p>数据来自 Yahoo Finance 复权日线。CBRS、MRVL 本次未取得腾讯交叉核对数据。仓位控制中的情景试算独立于本次模拟。</p>
    </OwnerFold>
  )
}

export function ObservationRoom({ linkFor }: { linkFor: Lookup }) {
  return (
    <OwnerFold id="ip-watch-title" detailsId="ip-watch" title="观察室" icon={Binoculars} note={`${OBSERVATION_ROOM.length} 只在看，不计入仓位、收益和风险`}>
      <aside className="hf-watch" aria-label="观察室">
        {OBSERVATION_ROOM.map(l => <span key={l.code}>{asset(linkFor, l.code, l.code + ' ' + l.name)}<ArrowUpRight size={13} aria-hidden="true" /></span>)}
      </aside>
    </OwnerFold>
  )
}
