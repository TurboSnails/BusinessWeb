// 13 道买入门槛：逐条答，页面指出停在哪一条；草稿只存在本机，可以复制到候选池的决策记录。
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { localDay } from '../../utils/date'
import { ANSWER_LABEL, firstBlock, GATES, gateSummary, type Answer, type Answers } from './gates'
import { STAGES } from './stages'

const KEY = 'businessweb:playbook:gates:v1'
type Draft = { name: string; answers: Answers }
const EMPTY: Draft = { name: '', answers: {} }

function readDraft(): Draft {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Draft> | null
    if (!v || typeof v.name !== 'string' || !v.answers || typeof v.answers !== 'object') return EMPTY
    const answers: Answers = {}
    for (const g of GATES) {
      const a = (v.answers as Record<string, unknown>)[g.id]
      if (typeof a === 'string' && Object.hasOwn(ANSWER_LABEL, a)) answers[g.id] = a as Answer
    }
    return { name: v.name.slice(0, 40), answers }
  } catch { return EMPTY }
}

export function GateCheck(): JSX.Element {
  const [draft, setDraft] = useState(readDraft)
  const [note, setNote] = useState('')
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(draft)) } catch { /* 存不了就只在本次有效 */ }
  }, [draft])
  const { name, answers } = draft
  const block = firstBlock(answers)
  const answered = GATES.filter(g => answers[g.id]).length
  const choose = (id: string, a: Answer): void => { setNote(''); setDraft(d => ({ ...d, answers: { ...d.answers, [id]: a } })) }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(gateSummary(name.trim(), answers, localDay()))
      setNote('已复制，可以贴到候选池的决策记录里。')
    } catch { setNote('浏览器不允许复制，请手动选取。') }
  }

  return (
    <div className="rf-panel rf-panel--pad pb-gates">
      <div className="pb-gates__bar">
        <label>公司或代码<input value={name} maxLength={40} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} /></label>
        <span className="rf-sub">已答 {answered} / {GATES.length}</span>
        <button type="button" className="rf-btn" disabled={!answered} onClick={() => void copy()}>复制结果</button>
        <button type="button" className="rf-btn" disabled={!answered && !name} onClick={() => { setDraft(EMPTY); setNote('') }}>重新开始</button>
      </div>
      <p className="pb-verdict" role="status" data-state={block ? 'stop' : answered === GATES.length ? 'pass' : 'open'}>
        {block ? <><b>停在第 {GATES.indexOf(block) + 1} 条。</b>{block[answers[block.id] === 'no' ? 'no' : 'unknown']}</>
          : answered === GATES.length ? <><b>13 条都答「是」。</b>只表示可以考虑，不表示应该买。</>
            : <>从第 1 条开始答。有一条答「否」或「不知道」，就先停在那里。</>}
        {note && <span> {note}</span>}
      </p>
      <ol>
        {GATES.map((g, i) => {
          const a = answers[g.id]
          return (
            <li key={g.id} data-answer={a}>
              <fieldset>
                <legend><small>{STAGES[g.stage].name}</small>{i + 1}. {g.q}</legend>
                <div className="pb-answers">{(Object.keys(ANSWER_LABEL) as Answer[]).map(k => <label key={k}><input type="radio" name={`gate-${g.id}`} checked={a === k} onChange={() => choose(g.id, k)} />{ANSWER_LABEL[k]}</label>)}</div>
                {a && a !== 'yes' && <p>{g[a]}</p>}
              </fieldset>
            </li>
          )
        })}
      </ol>
      <p className="rf-sub">门槛只拦新买入和加仓，不要求卖掉已有持仓；已有的不过关，就停止加仓，补写认错条件。3 天、三年、10%、2 倍这些数是经验值，没有检验过。答案只存在这台设备上。<Link to="/candidates">打开候选池</Link></p>
    </div>
  )
}
