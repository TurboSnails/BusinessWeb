import React from 'react'
import { SIGNALS, computeStage, signalTone } from '../../macro/stages'
import { ageInDays } from '../../macro/indicators'
import { signalReadout } from '../../macro/readout'
import { type MacroLive } from '../../macro/useMacroSnapshot'
import { AlertTriangle, Gauge, Info, RefreshCw, ShieldCheck } from 'lucide-react'
import { Bullets, Card, Note, Pill, TONE, grid } from './planUi'
import { DRAWDOWN_LADDER, SCENARIOS } from '../plan2026Data'

const LIVE_TEXT: Record<MacroLive, string> = { idle: '静态快照', loading: '正在取实时数据…', live: '实时数据', fallback: '静态快照（实时数据暂不可用）' }

export const Dashboard: React.FC<{
  values: Record<string, number>
  dates: Record<string, string>
  generatedAt: string
  live: MacroLive
  onRefresh: () => void
}> = ({ values, dates, generatedAt, live, onRefresh }) => {
  const { stage, entered, score } = computeStage(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])))
  const readout = signalReadout(values, stage)

  return (
    <div className="ui-stack ui-stack--lg">
      <Card
        title="信号仪表盘"
        icon={<Gauge size={18} />}
        right={
          <div className="ui-cluster">
            <span className="plan-small plan-muted">{LIVE_TEXT[live]}{generatedAt ? ` · 快照 ${generatedAt}` : ''}</span>
            <button type="button" className="tool-btn tool-btn--primary" onClick={onRefresh} disabled={live === 'loading'}>
              <RefreshCw size={14} /> {live === 'loading' ? '获取中…' : '刷新全部'}
            </button>
          </div>
        }
      >
        <Note>读数全部自动获取，无需输入：先显示每月更新的快照，再用实时接口覆盖（与观察盘、宏观页同一套数据），按阈值着色并折算阶段。</Note>
        {generatedAt && ageInDays(generatedAt) > 35 && live !== 'live' && (
          <div className="plan-mt"><Note tone="yellow">自动快照已有 {ageInDays(generatedAt)} 天没更新且实时数据不可用，读数可能过期；请检查 macro-snapshot 工作流。</Note></div>
        )}
        <div className="ui-table-wrap plan-table-wrap plan-mt">
          <table className="ui-table plan-table">
            <thead>
              <tr>
                {['信号', '当前值', '预警 ≥', '危险 ≥', '状态', '数据来源'].map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SIGNALS.map(s => {
                const v = values[s.id] ?? NaN
                const tone = signalTone(s, v)
                return (
                  <tr key={s.id}>
                    <td className="plan-minw-200">
                      <div className="plan-strong">{s.name}</div>
                      <div className="plan-xs plan-muted">{s.hint}</div>
                    </td>
                    <td className="plan-w-140">
                      <div className="plan-strong">{Number.isFinite(v) ? v : '暂缺'}<span className="plan-xs plan-muted plan-nowrap"> {s.unit === 'pp' ? '个百分点' : s.unit}</span></div>
                      <div className="plan-xs plan-muted">{dates[s.id] ? `数据日 ${dates[s.id].slice(5)}` : ''}</div>
                    </td>
                    <td>{s.yellow}</td>
                    <td>{s.red}</td>
                    <td>
                      <Pill tone={tone}>{tone === 'gray' ? '暂缺' : tone === 'green' ? '正常' : tone === 'yellow' ? '预警' : '危险'}</Pill>
                    </td>
                    <td className="plan-small plan-muted">{s.source}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="自动解读" icon={<Info size={18} />}>
        <p className="plan-body plan-strong">{readout.headline}</p>
        <Bullets items={readout.lines} tone="gray" />
      </Card>

      <Card title={`当前阶段：${stage.name}`} icon={<AlertTriangle size={18} />} accent={TONE[stage.tone].fg}>
        <div className="ui-cluster plan-mb">
          <Pill tone={stage.tone}>阶段 {stage.level}</Pill>
          <span className="plan-small plan-muted">有数据 {entered}/{SIGNALS.length} 项 · 风险分 {score}（危险计2分，预警计1分）</span>
        </div>
        {entered < 3 ? (
          <Note tone="yellow">可用读数不足 3 项，阶段判断暂无参考意义。</Note>
        ) : (
          <>
            <p className="plan-body">{stage.summary}</p>
            <div className={grid(280)}>
              <div>
                <div className="plan-kicker plan-kicker--do">要做</div>
                <Bullets items={stage.does} tone="green" />
              </div>
              <div>
                <div className="plan-kicker plan-kicker--dont">不做</div>
                <Bullets items={stage.doesNot} tone="red" />
              </div>
            </div>
          </>
        )}
        <div className="plan-mt">
          <Note tone="gray">阶段用来检查风险预算，不是择时信号。旧版的“做空 PSQ/SH、加杠杆ETF”整套打法已删除，与“不预测、不加杠杆”的原则相悖。</Note>
        </div>
      </Card>

      <div className={grid(520)}>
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
