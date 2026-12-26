import React from 'react'
import '../styles/plain-card.css'

const NUMBER_UNIT = /(\d{4}-\d{2}-\d{2}|\d{1,2} 月 \d{1,2} 日|A 股|货币基金|红利低波|\d[\d.,]*%? (?:万亿美元|亿美元|万美元|万亿元|亿港元|万港元|亿元|万元|美元|分钟|个百分点|[\u4e00-\u9fff]))/

/** 数字和后面的量词连在一起，不拆到两行：「8 条」「62 家」；日期也不拆：「12 月 25 日」，还有「A 股」「货币基金」。只加样式，文字不变 */
export const glueNumbers = (text: string): React.ReactNode => {
  const parts = text.split(NUMBER_UNIT)
  return parts.length === 1 ? text : parts.map((part, i) => i % 2 ? <span key={i} className="nowrap-unit">{part}</span> : part)
}

/** 大约占几个汉字宽：汉字和全角标点算一个，数字、字母、空格算半个多一点 */
const width = (text: string): number => [...text].reduce((n, c) => n + (/[\u2e80-\uffef]/.test(c) ? 1 : .56), 0)

/** 两个能换行的地方之间太长、一行放不下：这时不强求整段不拆，按普通规则换行，标点也不会跑到行首 */
export const hasLongRun = (text: string, limit: number): boolean =>
  text.replace(/(\d%?) (?=[\u4e00-\u9fff])/g, '$1').split(/(?<=[，。；：、！？）」])| /).some(run => width(run) > limit)
