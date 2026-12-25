import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { impliedPriceChange, type Snapshot } from '../data'
import { capexSum } from '../industry'
import { REVENUE } from '../series'
import { TabLink } from '../nav'
import { pctSigned } from '../parts'
import { capexStatus, spendStatus, stallStatus, type CheckStatus } from './DangerCheck'
import {
  CALENDAR, COMPANIES, INVEST_AS_OF, LAYERS, OWNER_CODES, RATINGS, REVIEWERS, detailHref, disputed, ownerTarget, valuationAt, valuationText,
  type CompanyView, type Evidence, type LayerId, type Rating, type Stance, type Valuation,
} from '../investView'
import { useCompanyQuotes, type CompanyQuote, type CompanyQuotes } from '../companyQuotes'
import { OWNER_LINES } from '../../investment-plan/ownerPortfolio'
import { outcomeOf } from '../../mid-term/outcomes'
import { TableWrap } from '../../../components/ui'

const nvdaResult = outcomeOf('ai', CALENDAR[0].what)!

const STANCE_TONE: Record<Stance, string> = { 偏多: 'up', 中性: 'flat', 偏空: 'warn' }
const RATING_TONE: Record<Rating, string> = { 买入: 'up', 持有: 'up', 观察: 'flat', 等待证据: 'wait', 回避: 'warn' }
const layerName = (id: LayerId) => LAYERS.find(l => l.id === id)!.name

function Cite({ e }: { e: Evidence }): JSX.Element {
  return <li>{e.text}<span className="ate-inv__src"> · <TabLink tab={e.tab} seg={e.seg} section={e.section}>出处</TabLink></span></li>
}

/** 危险组合三条件的实时状态（与总览同一套判定） */
function dangerCount(snapshot: Snapshot): { hit: number; part: number } {
  const oai = REVENUE.points.filter(p => p.company === 'OpenAI' && p.metric === '年化收入').sort((a, b) => a.date.localeCompare(b.date))
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const statuses: CheckStatus[] = [
    oai.length >= 2 ? stallStatus(oai[oai.length - 2].valueB, oai[oai.length - 1].valueB) : '数据不足',
    spendStatus(snapshot.tokenUsage, snapshot.tokenSpend),
    capexStatus(capNow && capAgo ? capNow / capAgo - 1 : undefined),
  ]
  return { hit: statuses.filter(s => s === '已出现').length, part: statuses.filter(s => s === '部分出现').length }
}

/** 一家公司按最新报价的读数：价格、日期、相对观点日的涨跌、估值状态，以及状态是否和观点日不同 */
interface Live { quote?: CompanyQuote; price?: number; date?: string; move?: number; v: Valuation; changed: boolean }
const crossed = (a: Valuation, b: Valuation) => a.kind !== b.kind || (a.kind === 'r' && b.kind === 'r' && (a.r! >= 2) !== (b.r! >= 2))
function liveOf(c: CompanyView, quotes: CompanyQuotes | null): Live {
  const quote = c.market ? quotes?.get(`${c.market}:${c.code}`) : undefined
  const price = quote?.price ?? c.price
  const date = quote?.price !== undefined ? quote.priceDate : c.price !== undefined ? INVEST_AS_OF.priceDate : undefined
  const move = quote?.price !== undefined && c.price !== undefined && quote.priceDate !== INVEST_AS_OF.priceDate ? quote.price / c.price - 1 : undefined
  const v = valuationAt(c, price)
  return { quote, price, date, move, v, changed: crossed(v, valuationAt(c, c.price)) }
}

