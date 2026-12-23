import React, { useEffect, useState } from 'react'
import { PRE_TRADE_CHECKS, type PreTradeEntry, type PreTradeState, TRADE_KIND_LABELS, type TradeKind, emptyChecks, evaluatePreTrade, formatRemaining } from '../../plan/preTrade'
import { COOLING_DAYS } from '../../plan/decisionLines'
import { ClipboardCheck, Plus, Trash2 } from 'lucide-react'
import { type Tone } from '../planFormat'
import { Card, Note, Pill, useExampleState } from './planUi'

const PRE_TRADE_STATE: Record<PreTradeState, { tone: Tone; label: string }> = {
  blocked: { tone: 'red', label: '检查单未通过' },
  cooling: { tone: 'yellow', label: '冷静期中' },
  ready: { tone: 'green', label: '可以按计划执行' },
  overridden: { tone: 'red', label: '已提前执行（留痕）' }
}

export const PreTradeChecklist: React.FC = () => {
  const [log, setLog] = useExampleState<PreTradeEntry[]>('pretrade-log', [])
  const [now, setNow] = useState(() => new Date())
  const [symbol, setSymbol] = useState('')
  const [kind, setKind] = useState<TradeKind>('active-buy')

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  const patch = (id: string, changes: Partial<PreTradeEntry>) => setLog(l => l.map(e => (e.id === id ? { ...e, ...changes } : e)))
  const toggle = (id: string, i: number) =>
    setLog(l => l.map(e => (e.id === id ? { ...e, checks: e.checks.map((c, k) => (k === i ? !c : c)) } : e)))
  const add = () => {
    const name = symbol.trim()
    if (!name) return
    const entry: PreTradeEntry = {
      id: `t${Date.now()}`,
      symbol: name,
      kind,
      ideaAt: new Date().toISOString(),
      checks: emptyChecks(),
      falsify: '',
      overrideReason: ''
    }
    setLog(l => [entry, ...l].slice(0, 30))
    setSymbol('')
  }

  return (
    <Card title="交易前检查单与冷静期" icon={<ClipboardCheck size={18} />} accent="var(--system-orange)">
      <p className="plan-lead">
        只在要「主动买入」或「偏离再平衡规则」时用。想法一产生就登记，从这一刻起算 {COOLING_DAYS} 天冷静期；检查单全部通过且冷静期结束，才算可以执行。按检查日的规则做再平衡，不需要走这里。示例页不保存登记，刷新即清空；真要买卖时，在候选池给这家公司写决策记录。
      </p>
      <div className="ui-cluster plan-mb">
        <input
          className="ui-input plan-input-grow"
          aria-label="登记标的或操作"
          placeholder="标的或操作，如 腾讯控股"
          value={symbol}
          onChange={e => setSymbol(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
        />
        <select className="ui-input plan-input-auto" aria-label="操作类型" value={kind} onChange={e => setKind(e.target.value as TradeKind)}>
          {(Object.keys(TRADE_KIND_LABELS) as TradeKind[]).map(k => (
            <option key={k} value={k}>{TRADE_KIND_LABELS[k]}</option>
          ))}
        </select>
        <button className="tool-btn tool-btn--primary" onClick={add}><Plus size={14} /> 登记这个想法</button>
      </div>
      {log.length === 0 ? (
        <Note tone="gray">还没有登记。下次想临时买点什么的时候，先来这里写下它，再等 {COOLING_DAYS} 天。</Note>
      ) : (
        <div className="ui-stack plan-gap-12">
          {log.map(e => {
            const st = evaluatePreTrade(e, now)
            const meta = PRE_TRADE_STATE[st.state]
            return (
              <div key={e.id} className="plan-box">
                <div className="ui-cluster plan-mb-sm">
                  <strong>{e.symbol}</strong>
                  <Pill tone="gray">{TRADE_KIND_LABELS[e.kind]}</Pill>
                  <Pill tone={meta.tone}>{meta.label}</Pill>
                  <span className="plan-small plan-muted">
                    登记于 {new Date(e.ideaAt).toLocaleString('zh-CN')}
                    {st.state !== 'overridden' && ` · ${formatRemaining(st.remainingMs)}`}
                  </span>
                  <button aria-label={`删除 ${e.symbol}`} className="tool-btn plan-icon-btn plan-push" onClick={() => setLog(l => l.filter(x => x.id !== e.id))}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="ui-stack ui-stack--sm">
                  {PRE_TRADE_CHECKS.map((text, i) => (
                    <label key={text} className="plan-check-row">
                      <input type="checkbox" checked={!!e.checks[i]} onChange={() => toggle(e.id, i)} className="plan-check-input" />
                      <span>{text}</span>
                    </label>
                  ))}
                </div>
                <input
                  className="ui-input plan-input-gap"
                  aria-label={`证伪条件 ${e.symbol}`}
                  placeholder="证伪条件：出现什么情况就证明我错了（原文记录，日后对照）"
                  value={e.falsify}
                  onChange={ev => patch(e.id, { falsify: ev.target.value })}
                />
                {st.state !== 'ready' && (
                  <input
                    className="ui-input plan-input-gap"
                    aria-label={`提前执行理由 ${e.symbol}`}
                    placeholder="确实要现在做？写下理由。理由会留痕，年度复盘时回看"
                    value={e.overrideReason}
                    onChange={ev => patch(e.id, { overrideReason: ev.target.value })}
                  />
                )}
                {st.state === 'blocked' && (
                  <div className="plan-small plan-muted plan-mt-sm">未通过：{st.missing.join('；')}</div>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="plan-mt">
        <Note tone="gray">跳过不是禁止，是留痕：年底统计「提前执行」的操作后来表现如何，比任何自我提醒都有说服力。</Note>
      </div>
    </Card>
  )
}
