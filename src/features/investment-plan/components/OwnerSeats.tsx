import { useEffect, useRef, useState } from 'react'
import { savedScroll } from '../../../components/ScrollManager'
import { useListReturn } from '../../../hooks/useListReturn'
import { sumProfit, type ProfitRow } from '../ownerProfit'
import { ProfitValue } from './ProfitValue'
import { tone, usd } from './profitFormat'
import type { OwnerMarks } from '../ownerMarks'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { ArrowUpRight, Binoculars, ChevronDown, Search, X } from 'lucide-react'
import { CHINA_RESERVE, CHINA_OPTIONS, OBSERVATION_ROOM, OWNER_CAPITAL_USD, OWNER_CASH_USD, OWNER_CUTOFF, OWNER_LINES, OWNER_SLOTS, OWNER_TIER_LABEL } from '../ownerPortfolio'
import { TIER_TARGET_PCT } from '../ownerKelly'
import '../../../styles/owner-seats.css'

const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: Math.round(n * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })
const pct = (n: number) => (n * 100).toFixed(1) + '%'
type Lookup = (code: string) => { href: string; title: string } | null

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
  return { value, actualPct, drift, direction, daily, cumulative, pending }
}

type Metrics = ReturnType<typeof seatMetrics>

function SeatMetrics({ label, target, metrics }: { label: string; target: number; metrics: Metrics }) {
  const { value, actualPct, drift, direction, daily, cumulative, pending } = metrics
  return (
    <div className="owner-seats__metrics">
      <dl aria-label={label + '市值与占比'}>
        <div><dt>当前市值</dt><dd>{value === null ? '—' : usd(value, 2)}</dd></div>
        <div><dt>实际占比</dt><dd>{actualPct === null ? '—' : actualPct + '%'}</dd></div>
      </dl>
      <dl className="owner-seats__drift">
        <dt>目标偏差</dt>
        <dd data-direction={direction}>
          {drift === null ? '—' : pending ? `−${target.toFixed(2)} 个百分点（已预留）` : `${direction} ${Math.abs(drift).toFixed(2)} 个百分点`}
        </dd>
      </dl>
      {pending ? <p className="owner-seats__pending">未建仓，暂不计算盈亏</p> : (
        <dl className="owner-seats__profit" aria-label={label + '盈亏'}>
          <div><dt>当日盈亏</dt><dd className={tone(daily?.amount)}><ProfitValue profit={daily} /></dd></div>
          <div><dt>累计盈亏</dt><dd className={tone(cumulative?.amount)}><ProfitValue profit={cumulative} /></dd></div>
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

function Allocation({ total }: { total: number | null }) {
  const allocation = [
    { label: '已投入', amount: total === null ? null : total - cash, target: investedTarget },
    { label: '中概股预留', amount: CHINA_RESERVE.budgetUsd, target: CHINA_RESERVE.target },
    { label: '可用现金', amount: freeCash, target: freeTarget },
  ]
  return (
    <div className="seats-funds">
      {total !== null && total > 0 && <svg className="seats-funds__bar" aria-hidden="true">
        {allocation.map(({ label, amount }, i) => {
          const prior = allocation.slice(0,i).reduce((sum, a) => sum + (a.amount ?? 0), 0)
          return <rect key={label} x={prior / total * 100 + '%'} width={(amount ?? 0) / total * 100 + '%'} height="100%" />
        })}
      </svg>}
      <table className="owner-seats__allocation" aria-label="资金分配">
        <thead><tr><th scope="col">资金分配</th><th scope="col">实际</th><th scope="col">目标</th><th scope="col">偏差<small>（百分点）</small></th></tr></thead>
        <tbody>{allocation.map(({ label, amount, target }) => {
          const actual = total && amount !== null ? (amount / total * 100).toFixed(2) : null
          return <tr key={label}>
            <th scope="row">{label}<span>{amount === null ? '—' : usd(amount, 2)}</span></th>
            <td>{actual === null ? '—' : actual + '%'}</td>
            <td>{target}%</td>
            <td>{actual === null ? '—' : difference(Number(actual) - target)}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
  )
}

function Contribution({ metrics, peak }: { metrics: Metrics; peak: number }) {
  const amount = metrics.daily?.amount
  const width = amount && peak ? Math.abs(amount) / peak * 50 : 0
  return <span className={'owner-seats__amount ' + (tone(amount) ?? '')}>
    <span className="owner-seats__period">当日</span>
    {amount == null ? '—' : (amount > 0 ? '+' : '') + usd(amount, 2)}
    <svg className="owner-seats__bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="2" width="100" height="4" rx="2" fill="var(--text-secondary)" opacity=".12" />
      <rect x={amount && amount < 0 ? 50 - width : 50} y="2" width={width} height="4" rx="2" fill="currentColor" />
      <path d="M50 0V8" stroke="var(--text-secondary)" />
    </svg>
  </span>
}

const seatOrders = { contribution: '按贡献', drift: '按偏差', tier: '按档位' }
type SeatOrder = keyof typeof seatOrders
const outcomes = ['全部', '盈利', '亏损', '持平', '待报价', '待选'] as const
type Outcome = typeof outcomes[number]
function outcome(metrics: Metrics): Outcome {
  const amount = metrics.daily?.amount
  if (amount == null) return '待报价'
  return amount > 0 ? '盈利' : amount < 0 ? '亏损' : '持平'
}

export function OwnerSeats({ linkFor, marks, holdings }: { linkFor: Lookup; marks?: OwnerMarks; holdings: ProfitRow[] }) {
  const list = useListReturn<{ order: SeatOrder; filter: Outcome; query: string; open: string[] }, HTMLOListElement>()
  const [order, setOrder] = useState<SeatOrder>(list.view?.order ?? 'contribution')
  const [filter, setFilter] = useState<Outcome>(list.view?.filter ?? '全部')
  const [query, setQuery] = useState(list.view?.query ?? '')
  const byTier = order === 'tier'
  const seats = OWNER_SLOTS.map(slot => ({
    slot, metrics: seatMetrics(slot.lines.map(l => l.code), slot.target, holdings),
  }))
  const total = seats.length && seats.every(s => s.metrics.value !== null)
    ? seats.reduce((sum, s) => sum + s.metrics.value!, cash) : null
  const peak = Math.max(0, ...seats.map(s => Math.abs(s.metrics.daily?.amount ?? 0)))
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
  const visible = seats.filter(({slot, metrics}) =>
    (filter === '全部' || outcome(metrics) === filter) &&
    [slot.label, ...slot.lines.flatMap(l => [l.code, l.name])].some(text => text.toUpperCase().includes(key)))
  const reserveVisible = (filter === '全部' || filter === '待选') &&
    [CHINA_RESERVE.label, ...CHINA_OPTIONS.flatMap(c => [c.code, c.name])].some(text => text.toUpperCase().includes(key))
  return (
    <section className="owner-seats" aria-label="模拟持仓分组">
      <Allocation total={total} />
      <div className="owner-seats__head">
        <h3>当日盈亏贡献</h3>
        <div role="group" aria-label="仓位排序">
          {(Object.keys(seatOrders) as SeatOrder[]).map(k =>
            <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)}>{seatOrders[k]}</button>)}
        </div>
      </div>
      <p className="owner-seats__guide">
        {marks?.hasMark && <time>报价日 {marks.asOf.slice(0,10)} · </time>}
        {OWNER_SLOTS.length + 1} 个仓位 · {OWNER_LINES.length} 只证券 · 1 个待选
        {order === 'drift' && ' · 按实际与目标的偏差绝对值排序，单位为百分点'}
      </p>
      <div className="seats-toolbar">
        <div role="group" aria-label="按当日盈亏筛选仓位">
          {outcomes.map(label => {
            const count = label === '全部' ? seats.length + 1 : label === '待选' ? 1 :
              seats.filter(({ metrics }) => outcome(metrics) === label).length
            return (count > 0 || filter === label) && <button key={label} type="button" data-outcome={label}
              aria-pressed={filter === label} onClick={() => setFilter(label)}>{label} {count}</button>
          })}
        </div>
        <div className="seats-search"><Search aria-hidden="true" size={16} />
          <input type="search" placeholder="仓位、代码或公司" aria-label="搜索模拟持仓" value={query}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
          {query && <button type="button" aria-label="清空仓位搜索" onClick={() => setQuery('')}><X size={16} /></button>}
        </div>
      </div>
      <div className="owner-seats__columns" aria-hidden="true">
        <span>仓位</span><span>{byTier ? '档位 / 目标' : order === 'drift' ? '偏差 / 目标' : '实际 / 目标'}</span><span className="owner-seats__wide">当日盈亏</span><span className="owner-seats__wide">累计盈亏</span>
        <span className="owner-seats__compact">盈亏（美元）</span>
      </div>
      <ol className="owner-seats__grid" aria-label="当日盈亏贡献" ref={list.root} onClickCapture={e => {
        const open = [...e.currentTarget.querySelectorAll<HTMLDetailsElement>('details[open]')].map(el => el.dataset.seat!)
        list.remember(e, { order, filter, query, open })
      }}>
        {visible.map(({ slot: s, metrics }) => (
          <li key={s.label} data-tier={s.tier}>
            <details data-seat={s.label} open={list.view?.open.includes(s.label)}>
              <summary className="summary-plain">
                <span><strong>{s.label}</strong><small>{s.members.map(m => m.code).join(' · ')}</small></span>
                <span>{byTier ? OWNER_TIER_LABEL[s.tier] : metrics.drift === null ? '—' : order === 'drift' ? difference(metrics.drift) : metrics.actualPct + '%'} <small>目标 {s.target}%</small></span>
                <Contribution metrics={metrics} peak={peak} />
                <span className={'owner-seats__long ' + (tone(metrics.cumulative?.amount) ?? '')}>
                  <span className="owner-seats__period">累计</span><ProfitValue profit={metrics.cumulative} />
                </span>
                <ChevronDown aria-hidden="true" size={16} />
              </summary>
              <div className="owner-seats__detail">
                <div>
                  <div className="owner-seats__row">
                    <strong>{s.label}</strong>
                    <small>{OWNER_TIER_LABEL[s.tier]}</small>
                    <b>目标 {s.target}%</b>
                  </div>
                  <div className="owner-seats__row">
                    {s.members.map(m => <span key={m.code}>{asset(linkFor, m.code, m.code)}{m.portion < 100 && ' ' + m.portion + '%'}</span>)}
                    <span className="owner-seats__budget">预算 {money(OWNER_CAPITAL_USD * s.target / 100)}</span>
                  </div>
                  {s.lines.length > 1 && <p>{s.lines.map(l => l.code + ' ' + money(OWNER_CAPITAL_USD * l.target / 100)).join(' · ')}</p>}
                  {marks && s.lines.map(l => (
                    <p className="owner-seats__mark" key={l.code}>
                      <span>{s.lines.length > 1 && l.code + ' · '}{l.shares} {l.kind === 'silver' ? '份' : '股'}</span>
                      <span>报价 ${marks.prices[l.code].toFixed(2)}</span>
                    </p>
                  ))}
                  {s.manualTier != null && s.halfKelly === 0 && <p>手动保留{OWNER_TIER_LABEL[s.tier]} · 模型值 {pct(s.halfKelly)}</p>}
                  {s.label === '白银' && <p>观察金银比反转，提前布局降息周期。</p>}
                </div>
                <SeatMetrics label={s.label} target={s.target} metrics={metrics} />
              </div>
            </details>
          </li>
        ))}
        {reserveVisible && <li className="owner-seats__china" data-tier={CHINA_RESERVE.tier}>
          <details data-seat={CHINA_RESERVE.label} open={list.view?.open.includes(CHINA_RESERVE.label)}>
            <summary className="summary-plain">
              <span><strong>中概股</strong><small>四选一 · 待选</small></span>
              <span>{byTier ? OWNER_TIER_LABEL[CHINA_RESERVE.tier] : order === 'drift' ? '待选' : '0.00%'}<small>目标 {CHINA_RESERVE.target}%</small></span>
              <span>已预留<small>{money(CHINA_RESERVE.budgetUsd)}</small></span>
              <span className="owner-seats__long">未建仓</span>
              <ChevronDown aria-hidden="true" size={16} />
            </summary>
            <div className="owner-seats__detail">
              <div>
                <div className="owner-seats__row"><strong>{CHINA_RESERVE.label}</strong><small>{OWNER_TIER_LABEL[CHINA_RESERVE.tier]}</small><b>预留 {CHINA_RESERVE.target}%</b></div>
                <div className="owner-seats__row">
                  {CHINA_OPTIONS.map(c => <Link key={c.code} to={'/research-notes/' + c.market + '/' + c.code}>{c.name}</Link>)}
                </div>
                <p>四选一 · 待选，预留 {money(CHINA_RESERVE.budgetUsd)} 计入现金。</p>
              </div>
              <SeatMetrics label={CHINA_RESERVE.label} target={CHINA_RESERVE.target} metrics={seatMetrics([], CHINA_RESERVE.target, holdings)} />
            </div>
          </details>
        </li>}
      </ol>
      {!visible.length && !reserveVisible && <p role="status" className="seats-empty">未找到匹配的仓位。
        <button type="button" onClick={() => { setQuery(''); setFilter('全部') }}>重置筛选</button>
      </p>}
      {marks && <p className="owner-seats__quotes">美元报价可能延迟，页面打开时每分钟检查更新。</p>}
      <details className="owner-seats__method">
        <summary>仓位目标与计算口径</summary>
        <p>每仓目标 · {Array.from(new Set([...OWNER_SLOTS.map(s => s.tier), CHINA_RESERVE.tier])).sort().map(t => OWNER_TIER_LABEL[t] + ' ' + TIER_TARGET_PCT[t] + '%').join('　')}</p>
        <p className="owner-seats__note">同档每仓预算相同，代码旁的比例为组内分配。实际占比按各仓当前市值除以组合总市值计算，组合总市值含全部现金。目标偏差为实际占比减去目标占比，单位为百分点。各项占比独立四舍五入，合计可能略有出入。模拟持仓成本 <b>{money(OWNER_CAPITAL_USD - cash)}</b>，现金 <b>{money(cash)}</b>。扣除中概股预留后，可用现金 <b>{money(freeCash)}</b>，占本金 {(freeCash / OWNER_CAPITAL_USD * 100).toFixed(2)}%。</p>
      </details>
    </section>
  )
}

export function OwnerKellyDetails() {
  const { hash, key, pathname, search } = useLocation()
  const navigation = useNavigationType()
  const panel = useRef<HTMLDetailsElement>(null)
  const linked = hash === '#ip-kelly'
  useEffect(() => {
    const el = panel.current
    if (!linked || !el || typeof ResizeObserver === 'undefined') return
    if (navigation === 'POP' && savedScroll(key, pathname + search) !== null) return
    // 上方的估值表、压力测试异步填入后，保持测算表在目录下方。用户接手即停止。
    const observer = new ResizeObserver(() => {
      if (el.open && window.location.hash === hash) el.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    function stop() {
      observer.disconnect()
      window.clearTimeout(timer)
      for (const event of events) window.removeEventListener(event, stop)
    }
    const timer = window.setTimeout(stop, 3000)
    for (const event of events) window.addEventListener(event, stop, { passive: true })
    observer.observe(document.body)
    return stop
  }, [linked, hash, key, pathname, search, navigation])
  return (
    <details ref={panel} id="ip-kelly" open={linked || undefined} className="owner-seats__method">
      <summary>查看各仓胜率、盈亏比与半凯利计算</summary>
      <p>截至 {OWNER_CUTOFF}，最多取 156 个完整周。按复权收盘价计算周收益，排除平周。定制芯片和 AI 云按组内目标比例合成每周收益，每组只算一次。</p>
      <div className="owner-seats__scroll">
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
      <p>数据来自 Yahoo Finance 复权日线。CBRS、MRVL 本次未取得腾讯交叉核对数据。仓位控制中的情景试算独立于本次模拟。</p>
    </details>
  )
}

export function ObservationRoom({ linkFor }: { linkFor: Lookup }) {
  return (
    <aside id="ip-watch" className="owner-seats__watch" aria-label="观察室">
      <div><Binoculars size={17} aria-hidden="true" /><strong>观察室</strong><small>不计入仓位、收益和风险</small></div>
      <div>{OBSERVATION_ROOM.map(l => <span key={l.code}>{asset(linkFor, l.code, l.code + ' ' + l.name)}<ArrowUpRight size={13} aria-hidden="true" /></span>)}</div>
    </aside>
  )
}
