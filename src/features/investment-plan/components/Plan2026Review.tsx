import React, { useState } from 'react'
import { ClipboardCheck, Gauge, ShieldCheck } from 'lucide-react'
import { Card, Note, Pill, grid, useExampleState } from './planUi'

type Verdict = '' | '对' | '部分对' | '错' | '没发生'
interface ReviewRow {
  id: string
  call: string
  actual: string
  verdict: Verdict
}

const OLD_CALLS: ReviewRow[] = [
  { id: 'r1', call: '2026上半年出现经济衰退，失业率连续3个月上升且合计≥0.5pp', actual: '', verdict: '' },
  { id: 'r2', call: '3月FOMC点阵图显示2026年降息少于2次，股债双杀', actual: '', verdict: '' },
  { id: 'r3', call: '区域银行与商业地产在4–7月集中暴雷（KRE跌破$40）', actual: '', verdict: '' },
  { id: 'r4', call: '5月美联储主席换届，VIX飙升至30以上', actual: '', verdict: '' },
  { id: 'r5', call: '纳指自高点回撤20%–40%，做空PSQ/SH可获利', actual: '', verdict: '' },
  { id: 'r6', call: 'AI财报季：3家以上超预期则AI续命，2家踩雷则科技见顶', actual: '', verdict: '' },
  { id: 'r7', call: '8–9月标普回撤>30%，进入抄底窗口', actual: '', verdict: '' }
]

const NUMBERS = ['全年净收益（扣费后）', '全年总费用', '最大回撤', '配置 vs 主动：收益来源']

export const Review: React.FC = () => {
  const [rows, setRows] = useExampleState<ReviewRow[]>('review-rows', OLD_CALLS)
  const [nums, setNums] = useExampleState<Record<string, string>>('review-nums', {})
  const [lessons, setLessons] = useExampleState<string>('review-lessons', '')
  const patch = (id: string, k: 'actual' | 'verdict', v: string) => setRows(rs => rs.map(r => (r.id === id ? { ...r, [k]: v } : r)))
  const [pending, setPending] = useState(false)
  const judged = rows.filter(r => r.verdict)
  const right = judged.filter(r => r.verdict === '对').length

  return (
    <div className="ui-stack ui-stack--lg">
      <Card title="年初的判断，对照实际" icon={<ClipboardCheck size={18} />} accent="var(--system-purple)"
        right={<div className="annual-filters" role="group" aria-label="筛选复盘记录">
          <button type="button" aria-pressed={!pending} onClick={() => setPending(false)}>全部 {rows.length}</button>
          <button type="button" aria-pressed={pending} onClick={() => setPending(true)}>未评 {rows.length - judged.length}</button>
        </div>}
      >
        <div className="annual-stage">
          <Pill tone={judged.length === rows.length ? 'green' : 'blue'}>已评 {judged.length} / {rows.length} · 完全判对 {right} 项</Pill>
          记录实际发生的情况，再对照旧计划逐条评分。
        </div>
        {pending && judged.length === rows.length && <p role="status">已全部评分，可切回「全部」核对。</p>}
        <div className="ui-stack plan-gap-12">
          {rows.filter(r => !pending || !r.verdict).map(r => (
            <div key={r.id} className="plan-box">
              <div className="plan-strong plan-mb-sm">{r.call}</div>
              <div className="plan-review-grid">
                <input className="ui-input" aria-label={r.call + '实际情况'} placeholder="实际发生了什么？" value={r.actual} onChange={e => patch(r.id, 'actual', e.target.value)} />
                <select className="ui-input" data-verdict={r.verdict} aria-label={r.call + '评分'} value={r.verdict} onChange={e => patch(r.id, 'verdict', e.target.value)}>
                  {['', '对', '部分对', '错', '没发生'].map(v => <option key={v} value={v}>{v || '评分'}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className={grid(320)}>
        <Card title="年度数字" icon={<Gauge size={18} />}>
          <div className="ui-stack ui-stack--sm">
            {NUMBERS.map(n => (
              <label key={n} className="plan-label">
                {n}
                <input className="ui-input plan-input-gap" value={nums[n] ?? ''} onChange={e => setNums(p => ({ ...p, [n]: e.target.value }))} />
              </label>
            ))}
          </div>
        </Card>
        <Card title="这一年学到什么" icon={<ShieldCheck size={18} />}>
          <textarea aria-label="这一年学到什么"
            className="ui-input plan-textarea"
            placeholder={'1. 哪些规则执行了？哪些没执行？为什么？\n2. 哪次决定最后悔，当时的记录怎么写的？\n3. 明年要改的一条规则是什么？'}
            value={lessons}
            onChange={e => setLessons(e.target.value)}
          />
        </Card>
      </div>
      <Note tone="gray">示例页不保存复盘内容，刷新即清空。自己的年度复盘写在「我的计划 · 检查记录与年度复盘」，单笔决策写进候选池的决策记录（37.4）。</Note>
    </div>
  )
}
