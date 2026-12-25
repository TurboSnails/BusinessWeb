import React, { useMemo, useState } from 'react'
import { Calculator, Copy, RotateCcw } from 'lucide-react'
import { Page } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import { calcFreedom, calcProgress, fourPercentRule, TEMPLATES, wan, type FreedomInput } from '../features/money-freedom/model'
import { buildRisk } from '../features/invest-desk/riskModel'
import { localDay } from '../utils/date'
import '../styles/plain-card.css'
import '../styles/money-freedom.css'

type Raw = Record<'monthly' | 'years' | 'childCost' | 'children' | 'health' | 'major' | 'age' | 'savings' | 'income' | 'rate', string>

const BLANK: Raw = { monthly: '', years: '40', childCost: '', children: '', health: '', major: '', age: '', savings: '', income: '', rate: '0' }
const num = (v: string): number => (v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0)
const fromTemplate = (t: FreedomInput): Partial<Raw> => ({
  monthly: String(t.monthly), years: String(t.years), childCost: String(t.childCost),
  children: String(t.children), health: String(t.health), major: String(t.major),
})

const FIELDS: Array<{ key: keyof Raw; label: string; unit: string; hint: string; step?: string }> = [
  { key: 'monthly', label: '每月开销', unit: '元/月', hint: '吃穿用行与娱乐，不含房租/房贷', step: '100' },
  { key: 'years', label: '还要花钱多少年', unit: '年', hint: '比如 30 岁到 70 岁，就是 40 年' },
  { key: 'childCost', label: '每个孩子的成本', unit: '万元', hint: '从出生到大学毕业' },
  { key: 'children', label: '小孩数', unit: '个', hint: '没有就填 0' },
  { key: 'health', label: '健康开销', unit: '万元', hint: '医疗、保险、养老中保险覆盖不到的部分' },
  { key: 'major', label: '重大投入', unit: '万元', hint: '房、车、赡养父母等；房已还清可不填' },
]

