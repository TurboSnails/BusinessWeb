import React, { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowDown, Search, X } from 'lucide-react'
import type { SpecBlock, SpecSection, StrategySpec } from './types'

const tones = new Map([
  ['进攻', 'support'], ['偏进攻', 'mild'], ['中性', 'info'], ['偏防守', 'watch'], ['防守', 'risk'],
  ['进攻侧', 'support'], ['防守侧', 'risk'], ['偏热', 'risk'], ['居中', 'info'], ['偏冷', 'support'],
  ['−2 分', 'risk'], ['−1 分', 'watch'], ['+1 分', 'support'],
])

export const cellTone = (label: string) => tones.get(label)

const shortcuts = [
  ['execution', '调仓执行', 'support'], ['matrix', '九种状态', 'info'],
  ['breakers', '熔断条件', 'risk'], ['warnings', '短线预警', 'watch'],
  ['evidence', '回测证据', 'info'], ['limits', '已知局限', 'risk'],
] as const

export function sectionTone(id: string): string {
  return shortcuts.find(([key]) => key === id)?.[2] ??
    (['tiers', 'repair'].includes(id) ? 'support' :
      ['data-timing', 'alternatives', 'return-objective'].includes(id) ? 'watch' : 'info')
}

export function GuideLink({ id, children }: { id: string; children: React.ReactNode }) {
  const { search, hash } = useLocation()
  return (
    <Link to={{ search, hash: '#' + id }} onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const target = document.getElementById(id)
      // 目标在收起的长章节里：先展开，才能滚过去、拿到焦点
      const fold = target?.closest('details')
      if (fold) fold.open = true
      if (hash === '#' + id) target?.scrollIntoView?.({ block: 'start' })
      const focus = target?.querySelector<HTMLElement>('h2') ?? target
      focus?.focus({ preventScroll: true })
    }}>{children}</Link>
  )
}

function blockTexts(block: SpecBlock, anchor: string) {
  if (block.type === 'list') return block.items.map((text, i) => ({ text, id: anchor + '-' + i }))
  if (block.type === 'table') return [
    { text: [block.caption, ...block.head].join(' '), id: anchor },
    ...block.rows.map((row, i) => ({ text: row.join(' · '), id: anchor + '-' + i })),
  ]
  return [{ text: block.text, id: anchor }]
}

export function SpecSearch({ sections }: { sections: SpecSection[] }) {
  const [query, setQuery] = useState('')
  const key = query.trim().toLowerCase()
  const hits = useMemo(() => {
    if (!key) return []
    return sections.flatMap(section => {
      const id = 'ss-' + section.id
      const entries = [
        { text: section.title, id },
        ...section.blocks.flatMap((block, i) => blockTexts(block, id + '-' + i)),
      ]
      return entries.flatMap(entry => {
        const pos = entry.text.toLowerCase().indexOf(key)
        if (pos < 0) return []
        const end = pos + key.length
        const before = (pos > 20 ? '…' : '') + entry.text.slice(Math.max(0, pos - 20), pos)
        const after = entry.text.slice(end, end + 42) + (entry.text.length > end + 42 ? '…' : '')
        return [{ id: entry.id, title: section.title, before, match: entry.text.slice(pos, end), after }]
      })
    })
  }, [sections, key])

  return (
    <div className="ss-rule-search" role="search" aria-label="说明书正文">
      <div className="ss-rule-search__box">
        <Search size={17} aria-hidden="true" />
        <input id="ss-rule-search" type="search" aria-label="搜索本版正文" placeholder="搜索章节、规则或研究编号，如 L-035"
          value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') setQuery('')
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) document.querySelector<HTMLAnchorElement>('.ss-hits a')?.click()
          }} />
        {query && <button type="button" aria-label="清空搜索" onClick={() => {
          setQuery('')
          document.getElementById('ss-rule-search')?.focus()
        }}><X size={16} aria-hidden="true" /></button>}
      </div>
      {key && (
        <>
          <p role="status">{hits.length ? `找到 ${hits.length} 处，点击跳转到原文` : '本版正文没有匹配内容，请换一个关键词。'}</p>
          <ul className="ss-hits">
            {hits.map(hit => (
              <li key={hit.id}>
                <GuideLink id={hit.id}>
                  <strong>{hit.title}</strong>
                  <span>{hit.before}<mark>{hit.match}</mark>{hit.after}</span>
                </GuideLink>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export default function SpecGuide({ spec }: { spec: StrategySpec }) {
  const [selection, setSelection] = useState<string | null>(null)
  // 仓位和阈值取自正在阅读的版本，避免把现行数据带进历史版本。
  const table = spec.sections.find(s => s.id === 'tiers')?.blocks.find(block => block.type === 'table')
  const rows = table?.type === 'table' ? [...table.rows].reverse() : []
  const selected = rows.find(row => row[0] === selection)
  return (
    <div className="ss-guide">
      {rows.length > 0 && (
        <>
          <div className="ss-guide__title">
            <strong>五档仓位</strong>
            <span>占自设股票上限的比例 · 点选查看规则</span>
          </div>
          <div className="ss-tiers" role="group" aria-label="五档仓位速查">
            {rows.map(([name, , share]) => (
              <button key={name} type="button" data-tone={cellTone(name)} aria-label={name + " " + share} aria-expanded={selection === name}
                onClick={() => setSelection(name === selection ? null : name)}>
                <span>{name}</span><b>{share}</b>
              </button>
            ))}
          </div>
          {selected && (
            <div className="ss-tier-detail" data-tone={cellTone(selected[0])} role="status">
              <strong>{selected[0]} · 宏观分数区间 {selected[1]}</strong>
              <p>{selected[3]}</p>
              <span>最终档位还需考虑熔断、均线修正与修复确认。<GuideLink id="ss-tiers">查看原文 ↓</GuideLink></span>
            </div>
          )}
        </>
      )}
      <nav className="ss-shortcuts" aria-label="常用规则">
        {shortcuts.map(([id, name, tone]) => spec.sections.some(section => section.id === id) && (
          <span key={id} data-tone={tone}><GuideLink id={'ss-' + id}>{name}<ArrowDown size={14} aria-hidden="true" /></GuideLink></span>
        ))}
      </nav>
      <SpecSearch sections={spec.sections} />
    </div>
  )
}
