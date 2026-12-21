import React from 'react'

const PREFIX = /^研究窗口末[:：]?\s*/
/** 「现在」一栏：以「研究窗口末」开头的是研究窗口最后一天的状态，不是实时持仓，前缀用灰色小字区分 */
export function CurrentText({ text, asOf }: { text: string | null; asOf?: string | null }): JSX.Element {
  if (!text) return <>没有前推记录</>
  const tail = asOf ? `（截至 ${asOf} 快照）` : ''
  const m = PREFIX.exec(text)
  return <>{m ? <span className="skl-asof">研究窗口末（非实时） </span> : null}{m ? text.slice(m[0].length) : text}{tail}</>
}
