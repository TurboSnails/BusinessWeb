import PlainFold, { openFold } from '../../components/PlainFold'
import { Details } from '../../components/ui/Details'
import { tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { FAQ, PAINS, PROFIT_SOURCES, RULES, TIE_POINTS, TYPICAL, YEARLY } from './content'
import type { guideState } from './model'
import { dateLabel } from './parts'
import { MarketConclusion } from './market'
import type { Market, Ranking } from './types'

type State = ReturnType<typeof guideState>

const NAV: ReadonlyArray<[string, string]> = [
  ['cg-today', '今天做什么'],
  ['cg-market', '市场位置'],
  ['cg-why', '原理'],
  ['cg-rules', '买卖规则'],
  ['cg-situation', '帮你算张数'],
  ['cg-checklist', '清单'],
  ['cg-faq', '常见问题'],
  ['cg-record', '过去成绩'],
]

/**
 * 月中 → 月末出名单 → 下一交易日换仓；只在状态明确对应某一步时点亮「你在这里」。
 * 漏记、待确认、数据未就绪时不点亮，避免和「今天要做什么」说法冲突。
 */
export function stageOf(key: State['key'], ready: boolean, today = '', execDate = ''): 0 | 1 | 2 | null {
  if (!ready) return null
  if (key === 'holding') return 0
  // 成交日当天还在等名单：既不是「月末出名单」也还不能换仓，不点亮
  if (key === 'waiting-list' && today && today === execDate) return null
  if (key === 'before-close' || key === 'waiting-list') return 1
  if (key === 'list-ready' || key === 'rebalance-today' || key === 'switching') return 2
  return null
}

const MONTH_STEPS = ['平时', '月末出名单', '下一个交易日换仓']

export function MonthProgress({ state, ready, today }: { state: State; ready: boolean; today: string }) {
  const stage = stageOf(state.key, ready, today, state.schedule?.execDate)
  const days = state.days ?? (state.schedule && stage !== null && state.key !== 'switching' ? tradingDaysBetween('cn', today, state.schedule.execDate) : 0)
  return (
    <div className="cg-month-progress">
      <ol className="cg-steps" role="list" aria-label="每个月的节奏">
        {MONTH_STEPS.map((title, i) => (
          <li key={title} aria-current={i === stage ? 'step' : undefined}>
            <strong>{title}</strong>
            {i === stage && <span className="cg-here">你在这里</span>}
          </li>
        ))}
      </ol>
      {stage !== null && days > 0 && <p className="cg-meta">离换仓还有 {days} 个交易日。</p>}
    </div>
  )
}

export function Intro() {
  return (
    <PlainFold id="cg-intro" half title="平时不用盯盘，每月换一次" plain="手里拿 20 只，每个月底按新名单换一换。">
    <div className="cg-stack">
      <p className="cg-eyebrow">给第一次买转债的你</p>
      <p className="cg-lead">
        手里一直拿着 20 只「价格不高、又跟得上股票」的可转债，每个月底按名单换一换。
        不用猜涨跌，也不用懂复杂的公式。下面讲清楚它挑的是什么、怎么买卖，以及过去的成绩。
      </p>
      <nav className="cg-nav" aria-label="本页目录">
        {NAV.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => openFold(id)}>{label}</a>)}
      </nav>
    </div>
    </PlainFold>
  )
}

/** 示意图：转债价格随正股变化（不按比例，假设公司偿债能力不变）。不放文字，说明在下方 HTML 里。 */
function PayoffFigure() {
  return (
    <figure className="cg-figure">
      <svg viewBox="0 0 320 170" role="img" aria-label="示意图，假设公司偿债能力不变：正股下跌时转债价格靠近债底、跌得较慢；正股上涨时转债跟着涨；圆圈是双低想挑的位置">
        <line className="cg-fig-axis" x1="24" y1="150" x2="310" y2="150" />
        <line className="cg-fig-axis" x1="24" y1="12" x2="24" y2="150" />
        <line className="cg-fig-floor" x1="24" y1="100" x2="310" y2="100" />
        <line className="cg-fig-stock" x1="70" y1="150" x2="306" y2="22" />
        <path className="cg-fig-bond" d="M24 96 C 110 95, 150 88, 185 70 S 268 30, 306 16" />
        <circle className="cg-fig-zone" cx="150" cy="88" r="16" />
        <circle className="cg-fig-dot" cx="150" cy="88" r="5" />
      </svg>
      <figcaption>
        <ul className="cg-fig-legend" role="list">
          <li><span className="cg-swatch cg-swatch--bond" aria-hidden="true" />转债价格</li>
          <li><span className="cg-swatch cg-swatch--floor" aria-hidden="true" />债底：不算换股的权利，这笔债大概值多少</li>
          <li><span className="cg-swatch cg-swatch--stock" aria-hidden="true" />换成股票值多少</li>
        </ul>
        <p>示意图，不按比例，假设公司还钱的能力不变。横轴是正股价格，纵轴是每张转债的价格。股票跌时，转债靠近债底、跌得慢一些；股票涨时，转债贴着「换成股票的价值」往上走。<strong>圆圈是双低想挑的位置</strong>：离债底不远，又已经开始跟着股票动。但债底自己也会动：公司出问题、利率上升、市场恐慌时，它照样往下掉。</p>
      </figcaption>
    </figure>
  )
}

