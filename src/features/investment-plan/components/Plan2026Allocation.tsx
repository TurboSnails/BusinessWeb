import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Segmented } from '../../../components/ui/PageTabs'
import { Ban, Gauge, PieChart, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import { amountError, fmtMoney, fmtPct, num, targetError } from '../planFormat'
import { Bullets, Card, Note, Pill, grid, useExampleState } from './planUi'
import { DEFAULT_HOLDINGS, type Holding, type HoldingsUndo, RULES, TEMPLATES, cloneHoldings } from '../plan2026Data'
import { RiskView } from './Plan2026RiskView'
import { PreTradeChecklist } from './Plan2026PreTradeChecklist'
import { StressView } from './Plan2026StressView'
import { CurrencyView } from './Plan2026CurrencyView'
import { CashflowCard } from './Plan2026CashflowCard'

/** 再平衡检查器窄屏断点：与 plan.css / 候选池一致，≤640 用卡片 */
const REBAL_NARROW_MQ = '(max-width: 640px)'
function useRebalNarrow(): boolean {
  const read = (): boolean =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REBAL_NARROW_MQ).matches
  const [narrow, setNarrow] = useState(read)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(REBAL_NARROW_MQ)
    const onChange = (): void => setNarrow(mql.matches)
    onChange()
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])
  return narrow
}

function RebalanceStatus({ amtErr, tgtErr, dev, hit, gap }: {
  amtErr: string | null
  tgtErr: string | null
  dev: number
  hit: boolean
  gap: number
}): JSX.Element {
  if (amtErr) return <Pill tone="red">{amtErr}</Pill>
  if (tgtErr) return <Pill tone="red">{tgtErr}</Pill>
  if (!Number.isFinite(dev)) return <Pill tone="gray">待填写</Pill>
  if (hit) {
    return (
      <Pill tone="red">
        {gap > 0 ? `超出阈值，需买入 ${fmtMoney(gap)}` : `超出阈值，需卖出 ${fmtMoney(-gap)}`}
      </Pill>
    )
  }
  return <Pill tone="green">区间内</Pill>
}

type AllocSection = 'rebalance' | 'risk' | 'cashflow' | 'discipline'
const ALLOC_SECTIONS: { id: AllocSection; label: string }[] = [
  { id: 'rebalance', label: '再平衡检查' },
  { id: 'risk', label: '风险透视' },
  { id: 'cashflow', label: '现金流' },
  { id: 'discipline', label: '纪律与交易前检查' }
]

