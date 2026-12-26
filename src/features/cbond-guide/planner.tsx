import { beijingTime, bondRisk } from './model'
import { useEffect, useState } from 'react'
import { readCapital } from '../investment-plan/domesticProgress'
import { domesticAmounts, parseCapital } from '../investment-plan/ownerPlanDomestic'
import { allocate, FEES, MAX_FUNDS, memberChanges, rebalance, toCents, type Fee } from './allocation'
import { Checklist, dateLabel, money, pct, SMALL_BUDGET_NOTE, type ChecklistRow } from './parts'
import type { Alerts, Bond } from './types'

type Mode = 'first' | 'existing'
/** capital 没填过就不存：默认值跟着「我的策略」的总本金走 */
type Settings = { version: 1; mode: Mode; capital?: number; fee: Fee }
const STORAGE = 'cbond-guide:settings'
const DEFAULT: Settings = { version: 1, mode: 'first', fee: 'w1min1' }
const FALLBACK_CAPITAL = 50000

/** 按方案可转债只用总本金的一部分；没填过总本金时用 5 万 */
function defaultCapital() {
  const total = parseCapital(readCapital() ?? '')
  return { total, capital: total === null ? FALLBACK_CAPITAL : domesticAmounts(1, total).cbond }
}

function readSettings(): Settings {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as Partial<Settings> | null
    if (value?.version === 1 && (value.mode === 'first' || value.mode === 'existing')
      && (value.capital === undefined || typeof value.capital === 'number' && validFunds(value.capital))
      && (value.fee === 'w1min1' || value.fee === 'w2min5')) return value as Settings
  } catch {
    // Storage can be unavailable in a private or embedded browser.
  }
  return DEFAULT
}

function validFunds(value: number) {
  return Number.isFinite(value) && toCents(value) > 0 && value <= MAX_FUNDS
}

export function usePlannerSettings() {
  const [settings, setSettings] = useState(readSettings)
  useEffect(() => {
    try { localStorage.setItem(STORAGE, JSON.stringify(settings)) } catch {
      // React state still holds the settings for this visit.
    }
  }, [settings])
  return [settings, setSettings] as const
}

type Props = {
  settings: Settings
  onSettings: (settings: Settings) => void
  holdings: Bond[]
  pending: Bond[]
  holdingRank: string | null
  inWindow: boolean
  holding: boolean
  mayJoin: boolean
  nextExecution: string | null
  alerts: Alerts | null
  globallyBlocked: boolean
  unknown: Set<string>
  close: string
  now: Date
}

function allocationWarning(result: ReturnType<typeof allocate>, count: number) {
  if (result.reason === 'short') return (
    <p className="cg-warning" role="status">
      这笔钱凑不齐 {count} 只，先不买，放货币基金。最少约要 {Math.ceil(result.minimum / 100).toLocaleString('zh-CN')} 元。
    </p>
  )
  if (result.reason === 'no-price') return <p className="cg-warning" role="status">有可买转债缺少有效报价，本次暂不计算张数。</p>
  if (result.reason === 'no-candidates') return <p className="cg-warning" role="status">暂无可核实的买入对象，先保留现金。</p>
  return null
}

