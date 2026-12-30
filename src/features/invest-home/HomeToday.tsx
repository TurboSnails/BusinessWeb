// 网站首页的「今日投资决策」：和投资首页、每日决策同一个结论（dailyHero），这里只留一句话和最要紧的入口。
import { Link } from 'react-router-dom'
import { Activity, ChevronRight, PieChart, SlidersHorizontal } from 'lucide-react'
import { riskUrl } from '../portfolio-risk/healthModel'
import { useDailyTasks } from './DailyTasks'
import { dailyHero } from './dailyHero'
import { HomeTodayFrame } from './HomeTodayFrame'
import { useDailyOwner } from './useDailyOwner'
import { useLocalDay } from './useLocalDay'

function Card({ day }: { day: string }) {
  const { owner, dates } = useDailyOwner(day, { lazyMarkets: true })
  const { tasks, checking, nextReview, primary, result, retry } = useDailyTasks(true, owner)
  const hero = dailyHero({ tasks, checking, nextReview, rules: owner.rules })
  return (
    <HomeTodayFrame hero={hero} dates={dates} retry={result?.problem ? retry : undefined}>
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
    </HomeTodayFrame>
  )
}

export function HomeToday() {
  const day = useLocalDay()
  return <Card key={day} day={day}/>
}
