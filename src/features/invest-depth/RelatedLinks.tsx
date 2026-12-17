import { Link } from 'react-router-dom'
import type { RelatedLink } from './relations'
import './invest-depth.css'

/** 同一对象在其它栏目里的入口；没有对应关系时整块不出现 */
export default function RelatedLinks({ links, label = '相关栏目' }: { links: RelatedLink[]; label?: string }): JSX.Element | null {
  if (!links.length) return null
  return (
    <nav className="idp-related" aria-label={label}>
      <span className="idp-related__title">相关栏目</span>
      <ul>
        {links.map(l => (
          <li key={l.to}><Link to={l.to}><small>{l.kind}</small>{l.label}</Link></li>
        ))}
      </ul>
    </nav>
  )
}
