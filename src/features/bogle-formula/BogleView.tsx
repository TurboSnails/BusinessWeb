import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  bogleReturn,
  bogleScenarios,
  clampInput,
  fmtPct,
  type BogleInput,
  type BoglePreset,
  type BoglePresetId,
} from './model'
import {
  buildConsensusPresets,
  FALLBACK_PRESETS,
  parseConsensus,
  presetById,
} from './consensus'
import PlainCard from '../../components/PlainCard'
import { loadDataJson } from '../../utils/dataJson'
import './bogle.css'

const FIELDS: { key: keyof BogleInput; label: string; min: number; max: number; step: number; unit: string }[] = [
  { key: 'dividendYield', label: '初始股息率 DY', min: 0, max: 8, step: 0.01, unit: '%' },
  { key: 'earningsGrowth', label: '共识折算增速 g', min: -5, max: 20, step: 0.1, unit: '%' },
  { key: 'peStart', label: '起点估值', min: 5, max: 50, step: 0.1, unit: '×' },
  { key: 'peEnd', label: '终点估值', min: 5, max: 50, step: 0.1, unit: '×' },
  { key: 'years', label: '持有年数 N', min: 1, max: 30, step: 1, unit: '年' },
]

function Field({
  label, value, min, max, step, unit, onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (v: number) => void
}): JSX.Element {
  return (
    <div className="bogle__field">
      <label>{label}</label>
      <div className="bogle__field-row">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={e => onChange(Number(e.target.value))}
        />
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={Number.isInteger(step) ? value : Number(value.toFixed(2))}
          aria-label={`${label}数值`}
          onChange={e => onChange(Number(e.target.value))}
        />
      </div>
      <span className="visually-hidden">{unit}</span>
    </div>
  )
}

/** 和 scenarios 的四种终点一一对应 */
const PLAIN_SCENARIOS = ['还是现在这么贵', '回到平常价', '比平常便宜两成', '比平常贵四分之一'] as const

