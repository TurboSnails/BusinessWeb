import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { Dialog, Field } from './ui'
import '../styles/candidates.css'
import { localDay } from '../utils/date'
import { DECISION_ACTIONS, DECISION_TYPES, MAX_COOLING_SKIP, MAX_DECISION_TEXT, MAX_DECISIONS, PRE_TRADE_CHECKS, validDecisionRecord } from '../features/candidates/validation'
import type { AlertCurrency, CandidateAlertRule, DecisionAction, DecisionRecord, DecisionSnapshot, DecisionType, PreTradeCheckId } from '../features/candidates/validation'
import { addLocalDays, buyGate, checklistSummary, COOLING_DAYS, coolingStatus, coolingText, skipReasonProblem } from '../features/candidates/cooling'
import { alertProblem, buildAlertRule, manualAnchor, type AnchorOption, type PriceObservation } from '../features/candidates/priceAlert'

/** 「把条件价设为提醒」需要的上下文；不传则不显示这一项 */
export interface DecisionAlertOption {
  /** 研究给出的条件价（优先悲观价），没有时按手动填写、以当前收盘价作参照 */
  option?: AnchorOption
  price?: PriceObservation
  currency: AlertCurrency
  today: string
  /** 这家公司已经设过提醒（勾选后会替换） */
  hasRule?: boolean
  onSet: (rule: CandidateAlertRule) => unknown
}

const BOOK_LINK = '/first-book/read/第37章-犯错与复盘.md'
/** 仓位核对先看自己的计划上限与账本体检；作者模拟组合的半凯利试算只作参考 */
const PLAN_CAP_LINK = '/invest/my-plan?view=local'
const HEALTH_LINK = '/invest/portfolio-risk?view=check'
const SIZING_LINK = '/invest/my-plan#ip-sizing-title'
/** 这两个动作要过交易前检查单 */
const PRE_TRADE_ACTIONS: ReadonlySet<DecisionAction> = new Set(['plan-buy', 'buy'])
const OPTIONAL_FIELDS = [
  ['funds', '资金', '用款期限、参考总额、主动额度；是否出现新的家庭用款'],
  ['evidence', '经营依据', '三条证据、原始来源、公开日期；新事实支持还是否定原假设'],
  ['valuation', '估值', '静态或 TTM 口径、情景与区间；哪项假设改变、是否重估'],
  ['position', '仓位', '单股、行业和共同风险上限；实际敞口与超限处理'],
  ['exit', '退出', '怎样算看错了、什么价钱卖、哪天再看；有没有发生、做了什么'],
  ['result', '结果', '比较基准、预计成本；实际成本、收益、回撤与耗时'],
] as const
type OptionalKey = typeof OPTIONAL_FIELDS[number][0]
type Draft = Pick<DecisionRecord, 'why' | 'wrong' | OptionalKey> & { action: DecisionAction; nextCheck: string; type: DecisionType | ''; cyclical: boolean; checklist: PreTradeCheckId[]; skip: string }

// localDay 移到 utils/date，这里继续导出，旧的引用方式不变
export { localDay }
const addMonths = (months: number): string => { const d = new Date(); d.setMonth(d.getMonth() + months); return localDay(d) }
const fmt = (n: number): string => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })

export function snapshotText(s: DecisionSnapshot | undefined): string {
  if (!s) return ''
  return [
    s.rating && `研究评级 ${s.rating}`,
    s.price !== undefined && `价格 ${fmt(s.price)}${s.priceDate ? `（${s.priceDate}）` : ''}`,
    s.dcfPrice !== undefined && `DCF ${s.dcfCurrency ?? ''} ${fmt(s.dcfPrice)}${s.dcfMos !== undefined ? `，安全边际 ${(s.dcfMos * 100).toFixed(0)}%` : ''}${s.dcfDate ? `（${s.dcfDate}）` : ''}`,
  ].filter(Boolean).join('；')
}

