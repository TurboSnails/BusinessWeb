import React from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../../components/PlainCard'
import type { Plain } from './plain'
import { monthDay } from '../../utils/monthDay'
import './jixing-plain.css'

/** 三页共用：结论卡片 + 固定的一句「不用动」。便宜和贵都不是买卖信号，买卖只看「我的策略」 */
export function JixingPlain({ plain, note, rowsSummary, closeDate }: { plain: Plain; note?: string; rowsSummary?: string; closeDate?: string | null }): JSX.Element {
  return <PlainCard testId="jx-plain" title={closeDate ? `${plain.title}（按 ${monthDay(closeDate)}收盘算）` : plain.title} tone={plain.tone} rows={plain.rows} rowsSummary={rowsSummary}
    action={<>不用动。便宜不等于马上会涨，贵也不等于马上会跌。什么时候买卖，只看<Link to="/invest/my-rules">「我的策略」</Link>。</>}
    note={note} />
}

/** 算法和来源说明默认收起，点开才看 */
export function HowTo({ title = '怎么算的、数据从哪来', children }: { title?: string; children: React.ReactNode }): JSX.Element {
  return <details className="jx-how"><summary>{title}</summary>{children}</details>
}
