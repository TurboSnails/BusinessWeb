// 指标面板（「指标与设置」弹层的上半部分；手机上是底部弹层）：主图、副图各 ≤ 3 个实例，参数可改、可恢复默认。
// 所有指标只用已取到的 K 线在浏览器里计算，增删、改参数都不发行情请求。
import React, { useEffect, useId, useState } from 'react'
import {
  INDICATOR_KEYS, MAX_OVERLAY, MAX_PANE, canAddInstance, clampParams, countInstances, defaultInstance, describeInstance,
  getIndicatorDef, type IndicatorInstance, type IndicatorKey, type IndicatorParams,
} from '../../chart-kernel'

const PARAM_LABEL: Record<string, string> = {
  periods: '周期', n: '周期', k: '倍数', fast: '快线', slow: '慢线', signal: '信号线', m1: 'K 平滑', m2: 'D 平滑',
}

/** 输入框先改草稿，失焦或回车才提交（提交时夹取到允许范围） */
function ParamField({ label, value, onCommit, hint }: {
  label: string
  value: string
  onCommit: (raw: string) => void
  hint?: string
}): JSX.Element {
  const [draft, setDraft] = useState(value)
  const id = useId()
  useEffect(() => { setDraft(value) }, [value])
  return (
    <label className="sl-ind__param" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        inputMode="decimal"
        value={draft}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onCommit(draft) }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onCommit(draft) } }}
      />
      {hint && <span id={`${id}-hint`} className="sl-ind__param-hint">{hint}</span>}
    </label>
  )
}

function InstanceRow({ inst, skipReason, onChange, onRemove, onNotes }: {
  inst: IndicatorInstance
  skipReason?: string
  onChange: (next: IndicatorInstance) => void
  onRemove: () => void
  onNotes: (notes: string[]) => void
}): JSX.Element {
  const def = getIndicatorDef(inst.key)
  const commit = (name: string, raw: string) => {
    const isList = Array.isArray(def.defaults[name])
    const parsed: IndicatorParams = { ...inst.params }
    if (isList) parsed[name] = raw.split(/[,，\s]+/).filter(Boolean).map(Number)
    else parsed[name] = raw.trim() === '' ? NaN : Number(raw)
    const r = clampParams(inst.key, parsed)
    onNotes(r.adjusted)
    onChange({ key: inst.key, params: r.params })
  }
  const isDefault = JSON.stringify(inst.params) === JSON.stringify(def.defaults)
  return (
    <li className="sl-ind__row">
      <div className="sl-ind__row-head">
        <b>{def.label}</b>
        <span className="sl-ind__desc">{describeInstance(inst)}</span>
        {skipReason && <span className="sl-ind__skip">未显示：{skipReason}</span>}
        <span className="sl-ind__row-actions">
          {def.paramOrder.length > 0 && (
            <button
              type="button"
              aria-label={`恢复默认 ${def.short}`}
              aria-disabled={isDefault}
              onClick={() => { if (isDefault) return; onNotes([]); onChange(defaultInstance(inst.key)) }}
            >
              恢复默认
            </button>
          )}
          <button type="button" aria-label={`删除 ${def.short}`} onClick={onRemove}>删除</button>
        </span>
      </div>
      {def.paramOrder.length > 0 && (
        <div className="sl-ind__params">
          {def.paramOrder.map(name => {
            const v = inst.params[name]
            const [lo, hi] = def.limits[name]
            const isList = Array.isArray(v)
            return (
              <ParamField
                key={name}
                label={`${def.short} ${PARAM_LABEL[name] ?? name}`}
                value={isList ? (v as number[]).join(',') : String(v)}
                hint={isList ? `${lo}～${hi}，逗号分隔，最多 6 个` : `${lo}～${hi}`}
                onCommit={raw => commit(name, raw)}
              />
            )
          })}
        </div>
      )}
      <p className="sl-ind__note">{def.note}</p>
    </li>
  )
}

export default function IndicatorPanel({ indicators, skipped, onChange }: {
  indicators: readonly IndicatorInstance[]
  /** 当前数据下没画出来的实例（键 → 原因） */
  skipped: ReadonlyMap<IndicatorKey, string>
  onChange: (next: IndicatorInstance[]) => void
}): JSX.Element {
  const [notes, setNotes] = useState<string[]>([])
  const count = countInstances(indicators)
  const overlays = indicators.filter(i => getIndicatorDef(i.key).placement === 'overlay')
  const panes = indicators.filter(i => getIndicatorDef(i.key).placement === 'pane')

  const replace = (key: IndicatorKey, next: IndicatorInstance) => onChange(indicators.map(i => (i.key === key ? next : i)))
  const remove = (key: IndicatorKey) => { setNotes([]); onChange(indicators.filter(i => i.key !== key)) }
  const add = (key: IndicatorKey) => { setNotes([]); onChange([...indicators, defaultInstance(key)]) }

  const section = (title: string, list: IndicatorInstance[], used: number, max: number) => (
    <fieldset className="sl-ind__group">
      <legend>{title}（{used} / {max}）</legend>
      {list.length ? (
        <ul className="sl-ind__list">
          {list.map(inst => (
            <InstanceRow
              key={inst.key}
              inst={inst}
              skipReason={skipped.get(inst.key)}
              onChange={next => replace(inst.key, next)}
              onRemove={() => remove(inst.key)}
              onNotes={setNotes}
            />
          ))}
        </ul>
      ) : <p className="sl-chart__settings-hint">没有指标</p>}
    </fieldset>
  )

  return (
    <div className="sl-ind" data-testid="indicator-panel">
      {section('主图指标', overlays, count.overlay, MAX_OVERLAY)}
      {section('副图', panes, count.pane, MAX_PANE)}
      {notes.length > 0 && <p className="sl-ind__adjusted" role="status">已调整：{notes.join('；')}</p>}
      <fieldset className="sl-ind__group">
        <legend>添加指标</legend>
        <div className="sl-ind__add">
          {INDICATOR_KEYS.filter(k => !indicators.some(i => i.key === k)).map(k => {
            const def = getIndicatorDef(k)
            const can = canAddInstance(indicators, k)
            return (
              <button key={k} type="button" disabled={!can.ok} title={can.reason} onClick={() => add(k)}>
                + {def.short}<span className="sl-ind__add-label">{def.label}</span>
                {!can.ok && <span className="visually-hidden">（{can.reason}）</span>}
              </button>
            )
          })}
        </div>
        <p className="sl-chart__settings-hint">
          均线组（一组 1～6 条均线）算 1 个主图指标。RSI、KDJ、BOLL 与技术选股页用同一公式；两页的复权基准与数据源不同时读数可能不同。
        </p>
      </fieldset>
    </div>
  )
}
