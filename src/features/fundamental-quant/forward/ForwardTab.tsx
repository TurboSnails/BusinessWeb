import { useMemo, useState } from 'react'
import { useForward, useScreen } from '../data'
import { forwardScreenNotice } from '../integrity'
import type { ForwardSnapshot, PresetKey, PresetMeta } from '../types'
import {
  formatSinceTracking, frozenBeforeObservationMonth, holdingChanges, isBeforePresetSince, nextCalendarMonth, realizedPerformance, stockNames,
  type RealizedReturns,
} from './calculations'
import './ForwardTab.css'

function percent(value: number): string {
  return `${(value * 100).toFixed(2)}%`
}

const freezeTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
})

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
        <tbody>{holding.code.map((code, index) => <tr key={code}><td>{code}</td><td>{names.get(code) ?? '名称待补'}</td><td>{percent(holding.wCap[index])}</td></tr>)}</tbody>
      </table></div>}
    </details>
  )
}

function holdingCell(
  snapshot: ForwardSnapshot,
  preset: PresetKey,
  meta: PresetMeta | undefined,
): string {
  if (meta?.since && isBeforePresetSince(snapshot.asof, meta.since)) {
    return formatSinceTracking(meta.since)
  }
  const holding = snapshot.holdings[preset]
  return holding ? `${holding.code.length} 只` : '无记录'
}

function ReturnCells({ monthCap, monthEqual, cumulative }: RealizedReturns): JSX.Element {
  return <>
    <td>{percent(monthCap)}</td>
    <td>{percent(monthEqual)}</td>
    <td>{cumulative?.fromMonth ?? '—'}</td>
    <td>{cumulative ? percent(cumulative.cap) : '—'}</td>
    <td>{cumulative ? percent(cumulative.equal) : '—'}</td>
  </>
}

