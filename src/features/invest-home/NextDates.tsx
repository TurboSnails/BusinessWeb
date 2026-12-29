import { Link } from 'react-router-dom'
import { CalendarClock } from 'lucide-react'
import type { NextDate } from './dateList'
import { hold } from '../../utils/hold'
import { glueNumbers } from '../../utils/plainWrap'
import './nextDates.css'

/** dates 为 null 表示还在核对：先占住位置。starting：最上面那块已经在说今天买什么，这里不再说一遍 */
export function NextDates({ dates: all, starting }: { dates: NextDate[] | null; starting: boolean }) {
  const dates = all && (starting ? all.filter(d => d.kind !== 'start') : all)
  if (dates && !dates.length) return null
  return <section className={dates ? 'nd' : 'nd hold-height'} style={dates ? undefined : hold(417, 292)} aria-label="接下来几件事">
    <h2 className="nd__title"><CalendarClock size={18} aria-hidden="true"/>接下来几件事</h2>
    {dates && <ol className="nd__list">{dates.map(({ when, what, to, kind }) => <li key={when + what}>
      <Link to={to} data-kind={kind}><b>{when}</b><span>{glueNumbers(what)}</span></Link>
    </li>)}</ol>}
  </section>
}
