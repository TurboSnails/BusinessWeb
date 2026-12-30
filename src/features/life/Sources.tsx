import React from 'react'
import { SOURCE_WORD, type Source } from '../../data/opportunities'

/** 一条结论后面的出处；没有可公开的就直说 */
export function Sources({ items }: { items: readonly Source[] }): JSX.Element {
  if (!items.length) return <p className="opp-src opp-src--none">没有可公开的来源</p>
  return (
    <ul className="opp-src" aria-label="来源">
      {items.map(s => (
        <li key={s.url}><span className="opp-src__kind">{SOURCE_WORD[s.kind]}</span><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>
      ))}
    </ul>
  )
}
