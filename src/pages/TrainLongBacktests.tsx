import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold, { openFold } from '../components/PlainFold'
import SmartLink from '../components/SmartLink'
import { Page } from '../components/ui/Page'
import { TableWrap } from '../components/ui/TableWrap'
import PlanCards from '../features/train-backtests/PlanCards'
import results from '../../docs/research/train-long-backtests/results.json'
import '../styles/train-long-backtests.css'

const plans = {
  hs: { name: '沪深 300 择时', rule: '风格比值站上 20 日线时承接 MACD 金叉，死叉卖出' },
  cyb: { name: '创业板择时（Y1）', rule: '牛市金叉或满足 KD10 条件时买入，死叉或熊市收盘低于 10 日线时卖出' },
  macd: { name: '纯 MACD', rule: 'MACD 金叉买入，死叉卖出' },
} as const
type Plan = keyof typeof plans
type Study = Plan | 'grid'
type Kind = 'etf' | 'index'
type Item = typeof results.items[number]
type WindowResult = Item['results'][keyof Item['results']]
const planKeys = Object.keys(plans) as Plan[]
const missing: { code: string }[] = results.missing
const percent = (n: number | null | undefined) => n == null ? '—' : `${(n * 100).toFixed(1)}%`
const amount = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export default function TrainLongBacktests(): JSX.Element {
  const [kind, setKind] = useState<Kind>('etf')
  const [params, setParams] = useSearchParams()
  const window = results.windows.find(x => x.id === params.get('window')) ?? results.windows[0]
  const windowId = window.id as keyof Item['results']
  const fullOnly = params.get('coverage') === 'full'
  const updateFilter = (key: string, value: string) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (value) next.set(key, value)
    else next.delete(key)
    return next
  }, { replace: true })
  const [plan, setPlan] = useState<Study>('hs')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState('')
  const cohort = results.items.filter(item => item.kind === kind)
  const rows = cohort.filter(item => `${item.code} ${item.name}`.toLowerCase().includes(query.trim().toLowerCase()))
  const coversWindow = (r: { from: string; to: string } | null) =>
    r && (!fullOnly || windowId === 'all' || (r.from <= window.firstSession && r.to >= window.lastSession))
  const visible = rows.filter(item => coversWindow(item.results[windowId][plan]))
  const selected = visible.find(item => item.code === chosen) ?? visible.find(item => item.code === (kind === 'etf' ? '510300' : '000300')) ?? visible[0]
  const grid = plan === 'grid'
  const summary = planKeys.map(key => {
    const samples = cohort.flatMap(item => {
      const r = item.results[windowId][key]
      return r && coversWindow(r) && r.cagr !== null && r.holdCagr !== null ? [{ ...r, cagr: r.cagr, holdCagr: r.holdCagr }] : []
    })
    return {
      key, n: samples.length,
      annual: median(samples.map(r => r.cagr)), hold: median(samples.map(r => r.holdCagr)),
      dd: median(samples.map(r => r.mdd)), holdDd: median(samples.map(r => r.holdMdd)),
      better: samples.filter(r => r.cagr > r.holdCagr).length,
      both: samples.filter(r => r.cagr > r.holdCagr && r.mdd > r.holdMdd).length,
      years: median(samples.map(r => r.years)),
    }
  })
  const tested = summary.filter(s => s.n > 0)
  const moreCount = tested.filter(s => s.annual! > s.hold!).length
  const shallowCount = tested.filter(s => s.dd! > s.holdDd!).length
  const kindName = kind === 'etf' ? '场内基金' : '指数'
  const showDetail = (key: Plan) => {
    setPlan(key)
    openFold('train-results')
    document.getElementById('train-results')?.scrollIntoView?.()
  }
  const changeKind = (next: Kind) => {
    setKind(next)
    if (next === 'index' && grid) setPlan('hs')
  }

  return (
    <Page className="train-long">
      <h1>Train 策略长历史回测</h1>
      <PlainCard testId="train-card" title="这是历史测试，照着做不保证赚钱"
        action={tested.length
          ? `不用照着买卖。三种买卖规则里，${moreCount} 种比一直拿着赚得多，${shallowCount} 种中途跌得更浅（都按排在中间的那只${kindName}算）。`
          : '不用照着买卖。现在选的年代样本不够，算不出结果。'}
        rows={summary.map(s => ({
          id: s.key, label: plans[s.key].name, tone: 'mid' as const,
          word: s.n ? `一年约 ${percent(s.annual)}（拿着 ${percent(s.hold)}），最多跌过 ${percent(Math.abs(s.dd!))}（拿着 ${percent(Math.abs(s.holdDd!))}）` : '样本不够',
        }))}
        note={`按「${window.label}」的${kindName}算，行情截至 ${results.end}。`} />

      <PlainFold id="train-about" title="这页测的是什么" plain="同一套买卖规则，拿更早年代的行情再算一遍。">
        <header className="train-long__intro">
          <p>同一套 Train 波段规则，分别在 ETF 等场内基金的真实交易历史和更早的指数行情上复算。对比一直持有，查看换一个年代后收益和回撤如何变化。</p>
          <div className="train-long__meta">
            <span>行情截至 {results.end}</span>
            <span>{results.items.filter(r => r.kind === 'etf').length} 只场内基金</span>
            <span>{results.items.filter(r => r.kind === 'index').length} 个指数</span>
            <SmartLink to="/train/">打开原 Train 策略</SmartLink>
          </div>
        </header>
      </PlainFold>

      <PlainFold id="train-summary" title="波段方案总览" plain={tested.length ? `${tested.map(s => `${plans[s.key].name}：${s.better} / ${s.n} 只比拿着赚得多`).join('；')}。` : '这个年代样本不够。'}>
        {windowId !== 'all' && <label>
          <input type="checkbox" checked={fullOnly} onChange={e => updateFilter('coverage', e.target.checked ? 'full' : '')} /> 只看覆盖整个窗口的标的
        </label>}
        <p className="train-long__note">{window.from} 至 {window.to}。年化统计仅含满足最短年化样本要求的标的，实际覆盖年数取中位数。勾选完整窗口后，只计首个交易日已可回测且持续至最后交易日的标的。</p>
        <div className="train-long__summary">
          {summary.map(s => <article className="train-long__panel" key={s.key}>
            <h3>{plans[s.key].name}</h3>
            <p>{plans[s.key].rule}</p>
            <dl>
              <div><dt>年化中位数</dt><dd>{percent(s.annual)} <small>持有 {percent(s.hold)}</small></dd></div>
              <div><dt>最大回撤中位数</dt><dd>{percent(s.dd)} <small>持有 {percent(s.holdDd)}</small></dd></div>
            </dl>
            <p>{s.n ? `${s.better} / ${s.n} 年化高于持有 · 覆盖中位 ${s.years?.toFixed(1)} 年` : '该窗口缺少可年化样本'}</p>
            {s.n > 0 && <p>{s.both} / {s.n} 同时做到年化更高、回撤更浅</p>}
            <button type="button" aria-pressed={plan === s.key} onClick={() => showDetail(s.key)} aria-label={`查看${plans[s.key].name}明细`}>查看标的明细</button>
          </article>)}
        </div>
      </PlainFold>

      <PlainFold id="train-results" title={`${grid ? '网格参数模拟' : plans[plan].name} · 标的明细`} plain={`换年代、换基金或指数、按名称查，都在这里。现在有 ${visible.length} 个结果。`}>
        <div className="train-long__filters">
          <label>行情样本
            <select value={kind} onChange={e => changeKind(e.target.value as Kind)}>
              <option value="etf">ETF / 场内基金实际行情</option>
              <option value="index">指数扩展历史</option>
            </select>
          </label>
          <label>回测窗口
            <select value={windowId} onChange={e => updateFilter('window', e.target.value === 'all' ? '' : e.target.value)}>
              {results.windows.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </label>
          <label>标的明细
            <select value={plan} onChange={e => setPlan(e.target.value as Study)}>
              {planKeys.map(key => <option key={key} value={key}>{plans[key].name}</option>)}
              {kind === 'etf' && <option value="grid">网格参数模拟</option>}
            </select>
          </label>
          <label>筛选标的
            <input type="search" value={query} placeholder="名称或代码" onChange={e => setQuery(e.target.value)} />
          </label>
        </div>
        <p className="train-long__note">
          {grid
            ? '每段从首日建仓，模拟价格归一到 4 元，初始投入 1 万元、每格 1,000 元，步长 0.10 元，反弹与回落各 0.02 元。峰值占用本金会随补仓变化，持有对照仅使用初始份额。'
            : '每一行使用该方案的实际起止日，同期持有从第二根日线开盘买入，按同样的费用结算。点击标的名称，在下方查看三个方案的全期指标与年度表现。'}
          {' '}当前 {visible.length} / {rows.length} 个标的有结果。
        </p>
        {visible.length ? (
          <TableWrap label={grid ? '网格回测结果' : '波段回测结果'} stickyHeader stickyFirst maxHeight={560}>
            <table className="ui-table train-long__table">
              <thead><tr>
                <th scope="col">标的</th><th scope="col">实际回测区间</th>
                {grid ? <><th scope="col">网格盈亏</th><th scope="col">持有盈亏</th><th scope="col">峰值占用本金</th><th scope="col">买入 / 卖出</th></>
                  : <><th scope="col">年化 · 方案 / 持有</th><th scope="col">回撤 · 方案 / 持有</th><th scope="col">累计 · 方案 / 持有</th><th scope="col">平仓笔数</th></>}
              </tr></thead>
              <tbody>{visible.map(item => (
                <ResultRow key={item.code} item={item} result={item.results[windowId]} plan={plan} onSelect={() => setChosen(item.code)} selected={selected?.code === item.code} />
              ))}</tbody>
            </table>
          </TableWrap>
        ) : <p role="status">当前筛选条件下没有可用回测。可调整窗口、覆盖要求或标的筛选。</p>}
      </PlainFold>

      {selected && !grid && visible.length > 0 && (
        <PlainFold id="train-plan" title={`单只细看：${selected.name}`} plain="在「标的明细」里点名称可以换一只，这里看它三种规则和每一年。">
        <PlanCards
          code={selected.code}
          name={selected.name}
          plans={planKeys.map(key => ({ key, name: plans[key].name, rule: plans[key].rule }))}
          stats={selected.results[windowId]}
          windowLabel={window.label}
          end={results.end}
        />
        </PlainFold>
      )}

      <details className="train-long__yearly">
        <summary>数据与执行口径</summary>
        <ul>
          <li>场内基金按分红比例复权（东方财富不复权 + 分红送配表），历史从各自首根可用日线开始。沪深 300 价格指数和红利 ETF 的比值自 {results.coverage.etf.hs} 可用，创业板 ETF 和红利 ETF 的比值自 {results.coverage.etf.cyb} 可用。</li>
          <li>指数使用中证官网及东方财富的价格 OHLC。择时用沪深 300 或创业板指除以上证红利指数，两个比值的有效起点分别为 {results.coverage.index.hs} 和 {results.coverage.index.cyb}。这是指数代理对照，使用较早的回填指数时无法还原当年的 ETF 成交。</li>
          <li>波段沿用 Train 的 {results.params.warmup} 根预热、次日开盘买入、死叉当日收盘卖出及买入日顺延规则。单边费率 {percent(results.params.cost)}，期末按收盘结算，包含未自然平仓头寸的价值。逐年结果各自重启，与全期净值的分年收益口径不同。</li>
          <li>网格沿用 Train 的日线模拟、固定每格预算、整手和费用约束。模拟价格与参数为统一研究口径，峰值占用用于显示各标的资金需求。</li>
          {missing.length > 0 && <li>缺少行情：{missing.map(item => item.code).join('、')}。</li>}
        </ul>
        <p><SmartLink to="/invest/strategy-lab#lab-etf-timing-periods">查看先前分时段研究 L‑063</SmartLink></p>
      </details>
    </Page>
  )
}

function ResultRow({ item, result, plan, onSelect, selected }: {
  item: Item; result: WindowResult; plan: Study; onSelect: () => void; selected: boolean
}) {
  const grid = plan === 'grid' ? result.grid : null
  const wave = plan === 'grid' ? null : result[plan]
  if (!grid && !wave) return null
  const dates = grid ?? wave!
  return <tr>
    <th scope="row">{plan === 'grid' ? item.name : <button type="button" aria-pressed={selected} onClick={onSelect}>{item.name}</button>} <small>{item.code}</small></th>
    <td>{dates.from} 至 {dates.to}</td>
    {grid && <><td>{amount(grid.pnl)} 元</td><td>{amount(grid.holdPnl)} 元</td><td>{amount(grid.maxCapital)} 元</td><td>{grid.buys} / {grid.sells}</td></>}
    {wave && <><td>{percent(wave.cagr)} / {percent(wave.holdCagr)}</td><td>{percent(wave.mdd)} / {percent(wave.holdMdd)}</td><td>{percent(wave.total)} / {percent(wave.hold)}</td><td>{wave.trades}</td></>}
  </tr>
}
