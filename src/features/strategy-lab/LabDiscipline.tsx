// 研究库 · 方法与可信度：「我们的纪律」。规则原文在 docs/research/LEDGER.md「规则」一节，这里是人话版。
import React from 'react'

export const DISCIPLINE: { id: string; title: string; text: string; rule: string }[] = [
  { id: 'prereg', title: '先写预注册，再算', text: '门槛和写法先写死、提交，然后才看结果。每份最多 2 个确认写法，其余只算探索，不能据此采用。', rule: '登记簿规则 1、2' },
  { id: 'lockbox', title: '锁箱只用一次', text: '留一段没看过的数据，只在预注册之后用一次。用过就不再是锁箱。', rule: '登记簿规则 4' },
  { id: 'forward', title: '前推才是真考试', text: '2026-12 起逐日、逐月记下的新数据，是唯一真正没见过的数据。不拿它调参数，到期按事先写好的条件判。', rule: '锁箱 B-3' },
  { id: 'no-flip', title: '原判定不翻改', text: '不通过就是不通过。按新标准的复算只是描述；新过线的写法要另写预注册，靠前推或锁箱确认。不通过后 90 天内，不在同一数据上换参数重试。', rule: '登记簿规则 3' },
  { id: 'budget', title: '历史回测有预算', text: '看过的数据上，每个市场每季度最多 4 个确认写法，合并做多重检验校正。超出的照常算、照常展示，但只算探索，不判等级。', rule: '登记簿规则 7' },
]

export default function LabDiscipline(): JSX.Element {
  return (
    <section className="lab-overview lab-discipline" aria-labelledby="lab-discipline-title" data-testid="lab-discipline">
      <h2 id="lab-discipline-title" className="lab-overview__title">我们的纪律</h2>
      <p className="lab-overview__hint">历史数字好看很容易。下面五条是为了让你知道，每个数字该打多少折。</p>
      <ol className="lab-discipline__list">
        {DISCIPLINE.map(d => (
          <li key={d.id} data-testid={`lab-discipline-${d.id}`}>
            <strong>{d.title}。</strong>{d.text}<span className="lab-th-sub">{d.rule}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