export default function BogleView(): JSX.Element {
  const [presets, setPresets] = useState<BoglePreset[]>(FALLBACK_PRESETS)
  const [presetId, setPresetId] = useState<BoglePresetId | 'custom'>('spx-cape')
  const [input, setInput] = useState<BogleInput>(FALLBACK_PRESETS[0]!.input)
  const [loadNote, setLoadNote] = useState('正在读市场共识…')
  const [sources, setSources] = useState<string[]>([])

  useEffect(() => {
    const ac = new AbortController()
    Promise.allSettled([
      loadDataJson('us-market-data.json', { signal: ac.signal }),
      loadDataJson('index-history.json', { signal: ac.signal }),
      loadDataJson('jixing-table.json', { signal: ac.signal }),
      loadDataJson('jixing-global.json', { signal: ac.signal }),
    ]).then(results => {
      if (ac.signal.aborted) return
      const [usMarket, indexHistory, jixingTable, jixingGlobal] = results.map(r => r.status === 'fulfilled' ? r.value : null)
      const snap = parseConsensus({ usMarket, indexHistory, jixingTable, jixingGlobal })
      const next = buildConsensusPresets(snap)
      setPresets(next)
      setSources(snap.sources)
      setLoadNote(snap.sources.length
        ? `默认值已按市场共识 / 现价填入（截至 ${snap.asOf}）。可改滑条；一改就算自定义。`
        : '共识读数没拉全，先用兜底默认值。')
      setPresetId(id => {
        if (id === 'custom') return id
        setInput(presetById(next, id).input)
        return id
      })
    })
    return () => ac.abort()
  }, [])

  const preset = presetId === 'custom' ? null : presetById(presets, presetId)

  const applyPreset = (id: BoglePresetId): void => {
    const next = presetById(presets, id)
    setPresetId(id)
    setInput(next.input)
  }

  const patch = (partial: Partial<BogleInput>): void => {
    setPresetId('custom')
    setInput(prev => clampInput(partial, prev))
  }

  const result = useMemo(() => bogleReturn(input), [input])
  const peLabel = preset?.peLabel ?? '估值'
  const scenarios = useMemo(() => {
    const mid = input.peEnd
    const richer = Math.min(80, mid * 1.25)
    const cheaper = Math.max(1, mid * 0.8)
    return bogleScenarios(
      {
        dividendYield: input.dividendYield,
        earningsGrowth: input.earningsGrowth,
        peStart: input.peStart,
        years: input.years,
      },
      [
        { label: '估值不变', peEnd: input.peStart },
        { label: `共识终点（${mid.toFixed(1)}）`, peEnd: mid },
        { label: '再便宜约 20%', peEnd: cheaper },
        { label: '再贵约 25%', peEnd: richer },
      ],
    )
  }, [input])

  const inv = result?.investmentReturn ?? 0
  const spec = result?.speculativeReturn ?? 0
  const absInv = Math.abs(inv)
  const absSpec = Math.abs(spec)
  const denom = absInv + absSpec || 1
  const invShare = (absInv / denom) * 100
  const specShare = (absSpec / denom) * 100
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = barRef.current
    if (!el) return
    el.style.setProperty('--bogle-inv-w', `${invShare}%`)
    el.style.setProperty('--bogle-spec-w', `${specShare}%`)
  }, [invShare, specShare])

  return (
    <section className="bogle" aria-labelledby="bogle-title">
      <h2 id="bogle-title" className="visually-hidden">伯格预期收益</h2>
      {result && <PlainCard testId="bogle-plain"
        title={`${preset ? preset.label.split(' · ')[0] : '按你填的数算'}：要是回到平常价，以后 ${input.years} 年平均每年约${result.expectedReturn >= 0 ? '赚' : '亏'} ${Math.abs(result.expectedReturn).toFixed(1)}%`}
        action="什么都不用做。这是照公式估的，不是预测，更不是说明年会怎样。"
        rows={scenarios.map((row, i) => ({
          id: row.label,
          label: `假设 ${input.years} 年后${i === 3 && input.peStart > input.peEnd ? '仍' : ''}${PLAIN_SCENARIOS[i]}`,
          word: row.result ? `每年大约${row.result.expectedReturn < 0 ? '亏' : '赚'} ${Math.abs(row.result.expectedReturn).toFixed(1)}%` : '算不出',
          tone: !row.result ? 'missing' as const : row.result.expectedReturn < 0 ? 'bad' as const : 'mid' as const,
        }))}
        note={`赚的钱分两块：公司自己赚的，和大家愿意出多贵的价。${spec < 0 ? '现在比平常贵，以后回到平常价，第二块就是亏的。' : '现在不比平常贵，以后回到平常价，第二块不会亏。'}`} />}

      <div className="bogle__presets" role="group" aria-label="市场预设">
        {presets.map(p => (
          <button
            key={p.id}
            type="button"
            className="bogle__preset"
            aria-pressed={presetId === p.id}
            onClick={() => applyPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <details className="bogle__how">
        <summary>这些数怎么来的、公式是什么</summary>
        <p className="bogle__formula" aria-hidden="true">
          <strong>R</strong> = DY + g + s ｜ s = (PE<sub>end</sub> / PE<sub>start</sub>)<sup>1/N</sup> − 1
        </p>
        <p className="bogle__lead">
          默认值跟市场走：股息与起点估值用现价，终点用该口径历史中位，增速把分析师明年共识只扛前两年再回到长期名义。
          改终点估值，看投机项怎么吃掉或放大投资收益。
        </p>
        <p className="bogle__note">
          {presetId === 'custom' ? '已改成自定义输入。' : `${preset?.note ?? ''} 数据约 ${preset?.asOf ?? '—'}。`}
        </p>
        <p className="bogle__note">{loadNote}{sources.length ? ` 来源：${sources.join('；')}。` : ''}</p>
      </details>

      <div className="bogle__grid">
        <div className="bogle__inputs">
          {FIELDS.map(f => (
            <Field
              key={f.key}
              label={f.key === 'peStart' || f.key === 'peEnd' ? `${f.label}（${peLabel}）` : f.label}
              value={input[f.key]}
              min={f.min}
              max={f.max}
              step={f.step}
              unit={f.unit}
              onChange={v => patch({ [f.key]: v })}
            />
          ))}
        </div>

        <div className="bogle__out" aria-live="polite">
          {result ? (
            <>
              <div className="bogle__hero">
                <span className="bogle__hero-label">预期年化名义收益 R</span>
                <span className="bogle__hero-num">{fmtPct(result.expectedReturn)}</span>
                <p className="bogle__hero-sub">
                  {input.years} 年累计约 {fmtPct(result.cumulative, 0)}（复利）
                </p>
              </div>
              <div className="bogle__stack">
                <div className="bogle__bar" ref={barRef} aria-hidden="true">
                  <span className="bogle__bar-inv" />
                  <span className={`bogle__bar-spec${spec < 0 ? ' is-neg' : ''}`} />
                </div>
                <ul className="bogle__legend">
                  <li className="bogle__legend-inv">
                    <i aria-hidden="true" />投资收益 DY+g = {fmtPct(result.investmentReturn)}
                  </li>
                  <li className={`bogle__legend-spec${spec < 0 ? ' is-neg' : ''}`}>
                    <i aria-hidden="true" />投机收益 s = {fmtPct(result.speculativeReturn)}
                  </li>
                </ul>
              </div>
            </>
          ) : (
            <p>输入无效：估值与年数须为正。</p>
          )}
        </div>
      </div>

      <div className="bogle__table-wrap">
        <table className="bogle__table">
          <caption className="visually-hidden">不同终点估值下的伯格预期收益</caption>
          <thead>
            <tr>
              <th scope="col">终点假设</th>
              <th scope="col">终点倍数</th>
              <th scope="col">投机 s</th>
              <th scope="col">预期 R</th>
            </tr>
          </thead>
          <tbody>
            {scenarios.map(row => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.peEnd.toFixed(1)}</td>
                <td>{row.result ? fmtPct(row.result.speculativeReturn) : '—'}</td>
                <td>{row.result ? fmtPct(row.result.expectedReturn) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="bogle__warn">
        名义长期框架，不是明年收益预测；不处理回购、稀释、税、汇率与费用。
        g 的默认是「明年共识 × 前两年 + 长期名义」，不是把明年增速填满十年。不构成买卖建议。
      </p>
    </section>
  )
}
