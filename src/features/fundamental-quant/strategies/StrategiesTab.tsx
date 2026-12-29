import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { useEvidence, useScreen } from '../data'
import type { EvidenceItem, EvidenceStats, PresetMeta } from '../types'
import { annualReturns, cumulativeReturns, drawdownSeries, periodStats, splitAt2017 } from './calculations'
import { VerdictLegend } from '../VerdictLegend'
import { formatNumber, formatPercent, readableNote, VERDICT_LABELS } from './format'
import { StrategyChart } from './StrategyChart'
import './StrategiesTab.css'

const LINE_CLASSES = ['fq-st-line-0', 'fq-st-line-1', 'fq-st-line-2', 'fq-st-line-3']

function magnitude(value: number | null): string {
  return value === null ? '—' : formatPercent(Math.abs(value))
}

/** −0.62 → 「六成」；只用在最上面的大白话里，精确数字在表里 */
function inTenths(value: number): string {
  const n = Math.round(Math.abs(value) * 10)
  return `${'零一二三四五六七八九十'[Math.min(10, n)]}成`
}

function MetricRows({ stats }: { stats: EvidenceStats }): JSX.Element {
  const rows: { label: string; cap: string; equal: string }[] = [
    { label: '扣成本年化收益', cap: formatPercent(stats.bt.cap.topCagr), equal: formatPercent(stats.bt.equal.topCagr) },
    { label: '夏普比率', cap: formatNumber(stats.bt.cap.topSharpe), equal: formatNumber(stats.bt.equal.topSharpe) },
    { label: '最大回撤（扣成本日频）', cap: formatPercent(stats.bt.cap.topMaxdd), equal: formatPercent(stats.bt.equal.topMaxdd) },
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

function PresetCard({ item, meta }: { item: EvidenceItem; meta?: PresetMeta }): JSX.Element {
  return (
    <article className="fq-st-card">
      <div className="fq-st-card-head"><h4>{item.label}</h4><span className="fq-st-badge">{VERDICT_LABELS[item.verdict]}</span></div>
      <p className="fq-st-posthoc"><strong>成分是否事后挑选：</strong>{item.posthoc === undefined ? '未注明' : item.posthoc ? '是，挑选偏差更大' : '否'}</p>
      {meta && <ul className="fq-st-components">{meta.components.map(component => (
        <li key={component.factor}>{component.label}{component.sign === -1 ? '（低值优先）' : ''}</li>
      ))}</ul>}
      <MetricRows stats={item.explore} />
      <p className="fq-st-verdict-note">{readableNote(item.verdictNote)}</p>
      <Link className="fq-st-card-link" to={`?tab=screen&preset=${encodeURIComponent(item.key)}`}>在选股器查看这套规则 →</Link>
    </article>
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
  if (load.state === 'error') return <p className="fq-st-state fq-st-error" role="alert">策略回测暂时无法读取，请稍后重试。</p>
  if (presets.length === 0) return <p className="fq-st-state">暂无策略回测记录。</p>

  const reality = presets.map(item => ({
    item,
    all: { ...periodStats(item.series.date, item.series.topCap, item.series.univCap), maxDrawdown: item.explore.bt.cap.topMaxdd },
    split: splitAt2017(item),
  }))
  const benchmarkItem = presets[0]
  const benchmark = {
    all: periodStats(benchmarkItem.series.date, benchmarkItem.series.univCap, benchmarkItem.series.univCap),
    split: splitAt2017({ ...benchmarkItem, series: { ...benchmarkItem.series, topCap: benchmarkItem.series.univCap } }),
  }
  const drawdowns = reality.map(row => row.all.maxDrawdown).filter((value): value is number => value !== null)
  const excessDrawdowns = reality.map(row => row.all.excessDrawdown).filter((value): value is number => value !== null).map(Math.abs)
  const toggle = (key: string): void => {
    setSelectedKeys(activeKeys.includes(key) ? activeKeys.filter(value => value !== key) : [...activeKeys, key].slice(0, 4))
  }
  const comparisonLines = selected.map(item => ({
    label: item.label,
    className: LINE_CLASSES[presets.indexOf(item) % LINE_CLASSES.length],
    points: cumulativeReturns(item.series.date, item.series.topCap),
  }))
  if (selected.length > 0) {
    comparisonLines.push({
      label: '股票池基准', className: 'fq-st-line-benchmark',
      points: cumulativeReturns(selected[0].series.date, selected[0].series.univCap),
    })
  }
  const annualRows = selected.flatMap(item => annualReturns(item.series.date, item.series.topCap, item.series.univCap)
    .map(row => ({ ...row, item })))

  return (
    <div className="fq-st" data-testid="strategies-tab">
      <PlainCard testId="fq-st-verdict" tone="bad"
        title={`满仓照着买，最惨的时候会亏掉${inTenths(Math.max(...drawdowns))}到${inTenths(Math.min(...drawdowns))}`}
        action={<>别满仓照着买。跌多少主要看大盘，买多少按<Link to="/invest/my-rules">我的策略</Link>来。</>}
        rows={[
          { id: 'market', label: '同一段时间大盘最惨', word: `也亏掉${inTenths(benchmark.all.maxDrawdown ?? 0)}`, tone: 'bad' },
          { id: 'zone', label: '数字从哪来', word: '拿过去的股价倒着算的，不保证以后也这样', tone: 'mid' },
        ]} />

      <PlainFold id="fq-st-reality" className="fq-st-reality" title="每套规则跌过多少、赚过多少" plain="跌得和大盘差不多狠，选股挡不住大跌。">
        <p><strong>所有预设前 20% 的历史最大回撤约为 {formatPercent(Math.min(...drawdowns))} 至 {formatPercent(Math.max(...drawdowns))}。</strong>本站 2026-12-06 起不设回撤上限，但要求先看清<strong>最坏会跌多少</strong>：单独满仓持有任何一个预设，都要准备好承受这样的下跌。</p>
        <p>预设的全期绝对回撤来自扣成本日频回测；超额回撤、所有分段数字及股票池基准行均由未扣成本月度分组序列计算，采用市值加权口径。绝对回撤看组合自身亏损，超额回撤看相对股票池净值从历史高点跌落的幅度。</p>
        <div className="fq-st-table-wrap">
          <table className="fq-st-table">
            <thead><tr>
              <th>预设</th><th>全期最大回撤<small>预设：扣成本日频<br />基准：月度未扣成本</small></th>
              <th>全期超额回撤<small>月度未扣成本</small></th><th>2017 年前年化<small>月度未扣成本</small></th>
              <th>2017 年前回撤<small>月度未扣成本</small></th><th>2017 年起年化<small>月度未扣成本</small></th>
              <th>2017 年起回撤<small>月度未扣成本</small></th>
            </tr></thead>
            <tbody>
              {reality.map(({ item, all, split }) => <tr key={item.key}>
                <th scope="row">{item.label}</th><td>{formatPercent(all.maxDrawdown)}</td><td>{formatPercent(all.excessDrawdown)}</td>
                <td>{formatPercent(split.before.annualized)}</td><td>{formatPercent(split.before.maxDrawdown)}</td>
                <td>{formatPercent(split.since.annualized)}</td><td>{formatPercent(split.since.maxDrawdown)}</td>
              </tr>)}
              <tr>
                <th scope="row">股票池基准（市值加权）</th><td>{formatPercent(benchmark.all.maxDrawdown)}</td><td>—</td>
                <td>{formatPercent(benchmark.split.before.annualized)}</td><td>{formatPercent(benchmark.split.before.maxDrawdown)}</td>
                <td>{formatPercent(benchmark.split.since.annualized)}</td><td>{formatPercent(benchmark.split.since.maxDrawdown)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="fq-st-reality-note">绝对回撤主要来自整体市场（股票池本身也有约 {magnitude(benchmark.all.maxDrawdown)} 的回撤），这些规则相对股票池的超额回撤约为 {formatPercent(Math.min(...excessDrawdowns))} 至 {formatPercent(Math.max(...excessDrawdowns))}，其中较大的已超过 25% 的承受线。所以它们管的是选股，回撤要靠仓位管理控制，参见<Link to="/invest/strategy/spec">策略说明书里的仓位规则</Link>。</p>
      </PlainFold>

      <PlainFold id="fq-st-cards" title={`${presets.length} 套规则，一套一套看`} plain="每套用了什么指标、历史上一年赚多少。">
        <div className="fq-st-cards">{presets.map(item => <PresetCard key={item.key} item={item} meta={presetMeta.get(item.key)} />)}</div>
      </PlainFold>

      <PlainFold id="fq-st-compare" title="画成图比一比" plain="挑几套，看每年赚亏和大盘差多少。">
        <p>最多选择 4 个预设；净值、回撤和按年收益均由未扣成本的月度分组收益复利计算，采用市值加权口径。</p>
        <div className="fq-st-picker" aria-label="选择对比预设">
          {presets.map(item => <label key={item.key}>
            <input type="checkbox" checked={activeKeys.includes(item.key)} disabled={!activeKeys.includes(item.key) && activeKeys.length >= 4} onChange={() => toggle(item.key)} />
            {item.label}
          </label>)}
        </div>
        {selected.length === 0 ? <p className="fq-st-chart-empty">请至少选择一个预设。</p> : <>
          <div className="fq-st-charts">
            <StrategyChart title="累计净值与股票池基准（月度未扣成本，起点为 1）" lines={comparisonLines} />
            <StrategyChart title="前 20% 绝对回撤（月度未扣成本）" percent lines={selected.map(item => ({
              label: item.label, className: LINE_CLASSES[presets.indexOf(item) % LINE_CLASSES.length],
              points: drawdownSeries(item.series.date, item.series.topCap),
            }))} />
          </div>
          <div className="fq-st-table-wrap">
            <table className="fq-st-table">
              <thead><tr><th>年份</th><th>预设</th><th>组合全年收益</th><th>股票池全年收益</th></tr></thead>
              <tbody>{annualRows.map(row => <tr key={`${row.item.key}-${row.year}`}><td>{row.year}</td><th scope="row">{row.item.label}</th><td>{formatPercent(row.top)}</td><td>{formatPercent(row.universe)}</td></tr>)}</tbody>
            </table>
          </div>
        </>}
      </PlainFold>

      <PlainFold id="fq-st-method" note className="fq-st-method" title="这些数字怎么算的" plain="扣掉了买卖费用，但真买未必能按这个价成交。">
        <p>以下是探索区（{load.data.zone.explore}）的历史回测，不是确认结果。</p>
        <ul>{load.data.method.map(line => <li key={line}>{line}</li>)}</ul>
        <p className="fq-st-method-warning">探索区结果有挑选偏差，成分事后挑选的规则尤其如此。扣成本也不代表实际可成交收益。</p>
        <VerdictLegend />
      </PlainFold>
    </div>
  )
}
