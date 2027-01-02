// 短线策略分类、回测依据、早期两批打法与每日情绪读数。
// 结论读 docs/research/short-term-theme-2026-12-23/ui.json（回测跑完后才有）；读数读 public/data/short-term-theme.json。
import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { Callout, Card, LoadError, Page, PageDataFreshness, TableWrap } from '../components/ui'
import { glueNumbers } from '../utils/plainWrap'
import InvestmentOutline from '../components/InvestmentOutline'
import PlainCard, { type PlainRow } from '../components/PlainCard'
import PlainFold, { openAround } from '../components/PlainFold'
import More from '../features/short-term-theme/More'
import { iceState, SCANS, STRATEGIES, type Reading, type StrategyResult, type StrategyText, type UiData } from '../features/short-term-theme/model'
import StrategyRanking from '../features/short-term-theme/StrategyRanking'
import MoodScore from '../features/short-term-theme/MoodScore'
import { previousLimitUp } from '../features/short-term-theme/moodSource'
import { MOOD_UI, SCAN_UI, UI, useReading } from '../features/short-term-theme/useReading'
import '../styles/short-term-theme.css'

const signed = (x: number | null, d = 2): string => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d)}`.replace('-', '−'))
const pct = (x: number | null, d = 2): string => (x == null ? '—' : `${signed(x, d)}%`)
const tone = (x: number | null): string => (x == null || x === 0 ? '' : x > 0 ? 'st-up' : 'st-down')

function StrategyCard({ text, result, first = '分段', value = '扣成本收益', count = '笔数' }: { text: StrategyText; result?: StrategyResult; first?: string; value?: string; count?: string }): JSX.Element {
  return (
    <Card as="article" id={`st-${text.id}`} title={text.title} label={text.title} className="st-card"
      actions={<span className={`st-verdict${result ? '' : ' is-pending'}`}>{result?.verdict ?? '待算'}</span>}>
      <dl className="st-rule">
        <dt>什么时候</dt><dd>{text.signal}</dd>
        <dt>怎么做</dt><dd>{text.trade}</dd>
        <dt>跟谁比</dt><dd>{text.control}</dd>
      </dl>
      {result ? (
        <TableWrap label={`${text.title}回测结果`}>
          <table className="ui-table st-table">
            <thead>
              <tr><th scope="col">{first}</th><th scope="col" className="num">{count}</th><th scope="col" className="num">{value}</th><th scope="col" className="num">对照</th><th scope="col" className="num">差</th><th scope="col" className="num">t</th></tr>
            </thead>
            <tbody>
              {result.rows.map(r => (
                <tr key={r.zone}>
                  <th scope="row">{r.zone}</th><td className="num">{r.n}</td><td className={`num ${tone(r.mean)}`}>{pct(r.mean)}</td>
                  <td className="num">{pct(r.control)}</td><td className={`num ${tone(r.diff)}`}><strong>{pct(r.diff)}</strong></td><td className="num">{signed(r.t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="st-pending">回测还没跑完，笔数、收益和对照都还没有。</p>}
      {result?.note && <p className="st-note">{result.note}</p>}
    </Card>
  )
}

const passed = (d: UiData | null): number => d?.strategies.filter(s => s.verdict === '通过').length ?? 0
/** 收起时的一句：考出几种、过了几种 */
const tried = (d: UiData | null): string => (!d?.strategies.length ? '还没有数据。'
  : passed(d) ? `试了 ${d.strategies.length} 种，${passed(d)} 种通过。只看不买。` : `试了 ${d.strategies.length} 种，一种都没通过。只看不买。`)

export function Conclusions({ ui }: { ui: UiData | null }): JSX.Element {
  return (
    <PlainFold id="st-results" half className="st-section" title="结论：七条打法" plain={tried(ui)}>
      <p className="st-lead">{ui?.summary ?? '七条打法的回测还在算。下面先写明每条的做法，数字出来后填在同一张卡里。'}</p>
      {ui?.asOf && <p className="st-note">结果生成于 {ui.asOf}</p>}
      {!!ui?.answers.length && <dl className="st-answers">
        {ui.answers.map(x => <div key={x.q}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}
      </dl>}
      <More title={`${STRATEGIES.length} 条每条怎么测的，结果多少`}>
        <p className="st-note">收益是信号日平均、扣完成本。「差」是比对照多赚多少个百分点；t 的绝对值不到 2，多半是运气。</p>
        <div className="st-cards">
          {STRATEGIES.map(s => <StrategyCard key={s.id} text={s} result={ui?.strategies.find(r => r.id === s.id)} />)}
        </div>
      </More>
    </PlainFold>
  )
}

export function Scan({ ui }: { ui: UiData | null }): JSX.Element {
  const openingTrial = SCANS.find(s => s.id === 'B')
  return (
    <PlainFold id="st-scan" half className="st-section" title="第二批：又测了三条" plain={tried(ui)}>
      {openingTrial && ui?.strategies.some(s => s.id === openingTrial.id) && <p>哪类股票比较过第二天的开盘价？{glueNumbers(openingTrial.signal)}</p>}
      <p className="st-lead">{ui?.summary ?? '三条都还在算，数字出来后填在卡里。'}</p>
      {!!ui?.answers.length && <dl className="st-answers">
        {ui.answers.map(x => <div key={x.q}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}
      </dl>}
      <More title={`${SCANS.length} 条每条怎么测的，结果多少`}>
        <p className="st-note">「差」是扣完成本后比对照多赚多少，对照没扣成本；「等第二天开盘」那条两边都不扣。t 的绝对值不到 2，多半是运气。</p>
        <div className="st-cards">
          {SCANS.map(s => <StrategyCard key={s.id} text={s} result={ui?.strategies.find(r => r.id === s.id)} first="跟谁比" {...(s.id === 'B' ? { value: '便宜了', count: '天数' } : {})} />)}
        </div>
      </More>
    </PlainFold>
  )
}

export function Today({ r }: { r: Reading }): JSX.Element {
  const m = r.mood
  const state = iceState(m)
  const prev = previousLimitUp(m, r.asOf)
  return (
    <>
      <div className="st-stats">
        <div><span>冰点判断分（0–100）</span><strong>{m.score ?? '—'}</strong><small>打法回测用的四项平均，和上面的短线情绪分不是一回事</small></div>
        <div><span>是不是冰点</span><strong className={m.ice ? 'st-down' : ''}>{state}</strong><small>{m.scoreRank === null ? '分数个数不够' : `在 ${m.scoreDays} 天里从低往高排在 ${m.scoreRank}% 的位置；冰点要落在最低 10%，当天最高板不超过 3，且近 20 天出现过 5 板`}{m.lastIceDate ? `；上一个冰点 ${m.lastIceDate}` : ''}</small></div>
        <div><span>涨停 / 跌停</span><strong><em className="st-up">{m.limitUp}</em> / <em className="st-down">{m.limitDown}</em></strong><small>{m.stocks} 只股票，不含 ST 和新股</small></div>
        <div><span>{prev?.label ?? '昨涨停股表现'}</span><strong className={tone(prev?.value ?? null)}>{pct(prev?.value ?? null)}</strong>
          <small>{prev?.note ?? '样本日期或数量待核对'} · 最高连板 {m.height} 板</small></div>
      </div>
      <Callout tone="warn">
        历史不够 {r.coverage.fullWindow} 天：站内日线只有 {r.coverage.from} 到 {r.coverage.to} 的 {r.coverage.days} 个交易日。四项分位实际用了 {m.itemDays} 天，冰点线实际用了 {m.scoreDays} 天。这个读数会随数据变长而改变，和回测用的 250 天口径不完全一样。
      </Callout>

      <More foldId="leaders" title={`前几个龙头、新启动的行业（${r.newThemes.length} 个）、有异动的行业（${r.stirring.total} 个）`}>
      <Card as="section" title="前几个龙头" description="每轮行情只留一个总龙头：连板到过 5 板以上（至少 2 天不是一字板）、那一轮里板数最高的股票。等全市场最高板回到 3 板以内才确认。">
        {r.leaders.length ? (
          <TableWrap label="前几个龙头">
            <table className="ui-table st-table">
              <thead><tr><th scope="col">顺序</th><th scope="col">股票</th><th scope="col">行业</th><th scope="col" className="num">最高板</th><th scope="col">断板日</th><th scope="col" className="num">见顶后天数</th><th scope="col" className="num">距最高点</th></tr></thead>
              <tbody>
                {r.leaders.map(l => (
                  <tr key={l.code}>
                    <th scope="row">{['上一个', '上上个', '上上上个'][l.rank - 1]}</th><td>{l.name} <span className="st-code">{l.code}</span></td><td>{l.industry ?? '—'}</td>
                    <td className="num">{l.peak}</td><td>{l.breakDate}</td><td className="num">{l.daysSince}</td><td className={`num ${tone(l.fromPeak)}`}>{pct(l.fromPeak, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : <p className="st-pending">记录期内没有符合条件的龙头。</p>}
      </Card>

      <Card as="section" title="最近 10 天新启动的行业" description="同一行业当天 3 只以上涨停，涨停占比至少是全市场的 3 倍，且此前 60 个交易日没有这样过。">
        {r.newThemes.length ? (
          <ul className="st-list">
            {r.newThemes.map(t => (
              <li key={`${t.industry}-${t.date}`}>
                <strong>{t.industry}</strong> · {t.date} · {t.count} 只涨停 · {t.gap === null ? '记录期内第一次' : `距上次 ${t.gap} 个交易日`}
                <span>{t.stocks.map(s => `${s.name}${s.boards > 1 ? `（${s.boards} 板）` : ''}`).join('、')}</span>
              </li>
            ))}
          </ul>
        ) : <p className="st-pending">最近 10 天没有新启动的行业。</p>}
      </Card>

      <Card as="section" title="有异动、还没启动的行业" description="61 天里每天涨停都不到 3 只，20 天涨幅不到 10%；涨超 5% 的股票占比，近 2 天比前 3 天平均多 10 个百分点以上，而且至少涉及 3 只股票。回测还要求成交额占比放大，站内日线没有成交额，这一条没法查，所以只算当天的候选，不等于回测里的信号。">
        {r.stirring.rows.length ? (
          <>
            <TableWrap label="有异动但还没启动的行业">
              <table className="ui-table st-table">
                <thead><tr><th scope="col">行业</th><th scope="col" className="num">股票数</th><th scope="col" className="num">近 2 天大涨股占比</th><th scope="col" className="num">前 3 天</th><th scope="col" className="num">20 天涨幅</th></tr></thead>
                <tbody>
                  {r.stirring.rows.map(s => (
                    <tr key={s.industry}>
                      <th scope="row">{s.industry}</th><td className="num">{s.members}</td><td className="num">{s.share.toFixed(1)}%</td><td className="num">{s.baseShare.toFixed(1)}%</td><td className={`num ${tone(s.ret20)}`}>{pct(s.ret20, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            {r.stirring.total > r.stirring.rows.length && <p className="st-note">共 {r.stirring.total} 个，按占比抬升幅度列前 {r.stirring.rows.length} 个。</p>}
          </>
        ) : <p className="st-pending">今天没有符合条件的行业。</p>}
      </Card>
      </More>
    </>
  )
}

/** 最上面的大白话：每条做法考没考过，只数已有的检验结论 */
export function plainRows(ui: UiData | null, scan: UiData | null, mood: Reading['composite'] | undefined, failed = false): PlainRow[] {
  const row = (id: string, label: string, d: UiData | null): PlainRow =>
    ({ id, label: glueNumbers(label), word: !d ? '还在算' : passed(d) ? `${passed(d)} 种能用` : '一种都没通过', tone: !d ? 'missing' : passed(d) ? 'good' : 'bad' })
  return [
    { id: 'mood', label: '今天短线热不热', word: mood ? `${mood.score.toFixed(0)} 分，${mood.stage}（满分 100）` : failed || mood === null ? '还没有数据' : '读取中', tone: mood ? 'mid' : 'missing' },
    row('first', ui ? `先试的 ${ui.strategies.length} 种做法` : '第一批做法', ui),
    row('second', scan ? `又试的 ${scan.strategies.length} 种做法` : '第二批做法', scan),
  ]
}

/** 卡片的结论和要做什么，跟着两批检验结果走；没有任何做法通过时只能说「只看不买」 */
export function plainConclusion(ui: UiData | null, scan: UiData | null): { title: string; action: string; tone: 'bad' | 'mid' | 'missing' } {
  const n = passed(ui) + passed(scan)
  const total = (ui?.strategies.length ?? 0) + (scan?.strategies.length ?? 0)
  const title = `共测了 ${total} 种短线做法，${n} 种通过。`
  if (n) return { title, action: '通过检验也可能亏钱。今天只看结果，不用买卖。', tone: 'mid' }
  if (!ui?.strategies.length || !scan?.strategies.length) return { title: '这些短线做法还没有完整结果', action: '只看不买，等结果出齐。', tone: 'missing' }
  return { title, action: '今天不用按这些做法买卖。', tone: 'bad' }
}

export default function ShortTermTheme(): JSX.Element {
  const { result, error, retry } = useReading()
  const { hash } = useLocation()
  const [showReports, setShowReports] = useState(false)
  useEffect(() => {
    if (!/^#st-\w+$/.test(hash)) return
    const target = document.getElementById(hash.slice(1))
    openAround(target?.querySelector(':scope > details') ?? target)
    target?.scrollIntoView?.({ block: 'start' })
  }, [hash])
  const card = plainConclusion(UI, SCAN_UI)
  const r = result?.data
  const moodPlain = r?.composite ? `${r.composite.score.toFixed(0)} 分，${r.composite.stage}。只说今天热不热，猜不了明天。`
    : error || r ? '还没有数据。' : '读取中…'
  const todayPlain = r ? `${r.asOf} 收盘：涨停 ${r.mood.limitUp} 只、跌停 ${r.mood.limitDown} 只。只看不买。`
    : error ? '还没有数据。' : '读取中…'
  return (
    <Page className="st-page">
      <header className="st-head">
        <h1>短线策略</h1>
        <button className="st-research-toggle" type="button" aria-expanded={showReports}
          aria-controls="st-research" onClick={() => setShowReports(open => !open)}>
          研究报告与图表 <ChevronDown size={16} aria-hidden="true" />
        </button>
        <nav className="st-research" id="st-research" aria-label="短线研究报告">
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-review-2026-12-29.html`}>12 月 29 日研究汇总</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-review-2026-12-28.html`}>12 月 28 日研究汇总</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-review-2026-12-27.html`}>12 月 27 日研究汇总</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-review-2026-12-26.html`}>12 月 26 日研究汇总</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-review-2026-12-25.html`}>12 月 25 日研究汇总</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-seats-2026-12-27/viewer.html`}>阴缩阳放与龙虎榜机构对照图</a>
          <a href={`${import.meta.env.BASE_URL}research/short-term/short-term-north-holdings-2026-12-26/viewer.html`}>阴缩阳放与北向持股对照图</a>
        </nav>
      </header>
      <InvestmentOutline label="短线策略目录" items={[{ id: 'st-ranking', label: '回测排名' }, { id: 'st-mood', label: '情绪分' }, { id: 'st-results', label: '第一批' }, { id: 'st-scan', label: '第二批' }, { id: 'st-today', label: '今天的读数' }, { id: 'st-method', label: '说明' }]} />
      <StrategyRanking />
      <PlainCard testId="st-plain" tone={card.tone === 'missing' ? 'mid' : card.tone}
        title={`早期两批 · ${card.title}`}
        action={card.action}
        rows={plainRows(UI, SCAN_UI, r?.composite, !!error)}
        note="热不热只说今天，不能拿来猜明天。" />
      <div className="st-folds">
      <PlainFold id="st-mood" className="st-section" title="今天短线有多热" plain={moodPlain} defaultOpen={!!error}>
        {error ? <LoadError detail={error} onRetry={retry} /> : result ? <MoodScore r={result.data} verdict={MOOD_UI} /> : <p className="st-pending hold-screen" role="status">读取中…</p>}
      </PlainFold>

      <Conclusions ui={UI} />

      <Scan ui={SCAN_UI} />

      <PlainFold id="st-today" className="st-section" title="今天的读数" plain={todayPlain}>
        {result && <PageDataFreshness datasets={[{ label: '收盘数据', freshness: result.freshness }]} />}
        {error ? <LoadError detail={error} onRetry={retry} /> : result ? <Today r={result.data} /> : <p className="st-pending" role="status">读取中…</p>}
      </PlainFold>

      <PlainFold id="st-method" note className="st-section" title="早期打法的回测说明" plain="先确定规则再看收益。日线无法验证当天追涨停的成交。">
        <h3>规则是怎么定的</h3>
        <ul className="st-list">
          <li>先把每条打法写成电脑能照做的规则，定稿之后才看买了会赚多少。定稿前只数过信号出现了几次，避免看着收益改规则。</li>
          <li>回测只用 2023 年 10 月以前的 A 股日线。每笔都是信号出现后第二天开盘买，扣掉佣金、印花税和买卖价差。</li>
          <li>留一部分最后只算一次，检查结果是不是碰巧：五条打法按股票代码分，七成探索、三成验证；「低谷买恢复卖」和「预埋」按时间分，2017 年前探索，之后验证。</li>
          <li>「冰点」是涨停占比、跌停占比、昨日涨停股今天的平均涨幅、最高连板这四项，各自和过去一年比出高低，再取平均，落在最低的一成；另外当天最高板不能超过 3 板，近 20 天里要出现过 5 板，这样才像一轮行情退潮。</li>
          <li>起点是用户笔记里的短线说法。没有找到原作者的一手资料，所以这里的规则是我们的翻译，不代表任何一位博主的方法。</li>
        </ul>
        <h3>题材用行业代替</h3>
        <p>短线说的「题材」是市场临时炒的概念，概念名单大多是事后整理出来的，拿它回测等于提前知道了答案。所以这里用行业分类代替。代价是跨行业的题材会被拆开，看起来像几个小热点甚至看不出来；同一行业里不相干的股票也会被算在一起。回测用申万二级行业（当时的分类），今天的读数用东方财富当前的行业分类，ST 和新股也按当前名称和站内记录近似判断。</p>
        <h3>日线测不了打板</h3>
        <p>每天只有开高低收四个价格，看不到什么时候封板、封单多大、中间开过几次板。所以当天追板、排队打板这类做法这里没有测，测的都是第二天开盘再买的版本。首板股票第二天常常高开，成本已经抬上去了。</p>
      </PlainFold>
      </div>
    </Page>
  )
}
