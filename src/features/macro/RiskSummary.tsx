import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { stageFromSnapshot, type MacroSnapshot } from './indicators'
import { SIGNALS, signalTone } from './stages'
import { checkQuality, QUALITY_LABEL } from './quality'
import './risk-summary.css'

const names: Record<string, string> = {
  sahm: '萨姆规则', claims: '初请失业金', hy: '高收益债利差', vix: 'VIX 波动率',
  kre: '区域银行跑输标普', dd: '标普距高点回撤',
}
const labels = { yellow: '预警', red: '危险', green: '正常', gray: '缺失', blue: '参考' }

export function RiskSummary({ snap, compact = false }: { snap: MacroSnapshot; compact?: boolean }) {
  const { stage, score, entered, values } = stageFromSnapshot(snap)
  const { us, stageAffected } = checkQuality(snap, null)
  const rows = SIGNALS.map(signal => {
    const id = signal.id
    const quality = us[id]
    const series = snap.series[id as keyof typeof snap.series]
    const tone = quality.quality === 'ok' ? signalTone(signal, values[id]) : 'gray'
    const order = { gray: 0, red: 1, yellow: 2, green: 3, blue: 4 }[tone]
    return { signal, series, tone, order, quality, name: names[id] ?? signal.name }
  }).sort((a, b) => a.order - b.order)
  const triggers = rows.filter(r => r.tone === 'yellow' || r.tone === 'red')
  const valid = stage && !stageAffected.length
  const status = !stage ? '信号待补全' : valid ? stage.name : '阶段待核实'
  const reason = !valid
    ? rows.filter(r => r.tone === 'gray').map(r => r.name + QUALITY_LABEL[r.quality.quality]).join('、') + '，暂缓判断。'
    : triggers.length
      ? triggers.map(r => r.name + ' ' + labels[r.tone]).join(' · ')
      : '六项信号均低于预警线。'
  const date = (snap.fetchedAt ?? snap.checkedAt ?? snap.generatedAt).slice(0, 10)
  return <div className={compact ? 'risk-brief' : 'risk-overview'}>
    <section className="risk-summary" data-level={valid ? stage.level : 'unknown'} aria-label="风险预算阶段">
      <div className="risk-line">
        <span>{compact ? '宏观温度' : '风险预算阶段'}</span>
        <small>{valid && score + ' 分 · '}{entered}/{SIGNALS.length} 项风险信号</small>
      </div>
      <h2>{status}</h2>
      <p className="risk-reason">{reason}</p>
      <p>仅影响主动额度与备用金，仓位目标看<Link to="/invest/strategy">综合策略</Link>。</p>
      {!compact && valid && <div className="risk-actions">
        <p><b>当前规则</b>{stage.does[0]}</p>
        <p><b>避免操作</b>{stage.doesNot[0]}</p>
        <details><summary>查看完整规则</summary>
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
      <div className="risk-line"><h2>美国风险信号</h2><small>展开查看阈值与来源</small></div>
      {rows.map(({ signal, name, tone, quality, series }) => {
        const unit = signal.unit === 'pp' ? '个百分点' : signal.unit
        const date = series?.latest?.date
        return <details key={signal.id}>
          <summary>
            <span>{name}<small>{date || '无观测日期'}{series && snap.fetchedAt && !series.live ? ' · 沿用旧值' : ''}</small></span>
            <strong>{values[signal.id] == null ? '—' : values[signal.id].toLocaleString('zh-CN') + ' ' + unit}</strong>
            <span className={'risk-tag risk-tag--' + tone}>{tone === 'gray' ? QUALITY_LABEL[quality.quality] : labels[tone]}</span>
            <ChevronDown size={15} aria-hidden="true"/>
          </summary>
          {quality.reason && <p>{quality.reason}</p>}
          <p>{signal.name} · {signal.hint}</p>
          <p>预警 ≥ {signal.yellow} {unit}　危险 ≥ {signal.red} {unit}　来源 {signal.source}</p>
        </details>
      })}
    </section>}
  </div>
}
