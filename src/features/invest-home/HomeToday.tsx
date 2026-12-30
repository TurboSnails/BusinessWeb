// 网站首页的「今日投资决策」：和投资首页、每日决策同一个结论（dailyHero），这里只留一句话和最要紧的入口。
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, ChevronRight, ClipboardCheck, PieChart, SlidersHorizontal } from 'lucide-react'
import { riskUrl } from '../portfolio-risk/healthModel'
import { useDailyTasks } from './DailyTasks'
import { dailyHero, type DailyHero } from './dailyHero'
import { NextDates } from './NextDates'
import { useDailyOwner } from './useDailyOwner'
import { hold } from '../../utils/hold'
import { glueNumbers } from '../../utils/plainWrap'
import { useLocalDay } from './useLocalDay'
import './daily.css'

const TONE: Record<DailyHero['state'], string> = { task: 'watch', checking: 'unknown', gap: 'unknown', clear: 'ok', wait: 'ok' }

function Card({ day }: { day: string }) {
  const { owner, dates } = useDailyOwner(day, { lazyMarkets: true })
  const { tasks, checking, nextReview, primary, result, retry } = useDailyTasks(true, owner)
  const hero = dailyHero({ tasks, checking, nextReview, rules: owner.rules })
  const pending = hero.state === 'checking'
  return (
    <section className={pending ? 'dc-local hold-height' : 'dc-local'} style={hold(665, 332)} aria-label="今日投资事项">
      <div className="dc-verdict" data-tone={TONE[hero.state]}>
        <div className="dc-heading">
          <h2><ClipboardCheck size={19} aria-hidden="true" />今日投资决策</h2>
          <Link to="/invest/daily">看原因和明细 <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        <div role="status"><strong className="dc-answer">{glueNumbers(hero.title)}</strong></div>
        {!pending && hero.body.map(text => <p key={text}>{text}</p>)}
        {!pending && (hero.link || hero.lead) && (
          <div className="dc-action">
            {hero.link && <Link to={hero.link.to}>{hero.link.label}<ChevronRight size={16} aria-hidden="true" /></Link>}
            {hero.lead && <span>{hero.lead}</span>}
          </div>
        )}
        {result?.problem && <button type="button" onClick={retry}>重试穿透数据</button>}
      </div>
      {!pending && <NextDates dates={dates} starting={hero.starting} />}
      {hero.rest.length > 0 && (
        <Link className="dc-rest" to="/invest/daily">
          <b>另外留意</b>
          <span>{hero.rest.map(t => t.title).join('；')}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      )}
      <div className="dc-shortcuts">
        <Link to={riskUrl(primary, 'check')}><Activity size={17} aria-hidden="true" />组合智能体检</Link>
        <Link to={riskUrl(primary, 'simulate')}><SlidersHorizontal size={16} aria-hidden="true" />模拟调仓</Link>
        <Link to="/invest/my-plan"><PieChart size={16} aria-hidden="true" />作者的模拟持仓</Link>
      </div>
    </section>
  )
}

export function HomeToday() {
  const day = useLocalDay()
  return <Card key={day} day={day}/>
}