export const Allocation: React.FC = () => {
  const [rows, setRows] = useExampleState<Holding[]>('holdings', DEFAULT_HOLDINGS)
  const [undo, setUndo] = useState<HoldingsUndo | null>(null)
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const narrow = useRebalNarrow()

  const offerUndo = (message: string, snapshot: Holding[]) => {
    if (undoTimer.current) clearTimeout(undoTimer.current)
    setUndo({ message, snapshot })
    undoTimer.current = setTimeout(() => setUndo(null), 8000)
  }

  const applyTemplate = (t: (typeof TEMPLATES)[number]) => {
    offerUndo(`已套用${t.label}`, cloneHoldings(rows))
    setRows(cloneHoldings(t.rows))
  }

  const removeRow = (id: string) => {
    offerUndo('已删除一行', cloneHoldings(rows))
    setRows(rs => rs.filter(x => x.id !== id))
  }

  const restoreUndo = () => {
    if (!undo) return
    if (undoTimer.current) clearTimeout(undoTimer.current)
    setRows(cloneHoldings(undo.snapshot))
    setUndo(null)
  }

  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current) }, [])

  const total = rows.reduce((a, r) => {
    if (amountError(r.amount)) return a
    const n = num(r.amount)
    return a + (Number.isFinite(n) && n >= 0 ? n : 0)
  }, 0)
  const targetSum = rows.reduce((a, r) => {
    const n = num(r.target)
    return a + (Number.isFinite(n) ? n : 0)
  }, 0)
  const patch = (id: string, k: keyof Holding, v: string) => setRows(rs => rs.map(r => (r.id === id ? { ...r, [k]: v } : r)))

  const computed = rows.map(r => {
    const amtErr = amountError(r.amount)
    const tgtErr = targetError(r.target)
    const tgt = tgtErr ? NaN : num(r.target)
    const band = r.band.trim() ? Number(r.band) : NaN
    const amt = amtErr ? NaN : num(r.amount)
    const cur = total > 0 && Number.isFinite(amt) ? (amt / total) * 100 : NaN
    const dev = Number.isFinite(cur) && Number.isFinite(tgt) && tgt > 0 ? ((cur - tgt) / tgt) * 100 : NaN
    const hit = Number.isFinite(dev) && Number.isFinite(band) && Math.abs(dev) > band
    const gap = total > 0 && Number.isFinite(tgt) && Number.isFinite(amt) ? (tgt / 100) * total - amt : NaN
    return { r, cur, dev, hit, gap, amtErr, tgtErr, band }
  })
  const filled = computed.filter(c => !c.amtErr && c.r.amount.trim()).length
  const validTargets = Math.abs(targetSum - 100) <= 0.01 && computed.every(c => !c.tgtErr && c.r.target.trim())
  const validBands = computed.every(c => Number.isFinite(c.band) && c.band >= 0)
  const ready = validBands && validTargets && total > 0 && filled === rows.length
  const hits = computed.filter(c => c.hit).length

  // 小节记在 URL 里：可分享、可用浏览器返回；默认「再平衡检查」
  const [params, setParams] = useSearchParams()
  const sec: AllocSection = ALLOC_SECTIONS.some(x => x.id === params.get('sec')) ? (params.get('sec') as AllocSection) : 'rebalance'
  const go = (section: { sec: AllocSection }) =>
    setParams(prev => {
      const next = new URLSearchParams(prev)
      if (section.sec === 'rebalance') next.delete('sec')
      else next.set('sec', section.sec)
      return next
    })

  return (
    <div className="ui-stack ui-stack--lg">
      <Segmented label="配置与纪律小节" items={ALLOC_SECTIONS} value={sec} onChange={id => go({ sec: id })} />

      {sec === 'rebalance' && (
      <Card
        title="再平衡检查器"
        icon={<PieChart size={18} />}
        right={
          <div className="ui-cluster">
            <button className="tool-btn" onClick={() => setRows(rs => [...rs, { id: `h${Date.now()}`, name: '新资产', role: '', target: '', band: '25', amount: '' }])}>
              <Plus size={14} /> 添加
            </button>
            {TEMPLATES.map(t => (
              <button key={t.id} className="tool-btn" onClick={() => applyTemplate(t)} title={`换成「${t.label}」示例（可撤销）`}>
                {t.id === 'balanced' && <RotateCcw size={14} />} {t.label}
              </button>
            ))}
          </div>
        }
      >
        <div className="annual-stage" role="status">
          <Pill tone={!validTargets || !validBands ? 'red' : !ready ? 'gray' : hits ? 'yellow' : 'green'}>
            {!validTargets ? '核对目标占比' : !validBands ? '核对阈值' : !ready ? '待补全金额' :
              hits ? `${hits} 项超出阈值` : '全部在区间内'}
          </Pill>
          <span>金额已填 {filled} / {rows.length} 项</span>
          <span>底仓合计 {fmtMoney(total)} 万元</span>
          <span>目标合计 {fmtMoney(targetSum)}%</span>
        </div>
        {!validBands && <Note tone="red">各项偏离阈值需为非负数字。</Note>}
        {!validTargets && <Note tone="red">各项目标需大于零，合计应为 100%。</Note>}
        <p className="plan-lead">
          {ready ? '仅在检查日核对偏离，只用底仓资金。' : '填齐底仓金额后再看调整方向，未持有填 0。'}
          偏离按相对目标计算。目标 20%、阈值 ±25% 时，15% 到 25% 之间无需调整。
        </p>
        {undo && (
          <div className="plan-undo" role="status" data-testid="plan-holdings-undo">
            <span>{undo.message}</span>
            <button type="button" className="tool-btn" onClick={restoreUndo}>撤销</button>
          </div>
        )}
        {narrow ? (
          <div className="plan-rebal-cards" data-testid="plan-rebal-cards" role="list" aria-label="再平衡持仓">
            {computed.map(({ r, cur, dev, hit, gap, amtErr, tgtErr }) => {
              const tgtErrId = `tgt-err-${r.id}`
              const amtErrId = `amt-err-${r.id}`
              return (
                <article key={r.id} className="plan-rebal-card" role="listitem" data-testid={`plan-rebal-card-${r.id}`}>
                  <div className="plan-rebal-card__head">
                    <input
                      className="ui-input plan-rebal-card__name"
                      aria-label={`资产名称 ${r.name}`}
                      value={r.name}
                      onChange={e => patch(r.id, 'name', e.target.value)}
                    />
                    <button type="button" aria-label="删除" className="tool-btn plan-icon-btn" onClick={() => removeRow(r.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="plan-rebal-card__fields">
                    <label className="plan-rebal-card__field">
                      <span>当前金额</span>
                      <input
                        className="ui-input"
                        inputMode="decimal"
                        placeholder="万元"
                        value={r.amount}
                        aria-label={`当前金额 ${r.name}`}
                        aria-invalid={amtErr ? true : undefined}
                        aria-describedby={amtErr ? amtErrId : undefined}
                        onChange={e => patch(r.id, 'amount', e.target.value)}
                      />
                      {amtErr ? <span id={amtErrId} className="plan-field-error">{amtErr}</span> : null}
                    </label>
                    <label className="plan-rebal-card__field">
                      <span>目标 %</span>
                      <input
                        className="ui-input"
                        aria-label={`目标占比 ${r.name}`}
                        inputMode="decimal"
                        value={r.target}
                        aria-invalid={tgtErr ? true : undefined}
                        aria-describedby={tgtErr ? tgtErrId : undefined}
                        onChange={e => patch(r.id, 'target', e.target.value)}
                      />
                      {tgtErr ? <span id={tgtErrId} className="plan-field-error">{tgtErr}</span> : null}
                    </label>
                    <label className="plan-rebal-card__field">
                      <span>阈值 ±%</span>
                      <input className="ui-input" inputMode="decimal" aria-label={`阈值 ${r.name}`} value={r.band} onChange={e => patch(r.id, 'band', e.target.value)} />
                    </label>
                    <label className="plan-rebal-card__field">
                      <span>角色</span>
                      <input className="ui-input" aria-label={`角色 ${r.name}`} value={r.role} onChange={e => patch(r.id, 'role', e.target.value)} />
                    </label>
                  </div>
                  <div className="plan-rebal-card__meta">
                    <span>占比 {fmtPct(cur)}</span>
                    <span>偏离 {Number.isFinite(dev) ? `${dev > 0 ? '+' : ''}${dev.toFixed(1)}%` : '—'}</span>
                    <RebalanceStatus amtErr={amtErr} tgtErr={tgtErr} dev={ready ? dev : NaN} hit={hit} gap={gap} />
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="ui-table-wrap plan-table-wrap" data-testid="plan-rebal-table">
            <table className="ui-table plan-table">
              <thead>
                <tr>
                  {['资产', '角色', '目标 %', '阈值 ±%', '当前金额', '当前占比', '相对偏离', '状态 / 回到目标需', ''].map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {computed.map(({ r, cur, dev, hit, gap, amtErr, tgtErr }) => {
                  const tgtErrId = `tgt-err-${r.id}`
                  const amtErrId = `amt-err-${r.id}`
                  return (
                  <tr key={r.id}>
                    <td className="plan-minw-120"><input className="ui-input" aria-label={`资产名称 ${r.name}`} value={r.name} onChange={e => patch(r.id, 'name', e.target.value)} /></td>
                    <td className="plan-minw-140"><input className="ui-input" value={r.role} onChange={e => patch(r.id, 'role', e.target.value)} /></td>
                    <td className="plan-w-80">
                      <input
                        className="ui-input"
                        aria-label={`目标占比 ${r.name}`}
                        inputMode="decimal"
                        value={r.target}
                        aria-invalid={tgtErr ? true : undefined}
                        aria-describedby={tgtErr ? tgtErrId : undefined}
                        onChange={e => patch(r.id, 'target', e.target.value)}
                      />
                      {tgtErr ? <span id={tgtErrId} className="plan-field-error">{tgtErr}</span> : null}
                    </td>
                    <td className="plan-w-80"><input className="ui-input" inputMode="decimal" aria-label={`阈值 ${r.name}`} value={r.band} onChange={e => patch(r.id, 'band', e.target.value)} /></td>
                    <td className="plan-w-110">
                      <input
                        className="ui-input"
                        inputMode="decimal"
                        placeholder="万元"
                        value={r.amount}
                        aria-label={`当前金额 ${r.name}`}
                        aria-invalid={amtErr ? true : undefined}
                        aria-describedby={amtErr ? amtErrId : undefined}
                        onChange={e => patch(r.id, 'amount', e.target.value)}
                      />
                      {amtErr ? <span id={amtErrId} className="plan-field-error">{amtErr}</span> : null}
                    </td>
                    <td>{fmtPct(cur)}</td>
                    <td>{Number.isFinite(dev) ? `${dev > 0 ? '+' : ''}${dev.toFixed(1)}%` : '—'}</td>
                    <td>
                      <RebalanceStatus amtErr={amtErr} tgtErr={tgtErr} dev={ready ? dev : NaN} hit={hit} gap={gap} />
                    </td>
                    <td className="plan-w-44">
                      <button aria-label="删除" className="tool-btn plan-icon-btn" onClick={() => removeRow(r.id)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="ui-stack ui-stack--sm plan-mt">
          <Note tone="gray">
            权重不等于风险：权益的波动远大于债券，底仓的波动几乎全部来自权益（书9.7的风险贡献表）。真正调风险的旋钮是权益占多少；主题指数（如恒生科技）放主动额度，不放底仓。
            <button className="tool-btn plan-ml" onClick={() => go({ sec: 'risk' })}>查看风险透视 →</button>
          </Note>
        </div>
      </Card>
      )}

      {sec === 'risk' && (
        <Card title="风险透视" icon={<Gauge size={18} />}
          right={<button className="tool-btn" onClick={() => go({ sec: 'rebalance' })}>修改持仓与目标</button>}>
          <RiskView rows={rows} useAmount={total > 0} />
          <CurrencyView rows={rows} useAmount={total > 0} />
          <StressView rows={rows} useAmount={total > 0} />
        </Card>
      )}

      {sec === 'cashflow' && <CashflowCard rows={rows} />}

      {sec === 'discipline' && (
      <>
      <div className={grid(300)}>
        <Card title="不可越过的红线" icon={<Ban size={18} />} accent="var(--system-red)">
          <Bullets items={RULES} tone="red" />
        </Card>
        <Card title="主动额度的使用条件" icon={<ShieldCheck size={18} />} accent="var(--system-orange)">
          <Bullets
            tone="yellow"
            items={[
              '一家一张决策记录：买入理由、估值假设、证伪条件、下一次验证事项',
              '合计压力损失先对照预算，再看单家金额；同一产业链的几家算作一类风险',
              '候选池（书里叫观察池）10到20家，持仓3到5家，数量服从维护能力，不为凑数买陌生公司',
              '连续两年做不到时间预算，就把主动额度降到5%或零（18.10）'
            ]}
          />
        </Card>
      </div>

      <PreTradeChecklist />
      </>
      )}
    </div>
  )
}
