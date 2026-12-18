import { useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { money } from './book'
import type { Ledger, Position, Report } from './types'
import './positions.css'

export const sign = (value: bigint | null) => !value ? '' : value > 0n ? 'ra-profit' : 'ra-loss'

function weight(value: bigint | null, total?: bigint) {
  if (value === null || !total || total < 0n) return null
  return Number((value * 10000n + total / 2n) / total) / 100
}

function PositionLine({ p, total, onJournal }: { p: Position; total?: bigint; onJournal: (position: Position) => void }) {
  const share = weight(p.valueCny, total)
  const parts = [
    ['已实现', p.realized], ['未实现', p.unrealized], ['分红', p.dividends],
    ['汇兑', p.fx], ['手续费', -p.fees], ['税费', -p.taxes],
  ] as const
  return <details className="ra-position">
    <summary className="summary-plain">
      <span className="ra-security"><b>{p.symbol}</b> <small>{p.currency}</small></span>
      <span className="ra-shares">{p.shares === '0' ? '已清仓' : p.shares + ' 份'}</span>
      <span className="ra-market-value">{p.valueCny === null
        ? <em>{p.value === null ? '待估值' : '待补汇率'}</em> : money(p.valueCny)}</span>
      <span className="ra-weight">{share === null ? '—' : <>
        <svg aria-hidden="true"><rect width={share + '%'} height="100%" /></svg>{share.toFixed(2)}%
      </>}</span>
      <b className={'ra-net ' + sign(p.profit)}>{money(p.profit, true)}</b>
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <div className="ra-position-body">
      <p><span>剩余份额 {p.shares}</span><span>成本（{p.currency}）{money(p.cost)}</span><span>市值（{p.currency}）{money(p.value)}</span></p>
      <dl>{parts.map(([key, n]) => <div key={key}>
        <dt>{key}</dt><dd className={sign(n)}>{money(n, true)}</dd>
      </div>)}</dl>
      <button type="button" className="ra-text ra-related" onClick={() => onJournal(p)}>查看 {p.symbol} 的流水 →</button>
    </div>
  </details>
}

const filters = ['全部', '持有中', '已清仓', '盈利', '亏损', '待补数据'] as const
type Filter = typeof filters[number]
function matches(p: Position, filter: Filter) {
  if (filter === '持有中') return p.shares !== '0'
  if (filter === '已清仓') return p.shares === '0'
  if (filter === '盈利') return p.profit !== null && p.profit > 0n
  if (filter === '亏损') return p.profit !== null && p.profit < 0n
  if (filter === '待补数据') return p.valueCny === null
  return true
}

export function Positions({ report, ledger, onJournal }: { report: Report; ledger: Ledger; onJournal: (position: Position) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('全部')
  const [order, setOrder] = useState('value')
  const { positions, totals } = report
  const allocation = totals && weight(totals.securities, totals.ending)
  const key = query.trim().toUpperCase()
  const shown = positions.filter(p => matches(p, filter) && (p.symbol.toUpperCase().includes(key) || p.currency.includes(key)))
  shown.sort((a,b) => {
    const x = order === 'value' ? a.valueCny : a.profit
    const y = order === 'value' ? b.valueCny : b.profit
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return (x < y ? 1 : x > y ? -1 : 0) * (order === 'loss' ? -1 : 1)
  })
  return <section className="ra-box ra-positions" id="positions" aria-labelledby="ra-holdings-title">
    <div className="ra-line">
      <h2 id="ra-holdings-title">我的持仓</h2>
      <small>估值日 {ledger.asOf} · 人民币元</small>
    </div>
    {allocation !== null && totals && <div className="ra-allocation">
      <div className="ra-line">
        <span>证券 <b>{allocation.toFixed(2)}%</b></span>
        <span>现金 <b>{(100 - allocation).toFixed(2)}%</b></span>
      </div>
      <svg aria-hidden="true"><rect width={allocation + '%'} height="100%" /></svg>
    </div>}
    <div className="ra-cash">{report.cash.map(c => <div key={c.currency}>
      <b>{c.currency} {money(c.balance)}</b>
      <span>折合 ¥{money(c.valueCny)}{c.currency !== 'CNY' && ledger.rates[c.currency] && ' · 汇率 ' + ledger.rates[c.currency]}</span>
    </div>)}</div>
    {!positions.length ? <p className="ra-muted">目前只有现金流水，录入买入或期初持仓后可查看证券明细。</p> : <>
      <div className="ra-holding-tools">
        <div role="group" aria-label="按持仓状态筛选">{filters.map(f => {
          const count = positions.filter(p => matches(p, f)).length
          return (f === filter || (count > 0 && (f !== '持有中' || count < positions.length))) && <button type="button" key={f} aria-pressed={filter === f}
            data-outcome={f} data-missing={f === '待补数据'} onClick={() => setFilter(f)}>{f} {count}</button>
        })}</div>
        <div className="ra-find"><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="搜索持仓代码或币种" placeholder="代码或币种" value={query}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }}/>
          {query && <button type="button" aria-label="清空持仓搜索" onClick={() => setQuery('')}><X size={15}/></button>}
        </div>
        <select aria-label="持仓排序" value={order} onChange={e => setOrder(e.target.value)}>
          <option value="value">市值从高到低</option><option value="profit">盈利优先</option><option value="loss">亏损优先</option>
        </select>
      </div>
      <div role="region" aria-label="按证券查看收益">
        <div className="ra-position-labels" aria-hidden="true">
          <span>证券</span><span className="ra-shares">剩余份额</span><span>折合市值</span><span className="ra-weight">占总资产</span><span>净收益</span>
        </div>
        {shown.map(p => <PositionLine key={p.currency + ':' + p.symbol} p={p} total={totals?.ending} onJournal={onJournal} />)}
        {!shown.length && <p role="status" className="ra-no-position">没有匹配的证券。<button className="ra-text" onClick={() => {
          setQuery(''); setFilter('全部')
        }}>重置筛选</button></p>}
      </div>
      <p className="ra-muted">展开查看原币成本、盈亏和税费。筛选不影响总额和占比。</p>
      <details className="ra-help"><summary>证券净收益怎么算？</summary>
        <p>成本为剩余份额的原币本金。单只证券只扣随该证券流水记录的费用和税款，另记的账单费用、现金汇兑和换汇差额计入账户总收益。</p>
      </details>
    </>}
  </section>
}