function initialDraft(latest: DecisionRecord | undefined): Draft {
  // 更新时沿用上一版的判断作为起点，改动只落在新版本上；正处在「准备买入」时默认仍记准备买入（默认成「调整」会无意中结束冷静期）
  const planning = latest?.action === 'plan-buy'
  const base: Draft = {
    action: planning ? 'plan-buy' : latest ? 'adjust' : 'watch', why: latest?.why ?? '', wrong: latest?.wrong ?? '', nextCheck: '', type: latest?.type ?? '', cyclical: latest?.cyclical ?? false,
    checklist: planning ? [...(latest.checklist ?? [])] : [], skip: '',
  }
  for (const [key] of OPTIONAL_FIELDS) base[key] = latest?.[key] ?? ''
  return base
}

function toRecord(draft: Draft, snapshot: DecisionSnapshot | undefined, at: string): DecisionRecord {
  const record: DecisionRecord = { at, action: draft.action, why: draft.why.trim(), wrong: draft.wrong.trim(), nextCheck: draft.nextCheck }
  for (const [key] of OPTIONAL_FIELDS) { const text = draft[key]?.trim(); if (text) record[key] = text }
  if (draft.type) record.type = draft.type
  if (draft.cyclical) record.cyclical = true
  if (snapshot && Object.keys(snapshot).length) record.snapshot = snapshot
  if (PRE_TRADE_ACTIONS.has(draft.action)) record.checklist = PRE_TRADE_CHECKS.map(c => c.id).filter(id => draft.checklist.includes(id))
  return record
}

function checklistText(ids: readonly PreTradeCheckId[]): string {
  const s = checklistSummary(ids)
  return s.missing.length ? `已确认 ${s.done}/${s.total}；未确认：${s.missing.join('；')}` : `已确认 ${s.done}/${s.total}`
}

