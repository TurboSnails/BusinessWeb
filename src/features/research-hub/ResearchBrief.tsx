import { glueNumbers } from '../../utils/plainWrap'
import { monthDay } from '../../utils/monthDay'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import type { Company } from '../../data/companies'
import { DECISION_ACTIONS, type DecisionRecord } from '../candidates/validation'
import './researchBrief.css'

type BriefProps = {
  market: Company['market']
  researchDate?: string
  /** 全页只有一套情景：写「研究日」，不称「原研究」 */
  oneSet?: boolean
  priceDate?: string
  unverified: boolean
  valuation?: Pick<NonNullable<Company['valuation']>, 'status' | 'value' | 'asOf'>
  decision?: DecisionRecord
  localError: boolean
  today: string
  /** 页面有标签和折叠时由页面负责切换与定位 */
  onJump?: (id: string) => void
}

function horizon(v: BriefProps['valuation']) {
  if (!v) return '暂无记录'
  if (v.status === 'insufficient' || !v.value) return '依据不足'
  if (v.value.kind === 'future' && v.value.date) return `估算的是 ${v.value.date.slice(0, 4)} 年 ${monthDay(v.value.date)}当天的价格，还没有换算成今天值多少钱。`
  if (v.value.kind === 'present') return '基准日现值'
  return '期限待核'
}

function jump(id: string) {
  const target = document.getElementById(id)
  if (!target) return
  if (target instanceof HTMLDetailsElement) target.open = true
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.scrollIntoView?.({ block: 'start' })
}

export function ResearchBrief({ market, researchDate, oneSet, priceDate, unverified, valuation, decision, localError, today, onJump = jump }: BriefProps) {
  const [open, setOpen] = useState(false)
  return (
    <section className="rf-panel cd-brief" aria-label="个股研究导航">
      <dl>
        <div><dt>{oneSet ? '研究日' : '原研究日'}</dt><dd>{researchDate || '日期待核'}</dd></div>
        <div><dt>行情日</dt><dd>{priceDate || '日期待核'}{unverified && ' · 交易状态待核'}</dd></div>
        <div><dt>{oneSet ? '估值计算日' : '综合估值日'}</dt><dd>{valuation?.asOf || '暂无记录'}</dd></div>
        <div className={valuation?.value?.kind === 'future' ? 'cd-brief__future' : undefined}><dt>估值期限</dt><dd>{glueNumbers(horizon(valuation))}</dd></div>
      </dl>
      <nav aria-label="研究资料快捷入口">
        <button type="button" onClick={() => onJump('cd-financial-history')}>财务历史</button>
        <button type="button" onClick={() => onJump('cd-earnings-track')}>财报预期</button>
        {['us', 'ndx', 'adr'].includes(market) && <button type="button" onClick={() => onJump('cd-analyst-ratings')}>机构评级</button>}
        <button type="button" onClick={() => onJump('cd-company-sources')}>一手资料</button>
        <button type="button" onClick={() => onJump('company-valuation')}>估值依据</button>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>我的判断 {open ? '−' : '+'}</button>
      </nav>
      {open && <div className="cd-brief__private">
        {localError ? <p>本机决策记录暂不可读。</p> : decision ? <>
          <strong>最近一次记录 · {DECISION_ACTIONS[decision.action]}</strong>
          <p>判断依据　{decision.why}</p>
          <p>证伪条件　{decision.wrong}</p>
          <p>复查日　{decision.nextCheck}{decision.nextCheck < today ? ' · 已过期' : decision.nextCheck === today ? ' · 今天复查' : ''}</p>
        </> : <p>本机暂无这家公司的决策记录。可在候选池写下判断依据、证伪条件和下次复查日。</p>}
        <Link to="/candidates">管理候选记录</Link> · <Link to="/invest/review">复盘我的决策</Link>
      </div>}
    </section>
  )
}
