import React from 'react'
import { Link } from 'react-router-dom'
import { INVEST_DESKS, entryLabel, topLevelLinks } from '../../data/siteMap'
import SmartLink from '../SmartLink'
import { DESK_ICONS } from './deskIcons'
import './investMenu.css'

const DESKS = INVEST_DESKS.map(desk => ({ desk, links: desk.groups.filter(g => !g.collapsed).flatMap(topLevelLinks) })).filter(x => x.links.length)

/** 电脑上指到顶栏「投资」时弹出：全部功能一屏排开，从任何页面点一次就到 */
export default function InvestMega({ onEnter, onLeave, onPick }: { onEnter: () => void; onLeave: () => void; onPick: () => void }): JSX.Element {
  return (
    <div className="ivg" role="group" aria-label="投资的全部功能" onPointerEnter={onEnter} onPointerLeave={onLeave}
      onClick={e => { if ((e.target as HTMLElement).closest('a')) onPick() }}>
      <div className="ivg__cols">
        {DESKS.map(({ desk, links }) => {
          const Icon = DESK_ICONS[desk.id]
          return <section key={desk.id} className="ivg__desk">
            <Link className="ivg__title" to={`/invest?section=${desk.id}`}><Icon className="ivm__icon" aria-hidden="true" />{desk.title}</Link>
            <ul>{links.map(l => <li key={l.path}><SmartLink className="ivg__link" to={l.path} title={l.family?.short ?? l.short}>{entryLabel(l)}</SmartLink></li>)}</ul>
          </section>
        })}
      </div>
    </div>
  )
}