function History({ records }: { records: DecisionRecord[] }): JSX.Element {
  return (
    <section className="decision-history" aria-label="历史版本">
      <h3>历史版本 · {records.length}</h3>
      <ol>
        {[...records].reverse().map((r, n) => (
          <li key={`${r.at}-${n}`}>
            <details open={n === 0}>
              <summary>
                <strong>{r.at.slice(0, 10)} · {DECISION_ACTIONS[r.action]}</strong>
                <span>下次检查 {r.nextCheck}</span>
              </summary>
              <dl>
                <dt>为什么</dt><dd>{r.why}</dd>
                <dt>什么情况说明我错了</dt><dd>{r.wrong}</dd>
                {r.type && <><dt>分类</dt><dd>{DECISION_TYPES[r.type]}{r.cyclical ? '（周期）' : ''}</dd></>}
                {OPTIONAL_FIELDS.map(([key, label]) => r[key] ? <React.Fragment key={key}><dt>{label}</dt><dd>{r[key]}</dd></React.Fragment> : null)}
                {r.snapshot && <><dt>当时依据</dt><dd>{snapshotText(r.snapshot)}</dd></>}
                {r.checklist && <><dt>检查单</dt><dd>{checklistText(r.checklist)}</dd></>}
                {r.coolingSkip && <><dt>跳过冷静期</dt><dd>{r.coolingSkip}</dd></>}
              </dl>
            </details>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function DecisionDialog({ open, onClose, name, records, snapshot, onSave, alert, cooling = true, now }: {
  open: boolean
  onClose: () => void
  name: string
  records: DecisionRecord[]
  /** 记录时自动带上的研究评级、价格与 DCF */
  snapshot?: DecisionSnapshot
  onSave: (record: DecisionRecord) => void
  alert?: DecisionAlertOption
  /** 买入前冷静期（本机设置，默认开启） */
  cooling?: boolean
  /** 「现在」，测试时注入；不传用当前时间 */
  now?: Date
}): JSX.Element | null {
  const latest = records[records.length - 1]
  const [draft, setDraft] = useState<Draft>(() => initialDraft(latest))
  const [tried, setTried] = useState(false)
  const [setAlert, setSetAlert] = useState(false)
  const [alertPrice, setAlertPrice] = useState<string>(() => (alert?.option ? String(alert.option.value) : ''))
  const [alertError, setAlertError] = useState('')
  const [skipError, setSkipError] = useState('')
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => setDraft(d => ({ ...d, [key]: value }))
  const full = records.length >= MAX_DECISIONS
  const missing = [!draft.why.trim() && '为什么买', !draft.wrong.trim() && '什么情况说明我错了', !draft.nextCheck && '下次检查日'].filter(Boolean)
  const current = now ?? new Date()
  const status = coolingStatus(records, current)
  const gate = buyGate(records, { enabled: cooling, now: current })
  const needsSkip = draft.action === 'buy' && gate.needsSkip
  const toggleCheck = (id: PreTradeCheckId, on: boolean): void => set('checklist', on ? [...draft.checklist.filter(x => x !== id), id] : draft.checklist.filter(x => x !== id))

  const save = (): void => {
    setTried(true)
    const record = toRecord(draft, snapshot, (now ?? new Date()).toISOString())
    if (full || !validDecisionRecord(record)) return
    if (needsSkip) {
      const problem = skipReasonProblem(draft.skip)
      if (problem) { setSkipError(problem); return }
      record.coolingSkip = draft.skip.trim()
    }
    let rule: CandidateAlertRule | undefined
    if (alert && setAlert) {
      const value = Number(alertPrice)
      const currency = alert.option?.currency ?? alert.currency
      const anchor = alert.option ?? manualAnchor(alert.price?.currency === currency ? alert.price : undefined, value, alert.today)
      rule = buildAlertRule({ kind: 'price-below', threshold: value, currency, anchor, enabled: true, createdAt: record.at })
      const problem = alertPrice.trim() === '' ? '条件价要填一个大于 0 的数' : alertProblem(rule)
      if (problem) { setAlertError(problem); return }
    }
    onSave(record)
    // 提醒写入失败（如云端冲突）时，候选池顶部的同步状态会提示；决策记录本身已保存
    if (alert && rule) Promise.resolve(alert.onSet(rule)).catch(() => undefined)
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} size="lg" icon={<ClipboardList size={20} />} title={`决策记录 · ${name}`} className="decision-dialog"
      actions={<>
        <button type="button" className="tool-btn" onClick={onClose}>取消</button>
        <button type="button" className="tool-btn tool-btn--primary" disabled={full} onClick={save}>{latest ? '保存为新版本' : '保存'}</button>
      </>}>
      <p className="decision-lead">
        按<Link to={BOOK_LINK} className="rn-link">第37章 37.4</Link>记录：三行必填，其余可选。每次保存都是新版本，旧版本和日期保留，不覆盖原来的依据。
      </p>
      <div className="ui-form-grid">
        <Field label="① 我为什么买（经营上的理由，不能是「在涨」）" wide>
          <textarea rows={2} maxLength={MAX_DECISION_TEXT} value={draft.why} onChange={e => set('why', e.target.value)} required />
        </Field>
        <Field label="② 什么情况说明我错了（一个可核查的条件）" wide hint="可单独写一行「2027年报营收同比低于10%」。个人决策质量页会按这一条核对年报，也支持净利润同比、净利率。">
          <textarea rows={2} maxLength={MAX_DECISION_TEXT} value={draft.wrong} onChange={e => set('wrong', e.target.value)} required />
        </Field>
        <Field label="这次的决定">
          <select value={draft.action} onChange={e => set('action', e.target.value as DecisionAction)}>
            {Object.entries(DECISION_ACTIONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field label="③ 下次检查日" hint={<span className="decision-quick">{[[1, '1 个月'], [3, '3 个月'], [6, '半年']].map(([m, label]) => <button key={m} type="button" className="tool-btn" onClick={() => set('nextCheck', addMonths(m as number))}>{label}</button>)}</span>}>
          <input type="date" value={draft.nextCheck} min={localDay()} onChange={e => set('nextCheck', e.target.value)} required />
        </Field>
      </div>
      {PRE_TRADE_ACTIONS.has(draft.action) && (
        <fieldset className="decision-pretrade">
          <legend>交易前检查单（自问自答，不是买卖指令）</legend>
          {PRE_TRADE_CHECKS.map(c => (
            <label key={c.id} className="decision-pretrade__item">
              <input type="checkbox" checked={draft.checklist.includes(c.id)} onChange={e => toggleCheck(c.id, e.target.checked)} />
              <span>{c.text}{c.id === 'position' && <>（对照<Link to={PLAN_CAP_LINK} className="rn-link">本机计划的上限</Link>和<Link to={HEALTH_LINK} className="rn-link">账本组合体检</Link>；<Link to={SIZING_LINK} className="rn-link">作者模拟组合的仓位试算</Link>只作参考）</>}</span>
            </label>
          ))}
          <p className="decision-pretrade__sum">已确认 {checklistSummary(draft.checklist).done}/{PRE_TRADE_CHECKS.length}；没勾的那几项，就是还没想清楚的地方。勾选情况会随记录保存。</p>
        </fieldset>
      )}
      {cooling && draft.action === 'plan-buy' && (
        <p className="decision-cooling">
          {status.state === 'none'
            ? `保存后开始 ${COOLING_DAYS} 天冷静期：${addLocalDays(localDay(current), COOLING_DAYS)} 起才可以记「买入」。`
            : `${coolingText(status)}。更新「准备买入」不会重新计时。`}
        </p>
      )}
      {draft.action === 'buy' && cooling && !gate.needsSkip && status.state === 'ready' && <p className="decision-cooling">{coolingText(status)}，自 {status.since} 记下准备买入。</p>}
      {needsSkip && (
        <div className="decision-cooling is-blocked">
          {gate.status.state === 'cooling'
            ? <p><strong>{coolingText(gate.status)}</strong>，自 {gate.status.since} 记下准备买入。</p>
            : <p><strong>还没有记「准备买入」。</strong>冷静期 {COOLING_DAYS} 天从记下准备买入那天算起，满了再记买入。
              <button type="button" className="tool-btn" onClick={() => { set('action', 'plan-buy'); setSkipError('') }}>改记为准备买入</button></p>}
          <Field label="跳过冷静期的理由（必填，会写进这条记录）" wide>
            <textarea rows={2} maxLength={MAX_COOLING_SKIP} value={draft.skip} onChange={e => { set('skip', e.target.value); setSkipError('') }} />
          </Field>
          {skipError && <p role="alert" className="decision-error">{skipError}</p>}
        </div>
      )}
      {snapshot && Object.keys(snapshot).length > 0 && <p className="decision-snapshot">自动带上当时依据：{snapshotText(snapshot)}</p>}
      <details className="decision-full">
        <summary>完整版（可选）</summary>
        <div className="ui-form-grid">
          <Field label="分类">
            <select value={draft.type} onChange={e => set('type', e.target.value as DecisionType | '')}>
              <option value="">未分类</option>
              {Object.entries(DECISION_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </Field>
          <label className="decision-check"><input type="checkbox" checked={draft.cyclical} onChange={e => set('cyclical', e.target.checked)} /> 周期股（选修另标）</label>
          {OPTIONAL_FIELDS.map(([key, label, hint]) => (
            <Field key={key} label={label} hint={hint} wide>
              <textarea rows={2} maxLength={MAX_DECISION_TEXT} value={draft[key] ?? ''} onChange={e => set(key, e.target.value)} />
            </Field>
          ))}
          {alert && (
            <fieldset className="decision-alert ui-field--wide">
              <legend>把条件价设为提醒</legend>
              <label className="decision-check"><input type="checkbox" checked={setAlert} onChange={e => { setSetAlert(e.target.checked); setAlertError('') }} /> 保存时设为价位提醒（收盘价 ≤ 条件价时提示复核）{alert.hasRule ? '，替换现有提醒' : ''}</label>
              {setAlert && (
                <Field label={`条件价（${alert.option?.currency ?? alert.currency}）`} hint={alert.option ? `来自${alert.option.label}（${alert.option.asOf}），可改` : '手动填写，以当前收盘价作参照'}>
                  <input type="number" inputMode="decimal" min="0" step="any" value={alertPrice} onChange={e => { setAlertPrice(e.target.value); setAlertError('') }} />
                </Field>
              )}
              {alertError && <p role="alert" className="decision-error">{alertError}</p>}
            </fieldset>
          )}
        </div>
      </details>
      {tried && missing.length > 0 && <p role="alert" className="decision-error">还缺：{missing.join('、')}。写不出的那一行，就是还不该行动的原因。</p>}
      {full && <p role="alert" className="decision-error">已达 {MAX_DECISIONS} 个版本上限，请先导出存档。</p>}
      {records.length > 0 && <History records={records} />}
    </Dialog>
  )
}
