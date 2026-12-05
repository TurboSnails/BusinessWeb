import { useMemo, useState } from 'react'
import { useForward, useScreen } from '../data'
import type { ForwardSnapshot, PresetKey, PresetMeta } from '../types'
import { formatSinceTracking, holdingChanges, isBeforePresetSince, realizedPerformance, stockNames } from './calculations'
import './ForwardTab.css'

function percent(value: number): string {
  return `${(value * 100).toFixed(2)}%`
}

function FirstHoldingDetails({ label, holding, names, observed }: {
  label: string
  holding: { code: string[]; wCap: number[] }
  names: Map<string, string>
  observed: boolean
}): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <details className="fq-fw-details" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{label} · {holding.code.length} 只{observed && ' · 非预注册，仅观察'}</summary>
      {open && <div className="fq-fw-table-wrap"><table className="fq-fw-table">
        <thead><tr><th>代码</th><th>名称</th><th>流通市值权重</th></tr></thead>
        <tbody>{holding.code.map((code, index) => <tr key={code}><td>{code}</td><td>{names.get(code) ?? '名称待补'}</td><td>{percent(holding.wCap[index] ?? 0)}</td></tr>)}</tbody>
      </table></div>}
    </details>
  )
}

function holdingCell(
  snapshot: ForwardSnapshot,
  preset: PresetKey,
  meta: PresetMeta | undefined,
): string {
  if (isBeforePresetSince(snapshot.asof, meta?.since)) {
    return formatSinceTracking(meta!.since!)
  }
  return `${snapshot.holdings[preset]?.code.length ?? 0} 只`
}