/** 按最新报价重算：赔率到 2:1 的、跌破或贴近旧悲观价的、状态和观点日不同的 */
function LiveSummary({ quotes }: { quotes: CompanyQuotes | null }): JSX.Element {
  const rows = COMPANIES.map(c => ({ c, l: liveOf(c, quotes) }))
  const names = (list: typeof rows) => list.map(({ c }) => c.name).join('、') || '无'
  const r2All = rows.filter(({ l }) => l.v.kind === 'r' && l.v.r! >= 2)
  const r2 = r2All.filter(({ c }) => !c.ratioUnreliable)
  const r2Skip = r2All.filter(({ c }) => c.ratioUnreliable)
  const broken = rows.filter(({ l }) => l.v.kind === 'below' || l.v.kind === 'near')
  const changed = rows.filter(({ l }) => l.changed)
  const dates = [...new Set(rows.map(({ l }) => l.date).filter(Boolean))].sort()
  const latest = dates[dates.length - 1]
  return (
    <div className="ate-inv__live" aria-live="polite">
      <h3>按最新价重算{latest && <small>（行情 {latest}{quotes ? '，站内每日报价' : '，观点日价格'}）</small>}</h3>
      <ul>
        <li><b>旧模型赔率达到 2:1：</b>{names(r2)}。都还要按 12-04 之后的价格与中周期盈利重估，重估通过才升级。{r2Skip.length > 0 && <>（{names(r2Skip)}的比值也过了 2:1，但旧模型质量待核，不列入。）</>}</li>
        <li><b>跌破或贴近旧悲观价（旧模型失效）：</b>{names(broken)}。</li>
        <li><b>状态与观点日不同、需复核：</b>{changed.length ? names(changed) : '暂无'}。</li>
      </ul>
    </div>
  )
}

function CompanyTable({ quotes }: { quotes: CompanyQuotes | null }): JSX.Element {
  const [layer, setLayer] = useState<LayerId | 'all'>('all')
  const [rating, setRating] = useState<Rating | 'all'>('all')
  const [mine, setMine] = useState(false)
  const [split, setSplit] = useState(false)
  const splitSet = useMemo(() => new Set(disputed().map(c => c.code)), [])
  const rows = COMPANIES.filter(c => (layer === 'all' || c.layer === layer) && (rating === 'all' || c.rating === rating)
    && (!mine || OWNER_CODES.has(c.code)) && (!split || splitSet.has(c.code)))
  const chip = (pressed: boolean, label: string, onClick: () => void, key?: string) =>
    <button key={key ?? label} type="button" className="ate-ts-range" aria-pressed={pressed} onClick={onClick}>{label}</button>
  return (
    <>
      <div className="ate-inv__filters">
        <div role="group" aria-label="按层筛选">
          {chip(layer === 'all', '全部层', () => setLayer('all'))}
          {LAYERS.map(l => chip(layer === l.id, l.name, () => setLayer(l.id), l.id))}
        </div>
        <div role="group" aria-label="按评级筛选">
          {chip(rating === 'all', '全部评级', () => setRating('all'))}
          {RATINGS.map(r => chip(rating === r, `${r}（${COMPANIES.filter(c => c.rating === r).length}）`, () => setRating(r), r))}
          {chip(mine, '只看模拟持仓', () => setMine(v => !v))}
          {chip(split, '只看三方有分歧', () => setSplit(v => !v))}
        </div>
      </div>
      <p className="ate-inv__count" role="status">显示 {rows.length} / {COMPANIES.length} 家</p>
      <TableWrap label="公司评级列表" className="ate-table-wrap">
        <table className="ate-inv-table">
          <thead><tr><th>公司</th><th>评级</th><th>最新价 · 旧模型赔率</th><th>理由</th><th>什么会改判</th></tr></thead>
          <tbody>{rows.map(c => <Row key={c.code} c={c} live={liveOf(c, quotes)} />)}</tbody>
        </table>
      </TableWrap>
      {rows.length === 0 && <p className="ate-note">没有符合条件的公司，换一个筛选。</p>}
    </>
  )
}