export function ForwardTab(): JSX.Element {
  const load = useForward()
  const screenLoad = useScreen()
  const screen = screenLoad.state === 'ok' ? screenLoad.data : null
  const screenLoading = screenLoad.state === 'loading'
  const screenNotice = useMemo(() => load.state === 'ok' && !screenLoading
    ? forwardScreenNotice(load.data, screen)
    : null, [load, screenLoading, screen])
  const matchedScreen = screenNotice ? null : screen
  const snapshots = useMemo(() => load.state === 'ok' ? [...load.data.snapshots].sort((a, b) => a.asof.localeCompare(b.asof)) : [], [load])
  const names = useMemo(() => stockNames(matchedScreen), [matchedScreen])
  const presetMetas = useMemo(() => matchedScreen?.presets ?? [], [matchedScreen])
  const presetLabels = useMemo(() => new Map(presetMetas.map(preset => [preset.key, preset.label])), [presetMetas])
  const metaByKey = useMemo(() => new Map(presetMetas.map(preset => [preset.key, preset])), [presetMetas])

  if (load.state === 'loading') return <p className="fq-fw-state" role="status">正在读取前推跟踪…</p>
  if (load.state === 'error') return <p className="fq-fw-state fq-fw-error" role="alert">{load.message ?? '前推跟踪暂时无法读取，请稍后重试。'}</p>
  const freshnessNotice = load.notice && <p className="fq-fw-note" role="status">{load.notice}</p>
  if (load.data.official.length === 0 && snapshots.length === 0) return <>
    {freshnessNotice}
    <p className="fq-fw-state">暂无前推跟踪记录。</p>
  </>
  const officialPresets = new Set(load.data.official.map(item => item.preset))
  const presetKeys = [...new Set([
    ...presetMetas.map(preset => preset.key),
    ...snapshots.flatMap(snapshot => Object.keys(snapshot.holdings) as PresetKey[]),
  ])]
  const changes = holdingChanges(snapshots)
  const realizedMonths = realizedPerformance(snapshots)
  const first = snapshots[0]
  const nameOf = (code: string): string => `${code} ${names.get(code) ?? '名称待补'}`
  const labelOf = (preset: PresetKey): string => presetLabels.get(preset) ?? preset

  return (
    <div className="fq-fw" data-testid="forward-tab">
      {freshnessNotice}
      {screenNotice && <p className="fq-fw-note">{screenNotice}</p>}
      <section className="fq-fw-official" aria-labelledby="fq-fw-official-title">
        <h3 id="fq-fw-official-title">已预注册规则的正式前推</h3>
        {load.data.official.length === 0 ? <p>目前尚无正式前推记录。</p> : load.data.official.map(official => (
          <article className="fq-fw-official-card" key={official.preset}>
            <h4>{labelOf(official.preset)} · {official.label}</h4>
            <p className="fq-fw-source">正式记录采用{official.metric === 'tmu_cap' ? '市值加权' : '等权'}月超额，按原值换算为百分数展示。</p>
            {official.months.length === 0 ? <p>尚无已记账月份。</p> : <ul>{official.months.map(month => (
              <li key={month.period}>{month.period}：月超额 {percent(month.value)}</li>
            ))}</ul>}
          </article>
        ))}
      </section>

      <section aria-labelledby="fq-fw-snapshot-title">
        <h3 id="fq-fw-snapshot-title">页面快照跟踪</h3>
        <p className="fq-fw-note">{load.data.note.replace(/。$/, '')}。本节所有名单和收益均为页面观察。同一预设的正式前推以上方记账为准。</p>
        {snapshots.length === 0 ? <p>尚无页面快照。</p> : <div className="fq-fw-table-wrap">
          <table className="fq-fw-table">
            <thead><tr><th>选股日期</th><th>冻结时间（北京时间）</th>{presetKeys.map(preset => <th key={preset}>{labelOf(preset)}{!officialPresets.has(preset) && <span className="fq-fw-observed">非预注册，仅观察</span>}</th>)}</tr></thead>
            <tbody>{snapshots.map(snapshot => <tr key={snapshot.asof}><th scope="row">{snapshot.asof}</th>
              <td><time dateTime={snapshot.frozenAt}>{freezeTime.format(new Date(snapshot.frozenAt))}</time>
                {!frozenBeforeObservationMonth(snapshot) && <span className="fq-fw-observed">观察月开始后冻结，仅供回填复盘</span>}
              </td>
              {presetKeys.map(preset => <td key={preset}>{holdingCell(snapshot, preset, metaByKey.get(preset))}</td>)}</tr>)}</tbody>
          </table>
        </div>}
      </section>

      <section aria-labelledby="fq-fw-realized-title">
        <h3 id="fq-fw-realized-title">页面观察的模拟收益</h3>
        {realizedMonths.length === 0 ? <p className="fq-fw-empty-month">{first
          ? `首期选股日为 ${first.asof}，首个观察月为 ${nextCalendarMonth(first.asof)}。目前尚无月度收益记录。`
          : '尚无月度收益记录。'}</p> : <>
          <p>收益根据冻结名单模拟成交。累计按连续月份和相同成本口径分段，回填月份也会中断累计。比较累计收益时请核对起始月。</p>
          {realizedMonths.map(month => (
            <div className="fq-fw-month" key={month.periodEnd}>
              <h4>截至 {month.periodEnd}<small>（{month.netOfCost ? '已扣成本' : '未扣成本'}{!month.frozenBeforeMonth && ' · 回填观察'}）</small></h4>
              {!month.frozenBeforeMonth && <p className="fq-fw-muted">该观察月开始时名单尚未冻结。本月收益仅供回填复盘，累计从后续完整的观察月起计。</p>}
              <div className="fq-fw-table-wrap"><table className="fq-fw-table">
                <thead><tr><th>规则</th><th>当月·市值加权</th><th>当月·等权</th><th>累计起始月</th><th>累计·市值加权</th><th>累计·等权</th></tr></thead>
                <tbody>
                  {month.presets.map(row => <tr key={row.preset}><th scope="row">{labelOf(row.preset)}</th><ReturnCells {...row} /></tr>)}
                  <tr><th scope="row">股票池基准</th><ReturnCells {...month.universe} /></tr>
                </tbody>
              </table></div>
            </div>
          ))}
        </>}
      </section>

      {snapshots.length > 0 && <section aria-labelledby="fq-fw-changes-title">
        <h3 id="fq-fw-changes-title">相邻月的目标持仓变动</h3>
        <p>对比相邻两个月均有名单的预设。目标换手取流通市值目标权重绝对变化之和的一半，实际成交受调仓前权重、涨跌停和停牌影响。</p>
        {changes.length === 0 && <p>暂无可比较的相邻月持仓。</p>}
        {changes.map(change => <details className="fq-fw-details" key={`${change.from}-${change.to}-${change.preset}`}>
          <summary>{change.from} → {change.to} · {labelOf(change.preset)} · 目标换手 {percent(change.turnover)}</summary>
          <div className="fq-fw-change-body"><div className="fq-fw-change-columns">
            <div><h5>调入 {change.added.length} 只</h5>{change.added.length === 0 ? <p>无</p> : <ul className="fq-fw-code-list">{change.added.map(code => <li key={code}>{nameOf(code)}</li>)}</ul>}</div>
            <div><h5>调出 {change.removed.length} 只</h5>{change.removed.length === 0 ? <p>无</p> : <ul className="fq-fw-code-list">{change.removed.map(code => <li key={code}>{nameOf(code)}</li>)}</ul>}</div>
          </div></div>
        </details>)}
      </section>}

      {first && <section aria-labelledby="fq-fw-first-title">
        <h3 id="fq-fw-first-title">各预设首份前 20% 名单</h3>
        <p>展开可查看各预设首份非空名单的证券代码和流通市值目标权重。{matchedScreen && '名称取自当前选股快照。'}</p>
        <div className="fq-fw-holdings">{presetKeys.map(preset => {
          const meta = metaByKey.get(preset)
          const entry = snapshots.find(snapshot => snapshot.holdings[preset]?.code.length)
          const holding = entry?.holdings[preset]
          if (!entry || !holding) {
            if (meta?.since) return <p key={preset} className="fq-fw-since">{labelOf(preset)} · {formatSinceTracking(meta.since)}</p>
            return null
          }
          return <FirstHoldingDetails key={preset} label={`${labelOf(preset)} · ${entry.asof}`} holding={holding} names={names} observed={!officialPresets.has(preset)} />
        })}</div>
      </section>}
    </div>
  )
}