const pct2 = (v: number) => v.toFixed(2)

export function Principle({ example }: { example: Ranking | null }) {
  const picks = example?.picks ?? []
  // 普通例子：价格 100–130 元；反例：价格低于 100 元、溢价率不低，靠低价把分数拉下来
  const typical = picks.find(p => p[2] != null && p[2] >= 100 && p[2] <= 130)
  const cheap = picks.find(p => p[2] != null && p[2] < 100 && p[3] >= 20)
  return (
    <PlainFold id="cg-why" title="双低想挑什么样的转债" plain="挑价格不高、又跟得上股票的 20 只，但不保本。">
    <div className="cg-stack cg-prose">
      <p className="cg-eyebrow">原理</p>
      <p>可转债是上市公司借的钱，但多给了你一个权利：可以按约定价格把债换成公司的股票。所以它有两副面孔——</p>
      <div className="cg-duo">
        <div><strong>像债</strong><p>公司不出事，到期按约定还本付息，一般是 100 多元一张。如果公司能按约还钱，价格离这个数越近通常越抗跌，但这不是保底价。</p></div>
        <div><strong>像股票</strong><p>股票涨了，换成股票就更值钱，转债价格也跟着涨。</p></div>
      </div>
      <PayoffFigure />
      <h3>「双低」就是两头都占一点便宜</h3>
      <div className="cg-duo">
        <div><strong>价格低 → 通常跌得少一些</strong><p>过去入选的转债平均价格约 {TYPICAL.price} 元，离到期能拿回的钱不远。也有跌破 100 元的，那往往是市场担心公司还钱有问题。</p></div>
        <div><strong>溢价率低 → 更容易跟上股票</strong><p>溢价率是转债价格比「换成股票值多少」高出多少。溢价率低、而且变化不大时，股票涨，转债更容易跟着涨。</p></div>
      </div>
      <div className="cg-formula">
        <p>把两个数加起来就是<strong>双低值</strong>：价格 + 溢价率（把百分号去掉）。全市场排一排，挑最小的 20 只。</p>
        {typical && typical[2] != null && <p>
          比如 {dateLabel(example!.rankDate)}的名单里，{typical[1]}收盘 {pct2(typical[2])} 元、转股溢价率约 {pct2(typical[3])}%：{pct2(typical[2])} + {pct2(typical[3])} ≈ {pct2(typical[2] + typical[3])}。
        </p>}
        {cheap && cheap[2] != null && <p>
          也有 {cheap[1]}这种：价格只有 {pct2(cheap[2])} 元，溢价率却有 {cheap[3].toFixed(1)}%，是低价把分数拉了下来。这类往往是市场在担心，所以才要分散到 20 只。
        </p>}
      </div>
      <h3>这套挑法为什么有人用</h3>
      <ol className="cg-cards" role="list">
        {PROFIT_SOURCES.map(item => <li key={item.title}><strong>{item.title}</strong><p>{item.body}</p></li>)}
      </ol>
      <h3>它什么时候会让你难受</h3>
      <ul className="cg-cards cg-cards--pain" role="list">
        {PAINS.map(item => <li key={item.title}><strong>{item.title}</strong><p>{item.body}</p></li>)}
      </ul>
    </div>
    </PlainFold>
  )
}

export function Rules() {
  return (
    <PlainFold id="cg-rules" half title="买卖规则，就这几条" plain="每月底挑 20 只、每只放一样多的钱，下一个交易日开始换，中间不动。">
    <div className="cg-stack">
      <p className="cg-eyebrow">交易策略</p>
      <ol className="cg-rules" role="list">
        {RULES.map((rule, i) => (
          <li key={rule.title}>
            <span className="cg-step-no" aria-hidden="true">{i + 1}</span>
            <div><strong>{rule.title}</strong><p>{rule.body}</p></div>
          </li>
        ))}
      </ol>
      <p className="cg-meta">这些是规则的全部要点。名单按这几条自动排；强赎提醒来自公告；张数另按整手和佣金估算。历史回测按换仓日收盘价成交、按成交金额扣单边 0.15% 成本；以前的回测用「最后 10 个交易日不入选」，现在用排名当天已知的日期和 13 个工作日，两者略有不同。你实际成交的价格、佣金和整手限制也会让结果有出入。</p>
    </div>
    </PlainFold>
  )
}

