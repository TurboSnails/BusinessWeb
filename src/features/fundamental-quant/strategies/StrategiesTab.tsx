import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { useEvidence, useScreen } from '../data'
import { matchesPreset } from '../integrity'
import type { EvidenceItem, EvidenceStats, PresetMeta } from '../types'
import { VerdictLegend } from '../VerdictLegend'
import {
  annualReturns, comparisonGroups, cumulativeReturns, drawdownSeries,
  relativeDrawdownSeries, splitAt2017, worstDrawdown,
} from './calculations'
import { formatNumber, formatPercent, readableNote, VERDICT_LABELS } from './format'
import { StrategyChart, type StrategyLine } from './StrategyChart'
import './StrategiesTab.css'

const LINE_CLASSES = ['fq-st-line-0', 'fq-st-line-1', 'fq-st-line-2', 'fq-st-line-3']
const REFERENCE_DRAWDOWN = 0.25

function recordedDrawdown(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= -1 && value <= 0 ? value : null
}

function magnitude(value: number | null): string {
  return value === null ? '—' : formatPercent(Math.abs(value))
}

function periodLabel(dates: string[]): string {
  if (dates.length === 0) return '—'
  return dates.length === 1 ? dates[0] : `${dates[0]} 至 ${dates[dates.length - 1]}`
}

function thresholdReading(values: (number | null)[]): string {
  const known = values.flatMap(value => value === null ? [] : [Math.abs(value)])
  if (known.length === 0) return '相对回撤资料缺失，无法与 25% 参考线比较。'
  const above = known.filter(value => value - REFERENCE_DRAWDOWN > 1e-12).length
  const at = known.filter(value => Math.abs(value - REFERENCE_DRAWDOWN) <= 1e-12).length
  const below = known.length - above - at
  const counts = [
    above > 0 && `${above} 套超过`,
    at > 0 && `${at} 套达到`,
    below > 0 && `${below} 套低于`,
  ].filter(Boolean).join('，')
  const missing = values.length - known.length
  return `与 25% 参考线对照，已知相对回撤中${counts}。${missing > 0 ? `另有 ${missing} 套资料缺失。` : ''}`
}

function MetricRows({ stats }: { stats: EvidenceStats }): JSX.Element {
  const rows: { label: string; cap: string; equal: string }[] = [
    { label: '扣成本年化收益', cap: formatPercent(stats.bt.cap.topCagr), equal: formatPercent(stats.bt.equal.topCagr) },
    { label: '夏普比率', cap: formatNumber(stats.bt.cap.topSharpe), equal: formatNumber(stats.bt.equal.topSharpe) },
    { label: '绝对最大回撤（扣成本日频）', cap: formatPercent(recordedDrawdown(stats.bt.cap.topMaxdd)), equal: formatPercent(recordedDrawdown(stats.bt.equal.topMaxdd)) },
    { label: '年化超额', cap: formatPercent(stats.bt.cap.excessCagr), equal: formatPercent(stats.bt.equal.excessCagr) },
    { label: '超额信息比', cap: formatNumber(stats.bt.cap.excessIr), equal: formatNumber(stats.bt.equal.excessIr) },
    { label: '月均换手', cap: formatPercent(stats.bt.cap.turnover), equal: formatPercent(stats.bt.equal.turnover) },
  ]
  return (
    <dl>
      <div><dt>关键数字</dt><dd>市值加权</dd><dd>等权</dd></div>
      {rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.cap}</dd><dd>{row.equal}</dd></div>)}
    </dl>
  )
}

function PresetCard({ item, meta, screenState }: {
  item: EvidenceItem
  meta?: PresetMeta
  screenState: ReturnType<typeof useScreen>['state']
}): JSX.Element {
  const matched = matchesPreset(item, meta) ? meta : undefined
  const reason = !meta ? '当期选股器缺少对应预设。'
    : '历史记录与当期选股器的判定、口径、来源或成分挑选标记有差异。'
  return (
    <article className="fq-st-card">
      <div className="fq-st-card-head"><h4>{item.label}</h4><span className="fq-st-badge">{VERDICT_LABELS[item.verdict]}</span></div>
      <p className="fq-st-posthoc"><strong>成分是否事后挑选：</strong>{item.posthoc === undefined ? '未注明' : item.posthoc ? '是，挑选偏差更大' : '否'}</p>
      {matched && <ul className="fq-st-components">{matched.components.map(component => (
        <li key={component.factor}>{component.label}{component.sign === -1 ? '（低值优先）' : ''}</li>
      ))}</ul>}
      <p className="fq-st-verdict-note">探索记录 {item.explore.firstPeriod} 至 {item.explore.lastPeriodEnd}</p>
      <MetricRows stats={item.explore} />
      <p className="fq-st-verdict-note">{readableNote(item.verdictNote)}</p>
      {matched ? <>
        {matched.selectionNote && <p className="fq-st-verdict-note">{matched.selectionNote}</p>}
        <Link className="fq-st-card-link" to={`?tab=screen&preset=${encodeURIComponent(item.key)}`}>在选股器查看当期规则 →</Link>
      </> : screenState === 'ok' && <p className="fq-st-verdict-note">{reason}</p>}
    </article>
  )
}

