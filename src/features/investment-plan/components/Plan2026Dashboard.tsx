import { Details } from '../../../components/ui/Details'
import React, { useState } from 'react'
import { SIGNALS, computeStage, signalTone } from '../../macro/stages'
import { ageInDays } from '../../macro/indicators'
import { signalReadout } from '../../macro/readout'
import { type MacroLive } from '../../macro/useMacroSnapshot'
import { Gauge, RefreshCw, ShieldCheck } from 'lucide-react'
import { Bullets, Card, Note, Pill, TONE, grid } from './planUi'
import { DRAWDOWN_LADDER, SCENARIOS } from '../plan2026Data'

const labels = { red: '危险', yellow: '预警', green: '正常', gray: '暂缺', blue: '参考' }
const order = ['red', 'yellow', 'gray', 'green']
const filters = ['全部', '越线', '暂缺'] as const
const LIVE_TEXT: Record<MacroLive, string> = { idle: '静态快照', loading: '正在取实时数据…', live: '实时数据', fallback: '静态快照（实时数据暂不可用）' }

export const Dashboard: React.FC<{
  values: Record<string, number>
  dates: Record<string, string>
  generatedAt: string
  live: MacroLive
  onRefresh: () => void
}> = ({ values, dates, generatedAt, live, onRefresh }) => {
  const [filter, setFilter] = useState<typeof filters[number]>('全部')
  const { stage, entered, score } = computeStage(values)
  const readout = signalReadout(values, stage)
  const stale = !!generatedAt && ageInDays(generatedAt) > 35 && live !== 'live'
  const usable = entered >= 3 && !stale
  const rows = SIGNALS.map(s => ({ ...s, value: values[s.id], tone: signalTone(s, values[s.id]) }))
    .sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone))
  const groups = {
    全部: rows,
    越线: rows.filter(s => s.tone === 'red' || s.tone === 'yellow'),
    暂缺: rows.filter(s => s.tone === 'gray'),
  }
  return (
    <div className="ui-stack ui-stack--lg">
      <Card title="风险阶段" icon={<Gauge size={18} />} right={
        <div className="ui-cluster">
          <span className="plan-small plan-muted" role="status">{LIVE_TEXT[live]}{generatedAt && ' · ' + generatedAt.slice(0, 10)}</span>
          <button type="button" className="tool-btn tool-btn--primary" onClick={onRefresh} disabled={live === 'loading'}>
            <RefreshCw size={14} /> {live === 'loading' ? '获取中…' : '刷新全部'}
          </button>
        </div>
      }>
        {usable ? <>
          <div className="annual-stage">
            <Pill tone={stage.tone}>{stage.name} · {score} 分</Pill>
            <span>{stage.summary}</span>
          </div>
          <div className="annual-rules">
            <div><b>按计划执行</b><Bullets items={stage.does} tone="green" /></div>
            <div><b>避免的动作</b><Bullets items={stage.doesNot} tone="red" /></div>
          </div>
        </> : <Note tone="yellow">{stale ? '快照已超过 35 天，以下读数仅供回看。请刷新后再核对阶段。' :
          '可用读数不足 3 项，暂不判断阶段。'}</Note>}
      </Card>

      <Card title="六项风险信号" right={
        <div className="annual-filters" role="group" aria-label="筛选风险信号">
          {filters.map(f => <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f} {groups[f].length}
          </button>)}
        </div>
      }>
        <ul className="annual-signals">
          {groups[filter].map(s => (
            <li key={s.id}>
              <div><b>{s.name}</b><small>{s.id === 'dd' ? '以正数表示回撤幅度' : s.hint}</small></div>
              <div><strong className={'plan-tone is-' + s.tone}>{Number.isFinite(s.value) ?
                s.value + ' ' + (s.unit === 'pp' ? '个百分点' : s.unit) : '—'}</strong><small>{dates[s.id]}</small></div>
              <Pill tone={s.tone}>{labels[s.tone]}</Pill>
              <div><span>预警 ≥ {s.yellow}　危险 ≥ {s.red}</span><small>{s.source}</small></div>
            </li>
          ))}
        </ul>
        {!groups[filter].length && <p role="status">本次读数没有{filter}项。</p>}
        <p className="plan-muted plan-small">有数据 {entered} / {SIGNALS.length} 项。预警计 1 分，危险计 2 分。阶段用于检查风险预算，不能单独决定买卖。</p>
        <Details foldId="readout" className="annual-readout">
          <summary>自动解读</summary>
          <p>{stale ? '以下是历史快照的解读。' : ''}{readout.headline}</p>
          <Bullets items={readout.lines} />
        </Details>
      </Card>

      <div id="plan-drawdown" className={grid(520)}>
        <Card title="回撤梯度：危机时怎么补" icon={<ShieldCheck size={18} />}>
          <div className="ui-table-wrap plan-table-wrap">
            <table className="ui-table plan-table">
              <thead>
                <tr>
                  {['标普自高点', '动作', '细则'].map(h => <th key={h}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {DRAWDOWN_LADDER.map(r => (
                  <tr key={r.dd}>
                    <td className="plan-strong plan-nowrap plan-red">{r.dd}</td>
                    <td className="plan-strong plan-nowrap">{r.step}</td>
                    <td className="plan-small plan-muted">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="plan-mt">
            <Note tone="gray">梯度是起点示例，请按你的备用金与风险承受力改写。每一档之间至少隔1到2周。</Note>
          </div>
        </Card>
      </div>

      <div>
        <h3 className="plan-card__title plan-section-title">四种情景的预案</h3>
        <div className={grid(250)}>
          {SCENARIOS.map(s => (
            <Card key={s.name} accent={TONE[s.tone].fg}>
              <div className={`plan-strong plan-mb-sm plan-tone is-${s.tone}`}>{s.name}</div>
              <div className="plan-kicker">观察信号</div>
              <Bullets items={s.watch} tone={s.tone} />
              <div className="plan-kicker plan-kicker--gap">历史倾向（不是预测）</div>
              <div className="plan-small">{s.effect}</div>
              <div className="plan-kicker plan-kicker--gap">预案动作</div>
              <Bullets items={s.act} tone={s.tone} />
            </Card>
          ))}
        </div>
        <div className="plan-mt">
          <Note tone="gray">旧版给各情景标了 60% / 45% / 30% / 25% 的概率，没有依据，已删除。情景不排序、不给概率，只对照信号。</Note>
        </div>
      </div>
    </div>
  )
}
