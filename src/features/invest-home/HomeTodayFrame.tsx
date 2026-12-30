import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, ClipboardCheck } from 'lucide-react'
import { glueNumbers } from '../../utils/plainWrap'
import type { DailyHero } from './dailyHero'
import type { NextDate } from './dateList'
import { NextDates } from './NextDates'
import './daily.css'

const TONE: Record<DailyHero['state'], string> = { task: 'watch', checking: 'unknown', gap: 'unknown', clear: 'ok', wait: 'ok' }

// 页面代码与数据分两步到达，标题、详情入口和日程从第一帧就各自占位。
export function HomeTodayFrame({ hero, dates = null, retry, children }: {
  hero?: DailyHero; dates?: NextDate[] | null; retry?: () => void; children?: ReactNode
}) {
  const pending = !hero || hero.state === 'checking'
  return (
    <section className="dc-local" data-pending={pending} aria-label="今日投资事项">
      <div className="dc-verdict" data-tone={TONE[hero?.state ?? 'checking']}>
        <div className="dc-heading">
          <h2><ClipboardCheck size={19} aria-hidden="true" />今日投资决策</h2>
          <Link to="/invest/daily">看原因和明细 <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        <div role="status"><strong className="dc-answer">{glueNumbers(hero?.title ?? '正在核对今天的事项…')}</strong></div>
        {!pending && hero.body.map(text => <p key={text}>{text}</p>)}
        {!pending && (hero.link || hero.lead) && (
          <div className="dc-action">
            {hero.link && <Link to={hero.link.to}>{hero.link.label}<ChevronRight size={16} aria-hidden="true" /></Link>}
            {hero.lead && <span>{hero.lead}</span>}
          </div>
        )}
        {retry && <button type="button" onClick={retry}>重试穿透数据</button>}
      </div>
      <NextDates dates={pending ? null : dates} starting={hero?.starting ?? false} />
      {children}
    </section>
  )
}
