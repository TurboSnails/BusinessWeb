import React from 'react'
import { RECHECK_AS_OF, RECHECK_NOTES } from './data/rebacktest'

/** 2026-12-22 从头重测后的更正，放在研究页正文开头；没有更正的研究不显示 */
export default function RecheckNote({ id }: { id: string }): JSX.Element | null {
  const note = RECHECK_NOTES[id]
  if (!note) return null
  return <p className="ss-p" data-testid={`lab-recheck-${id}`}><strong>{RECHECK_AS_OF} 更正：</strong>{note}</p>
}