function Row({ c, live }: { c: CompanyView; live: Live }): JSX.Element {
  const target = ownerTarget(c.code)
  const split = c.votes.some(v => v !== c.rating)
  const href = detailHref(c)
  const label = <><span className="ate-inv__code">{c.code}</span> {c.name}</>
  return (
    <tr>
      <th scope="row">
        {href ? <Link to={href} className="ate-inv__company" aria-label={`${c.code} ${c.name} 个股详情`}>{label}</Link> : label}
        <small className="ate-inv__lyr">{layerName(c.layer)}{!href && c.code !== 'OpenAI' && ' · 站内暂无个股页'}</small>
        {live.quote?.rating && <small className="ate-inv__lib" title="站内公司研究库的评级（多数为 9 月底的旧页）">研究库：{live.quote.rating}</small>}
        {target !== undefined && <span className="ate-tag">模拟目标 {target}%</span>}
      </th>
      <td>
        <span className={`ate-dir ate-dir--${RATING_TONE[c.rating]}`}>{c.rating}</span>
        {c.note && <small className="ate-inv__note">{c.note}</small>}
        {split && <small className="ate-inv__votes" title="三方各自的评级">{REVIEWERS.map((r, i) => `${r} ${c.votes[i]}`).join(' · ')}</small>}
      </td>
      <td>
        {live.price !== undefined ? <span className="ate-inv__px">{live.price}<small> 美元 · {live.date}</small></span> : <span className="ate-inv__px">—</span>}
        {live.move !== undefined && <small className="ate-inv__move">自 {INVEST_AS_OF.priceDate} {pctSigned(live.move, 1)}</small>}
        <span className="ate-inv__val" data-kind={live.v.kind}>{valuationText(c, live.v)}</span>
        {live.changed && <small className="ate-inv__flag">与观点日的状态不同，需复核</small>}
        <small className="ate-inv__model">{c.valuation}</small>
      </td>
      <td>{c.reason}{c.ruling && <small className="ate-inv__ruling">裁决：{c.ruling}</small>}</td>
      <td>{c.falsify}</td>
    </tr>
  )
}

