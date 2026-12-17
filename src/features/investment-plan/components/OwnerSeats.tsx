import { sumProfit, type ProfitRow } from '../ownerProfit'
import { ProfitValue } from './ProfitValue'
import { tone, usd } from './profitFormat'
import type { OwnerMarks } from '../ownerMarks'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Binoculars } from 'lucide-react'
import { CHINA_RESERVE, CHINA_OPTIONS, OBSERVATION_ROOM, OWNER_CAPITAL_USD, OWNER_CASH_USD, OWNER_CUTOFF, OWNER_LINES, OWNER_SLOTS, OWNER_TIER_LABEL } from '../ownerPortfolio'
import { TIER_TARGET_PCT } from '../ownerKelly'
import '../../../styles/owner-seats.css'

const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: Math.round(n * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })
const pct = (n: number) => (n * 100).toFixed(1) + '%'
type Lookup = (code: string) => { href: string; title: string } | null

function SeatMetrics({ label, target, codes, holdings }: { label: string; target: number; codes: string[]; holdings: ProfitRow[] }) {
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
          <div><dt>今日盈亏</dt><dd className={tone(daily?.amount)}><ProfitValue profit={daily} /></dd></div>
          <div><dt>累计盈亏</dt><dd className={tone(cumulative?.amount)}><ProfitValue profit={cumulative} /></dd></div>
        </dl>
      )}
    </div>
  )
}

export function OwnerSeats({ linkFor, marks, holdings }: { linkFor: Lookup; marks?: OwnerMarks; holdings: ProfitRow[] }) {
  function asset(code: string, label: string) {
    if (code === 'SLV') return <a href="https://www.ishares.com/us/products/239855/ishares-silver-trust-fund" target="_blank" rel="noopener noreferrer" title="查看 iShares 白银信托">{label}</a>
    const link = linkFor(code)
    return link ? <Link to={link.href} title={link.title}>{label}</Link> : <span>{label}</span>
  }
  const cash = Number(OWNER_CASH_USD)
  const invested = OWNER_SLOTS.reduce((sum, s) => sum + s.target, 0)
  const freeTarget = 100 - invested - CHINA_RESERVE.target
  const freeCash = cash - CHINA_RESERVE.budgetUsd
  return (
    <section className="owner-seats" aria-label="模拟持仓分组">
      <div className="owner-seats__head">
        <h3>{OWNER_SLOTS.length + 1} 个仓位</h3>
        <span>{OWNER_SLOTS.length} 个已配置 · {OWNER_LINES.length} 只证券 · 1 个待选</span>
      </div>
      <p className="owner-seats__guide">每仓目标 · {Array.from(new Set([...OWNER_SLOTS.map(s => s.tier), CHINA_RESERVE.tier])).sort().map(t => OWNER_TIER_LABEL[t] + ' ' + TIER_TARGET_PCT[t] + '%').join('　')}</p>
      <div className="owner-seats__allocation" aria-label="目标分配" role="group">
        <span>已配置 <b>{invested}%</b></span>
        <span>中概股预留 <b>{CHINA_RESERVE.target}%</b></span>
        <span>剩余现金 <b>{freeTarget}%</b></span>
      </div>
      {marks && <p className="owner-seats__quotes">美元报价可能延迟，页面打开时每分钟检查更新。</p>}
      <ol className="owner-seats__grid">
        {OWNER_SLOTS.map(s => (
          <li key={s.label} data-tier={s.tier}>
            <div className="owner-seats__row">
              <strong>{s.label}</strong>
              <small>{OWNER_TIER_LABEL[s.tier]}</small>
              <b>目标 {s.target}%</b>
            </div>
            <div className="owner-seats__row">
              {s.members.map(m => <span key={m.code}>{asset(m.code, m.code)}{m.portion < 100 && ' ' + m.portion + '%'}</span>)}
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
            <SeatMetrics label={s.label} target={s.target} codes={s.lines.map(l => l.code)} holdings={holdings} />
          </li>
        ))}
        <li className="owner-seats__china" data-tier={CHINA_RESERVE.tier}>
          <div className="owner-seats__row"><strong>{CHINA_RESERVE.label}</strong><small>{OWNER_TIER_LABEL[CHINA_RESERVE.tier]}</small><b>预留 {CHINA_RESERVE.target}%</b></div>
          <div className="owner-seats__row">
            {CHINA_OPTIONS.map(c => <Link key={c.code} to={'/research-notes/' + c.market + '/' + c.code}>{c.name}</Link>)}
          </div>
          <p>四选一 · 待选，预留 {money(CHINA_RESERVE.budgetUsd)} 计入现金。</p>
          <SeatMetrics label={CHINA_RESERVE.label} target={CHINA_RESERVE.target} codes={[]} holdings={holdings} />
        </li>
      </ol>
      <p className="owner-seats__note">同档每仓预算相同，代码旁的比例为组内分配。实际占比按各仓当前市值除以组合总市值计算，组合总市值含全部现金。目标偏差为实际占比减去目标占比，单位为百分点。模拟持仓成本 <b>{money(OWNER_CAPITAL_USD - cash)}</b>，现金 <b>{money(cash)}</b>。扣除中概股预留后，可用现金 <b>{money(freeCash)}</b>，占本金 {(freeCash / OWNER_CAPITAL_USD * 100).toFixed(2)}%。</p>
      <details className="owner-seats__method">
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
        <p>数据来自 Yahoo Finance 复权日线。CBRS、MRVL 本次未取得腾讯交叉核对数据。下方的情景试算独立于本次模拟。</p>
      </details>
      <aside className="owner-seats__watch" aria-label="观察室">
        <div><Binoculars size={17} aria-hidden="true" /><strong>观察室</strong><small>不计入仓位、收益和风险</small></div>
        <div>{OBSERVATION_ROOM.map(l => <span key={l.code}>{asset(l.code, l.code + ' ' + l.name)}<ArrowUpRight size={13} aria-hidden="true" /></span>)}</div>
      </aside>
    </section>
  )
}
