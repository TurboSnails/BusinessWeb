import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { stageFromSnapshot, type MacroSnapshot } from './indicators'
import { SIGNALS, signalTone } from './stages'
import { checkQuality, QUALITY_LABEL } from './quality'
import { glueNumbers } from '../../utils/plainWrap'
import './risk-summary.css'

const names: Record<string, string> = {
  sahm: '失业率突然上升', claims: '每周新失业的人', hy: '差公司借钱多付的利息', vix: '市场恐慌程度（VIX）',
  kre: '小银行股连续跑输大盘', dd: '标普比最高点跌了',
}
const labels = { yellow: '留意', red: '危险', green: '正常', gray: '缺失', blue: '参考' }
/** 每个阶段一句结论、一句做什么；完整规则仍按 stages.ts */
const PLAIN = [
  { title: '没有出事的苗头', action: '照平时的规则做，不用为它动。' },
  { title: '美国市场出现预警，先暂停新买个股', action: '已经拿着的不用因此卖。' },
  { title: '出事的苗头不少', action: '不再加个股。该卖的，按买入前写好的条件卖。' },
  { title: '已经在出事', action: '留着生活用的钱别动。指数按写好的规则分批买，别一次买满。' },
] as const
/** 利差换成百分点，其余照原单位 */
const amount = (id: string, value: number, unit: string): string =>
  id === 'hy' ? (value / 100).toFixed(2) + ' 个百分点' : value.toLocaleString('zh-CN') + (unit ? ' ' + unit : '')

export function riskAssessment(snap: MacroSnapshot) {
  const reading = stageFromSnapshot(snap)
  const { us, stageAffected } = checkQuality(snap, null)
  return { ...reading, us, valid: !!reading.stage && !stageAffected.length }
}

export function RiskSummary({ snap, compact = false, assessment = riskAssessment(snap) }: {
  snap: MacroSnapshot; compact?: boolean; assessment?: ReturnType<typeof riskAssessment>
}) {
  const { stage, score, entered, values, us } = assessment
  const rows = SIGNALS.map(signal => {
    const id = signal.id
    const quality = us[id]
    const series = snap.series[id as keyof typeof snap.series]
    const tone = quality.quality === 'ok' ? signalTone(signal, values[id]) : 'gray'
    const order = { gray: 0, red: 1, yellow: 2, green: 3, blue: 4 }[tone]
    return { signal, series, tone, order, quality, name: names[id] ?? signal.name }
  }).sort((a, b) => a.order - b.order)
  const triggers = rows.filter(r => r.tone === 'yellow' || r.tone === 'red')
  const valid = stage && assessment.valid
  const status = !stage ? '信号还没到齐' : valid ? PLAIN[stage.level].title : '数据要先核对'
  const reason = !valid
    ? rows.filter(r => r.tone === 'gray').map(r => r.name + QUALITY_LABEL[r.quality.quality]).join('、') + '，暂缓判断。'
    : triggers.length
      ? triggers.map(r => r.signal.id === 'kre'
        ? `小银行股已连续 ${values.kre} 周跑输大盘。`
        : `${r.name} ${amount(r.signal.id, values[r.signal.id], r.signal.unit === 'pp' ? '个百分点' : r.signal.unit)}。`).join('')
      : '六个信号都正常。'
  const normal = rows.filter(r => r.tone === 'green')
  const evidence = ({ signal, name, tone, quality, series }: typeof rows[number]) => {
    const unit = signal.unit === 'pp' ? '个百分点' : signal.unit
    const date = series?.latest?.date
    return <details key={signal.id}>
      <summary>
        <span>{name}<small>{date || '无观测日期'}{series && snap.fetchedAt && !series.live ? ' · 沿用旧值' : ''}</small></span>
        <strong>{values[signal.id] == null ? '—' : amount(signal.id, values[signal.id], unit)}</strong>
        <span className={'risk-tag risk-tag--' + tone}>{tone === 'gray' ? QUALITY_LABEL[quality.quality] : labels[tone]}</span>
        <ChevronDown size={15} aria-hidden="true"/>
      </summary>
      {quality.reason && <p>{quality.reason}</p>}
      <p>{signal.name} · {signal.hint}</p>
      <p>到 {amount(signal.id, signal.yellow, unit)} 要留意，到 {amount(signal.id, signal.red, unit)} 算危险。来源 {signal.source}</p>
    </details>
  }
  const date = (snap.fetchedAt ?? snap.checkedAt ?? snap.generatedAt).slice(0, 10)
  return <div className={compact ? 'risk-brief' : 'risk-overview'}>
    <section className="risk-summary" data-level={valid ? stage.level : 'unknown'} aria-label="风险预算阶段">
      <div className="risk-line">
        <span>{compact ? '宏观温度' : '美国有没有出事的苗头'}</span>
        <small>{valid ? `阶段：${stage.name}（${score} 分）` : `${entered}/${SIGNALS.length} 个信号有数据`}</small>
      </div>
      <h2>{status}</h2>
      <p className="risk-reason">{glueNumbers(reason)}</p>
      {valid && <p className="risk-do"><b>要做什么：</b>{PLAIN[stage.level].action}</p>}
      {!compact && <p>它只管要不要新买个股。股票总共放多少，看<Link to="/invest/strategy">综合策略</Link>。</p>}
      {!compact && valid && <div className="risk-actions">
        <details><summary>这个阶段的完整规则</summary>
          <p>{stage.summary}</p>
          <h3>这个阶段做什么</h3><ul>{stage.does.map(t => <li key={t}>{t}</li>)}</ul>
          <h3>这个阶段不做什么</h3><ul>{stage.doesNot.map(t => <li key={t}>{t}</li>)}</ul>
        </details>
      </div>}
      <div className="risk-line risk-bottom">
        <small>{snap.fetchedAt ? '拉取' : snap.checkedAt ? '核验' : '快照'} {date}</small>
        {compact
          ? <Link to="/monitor" aria-label="宏观温度，查看六项依据">查看六项依据 <ArrowRight size={15}/></Link>
          : <Link to="/invest/dashboard">投资决策仪表盘 <ArrowRight size={15}/></Link>}
      </div>
    </section>
    {!compact && <section className="risk-evidence" aria-label="六项风险信号">
      <div className="risk-line"><h2>六个信号</h2><small>点开看多少算危险</small></div>
      {rows.filter(r => r.tone !== 'green').map(evidence)}
      {normal.length > 0 && <details className="risk-normal">
        <summary>{normal.length === rows.length ? `${normal.length} 个信号都正常` : `另外 ${normal.length} 个信号正常`}，点开看</summary>
        {normal.map(evidence)}
      </details>}
    </section>}
  </div>
}
