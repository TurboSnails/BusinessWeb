import { useMemo, useState } from 'react'
import { useRegistryList } from '../research-registry/useRegistry'
import { registryProblem } from '../research-registry/model'
import { observationStatus } from '../strategy-guide/observations'
import { ChevronDown, Search } from 'lucide-react'
import { catalog, levels, markets, report, selectStrategies, type StrategyGroup } from './strategyCatalog'
import './strategy-ranking.css'

const base = import.meta.env.BASE_URL + 'research/short-term/'
const limit = catalog.filter(group => group.level === '观察中').length

function Entry({ group, rank, scale, issue }: { group: StrategyGroup; rank?: number; scale: number; issue?: string }) {
  const { title, metric, market, finding, sources } = group
  const level = issue ? '待核查' : group.level
  const label = 'days' in metric ? `${metric.days} 日平均净收益` : metric.label
  const value = 'net' in metric ? `${metric.net > 0 ? '+' : '−'}${Math.abs(metric.net)}%` : metric.value
  const end = scale > 0 && 'net' in metric ? 50 + 50 * metric.net / scale : null
  return (
    <li className="sr-entry">
      <div className="sr-name">
        <div className="sr-meta"><span data-level={level}>{level}</span>{market}</div>
        <h3>{rank && <span className="sr-rank">{rank}.</span>}{title}</h3>
      </div>
      <div className="sr-number">
        <strong>{value}</strong>
        <span>{label}</span>
        {end !== null && (
          <svg className="sr-return" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
            <rect className="sr-track" y="3" width="100" height="6" />
            <rect className={end < 50 ? 'sr-negative' : 'sr-positive'} x={Math.min(end, 50)} y="3" width={Math.abs(end - 50)} height="6" />
            <line x1="50" x2="50" y1="0" y2="12" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
      <p>{issue ? issue + '。暂停模拟观察，仅保留原报告和历史数据。' : finding}</p>
      <details>
        <summary className="summary-plain"><ChevronDown size={15} aria-hidden="true" />查看回测依据 · {sources.length} 份报告</summary>
        <ul>
          {sources.map(id => {
            const source = report(id)
            const path = base + source.dir + '/'
            return <li key={id}>
              <a href={path + 'RESULTS.html'}>L-{id}　{source.title}</a>
              {source.chart && <a href={path + source.chart} aria-label={`L-${id} 交互图`}>交互图</a>}
              {source.supplements?.map(item =>
                <a key={item.path} href={path + item.path.replace(/\.md$/, '.html')}>{item.title}</a>
              )}
            </li>
          })}
        </ul>
      </details>
    </li>
  )
}

export default function StrategyRanking() {
  const [market, setMarket] = useState('')
  const [level, setLevel] = useState('')
  const [order, setOrder] = useState('evidence')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const { data, loading, error, retry } = useRegistryList()
  const issue = loading ? '正在核对登记' : error ? '研究登记读取失败' : data ? registryProblem(data) : '正在核对登记'
  const { active, blocked } = useMemo(() => observationStatus(data?.rows ?? [], issue), [data, issue])
  const grade = (group: StrategyGroup) => blocked.has(group.sources[0]) ? '待核查' : group.level
  const available = selectStrategies(market, query, order)
  const filter = level === '待核查' && !blocked.size ? '' : level
  const rows = available.filter(row => !filter || grade(row) === filter)
  const byNet = order === '5' || order === '10'
  // 色带始终按完整目录分配一格一组。净收益条只在同期限排名中显示，切换分类时保留相同刻度。
  const cohorts = (blocked.size ? [...levels, '待核查'] : levels).map(key => ({
    key, total: catalog.filter(entry => grade(entry) === key).length,
    count: available.filter(entry => grade(entry) === key).length,
  }))
  const scale = byNet ? Math.max(0, ...catalog.map(({ metric }) =>
    'days' in metric && metric.days === Number(order) ? Math.abs(metric.net) : 0)) : 0
  function reset() {
    setMarket('')
    setQuery('')
    setOrder('evidence')
    setLevel('')
    setExpanded(false)
  }
  return (
    <section id="st-ranking" className="sr-board" aria-labelledby="st-ranking-title">
      <div className="sr-overview">
        <header>
          <h2 id="st-ranking-title">短线策略回测排名</h2>
          <time dateTime="2026-12-29">截至 2026 年 12 月 29 日</time>
          <p className="sr-intro">共 {catalog.length} 组，{active} 组仅作模拟观察{blocked.size ? `，${blocked.size} 组待核查` : ''}。尚无新增策略通过独立验证。{' '}
            {issue && !loading && <button type="button" className="sr-retry" onClick={retry}>重新核对登记</button>}
            <a href={import.meta.env.BASE_URL + 'invest/strategies/'}>策略总览</a> · <a href={base + 'short-term-index.html'}>分类总览与下载</a> · <a href={import.meta.env.BASE_URL + 'invest/strategy-lab/?tab=long'}>中长线策略</a>
          </p>
        </header>
        <div className="sr-distribution">
          <div className="sr-ticks" aria-hidden="true">
            {cohorts.map(({ key, count, total }) => Array.from({ length: total }, (_, index) =>
              <i key={key + index} data-level={key} data-lit={index < count && (!filter || filter === key)} />
            ))}
          </div>
          <div className="sr-levels" role="group" aria-label="按回测结论筛选">
            {[{ key: '', count: available.length }, ...cohorts].map(({ key, count }) =>
              <button key={key} data-level={key} type="button" aria-pressed={key === filter}
                onClick={() => { setLevel(key); setExpanded(false) }}>
                {key || '全部'} <b>{count}</b>
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="sr-filters">
        <label><Search size={17} aria-hidden="true" /><input type="search" aria-label="搜索策略或报告" placeholder="搜策略或编号，如 L-289" value={query}
          onChange={event => { setQuery(event.target.value); setExpanded(false) }} /></label>
        <select aria-label="策略分类" value={market} onChange={event => { setMarket(event.target.value); setExpanded(false) }}>
          <option value="">全部分类</option>
          {markets.map(m => <option key={m}>{m}</option>)}
        </select>
        <select aria-label="排序方式" value={order} onChange={event => { setOrder(event.target.value); setExpanded(false) }}>
          <option value="evidence">按回测结论</option>
          <option value="5">5 日净收益从高到低</option>
          <option value="10">10 日净收益从高到低</option>
          <option value="recent">按最近研究编号</option>
        </select>
      </div>
      <p className="sr-explain" aria-live="polite">找到 {rows.length} 组。{byNet
        ? `仅列出展示指标为 ${order} 日扣费后平均收益的组。色条中点为零，同期限刻度一致。市场和样本不同，排名不代表可靠性。`
        : order === 'recent' ? '按每组最新报告编号降序排列，含后续复核。'
          : '每个亮格代表一组。按回测结论分档，同档不分高低。'}</p>
      {rows.length > 0 ? <>
        <ol className="sr-rows">
          {(expanded ? rows : rows.slice(0, limit)).map((row, i) => <Entry key={row.sources[0]} group={row} issue={blocked.get(row.sources[0])} rank={byNet ? i + 1 : undefined} scale={scale} />)}
        </ol>
        {rows.length > limit && <button className="sr-more" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起列表' : `展开其余 ${rows.length - limit} 组`}
        </button>}
      </> : <button className="sr-more" type="button" onClick={reset}>没有符合条件的策略，清除筛选</button>}
      <details className="sr-method">
        <summary>如何看排名和回测数字</summary>
        <p>顶部每格代表一组策略，亮起的部分符合当前筛选。短线研究最新编号 L-414。L-168 起累计 972 项探索，含交易变体、现金基准和分段回撤检验。相近规则、成交检查和风险复核合并展示，数字来自每组第一份报告，后续报告用来说明局限。</p>
        <p>观察中包括交易、避损、持仓调整、现金管理、新股和新券申购。登记或执行复核有变化的组暂停观察，仍可查原报告。其余两档都没达到观察线。有的策略扣费后盈利，但没能稳定跑赢对照，或依赖少数交易。1 基点是 0.01 个百分点。</p>
        <p>五日和十日排名只比较所列规则在对应持有期内的平均净收益，排除年化、相对差额和金额。历史数据有重复使用，成交按模拟估算。</p>
      </details>
    </section>
  )
}
