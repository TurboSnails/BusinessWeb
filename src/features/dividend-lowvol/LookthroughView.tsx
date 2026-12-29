import React, { useCallback, useRef } from 'react'
import { Callout, Card, Fold, LoadError, TableWrap } from '../../components/ui'
import useFetch from '../../hooks/useFetch'
import { datasetErrorText, loadDataset } from '../../utils/dataJson'
import { datasetFreshness, type DatasetFreshness } from '../../utils/datasetEnvelope'
import { hold } from '../../utils/hold'
import { glueNumbers } from '../../utils/plainWrap'
import ConstituentTable from './ConstituentTable'
import ScoreCharts from './ScoreCharts'
import {
  boardName, comparison, conclusion, dataNotices, fullDate, growthCapped, HIT_WORD, num, pct, relation, RELATION_WORD, robustness, scoreText, sectorDrift,
  SIDE_WORD, signedPct, spanYears, stockNotices, traps, verdict, versusPast, vpText, yearEnds, yearMonth,
} from './model'
import { lookthroughSchema, type Lookthrough } from './types'
import './dividend-lowvol.css'

const ARTICLE = 'https://www.bilibili.com/video/BV1UrWE68EDf'
const MODES = ['保守', '中性', '乐观'] as const
const KEEP = ['余钱不算', '余钱打五折', '余钱全算'] as const
const SPARE = '余钱是没分掉的利润里，扣掉维持增长要用的，再按现金检验打折后剩下的钱。'

/** 评分实际算到哪天：当前读数和每周序列里较早的那个 */
const readDateOf = (d: Lookthrough): string => {
  const last = d.weekly[d.weekly.length - 1]![0]
  return last < d.current.date ? last : d.current.date
}

interface Loaded { data: Lookthrough; freshness: DatasetFreshness | null }
async function read(fresh: boolean): Promise<Loaded> {
  const { data, meta } = await loadDataset('dividend-lowvol-lookthrough.json', lookthroughSchema, { fresh })
  return { data, freshness: meta ? datasetFreshness({ ...meta, asOf: readDateOf(data) }) : null }
}

/** 左便宜右贵的一条尺 */
function Gauge({ value, label }: { value: number | null; label: string }): JSX.Element | null {
  if (value == null) return null
  const x = Math.max(1.5, Math.min(98.5, value))
  return (
    <>
      <span className="dlt-ends dlt-ends--row" aria-hidden="true"><i>便宜</i><i>贵</i></span>
      <svg className="dlt-gauge" role="img" aria-label={label} height={18}>
        <line x1="0%" x2="100%" y1={9} y2={9} />
        <circle className="dlt-dot dlt-dot--fair" cx={`${x}%`} cy={9} r={5.5} />
      </svg>
    </>
  )
}

function Compare({ data }: { data: Lookthrough }): JSX.Element {
  const { rows, side, word, title } = comparison(data)
  const { score, date, vp, pct: { vp: past } } = data.current
  return (
    <Card as="section" title={title} description={`${fullDate(date)}。前三行是跟自己过去比，最后一行是跟估出来的价值比。`}>
      <div className="dlt-compare" role="table" aria-label="软件上的三个数和穿透评分">
        <div role="row" className="dlt-compare__head">
          <span role="columnheader">看什么</span><span role="columnheader">现在</span>
          <span role="columnheader" className="dlt-ends"><i>便宜</i><i>贵</i></span><span role="columnheader">说法</span>
        </div>
        {rows.map(r => (
          <div role="row" key={r.id}>
            <span role="rowheader"><b>{r.label}</b><small>{r.hint}</small></span>
            <span role="cell" className="dlt-compare__now">{r.value}</span>
            <span role="cell"><Gauge value={r.p} label={r.note} /><small>{r.note}</small></span>
            <span role="cell"><em data-side={r.side}>{SIDE_WORD[r.side]}</em></span>
          </div>
        ))}
        <div role="row" className="is-ours">
          <span role="rowheader"><b>穿透评分</b><small>拆到每家公司再加总</small></span>
          <span role="cell" className="dlt-compare__now">{scoreText(score[1])} 分</span>
          <span role="cell"><Gauge value={100 - score[1]} label={`评分 ${scoreText(score[1])}`} /><small>{RELATION_WORD[relation(vp[1])]}{past != null && `；历史上 ${Math.round(past)}% 的周比现在便宜`}</small></span>
          <span role="cell"><em data-side={side}>{word}</em></span>
        </div>
      </div>
    </Card>
  )
}

