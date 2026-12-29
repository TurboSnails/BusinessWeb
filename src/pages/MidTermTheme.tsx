import InvestmentOutline from '../components/InvestmentOutline'
import { Details } from '../components/ui/Details'
import { useState, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { midTermTheme, type MidTermTheme as Theme, type ThemeCompany, type ThemeLink } from '../data/midTermThemes'
import { RATING_GROUP_ORDER, type RatingGroup } from '../features/research/rating'
import { briefs, companyAnchor, eventDay, eventWindow, matchesCompany, plainWhen } from '../features/mid-term/briefs'
import { OUTCOME_DAY, outcomeOf, settled } from '../features/mid-term/outcomes'
import { localDay } from '../utils/date'
import { atLatest, newerReview, priceText, reachedNow, REVIEW_DAY, review, reviewLabel, shownRating, type Review } from '../features/mid-term/review'
import { NewerReview } from '../features/research/ReviewNotes'
import { useReviewedGates, type ReviewedGate } from '../features/research/reviewedGates'
import { useMonitor } from '../features/mid-term/useMonitor'
import ThemeNews from '../features/finance-news/ThemeNews'
import '../styles/mid-term.css'

function LinkGrid({ items, label }: { items: ThemeLink[]; label: string }): JSX.Element {
  return (
    <ul className="mt-links" aria-label={label}>
      {items.map((l) => (
        <li key={l.to}>
          <Link to={l.to} className="mt-link">
            <span className="mt-link__title">
              {l.label} <ArrowRight size={14} aria-hidden="true" />
            </span>
            <span className="mt-link__desc">{l.desc}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Table({ label, head, rows, events }: { /** 每行对应的事件序号，用来定位 */ events?: number[]; label: string; head: string[]; rows: ReactNode[][] }): JSX.Element {
  const { hash } = useLocation()
  return (
    <div className="mt-table" role="region" aria-label={label}>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} id={events ? `mt-event-${events[i]}` : undefined} data-target={events && hash === `#mt-event-${events[i]}` || undefined}>
              {row.map((cell, j) => (
                <td key={j} data-label={events && j === 2 ? '看什么' : head[j]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 每组的颜色、记号和大白话：颜色只是辅助，记号与文字也能区分（色弱、黑白打印都能读） */
const GROUP_INFO: Record<RatingGroup, { name: string; mark: string; hint: string }> = {
  priority: { name: '重点研究', mark: '★', hint: '优先核对增长假设与估值。' },
  hold: { name: '持有逻辑跟踪', mark: '✓', hint: '对照原有判断，检查基本面和风险是否变化。' },
  conditional: { name: '等待条件兑现', mark: '◎', hint: '核对研究设定的价格或经营门槛。' },
  pricey: { name: '估值偏高', mark: '◐', hint: '检查价格中已经计入了多少增长预期。' },
  watch: { name: '继续观察', mark: '○', hint: '关键证据或估值依据仍需补充。' },
  risky: { name: '高不确定性', mark: '△', hint: '结果分布很宽，需评估本金全部损失的可能性。' },
  avoid: { name: '回避', mark: '✕', hint: '原研究列出的风险尚未解除。' },
  unrated: { name: '等待证据', mark: '—', hint: '需补充独立报价或事件证据。' },
}

type Quotes = NonNullable<ReturnType<typeof useMonitor>['data']>['quotes']

/** 卡上显示的现价：新结论自带的、每天跟踪的、复核时的，取日期最新的 */
function currentPrice({ primary }: Review, newer?: ReviewedGate, quotes?: Quotes) {
  const own = newer?.price !== undefined ? { value: newer.price, day: newer.priceDate ?? '', currency: newer.currency ?? '' } : undefined
  const tracked = primary && quotes?.[primary.code]
  const daily = primary && tracked && tracked.day > primary.date ? { value: tracked.value, day: tracked.day, currency: primary.currency } : undefined
  return [own, daily].filter(p => !!p).sort((a, b) => b.day.localeCompare(a.day))[0]
    ?? (primary && { value: primary.value, day: primary.date, currency: primary.currency })
}

function ReviewCard({ item, original, asOf, newer, quotes, reminder }: { item: Review; original: ThemeCompany; asOf: string; newer?: ReviewedGate; quotes?: Quotes; reminder: ReactNode }) {
  const { primary, others, reason, source, model, anchor } = item
  const pct = (v: number) => (v * 100).toFixed(1) + '%'
  const shown = atLatest(item, quotes)
  const price = currentPrice(item, newer, quotes)
  const priceLine = price && <p className="mt-price">现价 <b>{priceText(price.value, price.currency)}</b> · {price.day}{others.length > 0 && primary && ' · ' + (price.day === newer?.priceDate ? newer.code : primary.code)}</p>
  const old = <>
    {primary && [primary, ...others].map(q => <p key={q.code}>
      <a href={q.url} target="_blank" rel="noreferrer">{q.source} · {q.code} ↗</a> {q.currency} {q.value}<br/>{q.time.replace('T', ' ')}
    </p>)}
    {model && primary && <>
      <p>{anchor || '原情景 ' + asOf} · {primary.currency}<br/>
        悲观 {model.bear} / 基准 {model.base}{model.bull !== undefined && ' / 乐观 ' + model.bull}</p>
      <p>相对报价，悲观 {pct(model.downside)}，基准 {pct(model.upside)}。2∶1 价格线 {model.threshold.toFixed(2)}。</p>
    </>}
    {source && <a href={source} target="_blank" rel="noreferrer">查阅公司披露 ↗</a>}
    <p>原评级 · {asOf} · {original.rating}</p><p>{original.note}</p>
  </>
  if (newer) return <>
    <p className="mt-line"><NewerReview review={newer} after={REVIEW_DAY} /></p>
    {priceLine}
    <details className="mt-basis">
      <summary>以前的算法（不算数了）</summary>
      {reminder}
      {model?.ratio != null && <p>当时算的涨跌比 {model.ratio.toFixed(2)}∶1。</p>}
      <p>{reason}</p>
      {old}
    </details>
  </>
  return <>
    {reminder}
    {priceLine}
    <strong className="mt-line" data-met={reachedNow(item, undefined, quotes)}>{reviewLabel(shown)}</strong>
    <p className="mt-co__note">{reason}</p>
    <details className="mt-basis">
      <summary>报价、模型与原评级</summary>
      {old}
    </details>
  </>
}

function CompanyBoard({ theme, gates, monitor: { pending, data } }: { theme: Theme; gates: ReviewedGate[] | null; monitor: ReturnType<typeof useMonitor> }): JSX.Element {
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RatingGroup | ''>('')
  const records = theme.companies.map(c => {
    const item = review(theme.id, c), newer = newerReview(gates, c, data?.quotes)
    return { c, item, newer, shown: shownRating(item, c, newer) }
  })
  const groups = RATING_GROUP_ORDER.map((g) => ({ g, items: records.filter(({ shown }) => shown.group === g) })).filter((x) => x.items.length > 0)
  const visible = groups.filter(({ g }) => !filter || filter === g)
    .map(({ g, items }) => ({ g, items: items.filter(({ c }) => matchesCompany(c, query)) }))
    .filter(({ items }) => items.length)
  const count = visible.reduce((total, { items }) => total + items.length, 0)
  const card = ({ c, item, newer, shown }: typeof records[number], g: RatingGroup) => {
    const reminder = pending.find(a => a.topic === theme.id && a.code === c.code)
    return (
    <li key={`${c.name}-${c.code}`} id={companyAnchor(c.code)} data-target={hash === '#' + companyAnchor(c.code) || undefined} className="mt-co" data-group={g}>
      <div className="mt-co__head">
        <strong className="mt-co__name">{c.name}</strong>
        <span className="mt-code">{c.code}</span>
      </div>
      <span className="mt-co__rating" data-group={g}>
        <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {!newer && shown.changed && c.rating + ' → '}{shown.rating}
      </span>
      <ReviewCard item={item} original={c} asOf={theme.asOf.slice(0,10)} newer={newer} quotes={data?.quotes}
        reminder={reminder && <Link className="mt-reminder" to={'/invest?section=midterm&view=review&topic=' + theme.id + '&find=' + encodeURIComponent(c.code)}>
          待复核 · {reminder.title.replace(/.*(2∶1|基准价).*/, '价格变了').replace('悲观价', '最差情况的价')} →
        </Link>} />
      {c.to && (
        <Link to={c.to} className="mt-co__link" aria-label={`${c.name}的公司分析`}>
          公司分析 →
        </Link>
      )}
    </li>
    )
  }
  return (
    <div className="mt-board" role="region" aria-label={`${theme.title}相关公司`}>
      <div className="mt-search">
        <input type="search" aria-label="筛选相关公司" placeholder="输入公司名或代码" value={query} onChange={e => setQuery(e.target.value)} />
        <span role="status">{count ? `${count} / ${theme.companies.length} 条` : '没有匹配的公司'}</span>
        {(filter || query) && <button type="button" onClick={() => { setFilter(''); setQuery('') }}>清空筛选</button>}
      </div>
      <div className="mt-board__lead" role="group" aria-label="按研究评级筛选">
        <button type="button" className="mt-board__count" aria-pressed={!filter} onClick={() => setFilter('')}>全部</button>
        {groups.map(({ g, items }) => (
          <button key={g} type="button" className="mt-board__count" data-group={g} aria-pressed={filter === g}
            onClick={() => setFilter(filter === g ? '' : g)}>
            <span aria-hidden="true">{GROUP_INFO[g].mark}</span> {GROUP_INFO[g].name} {items.length}
          </button>
        ))}
      </div>
      {visible.map(({ g, items }) => (
        <section key={g} className="mt-group" id={`mt-group-${theme.id}-${g}`} aria-label={`${GROUP_INFO[g].name}（${items.length} 条）`}>
          <h3 className="mt-group__title" data-group={g}>
            <span className="mt-group__mark" aria-hidden="true">{GROUP_INFO[g].mark}</span>
            {GROUP_INFO[g].name}
            <small>{items.length} 条 · {GROUP_INFO[g].hint}</small>
          </h3>
          <ul className="mt-cos">{items.map((c) => card(c, g))}</ul>
        </section>
      ))}
    </div>
  )
}

/** 去掉原文里的句末标点，拼进一句话 */
const bare = (text: string) => text.replace(/[。；，]+$/, '')

export function MidTermThemeView({ theme }: { theme: Theme }): JSX.Element {
  const brief = briefs[theme.id]
  const today = localDay()
  const gates = useReviewedGates()
  const monitor = useMonitor()
  const cheap = theme.companies.filter(c => reachedNow(review(theme.id, c), newerReview(gates, c, monitor.data?.quotes), monitor.data?.quotes))
  const done = theme.catalysts.filter(c => settled(theme.id, c.what)).length
  // 有结果的放最前，其次是后来补充的，其余按原顺序
  const rank = (i: number) => outcomeOf(theme.id, theme.catalysts[i].what) ? 0 : theme.catalysts[i].added ? 1 : 2
  const order = theme.catalysts.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b)
  // 还没过完、也没出结果的里面最早的一件；只知道「下旬」的也算，照原话写时间
  const next = theme.catalysts
    .map(c => ({ c, span: eventWindow(c.when, theme.asOf) }))
    .filter((e): e is typeof e & { span: NonNullable<typeof e.span> } => !!e.span && e.span.to >= today && !settled(theme.id, e.c.what))
    .sort((a, b) => a.span.from.localeCompare(b.span.from))[0]
  const nextText = next ? `${plainWhen(next.c.when, theme.asOf)}，${bare(next.c.what)}`
    .replace(/，特朗普决定签不签(.+?)（[^）]+）的期限$/, '是美国总统决定签不签$1的期限') : ''
  const priceDay = monitor.data?.day ?? REVIEW_DAY
  const overdue = theme.catalysts.filter(c => outcomeOf(theme.id, c.what)?.waiting).length
  const stance = (s: string) => theme.layers?.filter(l => l.stance === s).map(l => l.name).join('、')
  return (
    <Page className="mt-page" variant="reading">
      <header className="mt-head">
        <h1>{theme.title}</h1>
        <p className="mt-meta">原研究 {theme.asOf} <span>观察期 {theme.window}</span></p>
      </header>
      <section id="mt-thesis" className="mt-brief" aria-label="核心逻辑">
        <PlainCard
          testId="mt-plain"
          title={!gates ? `${theme.companies.length} 个公司和基金，先看清楚再动` : cheap.length ? `${cheap.map(c => c.name).join('、')}到过便宜价，还要再查` : `这次跟踪了 ${theme.companies.length} 项。还没法确认哪一项够便宜。`}
          action={!gates ? '先不买。等价格跌下来，或者下面的事有了好结果，再看。' : cheap.length ? '先不急着买。价格是按旧财报算的，点开看还缺什么证据。' : '先不买。'}
          tone={gates && !cheap.length ? 'bad' : 'mid'}
          rows={[
            { id: 'focus', label: '最该弄清楚', word: brief.focus, tone: 'mid' },
            { id: 'watch', label: '盯着看', word: brief.watch, tone: 'mid' },
            { id: 'risk', label: '看错的信号', word: brief.risk, tone: 'bad' },
            ...(nextText ? [{ id: 'next', label: '下一件大事', word: nextText, tone: 'mid' as const }] : []),
          ]}
          note={`价格看到 ${Number(priceDay.slice(5, 7))} 月 ${Number(priceDay.slice(8))} 日，每天自动更新。`}
        />
        <details>
          <summary>查看原研究判断 · {theme.asOf.slice(0,10)}</summary>
          <p className="mt-thesis">{theme.thesis}</p>
        </details>
      </section>
      <InvestmentOutline label="题材研究目录" items={[
        { id: 'mt-companies', label: '公司' },
        { id: 'mt-calendar', label: '大事' },
        { id: 'mt-check', label: '指标与风险' },
        { id: 'mt-news', label: '新闻' },
        { id: 'mt-more', label: '资料' },
      ]} />

      <PlainFold id="mt-companies" title="相关公司" plain={gates && !cheap.length ? '展开看每一项还要等什么。' : `${theme.companies.length} 个，${gates ? `只有 ${cheap.length} 个到过便宜价。` : ''}按「该等什么」分好组了。`}>
        <p className="mt-meta">标了「新结论」的，看新结论。其余是 {REVIEW_DAY} 看的。仅供研究参考，不构成个人投资建议。</p>
        <details className="mt-rules"><summary>便宜价是怎么算的？</summary>
          <p>先估一个最差价和一个合理价。往上能赚的，要有往下会亏的两倍，才算便宜。</p>
          <p>到了便宜价，也要再查经营和政策。最差价不是保底价，会算错。</p>
        </details>
        <CompanyBoard key={theme.id} theme={theme} gates={gates} monitor={monitor} />
        <details className="mt-valuation"><summary>以前的估价说明 · {theme.asOf.slice(0,10)}</summary>{theme.valuation}</details>
      </PlainFold>

      <PlainFold id="mt-calendar" title="接下来的大事" plain={[nextText, done && `${done} 件已经有结果`, overdue && `${overdue} 件过期了还没公布`].filter(Boolean).join('；') + '。'}>
        <p className="mt-meta">
          原研究列出 {theme.catalysts.filter(c => !c.added).length} 项计划，时间与结果以正式公告为准。
          {done > 0 && <span>已有结果 {done} 项，核对到 {OUTCOME_DAY}。结果只作记录，不改评级。</span>}
        </p>
        <Table
          events={order}
          label={`${theme.title}催化剂时间表`}
          head={['时间', '事件', done ? '结果，或者看什么' : '看什么']}
          rows={order.map(i => {
            const c = theme.catalysts[i]
            const day = eventDay(c.when, theme.asOf)
            const result = outcomeOf(theme.id, c.what)
            return [
              <strong key="date">{day ?? c.when}
                {result ? <small className="mt-past" data-done={settled(theme.id, c.what)}>{result.early ? (day && day < today ? '日期已过，待核对' : '有新进展') : result.waiting ? '过期了，还没公布' : '已有结果'}</small>
                  : c.added ? <small className="mt-past">{Number(c.added.slice(5, 7))}-{c.added.slice(8, 10)} 补充</small>
                    : day && day < today && <small className="mt-past">日期已过，待核对</small>}
              </strong>,
              c.what,
              result ? <div key="result" className="mt-outcome">
                <p>{result.text}</p>
                <p><b>对判断的影响</b>{result.so}</p>
                <p className="mt-outcome__src">出处 {result.sources.map(s => <a key={s.href} href={s.href} target="_blank" rel="noreferrer">{s.label} ↗</a>)}</p>
                <Details foldId={`plan-${c.when}-${c.what}`}><summary>原计划看什么</summary>{c.watch}</Details>
              </div> : c.watch,
            ]
          })}
        />
      </PlainFold>

      <PlainFold id="mt-check" half title="盯哪些数字，什么算看错" plain={`${theme.indicators.length} 个要盯的数字，${theme.invalidation.length} 种要认错的情况。`}>
        <div className="mt-two">
          {[{ title: '跟踪指标', items: theme.indicators }, { title: '失效条件', items: theme.invalidation }].map(({ title, items }) =>
            <section key={title} className="mt-section" aria-label={title}>
              <h3>{title}</h3>
              <ul className="mt-list">{items.map(t => <li key={t}>{t}</li>)}</ul>
            </section>)}
        </div>
      </PlainFold>

      {theme.layers && (
        <PlainFold id="mt-layers" title="产业链每一层怎么看" plain={[stance('偏多') && `看好：${stance('偏多')}`, stance('偏空') && `不看好：${stance('偏空')}`].filter(Boolean).join('。') + '。'}>
          <Table
            label={`${theme.title}分层观点`}
            head={['产业层', '观点', '主要依据', '改判条件']}
            rows={theme.layers.map((l) => [
              <strong key="n">{l.name}</strong>,
              <span key="s" className={`mt-stance mt-stance--${l.stance === '偏多' ? 'up' : l.stance === '偏空' ? 'down' : 'flat'}`}>
                {l.stance}
              </span>,
              l.reason,
              l.flip,
            ])}
          />
        </PlainFold>
      )}

      <PlainFold id="mt-news" half title="本周相关新闻" plain="自动从财经热点里挑出来的，看个大概就行。">
        <ThemeNews theme={theme.id} />
      </PlainFold>

      <PlainFold id="mt-more" half title="想看得更细" plain="各个细分方向和资料的入口。">
        <LinkGrid items={theme.directions} label={`${theme.title}细分方向`} />
        <h3 className="mt-sub">资料与延伸阅读</h3>
        <LinkGrid items={theme.entries} label={`${theme.title}其它入口`} />
      </PlainFold>

      <p className="mt-source">来源：{theme.source}</p>
    </Page>
  )
}

export default function MidTermTheme({ id }: { id: Theme['id'] }): JSX.Element {
  return <MidTermThemeView theme={midTermTheme(id)} />
}
