import { Details } from '../../../components/ui/Details'
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { impliedPriceChange, type Snapshot } from '../data'
import { TabLink } from '../nav'
import { pctSigned } from '../parts'
import {
  COMPANIES, INVEST_AS_OF, LAYERS, OWNER_CODES, detailHref, ownerTarget,
  type CompanyView, type LayerId, type LayerView, type Stance,
} from '../investView'
import { OWNER_LINES } from '../../investment-plan/ownerPortfolio'
import { outcomeOf } from '../../mid-term/outcomes'
import { midTermTheme } from '../../../data/midTermThemes'
import { eventWindow, plainWhen } from '../../mid-term/when'
import { useReviewedGates, type ReviewedGate } from '../../research/reviewedGates'
import PlainCard, { type PlainRow } from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { TableWrap } from '../../../components/ui'
import { localDay } from '../../../utils/date'
import { monthDay } from '../../../utils/monthDay'

const STANCE_WORD: Record<Stance, string> = { 偏多: '看好', 中性: '一般', 偏空: '不看好' }
const STANCE_TONE: Record<Stance, string> = { 偏多: 'up', 中性: 'flat', 偏空: 'warn' }
const layersOf = (stance: Stance) => LAYERS.filter(l => l.stance === stance).map(l => l.name).join('、')
const money = (n: number) => String(Number(n.toFixed(2)))

type State = 'wait' | 'near' | 'cheap' | 'avoid' | 'none'
interface Row { c: CompanyView; gate?: ReviewedGate; state: State }

function rowOf(c: CompanyView, gates: ReviewedGate[] | null): Row {
  const gate = c.market ? gates?.find(g => g.key === `${c.market}:${c.code}`) : undefined
  if (!gate || gate.gap === undefined) return { c, gate, state: 'none' }
  // 结论是「不碰」或「证据不够」的，价格到了也不算便宜
  if (/^(回避|等待证据)/.test(gate.rating)) return { c, gate, state: 'avoid' }
  if (gate.gap <= 0) return { c, gate, state: 'cheap' }
  return { c, gate, state: gate.gap <= 0.1 ? 'near' : 'wait' }
}

const STATE_WORD: Record<State, string> = { cheap: '到便宜价了，先核对', near: '快到了，先不买', wait: '先不买', avoid: '不碰', none: '先不买' }
const STATE_TONE: Record<State, string> = { cheap: 'up', near: 'up', wait: 'flat', avoid: 'warn', none: 'flat' }
/** 「跌到 289 美元左右才够便宜，先不买。」右边已经有便宜价，句子里不再重复 */
const withoutPrice = (lead: string) => lead.replace(/(?<=。)(?:约? ?|股价)?跌到[^。]*。$/, '')

function CompanyRow({ row }: { row: Row }): JSX.Element {
  const { c, gate, state } = row
  const href = detailHref(c), target = ownerTarget(c.code)
  return (
    <li className="ate-co" data-state={state}>
      <div className="ate-co__head">
        {href ? <Link to={href} className="ate-co__name" aria-label={`${c.name}，看公司页`}>{c.name}</Link> : <strong className="ate-co__name">{c.name}</strong>}
        <span className={`ate-dir ate-dir--${STATE_TONE[state]}`}>{STATE_WORD[state]}</span>
      </div>
      {gate?.price !== undefined && gate.gap !== undefined && (
        <p className="ate-co__px">现价 {money(gate.price)} 美元，便宜价 {money(gate.gate)}，{gate.gap > 0 ? `还要跌 ${Math.round(gate.gap * 100)}%` : '已经跌到了'}</p>
      )}
      <p className="ate-co__lead">{withoutPrice(c.lead)}</p>
      <p className="ate-co__down"><b>要盯的坏消息：</b>{c.down}</p>
      {target !== undefined && <small className="ate-co__held">模拟组合里有，目标 {target}%。作者的模拟组合是按更早的看法配的，别照着买。</small>}
    </li>
  )
}

function Companies({ rows }: { rows: Row[] }): JSX.Element {
  const [layer, setLayer] = useState<LayerId | 'all' | 'mine'>('all')
  const list = rows.filter(r => layer === 'all' || (layer === 'mine' ? OWNER_CODES.has(r.c.code) : r.c.layer === layer))
  const chip = (id: LayerId | 'all' | 'mine', label: string) =>
    <button key={id} type="button" className="ui-chip" aria-pressed={layer === id} onClick={() => setLayer(id)}>{label}</button>
  return (
    <>
      <div className="ate-co__filters" role="group" aria-label="只看哪一类">
        {chip('all', `全部 ${rows.length}`)}
        {chip('mine', '模拟组合里有的')}
        {LAYERS.map(l => chip(l.id, l.name))}
      </div>
      <p className="ate-co__count" role="status">列出 {list.length} 家，离便宜价近的排前面</p>
      <ul className="ate-co__list">{list.map(r => <CompanyRow key={r.c.code} row={r} />)}</ul>
    </>
  )
}