export default function MoneyFreedom(): JSX.Element {
  const [raw, setRaw] = useState<Raw>(BLANK)
  const [notice, setNotice] = useState('')
  const set = (key: keyof Raw, value: string) => { setRaw(cur => ({ ...cur, [key]: value })); setNotice('') }

  const input: FreedomInput = {
    monthly: num(raw.monthly), years: num(raw.years), childCost: num(raw.childCost),
    children: num(raw.children), health: num(raw.health), major: num(raw.major),
  }
  const result = useMemo(() => calcFreedom(input), [raw.monthly, raw.years, raw.childCost, raw.children, raw.health, raw.major]) // eslint-disable-line react-hooks/exhaustive-deps
  const rule = fourPercentRule(input.monthly)
  const progress = useMemo(
    () => calcProgress(result.total, input.monthly, { age: num(raw.age), savings: num(raw.savings), income: num(raw.income), rate: num(raw.rate) }),
    [result.total, raw.monthly, raw.age, raw.savings, raw.income, raw.rate], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const filled = (key: keyof Raw) => raw[key] !== '' && Number(raw[key]) >= 0
  const hasMonthlyBudget = filled('monthly') && filled('income')
  const hasProgress = hasMonthlyBudget && filled('age') && filled('savings')
  const dailyEntered = filled('monthly') && filled('years')
  const childrenEntered = filled('children') && (input.children === 0 || filled('childCost'))
  const parts = [
    { name: '日常生活', value: result.daily, entered: dailyEntered },
    { name: '养孩子', value: result.children, entered: childrenEntered },
    { name: '健康', value: result.health, entered: filled('health') },
    { name: '重大投入', value: result.major, entered: filled('major') },
  ]
  const hasTarget = parts.some(part => part.entered)
  const summary = () => {
    const lines = [`我的自由数字：约 ${wan(result.total)}元`,
      parts.map(p => `${p.name} ${p.entered ? wan(p.value) : '待填写'}`).join(' · ')]
    if (hasProgress && progress.freedomAge !== null) lines.push(`按当前储蓄节奏，约 ${progress.freedomAge.toFixed(1)} 岁自由`)
    return lines.join('\n')
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(summary()); setNotice('已复制到剪贴板。') } catch { setNotice('浏览器不允许写入剪贴板，请手动复制。') }
  }

  // 现有储蓄从本机收益账本读一次、换成万元填入；只在点按钮时读，不写回账本，也不放进地址栏
  const fillFromLedger = () => {
    const risk = buildRisk(localDay())
    if (risk.status !== 'ok') {
      setNotice(risk.status === 'empty' ? '这个浏览器里还没有收益账本。' : '收益账本估值不完整，补齐后再试。')
      return
    }
    setRaw(cur => ({ ...cur, savings: (Number(risk.total) / 1e6).toFixed(1) }))
    setNotice(`已按收益账本 ${risk.asOf} 的总值填入（证券＋现金，不含账外存款）。`)
  }
  const months = 12 * input.years
  const dailyFormula = `${months.toLocaleString('zh-CN')} 个月`
  const ruleDiff = rule - result.daily

  return <Page className="mf-page">
    <PageTitle>财富自由计算器</PageTitle>
    <div className="page-toolbar">
      <span className="page-toolbar__note">先填家庭开销，估算未来要准备多少钱。今天只做预算。只在你的设备上算。</span>
    </div>

    <section className="mf-card">
      <div className="mf-heading"><div className="mf-badge"><Calculator size={18} /></div>
        <div><h2>你的自由数字</h2><p>可以先选示例，再按自家情况改。月开销填元。养育、健康和重大支出填万元。年数和孩子人数直接填数字。示例并非城市平均值。</p></div></div>
      <div className="mf-templates" role="group" aria-label="模板">
        {TEMPLATES.map(t => <button key={t.id} type="button" className="tool-btn" onClick={() => { setRaw(cur => ({ ...cur, ...fromTemplate(t.value) })); setNotice('') }}>{t.label}</button>)}
      </div>
      <div className="mf-form">
        {FIELDS.map(f => <label key={f.key}>{f.label}（{f.unit}）
          <input type="number" min="0" step={f.step ?? '1'} inputMode="decimal" value={raw[f.key]} onChange={e => set(f.key, e.target.value)} placeholder="—" />
          <small>{f.hint}</small></label>)}
      </div>
      <div className="mf-total" aria-live="polite">
        <small>这辈子大约要准备（日常生活按 {dailyFormula}算）</small>
        {hasTarget ? <strong><span className="nowrap-unit">{wan(result.total)}元</span></strong>
          : <p>先填每月开销，或选一个示例开始估算。</p>}
        <ul>{parts.map(({ name, value, entered }) => <li key={name}><span>{name}</span><b className="nowrap-unit">{entered ? wan(value) : '待填写'}</b></li>)}</ul>
      </div>
    </section>

    <section className="mf-card">
      <div className="mf-heading"><div><h2>离自由还有多远</h2><p>用月收入减去你填的日常开销。存款和投资赚的钱，下个月也算进本金。这里没算物价上涨。</p></div></div>
      <div className="mf-form">
        <label>当前年龄（岁）<input type="number" min="0" value={raw.age} onChange={e => set('age', e.target.value)} placeholder="—" /></label>
        <label>现有储蓄与投资（万元）<input type="number" min="0" value={raw.savings} onChange={e => set('savings', e.target.value)} placeholder="—" />
          <small><button type="button" className="mf-link" onClick={fillFromLedger}>用收益账本的总值填入</button></small></label>
        <label>税后月收入（元/月）<input type="number" min="0" step="100" value={raw.income} onChange={e => set('income', e.target.value)} placeholder="—" /></label>
        <label>预期年化收益（%）<input type="number" min="0" step="0.5" value={raw.rate} onChange={e => set('rate', e.target.value)} />
          <small>存款类 1–2%，保守投资约 3%，0 表示只存不投</small></label>
      </div>
      {result.total > 0 && filled('savings') && <div className="mf-progress">
        <progress max={1} value={progress.ratio} aria-label="目标完成度" />
        <span>已有 {(progress.ratio * 100).toFixed(1)}%</span>
      </div>}
      <div className="mf-result">
        <div><small>扣除所填日常开销后剩余</small><strong className={progress.monthlySaving >= 0 ? 'mf-pos' : 'mf-neg'}>{hasMonthlyBudget ? `¥${progress.monthlySaving.toLocaleString('zh-CN')}` : '—'}</strong></div>
        <div><small>还需要</small><strong>{hasProgress && progress.yearsNeeded !== null ? `${progress.yearsNeeded.toFixed(1)} 年` : '—'}</strong></div>
        <div><small>大约几岁自由</small><strong>{hasProgress && progress.freedomAge !== null && result.total > 0 ? `${progress.freedomAge.toFixed(1)} 岁` : '—'}</strong></div>
      </div>
      <p className="mf-note">这里还没扣每月房租或房贷。有这笔支出，估出的年数可能偏短。</p>
      {hasProgress && result.total > 0 && progress.yearsNeeded === null && <p className="mf-warn" role="alert">按当前收入与开销存不下钱（或收益不足以覆盖差额），无法达成目标。</p>}
    </section>

    <section className="mf-card">
      <h2>另一种算法：4% 法则</h2>
      <p className="mf-note">年开销 × 25，也就是 300 个月的开销。假设每年取出本金的 4% 可以永续，前提是投资长期跑赢 4% 加通胀。它只管日常开销，所以下面只和上面的「日常生活」一项（{dailyFormula}）比。</p>
      <p className="mf-rule">按你的月开销：<strong className="nowrap-unit">{filled('monthly') ? `${wan(rule)}元` : '—'}</strong>{input.monthly > 0 && result.daily > 0 && (Math.abs(ruleDiff) < 0.05 ? `（和上面按 ${dailyFormula}算的一样）` : `（比上面按 ${dailyFormula}算的${ruleDiff > 0 ? '多' : '少'} ${wan(Math.abs(ruleDiff))}）`)}</p>
    </section>

    <div className="mf-actions">
      <button type="button" className="tool-btn" onClick={() => void copy()} disabled={result.total <= 0}><Copy size={15} aria-hidden="true" /> 复制我的结果</button>
      <button type="button" className="tool-btn" onClick={() => { setRaw(BLANK); setNotice('') }}><RotateCcw size={15} aria-hidden="true" /> 恢复默认</button>
      {notice && <span className="mf-notice" role="status">{notice}</span>}
    </div>
    <p className="mf-note">两种算法都没有计入通胀。公式来自网上流传的算法，结果仅供参考，不构成投资建议。</p>
  </Page>
}