export function ForwardTab(): JSX.Element {
  const load = useForward()
  const screenLoad = useScreen()
  const snapshots = useMemo(() => load.state === 'ok' ? [...load.data.snapshots].sort((a, b) => a.asof.localeCompare(b.asof)) : [], [load])
  const names = useMemo(() => stockNames(screenLoad.state === 'ok' ? screenLoad.data : null), [screenLoad])
  const presetMetas = useMemo(() => screenLoad.state === 'ok' ? screenLoad.data.presets : [], [screenLoad])
  const presetLabels = useMemo(() => new Map(presetMetas.map(preset => [preset.key, preset.label])), [presetMetas])
  const metaByKey = useMemo(() => new Map(presetMetas.map(preset => [preset.key, preset])), [presetMetas])

  if (load.state === 'loading') return <p className="fq-fw-state" role="status">正在读取前推跟踪…</p>
  if (load.state === 'error') return <p className="fq-fw-state fq-fw-error" role="alert">前推跟踪暂时无法读取，请稍后重试。</p>
  if (load.data.official.length === 0 && snapshots.length === 0) return <p className="fq-fw-state">暂无前推跟踪记录。</p>

  const officialPresets = new Set(load.data.official.map(item => item.preset))
  // 优先用选股快照里的预设列表（第 9 套出现时自动显示）；否则回退到持仓键并集
  const presetKeys: PresetKey[] = presetMetas.length > 0
    ? presetMetas.map(preset => preset.key)
    : [...new Set(snapshots.flatMap(snapshot => Object.keys(snapshot.holdings) as PresetKey[]))]
  const changes = holdingChanges(snapshots)
  const realizedMonths = realizedPerformance(snapshots)
  const first = snapshots[0]
  const nameOf = (code: string): string => `${code} ${names.get(code) ?? '名称待补'}`
  const labelOf = (preset: PresetKey): string => presetLabels.get(preset) ?? '未命名预设'

  return (
    <div className="fq-fw" data-testid="forward-tab">
      <section className="fq-fw-official" aria-labelledby="fq-fw-official-title">
        <h3 id="fq-fw-official-title">已预注册规则的正式前推</h3>
        {load.data.official.length === 0 ? <p>目前尚无正式前推记录。</p> : load.data.official.map(official => (
          <article className="fq-fw-official-card" key={official.preset}>
            <h4>{labelOf(official.preset)} · {official.label}</h4>
            <p className="fq-fw-source">来源：已预注册规则的正式前推留痕；月超额按原记录换算为百分数展示。判定口径：{official.metric === 'tmu_cap' ? '市值加权' : '等权'}月超额。</p>
            {official.months.length === 0 ? <p>尚无已记账月份。</p> : <ul>{official.months.map(month => (
              <li key={month.period}>{month.period}：月超额 {percent(month.value)}</li>
            ))}</ul>}
          </article>
        ))}
      </section>

      <section aria-labelledby="fq-fw-snapshot-title">
        <h3 id="fq-fw-snapshot-title">页面快照跟踪</h3>
        <p className="fq-fw-note">{load.data.note.replace(/。$/, '')}。除上方正式记录外，其余预设均为<strong>非预注册，仅观察</strong>，不会因事后表现好而升格。</p>
        {snapshots.length === 0 ? <p>尚无页面快照。</p> : <div className="fq-fw-table-wrap">
          <table className="fq-fw-table">
            <thead><tr><th>快照日期</th>{presetKeys.map(preset => <th key={preset}>{labelOf(preset)}{!officialPresets.has(preset) && <span className="fq-fw-observed">非预注册，仅观察</span>}</th>)}</tr></thead>
            <tbody>{snapshots.map(snapshot => <tr key={snapshot.asof}><th scope="row">{snapshot.asof}</th>{presetKeys.map(preset => <td key={preset}>{holdingCell(snapshot, preset, metaByKey.get(preset))}</td>)}</tr>)}</tbody>
          </table>
        </div>}
      </section>

      <section aria-labelledby="fq-fw-realized-title">
        <h3 id="fq-fw-realized-title">快照后的实际收益</h3>
        {realizedMonths.length === 0 ? <p className="fq-fw-empty-month">{first ? `首期 ${first.asof}，下个月底后出第一个月结果。` : '尚无已实现收益。'}</p> : realizedMonths.map(month => (
          <div className="fq-fw-month" key={month.periodEnd}>
            <h4>截至 {month.periodEnd}<small>（{month.netOfCost ? '已扣成本' : '未扣成本'}）</small></h4>
            <div className="fq-fw-table-wrap"><table className="fq-fw-table">
              <thead><tr><th>规则</th><th>当月·市值加权</th><th>当月·等权</th><th>累计·市值加权</th><th>累计·等权</th></tr></thead>
              <tbody>
                {month.presets.map(row => <tr key={row.preset}><th scope="row">{labelOf(row.preset)}</th><td>{percent(row.monthCap)}</td><td>{percent(row.monthEqual)}</td><td>{percent(row.cumulativeCap)}</td><td>{percent(row.cumulativeEqual)}</td></tr>)}
                <tr><th scope="row">股票池基准</th><td>{percent(month.universe.monthCap)}</td><td>{percent(month.universe.monthEqual)}</td><td>{percent(month.universe.cumulativeCap)}</td><td>{percent(month.universe.cumulativeEqual)}</td></tr>
              </tbody>
            </table></div>
          </div>
        ))}
      </section>

      {changes.length > 0 && <section aria-labelledby="fq-fw-changes-title">
        <h3 id="fq-fw-changes-title">相邻快照的调入、调出与换手</h3>
        <p>换手按流通市值权重变化的一半计算；名单按相邻两期前 20% 持仓对比。</p>
        {changes.map(change => <details className="fq-fw-details" key={`${change.from}-${change.to}-${change.preset}`}>
          <summary>{change.from} → {change.to} · {labelOf(change.preset)} · 换手 {percent(change.turnover)}</summary>
          <div className="fq-fw-change-body"><div className="fq-fw-change-columns">
            <div><h5>调入 {change.added.length} 只</h5>{change.added.length === 0 ? <p>无</p> : <ul className="fq-fw-code-list">{change.added.map(code => <li key={code}>{nameOf(code)}</li>)}</ul>}</div>
            <div><h5>调出 {change.removed.length} 只</h5>{change.removed.length === 0 ? <p>无</p> : <ul className="fq-fw-code-list">{change.removed.map(code => <li key={code}>{nameOf(code)}</li>)}</ul>}</div>
          </div></div>
        </details>)}
      </section>}

      {first && <section aria-labelledby="fq-fw-first-title">
        <h3 id="fq-fw-first-title">首期前 20% 持股</h3>
        <p>展开可查看 {first.asof} 冻结的代码、名称与流通市值权重。名称取自同期选股快照，缺失时不影响代码核对。</p>
        <div className="fq-fw-holdings">{presetKeys.map(preset => {
          const meta = metaByKey.get(preset)
          if (isBeforePresetSince(first.asof, meta?.since)) {
            return <p key={preset} className="fq-fw-since">{labelOf(preset)} · {formatSinceTracking(meta!.since!)}</p>
          }
          const holding = first.holdings[preset]
          if (!holding) return null
          return <FirstHoldingDetails key={preset} label={labelOf(preset)} holding={holding} names={names} observed={!officialPresets.has(preset)} />
        })}</div>
      </section>}
    </div>
  )
}