export function Faq({ market }: { market: Market | null }) {
  return (
    <PlainFold id="cg-faq" half title="常见问题" plain="平时不用盯盘；买几只、亏了怎么办也在这里回答。">
    <div className="cg-stack">
      <p className="cg-eyebrow">你可能想问</p>
      <div className="cg-faq">
        <Details foldId="qa-start" className="cg-qa">
          <summary>现在是好时候开始吗？</summary>
          <p>这套规则每月照常按名单换仓，市场贵不贵只供你了解当下的风险。</p>
          {market ? <MarketConclusion latest={market.latest} /> : <p>最近的市场行情暂时看不到，可以稍后刷新再看。</p>}
          <p>市场回落时，名单里的转债也可能一起跌。想稳一点，可以分两三个月慢慢建仓，这样仓位和收益会跟规则口径有偏差。</p>
        </Details>
        {FAQ.map(item => (
          <Details foldId={item.q} key={item.q} className="cg-qa">
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </Details>
        ))}
      </div>
    </div>
    </PlainFold>
  )
}

const LOW = -15
const HIGH = 50
const pos = (v: number) => ((v - LOW) / (HIGH - LOW)) * 100
const ZERO = pos(0)
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`

function Bar({ value, y, kind }: { value: number; y: number; kind: 'strategy' | 'index' }) {
  const x = Math.min(pos(value), ZERO)
  const width = Math.max(Math.abs(pos(value) - ZERO), 0.6)
  return (
    <rect className={`cg-bar cg-bar--${kind}`} x={`${x}%`} y={y} width={`${width}%`} height="9" rx="2">
      <title>{kind === 'strategy' ? '双低' : '中证转债'} {signed(value)}</title>
    </rect>
  )
}

export function YearlyChart() {
  // 差距不到 TIE_POINTS 个百分点算「接近」（2026 年 −11.54% 对 −11.88%），与研究「9 年 6 年跑赢」同口径
  const ahead = YEARLY.filter(y => y.strategy - y.index > TIE_POINTS).length
  const behind = YEARLY.filter(y => y.index - y.strategy > TIE_POINTS).length
  const close = YEARLY.length - ahead - behind
  return (
    <figure className="cg-yearly">
      <figcaption>
        <strong>{`2018–2026 逐年回测：明显领先 ${ahead} 年、落后 ${behind} 年${close ? `、接近 ${close} 年` : ''}`}</strong>
        <ul className="cg-fig-legend" role="list">
          <li><span className="cg-swatch cg-swatch--strategy" aria-hidden="true" />上条：双低 20 只</li>
          <li><span className="cg-swatch cg-swatch--index" aria-hidden="true" />下条：中证转债指数</li>
        </ul>
      </figcaption>
      <ol className="cg-years" role="list">
        {YEARLY.map(row => (
          <li key={row.year}>
            <span className="cg-year">{row.year}{row.partial && <small>至 11-27</small>}</span>
            <svg width="100%" height="24" aria-hidden="true" focusable="false">
              <line className="cg-zero" x1={`${ZERO}%`} x2={`${ZERO}%`} y1="0" y2="24" />
              <Bar value={row.strategy} y={2} kind="strategy" />
              <Bar value={row.index} y={13} kind="index" />
            </svg>
            <span className="cg-year-values">
              <span>双低 {signed(row.strategy)}</span>
              <span>指数 {signed(row.index)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="cg-meta">逐年数字是更正前那次回测的。竖线是 0%，往右是赚、往左是亏。落后的两年：2018 年熊市、2023 年低价券信用事件多。2026 年只到 11 月 27 日，和指数相差不到 0.5 个百分点，算接近。</p>
    </figure>
  )
}

export function Closing() {
  return (
    <PlainFold id="cg-closing" title="最后说一句" plain="这条规则还在观察中，动手前先想想自己能亏多少。">
      <p className="cg-closing">
        这是一条有历史证据、但还在观察中的规则。我们从 2026 年 11 月底开始用新行情记一本模拟账（不是真下单），
        预计 2029 年 12 月第一次检验；结果不确定，就再记两年。动手之前，先想想自己能承受多少下跌。拿不准，可以先等等。
      </p>
    </PlainFold>
  )
}