function ComparisonGroup({ items }: { items: EvidenceItem[] }): JSX.Element {
  const { date, univCap } = items[0].series
  const benchmark = cumulativeReturns(date, univCap)
  const lines: StrategyLine[] = items.map((item, index) => ({
    label: item.label,
    className: LINE_CLASSES[index],
    points: cumulativeReturns(item.series.date, item.series.topCap),
  }))
  const nav = [...lines, { label: '本组股票池基准', className: 'fq-st-line-benchmark', points: benchmark }]
  const drawdowns = items.map((item, index) => ({
    ...lines[index],
    points: drawdownSeries(item.series.date, item.series.topCap),
  }))
  const annualRows = items.flatMap(item => annualReturns(item.series.date, item.series.topCap, item.series.univCap)
    .map(row => ({ ...row, item })))
  const missing = lines.filter(line => line.points.length === 0).map(line => line.label)
  return (
    <div className="fq-st-comparison">
      <h4>{items.map(item => item.label).join('、')}</h4>
      <p>月度记录 {periodLabel(date)}{!benchmark.length && '。股票池基准序列缺失或不完整'}。</p>
      {missing.length > 0 && <p>{missing.join('、')}的组合月度序列缺失或不完整。</p>}
      <div className="fq-st-charts">
        <StrategyChart title="累计净值（月度未扣成本，期初基数为 1）" lines={nav} />
        <StrategyChart title="前 20% 绝对回撤（月度未扣成本）" percent lines={drawdowns} />
      </div>
      {annualRows.length > 0 && <div className="fq-st-table-wrap">
        <table className="fq-st-table">
          <thead><tr><th>记录月份</th><th>预设</th><th>组合期间收益</th><th>同区间股票池收益</th></tr></thead>
          <tbody>{annualRows.map(row => <tr key={`${row.item.key}-${row.year}`}>
            <td>{row.firstMonth}{row.lastMonth !== row.firstMonth && ` 至 ${row.lastMonth}`}（{row.months} 期）</td>
            <th scope="row">{row.item.label}</th>
            <td>{formatPercent(row.top)}</td><td>{formatPercent(row.universe)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </div>
  )
}

export function StrategiesTab(): JSX.Element {
  const load = useEvidence()
  const screenLoad = useScreen()
  const [selectedKeys, setSelectedKeys] = useState<string[] | null>(null)
  const presets = useMemo(() => load.state === 'ok' ? load.data.items.filter(item => item.kind === 'preset') : [], [load])
  const presetMeta = useMemo(() => new Map<string, PresetMeta>(screenLoad.state === 'ok'
    ? screenLoad.data.presets.map(meta => [meta.key, meta])
    : []), [screenLoad])
  const activeKeys = selectedKeys ?? presets.slice(0, 2).map(item => item.key)
  const selected = presets.filter(item => activeKeys.includes(item.key))

  if (load.state === 'loading') return <p className="fq-st-state" role="status">正在读取策略回测…</p>
  if (load.state === 'error') return <p className="fq-st-state fq-st-error" role="alert">{load.message ?? '策略回测暂时无法读取，请稍后重试。'}</p>
  if (presets.length === 0) return <p className="fq-st-state">暂无策略回测记录。</p>

  const reality = presets.map(item => {
    const { date, topCap, univCap } = item.series
    return {
      item,
      daily: recordedDrawdown(item.explore.bt.cap.topMaxdd),
      monthly: worstDrawdown(drawdownSeries(date, topCap)),
      benchmark: worstDrawdown(drawdownSeries(date, univCap)),
      relative: worstDrawdown(relativeDrawdownSeries(date, topCap, univCap)),
      split: splitAt2017(date, topCap),
      benchmarkSplit: splitAt2017(date, univCap),
    }
  })
  const daily = reality.flatMap(row => row.daily === null ? [] : [row.daily])
  const deepest = daily.length > 0 ? Math.min(...daily) : null
  const best = daily.length > 0 ? Math.max(...daily) : null
  const dailyReading = deepest === null || best === null ? '日频绝对回撤资料缺失'
    : best === deepest ? `已披露的日频绝对回撤为 ${magnitude(deepest)}`
    : `已披露的日频绝对回撤约为 ${magnitude(best)} 至 ${magnitude(deepest)}`
  const groups = comparisonGroups(selected)
  const toggle = (key: string): void => {
    setSelectedKeys(activeKeys.includes(key) ? activeKeys.filter(value => value !== key) : [...activeKeys, key].slice(0, 4))
  }
  const paired = (strategy: number | null, benchmark: number | null): string =>
    `${formatPercent(strategy)} / ${formatPercent(benchmark)}`

  return (
    <div className="fq-st" data-testid="strategies-tab">
      <PlainCard testId="fq-st-verdict" tone={deepest === null ? 'missing' : 'mid'}
        title={dailyReading}
        action={<>查看每套历史回撤。仓位规则见<Link to="/invest/my-rules">我的策略</Link>。</>}
        rows={[
          { id: 'coverage', label: '扣成本日频回撤覆盖', word: `${daily.length} / ${presets.length} 套预设`, tone: 'mid' },
          { id: 'zone', label: '历史范围', word: `探索区（${load.data.zone.explore}）`, tone: 'mid' },
        ]} />

      <PlainFold id="fq-st-reality" className="fq-st-reality" title="每套规则跌过多少、赚过多少" plain="把组合自身跌幅和相对股票池的跌幅分开看。">
        <p>扣成本日频绝对回撤取自各自的探索回测。月度列按各自所列区间和基准计算，使用未扣成本的市值加权分组序列。分段数字从各自段首重新计算，表中「—」表示资料缺失或无法计算。</p>
        <div className="fq-st-table-wrap">
          <table className="fq-st-table">
            <thead><tr>
              <th>预设</th><th>月度序列区间</th>
              <th>组合绝对最大回撤<small>扣成本日频</small></th>
              <th>组合绝对最大回撤<small>月度未扣成本</small></th>
              <th>股票池基准绝对最大回撤<small>月度未扣成本</small></th>
              <th>相对基准最大回撤<small>月度未扣成本</small></th>
              <th>2017 年前年化<small>组合 / 基准</small></th>
              <th>2017 年前回撤<small>组合 / 基准</small></th>
              <th>2017 年起年化<small>组合 / 基准</small></th>
              <th>2017 年起回撤<small>组合 / 基准</small></th>
            </tr></thead>
            <tbody>{reality.map(({ item, daily, monthly, benchmark, relative, split, benchmarkSplit }) => <tr key={item.key}>
              <th scope="row">{item.label}</th><td>{periodLabel(item.series.date)}</td>
              <td>{formatPercent(daily)}</td><td>{formatPercent(monthly)}</td>
              <td>{formatPercent(benchmark)}</td><td>{formatPercent(relative)}</td>
              <td>{paired(split.before.annualized, benchmarkSplit.before.annualized)}</td>
              <td>{paired(split.before.maxDrawdown, benchmarkSplit.before.maxDrawdown)}</td>
              <td>{paired(split.since.annualized, benchmarkSplit.since.annualized)}</td>
              <td>{paired(split.since.maxDrawdown, benchmarkSplit.since.maxDrawdown)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>绝对回撤看各自净值从历史高点跌了多少。相对回撤看「组合净值 ÷ 同期基准净值」从自身高点跌了多少。</p>
        <p className="fq-st-reality-note">{thresholdReading(reality.map(row => row.relative))} 25% 为历史读数参考，仓位规则见<Link to="/invest/strategy/spec">策略说明书里的仓位规则</Link>。</p>
      </PlainFold>

      <PlainFold id="fq-st-cards" title={`${presets.length} 套规则，一套一套看`} plain="看历史结果、研究判定和能核对的当期成分。">
        {screenLoad.state === 'loading' && <p role="status">正在核对选股器的当期规则。</p>}
        {screenLoad.state === 'error' && <p>{screenLoad.message ?? '暂时无法读取选股器数据，以下为历史记录。'}</p>}
        {screenLoad.state === 'ok' && screenLoad.notice && presets.some(item => matchesPreset(item, presetMeta.get(item.key)))
          && <p role="status">{screenLoad.notice}</p>}
        <div className="fq-st-cards">{presets.map(item => <PresetCard key={item.key} item={item} meta={presetMeta.get(item.key)} screenState={screenLoad.state} />)}</div>
      </PlainFold>

      <PlainFold id="fq-st-compare" title="画成图比一比" plain="挑几套规则，查看有相同区间和基准的组。">
        <p>最多选择 4 个预设。净值、回撤和按年分组的期间收益均由未扣成本的月度分组收益复利计算，采用市值加权口径。同一组使用相同区间、配置、数据快照和逐月基准。</p>
        <div className="fq-st-picker" aria-label="选择对比预设">
          {presets.map(item => <label key={item.key}>
            <input type="checkbox" checked={activeKeys.includes(item.key)} disabled={!activeKeys.includes(item.key) && activeKeys.length >= 4} onChange={() => toggle(item.key)} />
            {item.label}
          </label>)}
        </div>
        {groups.length === 0 && <p className="fq-st-chart-empty">请至少选择一个预设。</p>}
        {groups.length > 1 && <p>所选规则的月度区间、配置、数据快照或基准未能全部核对一致，以下分组展示。</p>}
        {groups.map(items => <ComparisonGroup key={items[0].key} items={items} />)}
      </PlainFold>

      <PlainFold id="fq-st-method" note className="fq-st-method" title="这些数字怎么算的" plain="日频回测和月度分组统计使用各自的计算口径。">
        <p>这里展示探索区（{load.data.zone.explore}）的历史结果，研究判定见各预设卡片。</p>
        <ul>{load.data.method.map(line => <li key={line}>{line}</li>)}</ul>
        <p className="fq-st-method-warning">探索区结果受挑选偏差影响，成分事后挑选的规则尤其如此。实际成交与扣成本回测也可能有偏差。</p>
        <VerdictLegend />
      </PlainFold>
    </div>
  )
}