function Layer({ l }: { l: LayerView }): JSX.Element {
  return (
    <Details foldId={`lay-${l.id}`} className="ate-lay" id={`ate-lay-${l.id}`}>
      <summary className="summary-plain">
        <strong>{l.name}</strong>
        <span className={`ate-dir ate-dir--${STANCE_TONE[l.stance]}`}>{STANCE_WORD[l.stance]}</span>
        <span className="ate-lay__why">{l.why}</span>
      </summary>
      <div className="ate-lay__body">
        {l.heed && <p className="ate-lay__heed">{l.heed}</p>}
        <p>{l.what}</p>
        <ul>{l.reasons.map(e => <li key={e.text}>{e.text} <TabLink tab={e.tab} seg={e.seg} section={e.section}>看数据</TabLink></li>)}</ul>
        <p><b>反过来想</b>{l.counter}</p>
        <p><b>出现这个就改看法</b>{l.flip}</p>
        <p><b>上次的条件到了没有</b>{l.checked}</p>
        {l.stance !== l.was && <p>12 月 5 日那次是「{STANCE_WORD[l.was]}」。</p>}
      </div>
    </Details>
  )
}

/** 投资建议页签：先说一家都没到便宜价没有、要不要动，再按层、按公司展开 */
export default function InvestTab({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const gates = useReviewedGates()
  const rows = COMPANIES.map(c => rowOf(c, gates)).sort((a, b) => (a.gate?.gap ?? 9) - (b.gate?.gap ?? 9))
  const priced = rows.filter(r => r.gate?.gap !== undefined)
  const cheap = priced.filter(r => r.state === 'cheap')
  const nearest = priced.find(r => r.state !== 'cheap' && r.state !== 'avoid')
  const today = localDay()
  // 和 AI 主题题材页同一张时间表，序号也一致
  const events = midTermTheme('ai').catalysts.map((c, i) => {
    const result = outcomeOf('ai', c.what)
    const what = c.what.replace(/^特朗普决定签不签(.+?)（[^）]+）的期限$/, '美国总统决定签不签$1的期限')
    return { c: { ...c, what }, i, span: eventWindow(c.when, INVEST_AS_OF.date), result, done: !!result && !result.early }
  })
  const next = events.filter(e => e.span && e.span.to >= today && !e.done).sort((a, b) => a.span!.from.localeCompare(b.span!.from))
  const doneCount = events.filter(e => e.done).length
  // 有结果的放后面；没结果的按日期从近到远，日子没定的排在它们后面
  const ordered = [...next, ...events.filter(e => !e.done && !next.includes(e)), ...events.filter(e => e.done)]
  const stale = snapshot.weekEnding > INVEST_AS_OF.rampWeek
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  const held = COMPANIES.filter(c => OWNER_CODES.has(c.code))
  const heldSum = held.reduce((s, c) => s + (ownerTarget(c.code) ?? 0), 0)
  const chipLines = OWNER_LINES.filter(l => l.theme === 'AI趋势·芯片')
  const chipSum = chipLines.reduce((s, l) => s + l.target, 0)
  const priceDay = priced.map(r => r.gate!.priceDate ?? '').sort().at(-1)

  const summary: PlainRow[] = [
    { id: 'good', label: '生意看好', word: layersOf('偏多'), tone: 'good' },
    { id: 'bad', label: '生意不看好', word: layersOf('偏空'), tone: 'bad' },
    nearest
      ? { id: 'near', label: '离便宜最近', word: `${nearest.c.name}，还要跌 ${Math.round(nearest.gate!.gap! * 100)}%`, tone: 'mid' }
      : { id: 'near', label: '离便宜最近', word: gates ? '没读到价格' : '正在读价格', tone: 'missing' },
    ...(next[0] ? [{ id: 'next', label: '下一个日子', word: `${plainWhen(next[0].c.when, INVEST_AS_OF.date)}，${next[0].c.what}`, tone: 'mid' as const }] : []),
  ]
  return (
    <>
      <PlainCard
        testId="ate-invest-plain"
        title={cheap.length ? `${cheap.map(r => r.c.name).join('、')}跌到便宜价了，先核对再说`
          : priced.length ? 'AI 公司里，还没有一家够便宜' : 'AI 公司，先看清楚再动'}
        action={cheap.length ? '先别急着买。打开公司页，看看跌下来是不是因为坏消息。手里已经有的，不用因为这页去卖。'
          : '先不买。手里已经有的，不用因为这页去卖。'}
        tone={cheap.length ? 'good' : 'mid'}
        rows={summary}
        note={<>「看好」说的是生意，不是价格。看法写于 {monthDay(INVEST_AS_OF.date)}{priceDay && <>，价格看到 {monthDay(priceDay)}</>}，价格每天自动更新。</>}
      />
      {stale && <p className="ate-inv__stale" role="note">企业用 AI 的数据又出了新的一期（{snapshot.weekEnding} 那一周）：用量 {pctSigned(snapshot.tokenUsage, 1)}，花的钱 {pctSigned(snapshot.tokenSpend, 1)}，同样用量的价格 {pctSigned(implied, 1)}。下面的看法还没按它重看。</p>}

      <PlainFold id="ate-inv-layers" title="九个环节，哪个好哪个差" plain={`看好 ${LAYERS.filter(l => l.stance === '偏多').length} 个，不看好 ${LAYERS.filter(l => l.stance === '偏空').length} 个，其余一般。点开看理由。`}>
        <div className="ate-lays">{LAYERS.map(l => <Layer key={l.id} l={l} />)}</div>
        <p className="ate-note">九个环节的看法和 12 月 5 日那次一样，没有一个改动。理由和要盯的条件都换成了最新的。</p>
      </PlainFold>

      <PlainFold id="ate-inv-companies" title={`${COMPANIES.length} 家公司，一家一句话`} plain={!gates ? '正在读价格。' : cheap.length ? `${cheap.length} 家到过便宜价，其余先不买。` : '都还没到便宜价，离得近的排在前面。'}>
        <p className="ate-note">「便宜价」的意思：跌到这个价，往上能赚的才有往下会亏的两倍。它按最新财报估的，会算错，不是保证。</p>
        <Companies rows={rows} />
      </PlainFold>

      <PlainFold id="ate-inv-cal" title="接下来看哪几天" plain={`${next[0] ? `最近一件：${plainWhen(next[0].c.when, INVEST_AS_OF.date)}。` : ''}${doneCount} 件已经有结果。`}>
        <ul className="ate-cal">{ordered.map(({ c, i, result }) => (
          <li key={c.what}>
            <strong>{plainWhen(c.when, INVEST_AS_OF.date)}{result && <span className="ate-tag">{result.early ? '有新进展' : '有结果了'}</span>}</strong>
            <p>{c.what}</p>
            <p className="ate-cal__so">{result ? <>{result.so} <Link to={`/invest/mid-term/ai#mt-event-${i}`}>看详情</Link></> : c.watch}</p>
          </li>
        ))}</ul>
      </PlainFold>

      <PlainFold id="ate-inv-owner" title="作者的模拟组合里有多少" plain={`${held.length} 家，一共 ${Number(heldSum.toFixed(2))}%。`}>
        <TableWrap label="模拟组合里的 AI 公司">
          <table className="ui-table"><thead><tr><th scope="col">公司</th><th scope="col">环节</th><th scope="col" className="num">目标比例</th></tr></thead>
            <tbody>{held.map(c => <tr key={c.code}><th scope="row">{detailHref(c) ? <Link to={detailHref(c)!}>{c.name}</Link> : c.name}</th><td>{LAYERS.find(l => l.id === c.layer)!.name}</td><td className="num">{ownerTarget(c.code)}%</td></tr>)}</tbody>
          </table>
        </TableWrap>
        <p>作者的模拟组合是按更早的看法配的，别照着买。</p>
        <p>其中 {chipLines.map(l => l.name).join('、')} 都是做芯片的，加起来 {Number(chipSum.toFixed(2))}%，常常一起跌。要是一起跌 40%，整个组合会少约 {(chipSum * 0.4).toFixed(1)}%。所以先不再加，也不用因此卖。<Link to="/invest/my-plan">看模拟组合</Link></p>
      </PlainFold>

      <PlainFold id="ate-inv-method" note title="这些看法怎么来的" plain="先看财报和新闻，再两边各算一遍，不保证对。">
        <ul>
          <li>每家公司先找最新财报，再由两个 AI 各自估值，互相看不到对方的数，最后取中间附近。没查到的就写没查到。</li>
          <li>「生意看好」和「现在能买」是两回事。生意再好，价格太高也会亏钱。</li>
          <li>应用软件公司没有统一公布 AI 带来多少收入，这个环节最说不准。</li>
          <li>企业花钱的数据来自一家美国付款公司（Ramp）的客户，不能代表所有企业。</li>
          <li>12 月 5 日第一次写，12 月 26 日按新财报全部重看了一遍。</li>
        </ul>
        <p className="ate-note">只供研究参考，不构成个人投资建议。</p>
      </PlainFold>
    </>
  )
}
