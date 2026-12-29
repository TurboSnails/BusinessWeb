import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/guide-plain.css'
import '../styles/opportunities.css'
import { AnchorNav, Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { localDay } from '../utils/date'
import {
  CARD_WORD, OPPORTUNITIES, SOURCE_WORD, STATUS_WORD, YEARLY_YARDSTICK, buyersNeeded, checkpointDates, dropReasonCounts, isStopped, stoppedWord, totalLeads,
  type ActiveLead, type OpportunityCard, type OpportunityData, type Source,
} from '../data/opportunities'
import {
  GATES, HARD_RULES, MARKET_RULER, ROUND_STEPS, SOLUTION_RULER, THREE_QUESTIONS, type NamedText, type RulerLevel,
} from '../data/opportunityMethod'

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const cn = (n: number): string => CN_NUM[n - 1] ?? ` ${n} `
/** 数个数时用「两」 */
const many = (n: number): string => (n === 2 ? '两' : cn(n))

const YARDSTICK = `${YEARLY_YARDSTICK / 10000} 万元`

function Sources({ items }: { items: readonly Source[] }): JSX.Element {
  if (!items.length) return <p className="opp-src opp-src--none">没有可公开的来源</p>
  return (
    <ul className="opp-src" aria-label="来源">
      {items.map(s => (
        <li key={s.url}><span className="opp-src__kind">{SOURCE_WORD[s.kind]}</span><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>
      ))}
    </ul>
  )
}

const priceText = ({ min, max, per }: ActiveLead['price']): string => `${min === max ? min : `${min}–${max}`} 元一${per}`

function ActiveTable({ active }: { active: OpportunityData['active'] }): JSX.Element {
  return (
    <table className="opp-active" data-testid="opp-active">
      <caption className="visually-hidden">现在在看的{many(active.length)}条，按建议的先后排列</caption>
      <thead>
        <tr>
          <th scope="col">建议顺序</th><th scope="col">谁遇到什么麻烦</th><th scope="col">看到了什么</th>
          <th scope="col" className="is-key">最大的疑问</th><th scope="col">同类卖多少</th>
          <th scope="col">看到什么继续</th><th scope="col" className="is-key">看到什么停</th>
        </tr>
      </thead>
      <tbody>
        {active.map((a, i) => (
          <tr key={a.id}>
            <th scope="row"><span className="opp-active__no">{i + 1}</span>{a.name}<span className="opp-tag">{STATUS_WORD[a.status]}</span></th>
            <td data-label="谁遇到什么麻烦">{a.who}</td>
            <td data-label="看到了什么">{a.seen}<Sources items={a.sources} /></td>
            <td data-label="最大的疑问" className="is-key">{a.doubt}</td>
            <td data-label="同类卖多少">
              <strong>{priceText(a.price)}</strong>
              <span className="opp-active__need">一年收 {YARDSTICK}，要卖{buyersNeeded(a.price)}</span>
              <small>{a.price.note}</small>
            </td>
            <td data-label="看到什么继续">{a.go}</td>
            <td data-label="看到什么停" className="is-key">{a.stop}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 横条最长的一条占满，其余按比例；左边贴基线是直角，右端是圆角 */
function DropChart({ data }: { data: OpportunityData }): JSX.Element {
  const rows = dropReasonCounts(data)
  const max = Math.max(...rows.map(r => r.count))
  return (
    <ol className="opp-bars" aria-label={`放下的 ${data.counts.dropped} 条，按主要原因计数`} data-testid="opp-reasons">
      {rows.map(r => {
        const pct = r.count / max * 100
        return (
          <li key={r.key}>
            <strong>{r.name}</strong>
            <svg className="opp-bars__bar" aria-hidden="true">
              <rect width={`${pct}%`} height="100%" rx="4" />
              <rect width={`${pct / 2}%`} height="100%" />
            </svg>
            <span className="opp-bars__n">{r.count} 条</span>
            <p>{r.text}</p>
          </li>
        )
      })}
    </ol>
  )
}

const levelText = (ruler: readonly RulerLevel[], id: string): string => `${ruler.find(l => l.id === id)?.name ?? '没记录'}（${id}）`

function Ruler({ title, levels, cards, at }: { title: string; levels: readonly RulerLevel[]; cards: readonly OpportunityCard[]; at: (c: OpportunityCard) => string }): JSX.Element {
  return (
    <section className="opp-ruler" aria-label={title}>
      <h4>{title}</h4>
      <ol>
        {levels.map(l => {
          const here = cards.filter(c => at(c) === l.id)
          return (
            <li key={l.id} className={here.length ? 'is-here' : undefined}>
              <strong>{l.name}<span>{l.id}</span></strong>
              <p>{l.need}</p>
              {here.length > 0 && <p className="opp-ruler__here">走到这一级：{here.map(c => `「${c.name}」`).join('')}</p>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Named({ items, columns }: { items: readonly NamedText[]; columns: 2 | 3 | 5 }): JSX.Element {
  return <ol className={`opp-named opp-named--${columns}`}>{items.map(x => <li key={x.name}><strong>{x.name}</strong><p>{x.text}</p></li>)}</ol>
}

function Deadlines({ startedOn }: { startedOn: string }): JSX.Element {
  const today = localDay()
  const list = checkpointDates(startedOn)
  const nextDay = list.find(c => c.date >= today)?.day
  return (
    <ol className="opp-dates" data-testid="opp-dates">
      {list.map(c => {
        const state = c.date < today ? '已经过去' : c.day === nextDay ? '下一个' : null
        return (
          <li key={c.day} className={c.day === nextDay ? 'is-next' : undefined}>
            <p className="opp-dates__day">第 {c.day} 天{state && <span className="opp-tag">{state}</span>}</p>
            <time dateTime={c.date}>{c.date}</time>
            <p><b>要做到：</b>{c.must}</p>
            <p><b>做不到：</b>{c.otherwise}</p>
          </li>
        )
      })}
    </ol>
  )
}

function Cards({ cards }: { cards: readonly OpportunityCard[] }): JSX.Element {
  return (
    <div className="opp-cards">
      {cards.map(c => (
        <article key={c.id} className="opp-card">
          <h3>{c.name}<span className="opp-tag">{CARD_WORD[c.status]}</span></h3>
          <dl>
            <div><dt>谁的麻烦</dt><dd>{c.who}</dd></div>
            <div><dt>查到什么</dt><dd>{c.found}</dd></div>
            <div><dt>走到哪</dt><dd>需求这边：{levelText(MARKET_RULER, c.market)}；我的办法这边：{levelText(SOLUTION_RULER, c.solution)}</dd></div>
            <div><dt>{isStopped(c) ? '为什么停下' : '最大的疑问'}</dt><dd><ul>{c.why.map(w => <li key={w}>{w}</li>)}</ul></dd></div>
            {c.status === 'parked' && <div><dt>什么时候重启</dt><dd>{c.restart}</dd></div>}
          </dl>
          <Sources items={c.sources} />
        </article>
      ))}
    </div>
  )
}

function Method({ cards }: { cards: readonly OpportunityCard[] }): JSX.Element {
  return (
    <>
      <h3 className="opp-sub">线上三问：有一问答「不能」，就放下</h3>
      <Named items={THREE_QUESTIONS} columns={3} />
      <h3 className="opp-sub">两把尺子</h3>
      <div className="opp-rulers">
        <Ruler title="真有人为这件事付出代价吗" levels={MARKET_RULER} cards={cards} at={c => c.market} />
        <Ruler title="有人要我的办法吗" levels={SOLUTION_RULER} cards={cards} at={c => c.solution} />
      </div>
      <h3 className="opp-sub">走到哪一步，才许投入多少</h3>
      <ol className="opp-gates">
        {GATES.map(g => <li key={g.name}><strong>{g.name}</strong><p><b>可以做：</b>{g.allow}</p><p><b>先满足：</b>{g.need}</p></li>)}
      </ol>
      <p className="opc-fine">前面的条件都要满足，不能跳。字母加数字是上面两把尺子的级别。</p>
      <h3 className="opp-sub">{many(HARD_RULES.length)}条硬规则</h3>
      <Named items={HARD_RULES} columns={3} />
    </>
  )
}

interface ChapterSpec { id: string; label: string; title: string; plain: string; body: React.ReactNode }

/** 没有内容的一章整章不出现，目录和编号跟着少一项 */
function chapters(data: OpportunityData): ChapterSpec[] {
  const { active, cards, counts, droppedPicks, lessons, practice } = data
  const watched = counts.digging + counts.watching
  const top = dropReasonCounts(data)[0]
  const list: (ChapterSpec | false)[] = [
    active.length > 0 && {
      id: 'opp-active', label: `在看的${many(active.length)}条`, title: `现在在看的${many(active.length)}条`,
      plain: `从还在看的 ${watched} 条里挑出来的，先后是建议，拍板的是我`,
      body: (
        <>
          <p className="opp-lead">「一年收 {YARDSTICK}」只是一把比较用的尺，方便看出哪条要卖很多份，它不是我的收入目标。按同类标价算，没扣手续费；有标价也不等于有人买。</p>
          <ActiveTable active={active} />
        </>
      ),
    },
    cards.length > 0 && {
      id: 'opp-cards', label: '走得最远的', title: `走得最远的${many(cards.length)}条`,
      plain: cards.every(c => c.status === 'parked') ? '细查之后还是停下了，写明为什么停、看到什么再重启' : `细查过的，写明走到哪一步、${cards.some(isStopped) ? '停下的为什么停' : '最大的疑问是什么'}`,
      body: <Cards cards={cards} />,
    },
    top !== undefined && {
      id: 'opp-dropped', label: '死在哪', title: '放下的都死在哪', plain: `${counts.dropped} 条里，${top.count} 条死在「${top.name}」`,
      body: (
        <div className="opp-split">
          <div>
            <h3 className="opp-sub">按主要原因数</h3>
            <DropChart data={data} />
            <p className="opc-fine">一条只算一个最主要的原因。</p>
          </div>
          {droppedPicks.length > 0 && (
            <div>
              <h3 className="opp-sub">{many(droppedPicks.length)}个例子</h3>
              <ul className="opp-picks">
                {droppedPicks.map(p => <li key={p.id}><strong>{p.name}</strong><p>{p.why}</p><Sources items={p.sources} /></li>)}
              </ul>
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'opp-practice', label: '边学边写', title: '边学边写', plain: `${practice.what}（${practice.status}）`,
      body: (
        <>
          <p className="opp-lead">{practice.why}</p>
          <h3 className="opp-sub">{many(practice.steps.length)}个练习，做到什么算过</h3>
          <Named items={practice.steps.map(s => ({ name: s.name, text: s.pass }))} columns={3} />
          <dl className="opp-next">
            <div><dt>怎么写</dt><dd>{practice.writing}</dd></div>
            <div><dt>什么时候停</dt><dd>{practice.review}</dd></div>
          </dl>
          <Sources items={practice.sources} />
        </>
      ),
    },
    {
      id: 'opp-method', label: '怎么判断', title: '我怎么判断', plain: '先问三件事，再看有没有人付出代价、有没有人要我的办法',
      body: <Method cards={cards} />,
    },
    {
      id: 'opp-deadline', label: '期限', title: '给自己定的期限', plain: `从 ${data.startedOn} 算起，到日子就对照`,
      body: <Deadlines startedOn={data.startedOn} />,
    },
    {
      id: 'opp-lessons', label: '踩过的坑', title: '踩过的坑，和以后怎么接着挖', plain: '查得越早，白费的功夫越少',
      body: (
        <>
          {lessons.length > 0 && <><h3 className="opp-sub">踩过的坑</h3><Named items={lessons} columns={2} /></>}
          <h3 className="opp-sub">一轮怎么走</h3>
          <Named items={ROUND_STEPS} columns={5} />
          <h3 className="opp-sub">以后怎么接着挖</h3>
          <dl className="opp-next">
            <div><dt>接着找</dt><dd>在 Claude Code 或 Codex 里打开本仓库，说「挖商机」。</dd></div>
            <div><dt>换了电脑</dt><dd>说「换电脑，商机研究要接着用」。</dd></div>
          </dl>
          <p className="opc-fine">详细规则写在仓库的 skill 里，这一页只放结论。</p>
        </>
      ),
    },
  ]
  return list.filter((c): c is ChapterSpec => c !== false)
}

export function OpportunitiesView({ data }: { data: OpportunityData }): JSX.Element {
  const { cards, counts, next, talks } = data
  const stopped = stoppedWord(data)
  const moving = cards.filter(c => !isStopped(c)).length
  const list = chapters(data)
  return (
    <Page className="hub-page opc-page gp-page opp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero"><h1 data-scene="journey">找生意</h1></header>

      <PlainCard
        testId="opp-card"
        title={`查了 ${totalLeads(data)} 条路，${talks === 0 ? '还没有客户' : `和真人聊过 ${talks} 次`}`}
        action={<>{next.title}。{next.how}</>}
        rows={[
          { id: 'dropped', label: '放下的', word: `${counts.dropped} 条${stopped ? `，另有 ${stopped}细查后停下` : ''}`, tone: 'mid' },
          { id: 'watching', label: '还在看的', word: `${counts.digging + counts.watching} 条${moving ? `，另有 ${moving} 张卡在推进` : ''}`, tone: 'mid' },
          { id: 'talks', label: '和真人聊过', word: `${talks} 次`, tone: 'mid' },
        ]}
        note={<>记录于 {data.asOf}。</>}
      />
      <dl className="opp-next">
        <div><dt>为什么先做这个</dt><dd>{next.why}</dd></div>
        <div><dt>没人回怎么办</dt><dd>{next.noReply}</dd></div>
      </dl>

      <AnchorNav items={list.map(({ id, label }) => ({ id, label }))} label="本页目录" classPrefix="opc-toc" />

      {list.map((c, i) => (
        <PlainFold key={c.id} id={c.id} title={`${cn(i + 1)}、${c.title}`} plain={c.plain} defaultOpen={i === 0}>{c.body}</PlainFold>
      ))}
    </Page>
  )
}

export default function Opportunities(): JSX.Element {
  return <OpportunitiesView data={OPPORTUNITIES} />
}
