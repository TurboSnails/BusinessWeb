import React from 'react'
import { Details } from '../../../components/ui/Details'
import { CalendarDays, ChevronRight, ClipboardCheck, PieChart, RotateCcw } from 'lucide-react'
import { SIGNALS, computeStage, signalTone } from '../../macro/stages'
import { ageInDays } from '../../macro/indicators'
import { type MacroLive } from '../../macro/useMacroSnapshot'
import { dayDiff, fmtMoney } from '../planFormat'
import { type CalEvent } from '../plan2026Data'
import { Card, Pill, useExampleState } from './planUi'

const parts = [
  { key: 'base', label: '配置底仓', role: '长期配置，按规则再平衡' },
  { key: 'active', label: '主动额度', role: '研究与验证，可以为零' },
  { key: 'reserve', label: '备用金', role: '应急和生活支出，不投股票' },
] as const
const defaults = { base: '75', active: '20', reserve: '5', total: '100', cap: '5' }

function Funding({ onOpen }: { onOpen: () => void }) {
  const [fund, setFund] = useExampleState('fund-example', defaults)
  const valid = (key: keyof typeof fund) => {
    const n = Number(fund[key])
    return fund[key].trim() !== '' && Number.isFinite(n) && (key === 'total' ? n > 0 : n >= 0 && n <= 100)
  }
  const total = valid('total') ? Number(fund.total) : NaN
  const amount = (key: keyof typeof fund) => fmtMoney(valid(key) ? total * (Number(fund[key]) / 100) : NaN)
  const sum = Number(parts.reduce((a, p) => a + Number(fund[p.key]), 0).toFixed(6))
  const complete = parts.every(p => valid(p.key))
  const balanced = complete && sum === 100
  const field = (key: keyof typeof fund, label: string, unit: string) => (
    <label className="annual-field">
      <span>{label}</span>
      <span><input inputMode="decimal" aria-label={label + '（' + unit + '）'} value={fund[key]} aria-invalid={!valid(key)}
        onChange={e => setFund({ ...fund, [key]: e.target.value })} />{unit}</span>
    </label>
  )
  return (
    <Card title="资金分配试算" icon={<PieChart size={19} />} right={
      <button type="button" className="annual-link" onClick={() => setFund(defaults)}><RotateCcw size={14} />恢复示例</button>
    }>
      <div className="annual-fund">
        <div className="annual-inputs">
          {field('total', '参考总额', '万元')}
          {field('cap', '单一主动标的上限', '%')}
          <div aria-live="polite">
            <span>按总额折算的上限</span>
            <strong>{amount('cap')} 万元</strong>
            {!valid('total') && <p>参考总额需大于 0。</p>}
            {!valid('cap') ? <p>上限应在 0% 到 100% 之间。</p> :
              valid('active') && Number(fund.cap) > Number(fund.active) && <p>单一标的上限高于全部主动额度，请核对。</p>}
          </div>
        </div>
        <div>
          <div className="annual-sum" role="status">
            {complete ? '分配合计 ' + sum + '%' : '请填写 0% 至 100% 的占比'}
            <Pill tone={balanced ? 'green' : 'red'}>{balanced ? '已分配完' : complete ?
              (sum > 100 ? '超出 ' : '剩余 ') + Number(Math.abs(sum - 100).toFixed(6)) + '%' : '占比有误'}</Pill>
          </div>
          <svg className="annual-strip" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">
            {complete && parts.map((p, i) => <rect key={p.key} data-fund={p.key}
              x={parts.slice(0, i).reduce((x, prev) => x + Number(fund[prev.key]), 0)}
              width={Number(fund[p.key])} height={1} />)}
          </svg>
          {parts.map(p => <div key={p.key} className="annual-part" data-fund={p.key}>
            <div><b>{p.label}</b><small>{p.role}</small></div>
            {field(p.key, p.label + '占比', '%')}
            <strong>{amount(p.key)} <small>万元</small></strong>
          </div>)}
        </div>
      </div>
      <div className="annual-footline">
        <span>75 / 20 / 5 来自书中第 9 章示例。总额不含自住房与近期大额支出，三笔钱分开使用。</span>
        <button type="button" className="annual-link" onClick={onOpen}>检查底仓配置 <ChevronRight size={16} /></button>
      </div>
    </Card>
  )
}

export function Overview({ values, today, nextEvent, generatedAt, live, onOpen }: {
  values: Record<string, number>
  today: Date
  nextEvent?: CalEvent
  generatedAt: string
  live: MacroLive
  onOpen: (id: 'review' | 'dashboard' | 'calendar' | 'allocation') => void
}) {
  const { stage, entered, score } = computeStage(values)
  const daysLeft = dayDiff(new Date(2026, 11, 31), today)
  const until = nextEvent && dayDiff(new Date(nextEvent.date + 'T00:00:00'), today)
  const stale = !!generatedAt && ageInDays(generatedAt) > 35 && live !== 'live'
  const usable = entered >= 3 && !stale
  const tones = SIGNALS.map(s => signalTone(s, values[s.id]))
  const status = usable ? stage.name : stale ? '快照待更新' : live === 'loading' ? '读取中' : '信号不足'
  return (
    <div className="ui-stack ui-stack--lg">
      <div className="annual-overview">
        <button type="button" className="annual-risk" onClick={() => onOpen('dashboard')}>
          <span className="annual-caption">风险阶段 · 美国市场 <ChevronRight size={17} /></span>
          <span className="annual-heading">
            <b className={'plan-tone is-' + (usable ? stage.tone : 'gray')}>{status}</b>
            {usable && <span>风险分 {score} / {SIGNALS.length * 2}</span>}
          </span>
          <span className="annual-action">{usable ? `示例纪律 · ${stage.does[0]}` : '先核对数据日期与缺失项，暂不判断阶段。'}</span>
          <span className="annual-counts">
            {(['red', 'yellow', 'green', 'gray'] as const).map(tone => {
              const n = tones.filter(t => t === tone).length
              return n > 0 && <Pill key={tone} tone={tone}>{{ red: '危险', yellow: '预警', green: '正常', gray: '暂缺' }[tone]} {n}</Pill>
            })}
            <small>{generatedAt ? (live === 'live' ? '更新 ' : '快照 ') + generatedAt.slice(0, 10) : '暂无快照'}</small>
          </span>
        </button>
        <div className="annual-tasks">
          <button type="button" onClick={() => onOpen('calendar')}>
            <CalendarDays size={20} />
            <span><small>{nextEvent ? nextEvent.date + (nextEvent.firm ? '' : ' 预计') : '事件日历'} {until === 0 ? '今天' : until ? ' · ' + until + ' 天后' : ''}</small>
              <b>{nextEvent?.label || '查看历史安排与例行检查'}</b></span><ChevronRight size={17} />
          </button>
          <button type="button" onClick={() => onOpen('review')}>
            <ClipboardCheck size={20} />
            <span><small>{daysLeft < 0 ? '2026 年已结束' : daysLeft === 0 ? '今天是年度最后一天' : '距 2026 年末 ' + daysLeft + ' 天'}</small>
              <b>复盘年初的七项判断</b></span><ChevronRight size={17} />
          </button>
        </div>
      </div>
      <Funding onOpen={() => onOpen('allocation')} />
      <Details foldId="principles" className="annual-principles">
        <summary>计划原则与执行纪律</summary>
        <p>事先写好触发信号和应对动作。到检查日再看配置偏离，按回撤梯度分批执行。备用金独立，主动亏损不用底仓填补。</p>
      </Details>
    </div>
  )
}
