import React, { useEffect, useState } from 'react'
import { loadSiteText } from '../utils/dataJson'
import { extractEtfJudgment, latestEtfNote } from '../utils/etfJudgment'
import { daysBetween, parseRemark, shortDate } from '../features/etf-list/model'
import EtfTrendRemark from './EtfTrendRemark'

/** 超过这么多字就先收起，点「展开」看全文 */
const CLAMP_CHARS = 64
/** 笔记写了超过这么多天就算过期：只留日期，原话点开才看，免得和今天的走势标签打架 */
const STALE_DAYS = 45

const localToday = (): string => new Date().toLocaleDateString('sv-SE')

/**
 * 备注列：该 ETF 研究笔记「结论速览」里的综合判断（不改笔记原文）。
 * 笔记是写笔记那天的看法，所以先写清「几月几日的笔记、距今几天」，避免当成今天的判断。
 */
export default function EtfDocumentRemark({ code, today }: { code: string; today?: string }): JSX.Element {
  const note = latestEtfNote(code)
  const [remark, setRemark] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const slug = note?.slug, noteDate = note?.date
  useEffect(() => {
    setRemark(null)
    if (slug === undefined || noteDate === undefined) return
    const controller = new AbortController()
    // 同一篇笔记在多行 / 多次挂载时共享一次请求与会话缓存
    loadSiteText(`notes/${slug}.md`, { signal: controller.signal })
      .then(markdown => { if (!controller.signal.aborted) setRemark(extractEtfJudgment(markdown, noteDate)) })
      .catch(() => { if (!controller.signal.aborted) setRemark(null) })
    return () => controller.abort()
  }, [slug, noteDate])
  if (!remark) return <span className="etf-empty-cell">—</span>

  const { date, text } = parseRemark(remark)
  const ref = today ?? localToday()
  const age = date ? daysBetween(date, ref) : null
  const stale = age != null && age > STALE_DAYS
  const long = text.length > CLAMP_CHARS
  return (
    <div className="etf-note">
      {date && (
        <span className="etf-note__date" title={`研究笔记的数据基准是 ${date} 收盘，是当时的判断，不代表今天的看法`}>
          {shortDate(date, ref)} 笔记{age != null && age > 0 ? ` · ${age} 天前` : ''}
        </span>
      )}
      {(!stale || open) && <span className={`etf-note__text${long && !open ? ' is-clamped' : ''}`}><EtfTrendRemark remark={text} /></span>}
      {(long || stale) && (
        <button type="button" className="etf-note__more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          {open ? '收起' : stale ? '已过期，看当时怎么说' : '展开'}
        </button>
      )}
    </div>
  )
}
