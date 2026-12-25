import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { EXECUTION, MISTAKES, VERDICTS, validDay } from './types'
import type { Assessment, Mistake } from './types'
import './assessmentForm.css'

type Verdict = Assessment['verdict']
type Execution = Assessment['execution']
type Errors = Partial<Record<'verdict' | 'execution' | 'evidence' | 'lesson' | 'followUp', string>>

const EVIDENCE_MAX = 600
const LESSON_MAX = 300

export function AssessmentForm({ today, onSave, onCancel, initialEvidence = '' }: {
  initialEvidence?: string
  today: string
  onSave: (value: Assessment) => void
  onCancel: () => void
}) {
  const uid = useId()
  const [verdict, setVerdict] = useState<Verdict | ''>('')
  const [execution, setExecution] = useState<Execution | ''>('')
  const [mistakes, setMistakes] = useState<Mistake[]>([])
  const [evidence, setEvidence] = useState(initialEvidence)
  const [lesson, setLesson] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const lessonRequired = execution === 'deviated' || mistakes.length > 0 || verdict === 'refuted'

  function toggle(key: Mistake) {
    setMistakes(list => (list.includes(key) ? list.filter(k => k !== key) : [...list, key]))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const ev = evidence.trim()
    const le = lesson.trim()
    const fu = followUp.trim()
    const next: Errors = {}
    if (!verdict) next.verdict = '请选择当前的判断结论'
    if (!execution) next.execution = '请选择执行情况'
    if (!ev) next.evidence = '请写下依据'
    else if (ev.length > EVIDENCE_MAX) next.evidence = `依据最多 ${EVIDENCE_MAX} 字，现在 ${ev.length} 字`
    if (le.length > LESSON_MAX) next.lesson = `经验最多 ${LESSON_MAX} 字，现在 ${le.length} 字`
    else if (lessonRequired && !le) next.lesson = '偏离计划、选了错误标签或结论是看错了时，需要写下经验'
    if (verdict === 'pending') {
      if (!fu) next.followUp = '请填写复查日期'
      else if (!validDay(fu)) next.followUp = '复查日期格式应为 YYYY-MM-DD，且需是真实日期'
      else if (fu <= today) next.followUp = `复查日期须晚于 ${today}`
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || !verdict || !execution) return
    const value: Assessment = { verdict, execution, mistakes: [...mistakes], evidence: ev, lesson: le }
    if (verdict === 'pending') value.followUp = fu
    onSave(value)
  }

  const err = (k: keyof Errors) => (errors[k] ? `${uid}-${k}-err` : undefined)
  const showErr = (k: keyof Errors) =>
    errors[k] ? <p className="dqf-error" id={`${uid}-${k}-err`} role="alert">{errors[k]}</p> : null

  return (
    <form className="dqf" onSubmit={submit} noValidate aria-label="决策质量评估">
      <fieldset className="dqf-group" aria-describedby={err('verdict')}>
        <legend className="dqf-legend">当前结论</legend>
        <div className="dqf-options">
          {(Object.keys(VERDICTS) as Verdict[]).map(k => (
            <label key={k} className="dqf-choice">
              <input type="radio" name={`${uid}-verdict`} value={k} checked={verdict === k}
                onChange={() => setVerdict(k)} />
              <span>{VERDICTS[k]}</span>
            </label>
          ))}
        </div>
        {showErr('verdict')}
      </fieldset>

      <fieldset className="dqf-group" aria-describedby={err('execution')}>
        <legend className="dqf-legend">执行情况</legend>
        <div className="dqf-options">
          {(Object.keys(EXECUTION) as Execution[]).map(k => (
            <label key={k} className="dqf-choice">
              <input type="radio" name={`${uid}-execution`} value={k} checked={execution === k}
                onChange={() => setExecution(k)} />
              <span>{EXECUTION[k]}</span>
            </label>
          ))}
        </div>
        {showErr('execution')}
      </fieldset>

      <fieldset className="dqf-group">
        <legend className="dqf-legend">错误标签 <span className="dqf-hint">（可选，可多选）</span></legend>
        <div className="dqf-options">
          {(Object.keys(MISTAKES) as Mistake[]).map(k => (
            <label key={k} className="dqf-choice">
              <input type="checkbox" value={k} checked={mistakes.includes(k)} onChange={() => toggle(k)} />
              <span>{MISTAKES[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="dqf-field">
        <label className="dqf-legend" htmlFor={`${uid}-evidence`}>依据 <span className="dqf-hint">（必填）</span></label>
        <textarea id={`${uid}-evidence`} className="dqf-input" rows={4} value={evidence}
          onChange={e => setEvidence(e.target.value)}
          aria-invalid={Boolean(errors.evidence)} aria-describedby={err('evidence')} />
        <p className="dqf-count">{evidence.trim().length} / {EVIDENCE_MAX}</p>
        {showErr('evidence')}
      </div>

      <div className="dqf-field">
        <label className="dqf-legend" htmlFor={`${uid}-lesson`}>
          经验 <span className="dqf-hint">{lessonRequired ? '（此情形必填）' : '（可留空）'}</span>
        </label>
        <textarea id={`${uid}-lesson`} className="dqf-input" rows={3} value={lesson}
          onChange={e => setLesson(e.target.value)}
          aria-invalid={Boolean(errors.lesson)} aria-describedby={err('lesson')} />
        <p className="dqf-count">{lesson.trim().length} / {LESSON_MAX}</p>
        {showErr('lesson')}
      </div>

      {verdict === 'pending' && (
        <div className="dqf-field">
          <label className="dqf-legend" htmlFor={`${uid}-followUp`}>复查日期 <span className="dqf-hint">（须晚于 {today}）</span></label>
          <input id={`${uid}-followUp`} className="dqf-input dqf-date" type="date" value={followUp}
            onChange={e => setFollowUp(e.target.value)}
            aria-invalid={Boolean(errors.followUp)} aria-describedby={err('followUp')} />
          {showErr('followUp')}
        </div>
      )}

      <div className="dqf-actions">
        <button type="button" className="dqf-btn" onClick={onCancel}>取消</button>
        <button type="submit" className="dqf-btn dqf-btn-primary">保存评估</button>
      </div>
    </form>
  )
}