export function PositionPlanner(props: Props) {
  const { settings, onSettings, holdings, pending, holdingRank, inWindow, holding, mayJoin, nextExecution, alerts, globallyBlocked, unknown, close, now } = props
  const [fallback] = useState(defaultCapital)
  const [capital, setCapital] = useState(String(settings.capital ?? fallback.capital))
  const fromPlan = settings.capital === undefined && fallback.total !== null && capital === String(fallback.capital)
  const [entry, setEntry] = useState<'wait' | 'join'>('wait')
  const [cash, setCash] = useState('')
  const [positions, setPositions] = useState<Record<string, string>>({})
  const first = settings.mode === 'first'
  const midway = first && holding && mayJoin && entry === 'join'
  const target = pending.length ? pending : holdings
  const hasTarget = inWindow || midway
  const union = new Map(holdings.map(bond => [bond.code, bond]))
  pending.forEach(bond => union.set(bond.code, bond))
  const allBonds = [...union.values()]
  const capitalValue = Number(capital)
  const cashValue = Number(cash)
  const positionsReady = cash.trim() !== '' && Number.isFinite(cashValue) && cashValue >= 0 && cashValue <= MAX_FUNDS
    && allBonds.length > 0 && allBonds.every(({ code }) => positions[code]?.trim() && /^\d+$/.test(positions[code]) && Number(positions[code]) <= MAX_FUNDS)
  const available = first ? validFunds(capitalValue) : positionsReady
  const riskOf = (bond: Bond) => bondRisk(bond, alerts, globallyBlocked, unknown)
  const candidates = target.map(bond => ({ ...bond, blocked: Boolean(riskOf(bond)) }))
  const planned = first && hasTarget && available && !globallyBlocked ? allocate(candidates, toCents(capitalValue), settings.fee) : null
  const actual = !first && inWindow && positionsReady && !globallyBlocked
    ? rebalance(candidates, allBonds.map(b => ({ ...b, blocked: Boolean(riskOf(b)), exit: alerts?.bonds[b.code]?.status === 'alert' })), Object.fromEntries(allBonds.map(({ code }) => [code, Number(positions[code])])), toCents(cashValue), settings.fee)
    : null
  const result = planned ?? actual
  // 不在换仓日也要先说清钱够不够
  const fit = first && available && target.length ? planned ?? allocate(target, toCents(capitalValue), settings.fee) : null
  const short = fit?.reason === 'short'
  const orders = new Map([...(actual?.sells ?? []), ...(actual?.buys ?? [])].map(order => [order.code, order]))
  const targets = new Map(result?.targets.map(row => [row.code, row]))
  const changes = memberChanges(holdings.map(b => b.code), pending.map(b => b.code))
  const budget = planned ? toCents(capitalValue) : 0
  function withStop<T extends Bond>(bond: T): T & { stoppedOn?: string } {
    const last = alerts?.bonds[bond.code]?.lastTradeDate
    return last && now.getTime() >= beijingTime(last, '15:00') ? { ...bond, stoppedOn: last } : bond
  }
  function rowOf(source: Bond, label: string): ChecklistRow {
    const bond = withStop(source)
    const risk = riskOf(bond)
    const order = orders.get(bond.code)
    const desired = targets.get(bond.code)
    if (risk && order?.action !== 'sell') return { ...bond, ...risk }
    const personalTarget = actual && !actual.cashShortfall && desired
      ? { targetShares: desired.shares, weight: desired.amount / actual.portfolio }
      : {}
    if (order) return {
      ...bond, ...personalTarget, label: order.action === 'sell' ? '卖出' : '买入',
      tone: 'action', shares: order.shares, amount: order.action === 'sell' ? Math.max(0, order.amount - order.fee) : order.amount + order.fee,
    }
    if (planned && desired) return { ...bond, label: '目标张数', tone: 'action', shares: desired.shares, amount: desired.amount + desired.fee, weight: desired.amount / budget }
    return { ...bond, ...personalTarget, label }
  }

  const exits = new Set(changes.exit)
  const entrants = new Set(changes.enter)
  const groups = !first && pending.length
    ? [
        { title: '卖出 / 退出名单', rows: allBonds.filter(b => orders.get(b.code)?.action === 'sell' || exits.has(b.code)).map(b => rowOf(b, exits.has(b.code) ? '退出' : '续持（可能补减）')) },
        { title: '买入 / 新入名单', rows: target.filter(b => orders.get(b.code)?.action === 'buy' || (entrants.has(b.code) && !orders.has(b.code))).map(b => rowOf(b, '新入')) },
        { title: '续持', rows: target.filter(b => !entrants.has(b.code) && !orders.has(b.code)).map(b => rowOf(b, '续持（可能补减）')) },
      ]
    : [{ title: result && !result.reason ? '目标张数表' : pending.length ? '待执行名单预览' : '上期模型持仓预览', rows: target.map(b => rowOf(b, '预览')) }]
  const priced = target.filter(b => b.price && b.priceDate)
  const latest = priced.reduce((date, b) => b.priceDate! > date ? b.priceDate! : date, '')
  const stalePrices = latest && latest < close

  return (
    <>
      <section className="cg-panel" aria-labelledby="cg-situation">
        <h2 id="cg-situation">你的情况</h2>
        <div className="cg-controls" aria-label="配置模式" role="group">
          <button type="button" aria-pressed={first} onClick={() => onSettings({ ...settings, mode: 'first' })}>第一次买</button>
          <button type="button" aria-pressed={!first} onClick={() => onSettings({ ...settings, mode: 'existing' })}>我已经有仓位</button>
        </div>
        <div className="cg-inputs">
          {first
            ? <label>专项资金（元）<input type="number" inputMode="decimal" min=".01" max={MAX_FUNDS} step=".01" value={capital} onChange={e => {
              setCapital(e.target.value)
              if (validFunds(Number(e.target.value))) onSettings({ ...settings, capital: Number(e.target.value) })
            }} /></label>
            : <label>可用现金（元）<input type="number" inputMode="decimal" min="0" max={MAX_FUNDS} step=".01" value={cash} onChange={e => setCash(e.target.value)} /></label>}
          <label>单笔佣金<select value={settings.fee} onChange={e => onSettings({ ...settings, fee: e.target.value === 'w2min5' ? 'w2min5' : 'w1min1' })}>
            <option value="w1min1">{FEES.w1min1.label}</option><option value="w2min5">{FEES.w2min5.label}</option>
          </select></label>
        </div>
        {first && fromPlan && <p className="cg-meta">按你填的总本金 {fallback.total! / 10_000} 万的 10% 算。</p>}
        {first && !available && <p role="status">请输入 0.01 元至 1 亿元的专项资金。</p>}
        {fit && allocationWarning(fit, target.length)}
        {first && available && !short && capitalValue < FALLBACK_CAPITAL && <p className="cg-meta">{SMALL_BUDGET_NOTE}</p>}
        {first && holding && nextExecution && <>
          <div className="cg-controls cg-start" role="group" aria-label="开始时间">
            <button type="button" aria-pressed={entry === 'wait'} onClick={() => setEntry('wait')}>等下次调仓日一起开始（推荐）</button>
            <button type="button" disabled={!mayJoin} aria-pressed={entry === 'join' && mayJoin} onClick={() => setEntry('join')}>现在就开始</button>
          </div>
          <p>下次调仓日为 {dateLabel(nextExecution)}。</p>
          {midway && <p>中途加入：持仓与规则相同，权重与模型略有差别。只换算上期模型持仓中已核查且无风险提示的转债。</p>}
        </>}
        {!first && <>
          <p>先卖后买。卖出未成交的钱不计入可用现金；根据券商成交回报更新张数和可用现金。数量按整手换算，零张也请填 0。</p>
          {allBonds.length > 0 && <details className="cg-details">
            <summary>填写实际持仓</summary>
            <div className="cg-positions">{allBonds.map(bond => (
              <label key={bond.code}>{bond.name}（{bond.code}）实际张数
                <input type="number" inputMode="numeric" min="0" max={MAX_FUNDS} step="1" value={positions[bond.code] ?? ''}
                  onChange={e => setPositions({ ...positions, [bond.code]: e.target.value })} />
              </label>
            ))}</div>
          </details>}
        </>}
      </section>

      <section className="cg-panel" aria-labelledby="cg-checklist">
        <h2 id="cg-checklist">清单</h2>
        {pending.length > 0 && holdings.length > 0 && <details className="cg-details">
          <summary>上期模型持仓{holdingRank && `（${dateLabel(holdingRank)} 排序）`}</summary>
          <Checklist title="上期模型持仓" rows={holdings.map(b => ({ ...withStop(b), ...(riskOf(b) ?? { label: '模型持仓' }) }))} />
        </details>}
        {pending.length === 0 && holdingRank && <p>上期模型持仓来自 {dateLabel(holdingRank)} 的名单。</p>}
        {pending.length > 0 && <p>待执行名单来自 {dateLabel(pending[0].priceDate!)} 的排序。</p>}
        {stalePrices && <p className="cg-warning">价格是 {dateLabel(latest)} 收盘参考，下单前看券商实时价。</p>}
        {hasTarget && candidates.some(b => b.blocked) && <p>有风险或待核实的份额留现金，名单名次保持原样。</p>}
        {hasTarget && target.length > 0 && target.length < 20 && <p>本名单有 {target.length} 只，按名单份数换算。</p>}
        {!first && inWindow && !positionsReady && <p>填完每只实际张数和可用现金后，才会换算个人调仓数量。</p>}
        {result && !fit && allocationWarning(result, target.length)}
        {planned && !planned.reason && <p className="cg-cash">剩余现金 <strong>{money(planned.cash)}</strong>，占 {pct(planned.cash / budget)}。下方金额已计入估算佣金。</p>}
        {actual && !actual.reason && <p className="cg-cash">
          {actual.cashShortfall > 0
            ? `按现有可用现金还差 ${money(actual.cashShortfall)}。请先确认卖出成交，再更新数据换算买入。`
            : `买入后可用现金 ${money(actual.cash)}，占当前估算资金 ${pct(actual.cash / actual.portfolio)}。卖出金额已扣、买入金额已含估算佣金。`}
        </p>}
        {target.length === 0 && <p>目前没有可预览的名单。</p>}
        {groups.map(group => <Checklist key={group.title} title={group.title} rows={group.rows} limit={group.title === '续持' ? 0 : 3} />)}
      </section>
    </>
  )
}
