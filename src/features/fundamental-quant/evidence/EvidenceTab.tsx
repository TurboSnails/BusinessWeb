import { useMemo, useState } from 'react'
import PlainCard from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { useEvidence } from '../data'
import type { EvidenceItem, EvidenceStats, FactorGroup } from '../types'
import { annualExcess, cumulativeReturns, evidenceConclusion, relativeExcessDrawdown, rollingMean } from './calculations'
import { AnnualExcessChart, EvidenceLineChart, pointsToValues } from './Charts'
import { VerdictLegend } from '../VerdictLegend'
import { formatNumber, formatPercent, readableNote, VERDICT_LABELS } from './format'
import './EvidenceTab.css'

type SortKey = 'label' | 'group' | 'rankIcMean' | 'rankIcT' | 'rankIcPos' | 'tmuCapMean' | 'tmuCapT' | 'tmuEwMean' | 'tmbEwMean' | 'excessCap' | 'excessEqual' | 'maxdd' | 'turnover'
type SortDirection = 'asc' | 'desc'

function TValue({ value }: { value: number | null }): JSX.Element {
  if (value === null) return <span title="该记录没有 t 值">—</span>
  const threshold = value >= 3 ? '≥3' : value >= 2 ? '≥2' : null
  return (
    <span className={threshold ? 'fq-ev-significant' : undefined}>
      {value.toFixed(2)}{threshold && <small> t{threshold}</small>}
    </span>
  )
}

function sortValue(item: EvidenceItem, key: SortKey): string | number | null {
  if (key === 'label') return item.label
  if (key === 'group') return item.group ?? ''
  if (key === 'excessCap') return item.explore.bt.cap.excessCagr
  if (key === 'excessEqual') return item.explore.bt.equal.excessCagr
  if (key === 'maxdd') return item.explore.bt.cap.topMaxdd
  if (key === 'turnover') return item.explore.bt.cap.turnover
  return item.explore[key]
}