function Traps({ data }: { data: Lookthrough }): JSX.Element {
  const drift = sectorDrift(data)
  const { snapshots } = data.drift
  return (
    <section aria-labelledby="dlt-traps" className="dlt-section">
      <h2 id="dlt-traps">文章说的四个坑，{fullDate(data.current.date)}各中了多少</h2>
      <p className="dlt-lead">坑是文章提的，中没中按本站自己的解读标准判。</p>
      <div className="dlt-traps">
        {traps(data).map(t => (
          <article key={t.id} className="dlt-trap">
            <h3>{t.name}<em data-hit={t.hit}>{HIT_WORD[t.hit]}</em></h3>
            <p className="dlt-trap__big"><b>{t.big}</b>{t.unit}</p>
            <p>{t.text}</p>
          </article>
        ))}
      </div>
      {drift.length > 0 && (
        <TableWrap label="变化最大的几个行业占多少权重" stickyFirst>
          <table className="dlt-table">
            <caption>名字没变，里面换了：变化最大的几个行业占多少</caption>
            <thead><tr><th scope="col">行业</th>{snapshots.map(s => <th key={s.date} scope="col" className="is-num">{fullDate(s.date)}</th>)}</tr></thead>
            <tbody>
              {drift.map(d => <tr key={d.board}><th scope="row">{boardName(d.board)}</th>{d.weights.map((w, i) => <td key={snapshots[i]!.date} className="is-num">{w ? pct(w) : '没有'}</td>)}</tr>)}
              <tr className="dlt-total"><th scope="row">这批股票本身值的市盈率</th>{snapshots.map(s => <td key={s.date} className="is-num">{num(s.fairPe)}{s.fairPe != null && ' 倍'}</td>)}</tr>
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  )
}

function Sensitivity({ data }: { data: Lookthrough }): JSX.Element {
  const { erp, lambda, vp } = data.sensitivity
  const base = data.params.erp * 100
  return (
    <Card as="section" title="换个假设，价值比变多少" description={`大于 1 是现价比价值低，小于 1 是现价比价值高。要的风险补偿越多，肯出的价越低。${SPARE}`}>
      <TableWrap label="不同假设下的价值比">
        <table className="dlt-table dlt-sense">
          <thead><tr><th scope="col">余钱怎么算</th>{erp.map(e => <th key={e} scope="col" className="is-num">补偿 {e}%</th>)}</tr></thead>
          <tbody>
            {lambda.map((l, li) => (
              <tr key={l}>
                <th scope="row">{MODES[li]}<small>{KEEP[li]}</small></th>
                {erp.map((e, ei) => {
                  const v = vp[ei]?.[li] ?? null
                  const isBase = Math.abs(e - base) < 1e-6 && l === 0.5
                  return <td key={e} className="is-num" data-side={v == null ? undefined : ({ below: 'cheap', equal: 'mid', above: 'dear' } as const)[relation(v)]} data-base={isBase || undefined}>{vpText(v)}{isBase && <small>本站用的</small>}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  )
}

/** 数据里的档名是「≥80」「50–80」「<20」这种写法 */
function bucketName(label: string): string {
  const [low, high] = label.split('–')
  if (label.startsWith('≥')) return `${label.slice(1)} 分及以上`
  if (label.startsWith('<')) return `低于 ${label.slice(1)} 分`
  return high ? `${low} 至不足 ${high} 分` : label
}

function Afterwards({ data }: { data: Lookthrough }): JSX.Element {
  const tr = (v: number | null): JSX.Element => <td className="is-num" data-move={v == null || v === 0 ? undefined : v > 0 ? 'up' : 'down'}>{signedPct(v)}</td>
  return (
    <Card as="section" title="评过分之后一年，实际涨跌多少" description={`含分红。只有 ${spanYears(data.weekly)} 年，相邻几周算的几乎是同一段行情，所以周数看着多，独立的例子很少。不能当买卖依据。`}>
      <TableWrap label="各档评分之后一年的涨跌">
        <table className="dlt-table">
          <thead><tr>{['当时评分', '多少周', '中间水平', '最差', '最好'].map((h, i) => <th key={h} scope="col" className={i ? 'is-num' : undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {data.afterwards.buckets.map(b => (
              <tr key={b.label}><th scope="row">{bucketName(b.label)}</th><td className="is-num">{b.weeks || '暂无满 52 周的样本'}</td>{tr(b.medianTr)}{tr(b.worstTr)}{tr(b.bestTr)}</tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  )
}

function Method({ data }: { data: Lookthrough }): JSX.Element {
  const { current: c, params, checks, weekly } = data
  const { medianAbsPct: median, maxAbsPct: max } = checks.peVsOfficial
  const source = checks.weightSource
  const capped = growthCapped(data)
  return (
    <Fold summary="公式和数据来源" className="dlt-method">
      <p>想法来自 Alpha茶水间的 <a href={ARTICLE} target="_blank" rel="noreferrer">《红利低波的估值陷阱》</a>（2026 年 11 月 8 日）。文章给了思路和评分曲线，<b>没有公开公式</b>。下面的公式和参数是本站自己定的，看到结果之前就定好了。</p>
      <h3>为什么和作者的分数不一样</h3>
      <p>作者自己的图到 2026 年 11 月大约在 20 分，偏贵；本站 {fullDate(c.date)}是 {scoreText(c.score[1])} 分，{verdict(c.score[1]).word}。作者没公开公式，两边没法对账。本站的分数是拿现价和估出的价值比，不是和历史比，所以两个分数可以不同。</p>
      <h3>怎么算</h3>
      <ol>
        <li>把指数拆成一家家公司，先估每家正常年份能赚多少。银行看赚钱能力往下走多少，再扣掉可能不够的拨备。煤炭、钢铁这类看近 8 年平均的净资产收益率，但不超过最近一年和近三年平均里较高那个的 1.3 倍。电力、高速这类和其他公司，最近一年比近三年平均高的，高出来的部分只算一半；不高的，就用最近一年。</li>
        <li>再看分红。近三年平均分掉多少；经营现金扣掉投资以后不够付分红和利息的，分红打折，最多打到五折。金融企业不查这一项。</li>
        <li>没分掉的利润，先扣掉维持增长要用的钱。剩下的余钱也按现金检验打折，再按零、五折、全额算，这就是保守、中性、乐观三档。</li>
        <li>一家公司的价值 =（分掉的利润 + 按上面算的余钱）÷（国债利率 + 风险补偿 − 长期增长）。</li>
        <li>用价值除以现价得到价值比，再按指数权重加起来。单只的价值比最低记 0.20、最高记 3，免得一两只带偏整体，所以估出价值是零的公司也显示 0.20。</li>
        <li>价值比等于 1 是 50 分；现价是价值的七折是 80 分；现价是价值的 1.43 倍是 20 分。这不是历史分位。</li>
      </ol>
      <h3>本站定的参数</h3>
      <ul>
        <li>风险补偿 {pct(params.erp, 0)}：文章举例用的就是这个数。上面的表给了 4% 到 7%。</li>
        <li>国债利率 {pct(c.rf, 2)}：10 年期国债近一年的平均，长期价值不该跟着一天的利率跳。</li>
        <li>长期增长最高等于国债利率，现在加权平均是 {pct(c.g, 2)}：没有公司能永远比整个经济长得快。</li>
        <li>余钱保守不算、中性算五折、乐观全算：钱留在公司里，股东不一定拿得到。</li>
        <li>银行的坏账按账面的 1.5 倍算，拨备要盖住它的 150%。</li>
      </ul>
      <h3>四个坑怎么算「中了」</h3>
      <p>这几条线是本站的解读标准，不是文章给的，也不在事先定好的参数里，只影响标签，不影响评分。「中了」：按正常利润算的市盈率高出 10%；一次换掉四分之一权重；股息率或风险补偿比要求少 0.5 个百分点。「中了一点」：高出 3%；换掉一成；少 0.05 个百分点。</p>
      <h3>数据</h3>
      <p>持仓用红利低波 ETF（512890）半年报和年报的完整持仓。
        {source?.type === 'official' && `最新一段用中证指数公司 ${fullDate(source.date)}公布的权重。`}
        {source?.type === 'basket' && `最新权重按 ETF 每日申购赎回清单推算（${fullDate(source.date)}那份），等中证公布月末权重后换用。清单按 100 股取整，单只的权重会有一点误差。`}
        财报、分红、市值和国债利率来自东方财富；指数点位和官方市盈率来自中证指数公司。每一天只用当天已经公布的财报。</p>
      <p>已经退市的公司没有剔除，剔掉会让历史显得更好看。蓝光发展和中南建设在东方财富查不到市值和分红，市值改用腾讯的收盘价乘总股本，分红改用新浪的记录。</p>
      <p>官方市盈率是所有公司的市值合计除以利润合计，大银行占得多。上面「低市盈率」和下表用的是按指数权重算的市盈率，两个数本来就不一样。
        {median != null && max != null ? `为了检查数据，本站照官方的办法也算了一遍，每周和官方相差的中位数是 ${num(median)}%，最多 ${num(max)}%。` : '和官方市盈率的对账结果缺数。'}</p>
      <h3>哪里可能不准</h3>
      <ul>
        <li>这套算法自己也会踩坑。2021 年地产约占两成，出事前利润和分红都好看，中南建设当时被算成很便宜，后来退市了。</li>
        <li>周期股的利润如果是长期往下走，按八年平均会估高，例如梅花生物。</li>
        <li>增长几乎没拉开差距。{capped != null && `现在 ${pct(capped, 0)} 权重的增长都顶在国债利率这条上限，`}真正起作用的是利润、分红和余钱怎么算。</li>
        <li>有些老财报后来改过数，这里拿到的可能是改过的。</li>
        <li>历史权重用的是离得最近的一份持仓，可能比当周还晚。改成只用当周以前的，平均差 0.1%，最多差 2.5%。</li>
        <li>公司归哪一类是本站分的，换个分法结果会变。看到结果以后，按事先写的规则改正过梅花生物和江苏金租的归类，对最新评分影响约 1.5 分。</li>
        <li>银行的真实坏账没人知道，1.5 倍是假设。</li>
      </ul>
      <h3>每年最后一周的数</h3>
      <p>今年取最新一周。市盈率按指数权重算，和官方的不是一个数。</p>
      <TableWrap label="每年最后一周的评分和点位" stickyFirst>
        <table className="dlt-table">
          <thead><tr>{['日期', '评分', '指数', '合理点位：保守', '中性', '乐观', '市盈率', '按正常利润'].map((h, i) => <th key={h} scope="col" className={i ? 'is-num' : undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {yearEnds(weekly).map(([date, close, score, a, b, d, pe, , , norm]) => (
              <tr key={date}>
                <th scope="row">{fullDate(date)}</th><td className="is-num">{score == null ? '—' : scoreText(score)}</td><td className="is-num">{Math.round(close).toLocaleString('en-US')}</td>
                {[a, b, d].map((v, i) => <td key={i} className="is-num">{v == null ? '—' : Math.round(v * close).toLocaleString('en-US')}</td>)}
                <td className="is-num">{num(pe)}</td><td className="is-num">{num(norm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Fold>
  )
}

/** 首屏结论：样子同全站的大白话卡片，多了和过去比的一句、完整日期 */
function Verdict({ data, late }: { data: Lookthrough; late: boolean }): JSX.Element {
  const { current: c, weekly } = data
  const date = readDateOf(data)
  return (
    <div className="plain-card dlt-plain" data-tone="mid" data-testid="dlt-plain">
      <small>截至 <time dateTime={date}>{fullDate(date)}</time>{late && '，不是最新'}</small>
      <h3>{glueNumbers(conclusion(c.vp[1], c.score[1], late ? date : undefined))}</h3>
      <p className="dlt-past">{versusPast(c.pct.vp, weekly[0]![0], c.score[1])}</p>
      <p className="plain-card__do"><b>要做什么：</b>不改变买入计划。这里只是换一种办法看贵不贵。</p>
      <dl>
        {c.score.map((s, i) => (
          <div key={MODES[i]} data-tone={verdict(s).tone}><dt>{MODES[i]}：{KEEP[i]}</dt><dd>{scoreText(s)} 分 · {verdict(s).word}</dd></div>
        ))}
      </dl>
      <p className="plain-card__history">{robustness(c.score)}{SPARE}</p>
    </div>
  )
}

export function LookthroughBody({ data, freshness, onRefresh }: Loaded & { onRefresh: () => void }): JSX.Element {
  const { weekly, checks } = data
  const notices = dataNotices(data.asOf, readDateOf(data), freshness)
  const stocks = stockNotices(checks)
  return (
    <div className="dlt">
      <Verdict data={data} late={notices.length > 0} />
      {notices.length > 0 && (
        <Callout tone="warn" title="数据没跟上">
          <p>{notices.join('；')}。下面写的「现在」都是指那天。</p>
          <button type="button" className="tool-btn" onClick={onRefresh}>重新读一次</button>
        </Callout>
      )}
      {stocks.length > 0 && (
        <Callout tone="warn" title="有些成分股的数据有问题">
          <ul className="dlt-issues">{stocks.map(t => <li key={t}>{t}</li>)}</ul>
        </Callout>
      )}
      <Card as="section" title={`过去 ${spanYears(weekly)} 年，什么时候便宜，什么时候贵`} description={`每周一个点，${yearMonth(weekly[0]![0])}到 ${fullDate(weekly[weekly.length - 1]![0])}。鼠标放上去看当周的数，手机上点一下。`}>
        <ScoreCharts weekly={weekly} />
      </Card>
      <Compare data={data} />
      <Traps data={data} />
      <section aria-labelledby="dlt-stocks" className="dlt-section">
        <h2 id="dlt-stocks">{data.constituents.length} 只成分股，一家家看</h2>
        <ConstituentTable data={data} />
      </section>
      <div className="dlt-two"><Sensitivity data={data} /><Afterwards data={data} /></div>
      <Method data={data} />
    </div>
  )
}

export default function LookthroughView(): JSX.Element {
  // 重试和刷新都要跳过会话缓存：缓存里可能就是那份坏数据
  const again = useRef(false)
  const { data, error, retry } = useFetch(useCallback(() => read(again.current), []))
  const refresh = (): void => { again.current = true; retry() }
  if (error) return <LoadError reason="红利低波穿透这份读数现在拿不到。" detail={datasetErrorText(error)} onRetry={refresh} />
  if (!data) return <p className="hold-height macro-muted" style={hold(2400, 1800)} role="status">正在读红利低波的成分股…</p>
  return <LookthroughBody {...data} onRefresh={refresh} />
}
