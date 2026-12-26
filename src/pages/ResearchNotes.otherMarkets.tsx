// 当前市场搜不到时，看看别的市场有没有。只在搜不到时才挂载，不拖慢首屏。
import React from 'react'
import { Link } from 'react-router-dom'
import { useCompanyList, type ListCompany, type Market } from '../data/companies'
import { MARKETS } from './ResearchNotes.data'

const SHOWN = 5
export const matchesQuery = (c: ListCompany, q: string): boolean => (c.name + c.code).toLowerCase().includes(q.trim().toLowerCase())

export default function OtherMarketHits({ current, q, from, onOpen }: { current: Market; q: string; from: string; onOpen: () => void }): JSX.Element | null {
  const us = useCompanyList('us', current !== 'us')
  const hk = useCompanyList('hk', current !== 'hk')
  const cn = useCompanyList('cn', current !== 'cn')
  const adr = useCompanyList('adr', current !== 'adr')
  const ndx = useCompanyList('ndx', current !== 'ndx')
  const lists = { us, hk, cn, adr, ndx }
  const seen = new Set<string>()
  const groups = MARKETS.filter(m => m.id !== current).map(m => {
    const hits = lists[m.id].list.filter(c => matchesQuery(c, q) && !seen.has(c.code))
    hits.forEach(c => seen.add(c.code))
    return { ...m, hits }
  }).filter(g => g.hits.length)
  if (!groups.length) {
    return Object.values(lists).some(l => l.loading) ? <p role="status">正在看别的市场有没有…</p> : null
  }
  return (
    <div>
      {groups.map(g => (
        <p key={g.id}>
          {g.label}里有 {g.hits.length} 家：
          {g.hits.slice(0, SHOWN).map((c, i) => (
            <React.Fragment key={c.code}>
              {i > 0 && '、'}
              <Link className="rn-link" to={`/research-notes/${c.market}/${encodeURIComponent(c.code)}`} state={{ from }} onClick={onOpen}>{c.name}</Link>
            </React.Fragment>
          ))}
          {g.hits.length > SHOWN && ' 等，名字写全一点能找得更准'}
        </p>
      ))}
    </div>
  )
}