/** 投资建议页签：由模块数据推出产业链判断，再落到分层与公司评级；三方独立研究、Claude 裁决 */
export default function InvestTab({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const quotes = useCompanyQuotes()
  const danger = dangerCount(snapshot)
  const stale = snapshot.weekEnding > INVEST_AS_OF.rampWeek
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  const held = COMPANIES.filter(c => OWNER_CODES.has(c.code))
  const heldSum = held.reduce((s, c) => s + (ownerTarget(c.code) ?? 0), 0)
  const chipTheme = OWNER_LINES.filter(l => l.theme === 'AI趋势·芯片')
  const chipSum = chipTheme.reduce((s, l) => s + l.target, 0)
  const splits = disputed()

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-invest">
        <h2 id="ate-invest">投资建议：利润在上游芯片和有现金牛的平台，风险堆在模型层与新兴算力云</h2>
        <p>这一页从本模块的数据出发：先看钱从哪里来、流到哪里、哪一层被挤压，再落到 9 层、{COMPANIES.length} 家公司。观点日 {INVEST_AS_OF.date}，价格用 {INVEST_AS_OF.priceDate} 的报价。Codex、Kimi、Cursor 三个模型各自独立研究（用同一份数据，互相看不到结论），Claude 汇总并按证据裁决分歧，不按票数。评级是研究观点，不是买卖指令。</p>
        {stale && <p className="ate-inv__stale" role="note">数据已更新：Ramp 最新一期是 {snapshot.weekEnding} 当周（用量 {pctSigned(snapshot.tokenUsage, 1)}、花费 {pctSigned(snapshot.tokenSpend, 1)}、同口径单价 {pctSigned(implied, 1)}），本页观点基于 {INVEST_AS_OF.rampWeek} 那一期，还没复核。</p>}

        <div className="ate-inv__how">
          <h3>怎么用</h3>
          <ol>
            <li><b>新增 AI 敞口先看两类：</b>有现金牛、利润可审计的平台（微软、Alphabet，持有；微软接近买入门槛），以及上游瓶颈里旧模型赔率超过 2:1 的台积电、ASML、泛林（观察，优先重估，重估通过再升级）。</li>
            <li><b>不追：</b>高杠杆的新兴算力云（CoreWeave 回避）、估值已透支的应用（派拓网络、CrowdStrike 上行不足，Palantir 远期 PE 70 倍）、周期高点的存储（美光）。</li>
            <li><b>等事件：</b>英伟达在补交 10-Q 前不定方向（见下）；Oracle 12 月中旬季报决定大型云和新兴云的口径。两件都已有结果，见下面的「验证日历」。</li>
            <li><b>“危险组合”现在 {danger.hit} 条已出现、{danger.part} 条部分出现</b>（<TabLink tab="overview" section="ate-risk">总览</TabLink>，随数据实时判定）。三条都出现时，本页所有偏多结论都要下调。</li>
          </ol>
        </div>

        <h3>从模块数据推出的产业链判断</h3>
        <ul className="ate-inv__chain">
          <li><b>钱从哪来：</b>需求还在高增长，但企业付费跟不上 Token 量。Google 全部产品 Token 一年 6.7 倍、OpenRouter 36 倍；Ramp 企业样本最新一期用量 +8.1%、估算花费 −10.6%。<span className="ate-inv__src"> · <TabLink tab="usage">用量</TabLink> · <TabLink tab="price">价格与成本</TabLink></span></li>
          <li><b>钱流到哪：</b>资本开支和算力租金往上游走。四大云三季度资本开支 2087 亿美元、同比 +84%；H100 租价十个月涨了约 44%；三大云都在提速、都说受产能限制。<span className="ate-inv__src"> · <TabLink tab="cloud">AI 云</TabLink></span></li>
          <li><b>谁被挤压：</b>售价在降、算力成本在涨，最先承压的是模型公司：Anthropic 降价少收约 6 亿美元、算力成本占收入 58%；OpenAI 年化收入两个月持平。中间层收入在涨，毛利被过手的模型成本摊薄。<span className="ate-inv__src"> · <TabLink tab="labs">前沿实验室</TabLink> · <TabLink tab="middle" seg="data">数据平台</TabLink></span></li>
          <li><b>三方共同的“不同看法”：</b>Token 越多，赚钱的未必是模型公司和转租算力的人；云的积压订单是实验室未来要付的钱，增速最漂亮的时候也在累积回款风险。</li>
        </ul>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-layers">
        <h2 id="ate-inv-layers">分层结论</h2>
        <div className="ate-inv__layers">
          {LAYERS.map(l => (
            <article key={l.id} className="ate-inv__layer" aria-labelledby={`ate-inv-${l.id}`}>
              <h3 id={`ate-inv-${l.id}`}>{l.name}<span className={`ate-dir ate-dir--${STANCE_TONE[l.stance]}`}>{l.stance}</span></h3>
              <ul>{l.reasons.map(e => <Cite key={e.text} e={e} />)}</ul>
              <p><b>最大反证</b>{l.counter}</p>
              <p><b>什么会改判</b>{l.flip}</p>
              <p className="ate-inv__votes">三方：{REVIEWERS.map((r, i) => `${r} ${l.votes[i]}`).join(' · ')} · 公司 {COMPANIES.filter(c => c.layer === l.id).map(c => c.code).join('、')}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-companies">
        <h2 id="ate-inv-companies">公司评级</h2>
        <p>公司名可以点开站内个股详情页。“最新价”读站内每日报价（与公司页同一口径），每次打开页面按最新价重算旧模型的盈亏比 R =（基准价 − 现价）÷（现价 − 悲观价）。旧模型多数是 9 月 29 日的情景价，没有按 10–11 月的大跌重估：现价跌破旧悲观价时旧模型作废，要重估，不能当作“赔率变高”。所以这次没有一家给“买入”，赔率够的几家都在等重估或等季报确认。“研究库”是站内公司页上的旧评级，与本页不同时以本页为准。</p>
        <LiveSummary quotes={quotes} />
        <CompanyTable quotes={quotes} />
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-nvda">
        <h2 id="ate-inv-nvda">英伟达：先等 10-Q</h2>
        <p>12 月 4 日英伟达向 SEC 递交延迟申报通知（NT 10-Q）：董事会 11 月 8 日起独立调查黄仁勋与 Megaspeed 一名前高管的关系，以及是否违反出口管制；公司确认财务报告内控存在重大缺陷（高管层未树立恰当的基调、未按规定申报利益关系），称以往发布的财报没有因此错报，但撤回了对 2026 财年年报和前两份季报中内控结论的信赖；同时在复查台湾的部分受管制产品出货是否合规，可能面临罚款。公司表示会在延展期内补交 10-Q。<a href="https://www.sec.gov/Archives/edgar/data/1045810/000104581026000095/q3fy27nt10-q.htm" target="_blank" rel="noopener noreferrer">SEC 原件</a></p>
        <p>经营面（资本开支 +84%、租价上涨）没有因此失效，但现价 138.81 美元已跌破旧模型的悲观价 160 美元，旧赔率作废，低 PE 不能当安全边际。三方一致：补交前评级<b>等待证据</b>。补交且无重述、整改有时间表：按新价格重估，可转观察；逾期、重述或出口复查影响出货与回款：转回避。12 月 10 日是闭门听证，本身不改评级。</p>
        <p><b>后来怎样（{nvdaResult.day.slice(5)}）：</b>{nvdaResult.text}<b>{nvdaResult.so}</b>{nvdaResult.sources.map(s => <React.Fragment key={s.href}> <a href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a></React.Fragment>)}</p>
        <p><b>按新财报重估（12-24）：</b>评级从「等待证据」转为「观察」，先等调查结果。三种情况下 2027 年底的估价是 86.4、195、297 美元，12 月 23 日股价 140.81 美元，涨和跌的空间差不多，所以还不买。上面的表仍是当时的观点，没有改。<Link to="/research-notes/us/NVDA">看完整理由</Link></p>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-split">
        <h2 id="ate-inv-split">三方分歧与裁决（{splits.length} 家）</h2>
        <TableWrap label="三方分歧裁决" className="ate-table-wrap">
          <table className="ate-inv-split">
            <thead><tr><th>公司</th>{REVIEWERS.map(r => <th key={r}>{r}</th>)}<th>裁决</th></tr></thead>
            <tbody>{splits.map(c => (
              <tr key={c.code}><th scope="row">{c.code}</th>{c.votes.map((v, i) => <td key={REVIEWERS[i]}>{v}</td>)}<td><b>{c.rating}</b>{c.ruling ? `：${c.ruling}` : ''}</td></tr>
            ))}</tbody>
          </table>
        </TableWrap>
        <p className="ate-note">层级观点只有两处分歧：大型云（Cursor 偏多，另两方中性：资本开支快于收入、积压订单集中在亏损的模型公司）与 AI 应用（Cursor 中性偏空），均按多数一方的理由裁为中性。</p>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-cal">
        <h2 id="ate-inv-cal">验证日历</h2>
        <TableWrap label="验证日历" className="ate-table-wrap">
          <table className="ate-inv-cal">
            <thead><tr><th>时间</th><th>看什么</th><th>会改变什么</th></tr></thead>
            <tbody>{CALENDAR.map((c, i) => {
              const result = outcomeOf('ai', c.what)
              return <tr key={c.what}><th scope="row">{c.when}</th><td>{c.what}</td><td>{c.changes}
                {result && <><br /><b>已有结果：</b>{result.so}<Link to={`/invest/mid-term/ai#mt-event-${i}`}>看详情</Link></>}
              </td></tr>
            })}</tbody>
          </table>
        </TableWrap>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-owner">
        <h2 id="ate-inv-owner">对照作者持仓</h2>
        <p>作者模拟组合中有 {held.length} 只与本页相关，目标合计 {Number(heldSum.toFixed(2))}%。其中{chipTheme.map(l => l.name).join('、')}同属半导体，目标合计 {Number(chipSum.toFixed(2))}%。如果这三个仓位同时下跌 40%，按目标比例估算，组合将损失约 {(chipSum * 0.4).toFixed(1)} 个百分点。详见<Link to="/invest/my-plan">作者的模拟持仓</Link>。</p>
      </section>

      <section className="ate-section" aria-labelledby="ate-inv-method">
        <h2 id="ate-inv-method">方法与局限</h2>
        <ul>
          <li>三方共用四份输入：本模块八个页签的全文、{COMPANIES.length} 家公司的估值底稿（12-04 价格与站内旧情景价）、12-04 至 12-05 的新闻标题、作者持仓与风险约束。新闻只用作标题，英伟达部分已核对 SEC 原件。</li>
          <li>模块里没有应用公司的连续收入数据，应用层的判断最弱；Ramp 是美国企业样本，单期波动大。</li>
          <li>旧情景价大多没有按 10–11 月下跌重估，这是本页最大的局限。下一步是按 12-04 价格重估台积电、ASML、泛林、微软与英伟达。</li>
        </ul>
        <p className="ate-note">本页仅供研究参考，不构成个人投资建议。</p>
      </section>
    </>
  )
}
