import React from 'react'
import { type Stage } from '../../macro/stages'
import { LayoutDashboard, PieChart, ShieldCheck, Target } from 'lucide-react'
import { type Tone, dayDiff, fmtMoney, num } from '../planFormat'
import { Card, Note, Pill, grid, useExampleState } from './planUi'
import { type CalEvent } from '../plan2026Data'

/* ───────────────────────── 页签：总览 ───────────────────────── */

const PRINCIPLES = [
  { title: '不预测，先划线', body: '年初写下“某月会衰退”的剧本，错一次就全盘作废。现在改成：写下什么信号出现、我做什么，没出现就什么也不做。', icon: <Target size={20} /> },
  { title: '钱分三笔', body: '配置底仓管长期，主动额度管学习，备用金管生活。三笔钱互不借用，主动亏了不动底仓。', icon: <PieChart size={20} /> },
  { title: '动作写在事前', body: '再平衡有阈值，危机有回撤梯度，卖出有证伪条件。事到临头只执行，不重新讨论。', icon: <ShieldCheck size={20} /> }
]

export const Overview: React.FC<{ stage: Stage; entered: number; today: Date; nextEvent?: CalEvent }> = ({ stage, entered, today, nextEvent }) => {
  const [total, setTotal] = useExampleState<string>('fund-total', '100')
  const [split, setSplit] = useExampleState<{ base: string; active: string; reserve: string }>('fund-split', { base: '75', active: '20', reserve: '5' })
  const [cap, setCap] = useExampleState<string>('fund-cap', '5')

  const t = num(total)
  const parts = [
    { key: 'base' as const, label: '配置底仓', tone: 'blue' as Tone, role: '长期主体，靠规则管理' },
    { key: 'active' as const, label: '主动额度', tone: 'yellow' as Tone, role: '研究与验证，可以为零' },
    { key: 'reserve' as const, label: '备用金', tone: 'green' as Tone, role: '生活与意外，不投股票' }
  ]
  const sum = parts.reduce((a, p) => a + (num(split[p.key]) || 0), 0)
  const quarter = Math.floor(today.getMonth() / 3) + 1
  const daysLeft = dayDiff(new Date(today.getFullYear(), 11, 31), today)

  return (
    <div className="ui-stack ui-stack--lg">
      <Card title={`${today.getFullYear()} 年 Q${quarter} 收官：这一季只做三件事`} icon={<LayoutDashboard size={18} />} accent="var(--system-blue)">
        <div className={grid(220)}>
          {[
            ['1', '更新信号，确认阶段', `当前阶段「${stage.name}」${entered < 3 ? '（信号不足3项，暂不可靠）' : ''}`],
            ['2', '检查配置偏离与备用金', '到检查日再动，不因为单日涨跌动手'],
            ['3', '为年度复盘收集材料', `距年末还有 ${daysLeft} 天；三季报10/31前披露完`]
          ].map(([n, h, d]) => (
            <div key={n} className="plan-row">
              <div className="plan-step-num" aria-hidden="true">{n}</div>
              <div>
                <div className="plan-strong">{h}</div>
                <div className="plan-small plan-muted">{d}</div>
              </div>
            </div>
          ))}
        </div>
        {nextEvent && (
          <div className="plan-mt">
            <Note>
              下一个关键节点：<b>{nextEvent.date.slice(5).replace('-', '月')}日 {nextEvent.label}</b>
              {nextEvent.firm ? '' : '（约）'}，还有 {dayDiff(new Date(nextEvent.date), today)} 天。{nextEvent.detail}。
            </Note>
          </div>
        )}
      </Card>

      <div className={grid(260)}>
        {PRINCIPLES.map(p => (
          <Card key={p.title}>
            <div className="plan-icon">{p.icon}</div>
            <div className="plan-strong plan-mb-sm">{p.title}</div>
            <div className="plan-small plan-muted plan-relaxed">{p.body}</div>
          </Card>
        ))}
      </div>

      <Card title="资金三笔钱" icon={<PieChart size={18} />}>
        <div className={`${grid(160)} plan-grid--end plan-mb`}>
          <label className="plan-label">
            参考总额（万元）
            <input className="ui-input plan-input-gap" inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} />
          </label>
          <label className="plan-label">
            单一主动标的上限（% 总额）
            <input className="ui-input plan-input-gap" inputMode="decimal" value={cap} onChange={e => setCap(e.target.value)} />
          </label>
        </div>
        <div className="ui-table-wrap plan-table-wrap">
          <table className="ui-table plan-table">
            <thead>
              <tr>
                {['用途', '占比 %', '金额（万元）', '任务'].map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {parts.map(p => (
                <tr key={p.key}>
                  <td><Pill tone={p.tone}>{p.label}</Pill></td>
                  <td className="plan-w-110">
                    <input className="ui-input" inputMode="decimal" value={split[p.key]} onChange={e => setSplit(s => ({ ...s, [p.key]: e.target.value }))} />
                  </td>
                  <td className="plan-strong">{fmtMoney((t * (num(split[p.key]) || 0)) / 100)}</td>
                  <td className="plan-muted">{p.role}</td>
                </tr>
              ))}
              <tr>
                <td className="plan-strong">单一主动标的上限</td>
                <td>{cap}</td>
                <td className="plan-strong">{fmtMoney((t * (num(cap) || 0)) / 100)}</td>
                <td className="plan-muted">上限而非目标，分母是参考总额</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="ui-stack ui-stack--sm plan-mt">
          {Math.abs(sum - 100) > 0.01 && <Note tone="red">三项占比合计 {sum}%，应为 100%。</Note>}
          <Note tone="gray">75 / 20 / 5 是书中第9章的作者案例，不是通用比例。已知近期大额支出与自住房不计入参考总额；主动额度可以从零开始。底仓怎么搭，见第9章9.10的宽基三档模板（下方「再平衡检查器」可直接套用）。</Note>
        </div>
      </Card>
    </div>
  )
}