function SortButton({ column, label, sort, onSort }: {
  column: SortKey
  label: string
  sort: { key: SortKey; direction: SortDirection }
  onSort: (key: SortKey) => void
}): JSX.Element {
  const active = sort.key === column
  return (
    <button type="button" className="fq-ev-sort" onClick={() => onSort(column)} aria-label={`按${label}排序`}>
      {label}<span aria-hidden="true">{active ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
    </button>
  )
}

function StatsComparison({ stats, label }: { stats: EvidenceStats; label: string }): JSX.Element {
  return (
    <div className="fq-ev-stats-block">
      <h4>{label}<small>{stats.firstPeriod} 至 {stats.lastPeriodEnd} · {stats.nPeriods} 个月</small></h4>
      <dl>
        <div><dt>RankIC 均值 / t</dt><dd>{formatNumber(stats.rankIcMean, 3)} / {formatNumber(stats.rankIcT)}</dd></div>
        <div><dt>主口径月超额 / t</dt><dd>{formatPercent(stats.tmuCapMean)} / {formatNumber(stats.tmuCapT)}</dd></div>
        <div><dt>等权月超额 / t</dt><dd>{formatPercent(stats.tmuEwMean)} / {formatNumber(stats.tmuEwT)}</dd></div>
        <div><dt>扣成本年化超额（市值加权）</dt><dd>{formatPercent(stats.bt.cap.excessCagr)}</dd></div>
        <div><dt>最大回撤（市值加权）</dt><dd>{formatPercent(stats.bt.cap.topMaxdd)}</dd></div>
      </dl>
    </div>
  )
}

export function EvidenceTab(): JSX.Element {
  const load = useEvidence()
  const [group, setGroup] = useState<'全部' | FactorGroup>('全部')
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: 'rankIcT', direction: 'desc' })
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [weighting, setWeighting] = useState<'cap' | 'equal'>('cap')

  const items = useMemo(() => load.state === 'ok'
    ? load.data.items.filter(item => item.kind === 'factor' || item.kind === 'neutral_ref')
    : [], [load])
  const groups = useMemo(() => [...new Set(items.map(item => item.group).filter((value): value is FactorGroup => Boolean(value)))], [items])
  const rows = useMemo(() => {
    const filtered = group === '全部' ? items : items.filter(item => item.group === group)
    return [...filtered].sort((left, right) => {
      const a = sortValue(left, sort.key)
      const b = sortValue(right, sort.key)
      if (a === null) return 1
      if (b === null) return -1
      const comparison = typeof a === 'string' && typeof b === 'string'
        ? a.localeCompare(b, 'zh-CN')
        : Number(a) - Number(b)
      return (sort.direction === 'asc' ? comparison : -comparison) || left.label.localeCompare(right.label, 'zh-CN')
    })
  }, [group, items, sort])
  const selected = items.find(item => `${item.kind}-${item.key}` === selectedKey) ?? items.find(item => item.kind === 'factor') ?? items[0]

  if (load.state === 'loading') return <p className="fq-ev-state" role="status">正在读取因子证据…</p>
  if (load.state === 'error') return <p className="fq-ev-state fq-ev-error" role="alert">因子证据暂时无法读取，请稍后重试。</p>
  if (items.length === 0) return <p className="fq-ev-state">暂无因子证据记录。</p>

  const passed = load.data.items.filter(item => item.verdict === 'lockbox_passed')
  const close = load.data.items.filter(item => item.verdict === 'lockbox_weak' || item.verdict === 'lockbox_pending')
  const onSort = (key: SortKey): void => {
    setSort(current => current.key === key
      ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: key === 'label' || key === 'group' ? 'asc' : 'desc' })
  }
  const topReturns = selected ? (weighting === 'cap' ? selected.series.topCap : selected.series.topEw) : []
  const universeReturns = selected ? (weighting === 'cap' ? selected.series.univCap : selected.series.univEw) : []
  const wealth = selected ? cumulativeReturns(selected.series.date, topReturns) : []
  const universeWealth = selected ? cumulativeReturns(selected.series.date, universeReturns) : []
  const excessDd = selected ? relativeExcessDrawdown(selected.series.date, topReturns, universeReturns) : []
  const rollingIc = selected ? rollingMean(selected.series.date, selected.series.rankIc) : []
  const yearly = selected ? annualExcess(selected.series.date, topReturns, universeReturns) : []
  const columns: { key: SortKey; label: string }[] = [
    { key: 'label', label: '因子' }, { key: 'group', label: '族' },
    { key: 'rankIcMean', label: 'RankIC 均值' }, { key: 'rankIcT', label: 'RankIC t' },
    { key: 'rankIcPos', label: 'RankIC 正比例' }, { key: 'tmuCapMean', label: '主口径月超额' },
    { key: 'tmuCapT', label: '主口径 t' }, { key: 'tmuEwMean', label: '等权月超额' },
    { key: 'tmbEwMean', label: '前减后' }, { key: 'excessCap', label: '年化超额·市值加权' },
    { key: 'excessEqual', label: '年化超额·等权' }, { key: 'maxdd', label: '最大回撤' },
    { key: 'turnover', label: '月均换手' },
  ]

  return (
    <div className="fq-ev" data-testid="evidence-tab">
      <PlainCard testId="fq-ev-verdict" tone={passed.length ? 'good' : 'mid'}
        title={passed.length ? `有 ${passed.length} 个选股指标通过了检验` : '还没有哪个选股指标，能证明一直赚钱'}
        action="看到「低市盈率」「高分红」这类单一指标的选股办法，别直接信。"
        rows={[
          ...(passed.length ? [{ id: 'passed', label: '通过的', word: passed.map(i => i.label).join('、'), tone: 'good' as const }] : []),
          ...(close.length ? [{ id: 'close', label: '最接近的', word: `${close.map(i => i.label).join('、')}：方向对，证据不够`, tone: 'mid' as const }] : []),
          { id: 'all', label: '一共试过', word: `${items.length} 个`, tone: 'mid' as const },
        ]}
        note="「盈余惊喜」「营收惊喜」的意思：公司赚的钱、卖的货，比它自己以往的走势多出一截。" />

      <PlainFold id="fq-ev-numbers" title="每个指标的成绩单" plain="点一个指标的名字，下面会画出它的历史。">
      <section className="fq-ev-block" aria-labelledby="fq-ev-table-title">
        <div className="fq-ev-section-head">
          <div><h3 id="fq-ev-table-title">单因子总表</h3><p>点击因子名称查看序列。缺失数字显示「—」，不按零处理；t ≥ 2、t ≥ 3 用文字标出。</p></div>
          <label>按族筛选
            <select value={group} onChange={event => setGroup(event.target.value as '全部' | FactorGroup)}>
              <option value="全部">全部</option>
              {groups.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </div>
        <div className="fq-ev-table-wrap">
          <table className="fq-ev-table">
            <thead><tr>
              {columns.map(column => <th key={column.key} aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}><SortButton column={column.key} label={column.label} sort={sort} onSort={onSort} /></th>)}
              <th>方向</th><th>判定</th>
            </tr></thead>
            <tbody>{rows.map(item => (
              <tr key={`${item.kind}-${item.key}`} className={selected?.key === item.key && selected.kind === item.kind ? 'fq-ev-selected' : undefined}>
                <th scope="row"><button type="button" onClick={() => setSelectedKey(`${item.kind}-${item.key}`)}>{item.label}</button>{item.kind === 'neutral_ref' && <small>行业中性对照</small>}</th>
                <td>{item.group ?? '—'}</td>
                <td>{formatNumber(item.explore.rankIcMean, 3)}</td>
                <td><TValue value={item.explore.rankIcT} /></td>
                <td>{formatPercent(item.explore.rankIcPos, 1)}</td>
                <td>{formatPercent(item.explore.tmuCapMean)}</td>
                <td><TValue value={item.explore.tmuCapT} /></td>
                <td>{formatPercent(item.explore.tmuEwMean)}</td>
                <td>{formatPercent(item.explore.tmbEwMean)}</td>
                <td>{formatPercent(item.explore.bt.cap.excessCagr)}</td>
                <td>{formatPercent(item.explore.bt.equal.excessCagr)}</td>
                <td>{formatPercent(item.explore.bt.cap.topMaxdd)}</td>
                <td>{formatPercent(item.explore.bt.cap.turnover)}</td>
                <td>{item.direction === 1 ? '高值优先' : '低值优先'}</td>
                <td><span className={`fq-ev-badge fq-ev-badge-${item.verdict}`}>{VERDICT_LABELS[item.verdict]}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      {selected && <section className="fq-ev-block fq-ev-detail" aria-labelledby="fq-ev-detail-title">
        <div className="fq-ev-section-head">
          <div><h3 id="fq-ev-detail-title">{selected.label}：历史序列</h3><p>{readableNote(selected.verdictNote)}</p></div>
          <div className="fq-ev-toggle" aria-label="净值加权方式">
            <button type="button" aria-pressed={weighting === 'cap'} onClick={() => setWeighting('cap')}>市值加权</button>
            <button type="button" aria-pressed={weighting === 'equal'} onClick={() => setWeighting('equal')}>等权</button>
          </div>
        </div>
        <p>下列序列图由未扣成本的月度分组收益计算；扣成本回测数字见上方指标。</p>
        <div className="fq-ev-compare">
          <StatsComparison stats={selected.explore} label="探索区" />
          {selected.validate && <StatsComparison stats={selected.validate} label="验证区（并排对照）" />}
        </div>
        <div className="fq-ev-chart-grid">
          <EvidenceLineChart title={`累计净值（${weighting === 'cap' ? '市值加权' : '等权'}，起点为 1）`} dates={selected.series.date} format={value => value.toFixed(2)} series={[
            { label: '前 20%', className: 'fq-ev-line-primary', values: pointsToValues(wealth) },
            { label: '股票池', className: 'fq-ev-line-benchmark', values: pointsToValues(universeWealth) },
          ]} />
          <EvidenceLineChart title="相对股票池的超额净值回撤" dates={selected.series.date} format={formatPercent} series={[
            { label: '超额回撤', className: 'fq-ev-line-negative', values: pointsToValues(excessDd) },
          ]} />
          <EvidenceLineChart title="滚动 12 个月 RankIC（月均值）" dates={selected.series.date} format={value => value.toFixed(3)} series={[
            { label: '滚动 RankIC', className: 'fq-ev-line-ic', values: rollingIc },
          ]} />
          <AnnualExcessChart data={yearly} weighting={weighting === 'cap' ? '市值加权' : '等权'} />
        </div>
      </section>}
      </PlainFold>

      <PlainFold id="fq-ev-scope" className="fq-ev-intro" title="怎么检验的" plain="先用老数据挑，再用没看过的数据考一次。">
        <p className="fq-ev-conclusion">{evidenceConclusion(load.data.items)}</p>
        <p><strong>以下是探索区（{load.data.zone.explore}）的历史记录，不是确认结果。</strong>2026-12-24 拿封存的 2023-11 以后的数据确认过一次：盈余惊喜、营收惊喜和四合一组合都是「方向对，证据不够」，没有一条正式通过。</p>
        <p>验证区：{load.data.zone.validate.replace(/。$/, '')}；锁箱：{load.data.zone.lockbox.replace(/。$/, '')}。</p>
        <ul>{load.data.method.map(line => <li key={line}>{line}</li>)}</ul>
        <VerdictLegend />
      </PlainFold>
    </div>
  )
}
