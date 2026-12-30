import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, History } from 'lucide-react'
import { SITE_UPDATES } from '../data/siteUpdates'

export default function RecentUpdates(): JSX.Element | null {
  const [expanded, setExpanded] = useState<string | null>(null)
  const items = SITE_UPDATES.slice(0, 5)

  if (items.length === 0) return null

  return (
    <section id="recent-updates" className="updates-section" aria-labelledby="recent-updates-title">
      <h2 id="recent-updates-title"><History size={20} aria-hidden="true" />最近更新</h2>
      <ul className="updates">
        {items.map(update => {
          const open = expanded === update.id
          const detailId = `update-${update.id}`
          return (
            <li key={update.id}>
              <div className="updates__row">
                <Link to={update.href}>
                  <time dateTime={update.date}>{update.date}</time>{' '}
                  {update.title}
                </Link>
                <button type="button" aria-expanded={open} aria-controls={detailId} aria-label={`${update.title}的说明`}
                  onClick={() => setExpanded(open ? null : update.id)}>
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
              </div>
              <p id={detailId} hidden={!open}>{update.description}</p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
