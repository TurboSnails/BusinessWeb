import React, { useMemo } from 'react'
import TimeSeriesChart, { RANGES_LONG, type RangeOption } from './TimeSeriesChart'
import {
  EPOCH_META, OPENROUTER, OPENROUTER_META, RAMP_DAILY_META, RAMP_MONTHLY, REVENUE,
  adoptionSeries, aiShareOfSpendSeries, anthropicPassesOpenAI, epochGroup, epochSeries, monthlyAt, openRouterMarkers, openRouterShareSeries,
  openRouterSharesAt, openRouterTotalSeries, openRouterWeek, rampChange, rampDay, rampDays, rampPriceSeries, rampShareSeries, rampVolumeSpendSeries,
  rebase, revenueSeries, spendIntensitySeries, type TsSeries,
} from './series'
import type { Snapshot } from './data'

const pct0 = (v: number) => `${v.toFixed(0)}%`
const pct1 = (v: number) => `${v.toFixed(1)}%`
const usd2 = (v: number) => `$${v.toFixed(2)}`
const usdSmart = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}k` : v >= 10 ? `$${Number.isInteger(v) || v >= 100 ? v.toFixed(0) : v.toFixed(1)}` : v >= 1 ? `$${v.toFixed(Number.isInteger(v) ? 0 : 2)}` : `$${v.toFixed(v >= 0.1 ? 2 : 3)}`)
const idx = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}k` : v >= 10 ? v.toFixed(0) : v.toFixed(1))
const trillion = (v: number) => (v >= 1e12 ? `${(v / 1e12).toFixed(v >= 1e14 ? 0 : v >= 1e13 ? 1 : 2)} 万亿` : `${(v / 1e8).toFixed(0)} 亿`)
/** 十亿美元 → 「xx 亿」 */
const billion = (v: number) => { const y = v * 10; return `${y >= 100 ? y.toFixed(0) : y >= 10 ? y.toFixed(y % 1 ? 1 : 0) : y.toFixed(1)} 亿` }
const times = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1))
const monthLabel = (m: string) => `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月`

const RANGES_RAMP: RangeOption[] = [{ key: 'all', label: '全部', days: null }, { key: '1y', label: '近一年', days: 365 }, { key: '6m', label: '近半年', days: 183 }, { key: '3m', label: '近三个月', days: 92 }]

/** 用量 / 花费指数：以所选区间第一天为 100 */
const rebaseAll = (series: TsSeries[], from: string | null): TsSeries[] => series.map(s => ({ ...s, points: rebase(s.points, from ?? undefined) }))

/** ramp = 三张 Ramp 逐日图；rampVolume / rampPrice / rampShare 可单取一张 */
export type TsGroup = 'ramp' | 'rampVolume' | 'rampPrice' | 'rampShare' | 'adoption' | 'openrouter' | 'epoch' | 'revenue'
const ALL_GROUPS: TsGroup[] = ['ramp', 'adoption', 'openrouter', 'epoch', 'revenue']

/** groups 决定显示哪几组图（页签各取所需）；intro 为 false 时不显示开头说明与标题 */
export default function TimeSeriesSection({ snapshots, groups = ALL_GROUPS, heading = '时间序列：需求、价格、份额怎么一起变', intro = true }: { snapshots: Snapshot[]; groups?: TsGroup[]; heading?: string; intro?: boolean }): JSX.Element {
  const show = (g: TsGroup) => groups.includes(g) || (g.startsWith('ramp') && g !== 'ramp' && groups.includes('ramp'))
  const headingId = `ate-ts-${groups.join('-')}`
  const anyRamp = show('rampVolume') || show('rampPrice') || show('rampShare')
  const days = useMemo(() => rampDays(), [])
  const volume = useMemo(() => rampVolumeSpendSeries(days), [days])
  const prices = useMemo(() => rampPriceSeries(snapshots, days), [snapshots, days])
  const shares = useMemo(() => rampShareSeries(days), [days])
  const adoption = useMemo(() => adoptionSeries(), [])
  const intensity = useMemo(() => spendIntensitySeries(), [])
  const aiShare = useMemo(() => aiShareOfSpendSeries(), [])
  const orTotal = useMemo(() => openRouterTotalSeries(), [])
  const orShare = useMemo(() => openRouterShareSeries(), [])
  const epoch = useMemo(() => epochSeries(), [])
  const revenue = useMemo(() => revenueSeries('年化收入'), [])
  const quarterly = useMemo(() => revenueSeries('季度收入'), [])

  // 图注里的数字
  const [d0, d1] = RAMP_DAILY_META.coverage
  const yoyFrom = `${Number(d1.slice(0, 4)) - 1}${d1.slice(4)}`
  const yoy = rampChange(yoyFrom, d1, days)
  const feb = rampDay('2025-02-01', days), end = rampDay(d1, days)
  const latestSnap = snapshots[snapshots.length - 1]
  const firstSpend = rampDay('2025-01-31', days), lastSpend = end
  const months = RAMP_MONTHLY.months
  const m0 = monthlyAt(months[0]), mJan25 = monthlyAt('2025-01-01'), mEnd = monthlyAt(months[months.length - 1])
  const pass = anthropicPassesOpenAI()
  const orFirst = OPENROUTER.totals[0], orLast = OPENROUTER.totals[OPENROUTER.totals.length - 1]
  const orYearAgo = openRouterWeek(new Date(Date.parse(`${orLast.week}T00:00:00Z`) - 364 * 864e5).toISOString().slice(0, 10))
  const orShareLast = openRouterSharesAt(OPENROUTER.authors[OPENROUTER.authors.length - 1].week)
  const shareOf = (key: string) => orShareLast.find(s => s.key === key)?.share
  const gpt4 = epochGroup('MMLU', 'GPT-4-0314')
  const gpt4First = gpt4?.points[0], gpt4Last = gpt4?.points[gpt4.points.length - 1]
  const rev = REVENUE.points
  const revAt = (c: 'OpenAI' | 'Anthropic', metric: string, date?: string) => rev.filter(p => p.company === c && p.metric === metric && (!date || p.date === date)).sort((a, b) => a.date.localeCompare(b.date)).pop()
  const ant = revAt('Anthropic', '年化收入'), oai = revAt('OpenAI', '年化收入')
  const ant25 = revAt('Anthropic', '年化收入', '2025-01-01'), oai24 = revAt('OpenAI', '年化收入', '2024-12-31')
  const antQ = revAt('Anthropic', '季度收入'), oaiQ = revAt('OpenAI', '季度收入')

  return (
    <section className="ate-section" aria-labelledby={heading ? headingId : undefined}>
      {heading && <h2 id={headingId}>{heading}</h2>}
      {intro && <p className="ate-ts-intro">下面把能找到的连续数据放在一起看：Ramp 企业样本的逐日用量、花费与单价（{d0} 至 {d1}），Ramp 月度企业采用率（{months[0].slice(0, 7)} 起），OpenRouter 每周处理的 Token（{orFirst.week} 起），Epoch AI 整理的「同等能力最低价格」，以及有公开出处的收入数字。图上可以悬停或点按看某一天的数值与来源，用方向键逐点移动；缺数据的时段留空，不做插值。</p>}

      {anyRamp && <div className="ate-ts-group">
        {show('ramp') && <h3>Ramp 样本：用量涨得比花费快，差的就是单价</h3>}
        {show('rampVolume') && <TimeSeriesChart title="Token 用量与花费（OpenAI + Anthropic）" unit="以所选区间第一天为 100，7 日合计" series={volume} format={idx} log ranges={RANGES_RAMP} defaultRange="1y" transform={rebaseAll}>
          <p>两条线从同一点出发：用量线高于花费线，说明平均单价比起点低；两线重合，说明单价没变。近一年里，2025 年 10 月到 2026 年 7 月两条线几乎重合，单价在 1 美元上下来回，用量和花费一起涨；8 月起用量明显跑到花费上方，单价{end?.price && <>降到 {d1} 的 {usd2(end.price)}</>}。{yoy && <>截至 {d1} 的一整年，两家合计 Token 用量约为一年前的 {times(yoy.tokens)} 倍，花费约 {times(yoy.cost)} 倍，平均单价 {(yoy.price * 100).toFixed(0)}%：花费仍在涨，这个样本里需求增长盖过了降价，但降价集中在最近三个月。</>}</p>
          <p className="ate-note">样本是接入 Ramp Token 支出管理产品的企业，新客户接入会同时抬高两条线，绝对增幅不全是需求增长（2025 年初样本很小，每周花费只有几万美元，以那时为 100 会夸大增幅，所以默认显示近一年）；两线之间的差距不受这一点影响。花费按 API 标价折算，不一定是实际账单。数据来自 Ramp 页面在 2026-09 至 10 月间内嵌的逐日数据（<a href={RAMP_DAILY_META.archive} target="_blank" rel="noopener noreferrer">网页存档</a>），之后 Ramp 撤下了这张图，所以只到 {d1}。</p>
        </TimeSeriesChart>}

        {show('rampPrice') && <TimeSeriesChart title="每百万 Token 平均价格" unit="美元，花费 ÷ 用量，7 日合计" series={prices} format={usd2} ranges={RANGES_RAMP}>
          <p>{feb?.price && end?.price && <>两家综合价从 2025 年 2 月初的 {usd2(feb.price)} 降到 {d1} 的 {usd2(end.price)}</>}{latestSnap && <>，Tokenomics 表最新一期（{latestSnap.weekEnding} 当周，空心点）为 {usd2(latestSnap.price.combined.now)}</>}。除 2026 年 6 月底的两天外，OpenAI 的单价都低于 Anthropic；Anthropic 的单价 2025 年上半年在 2.4 美元上下，之后逐级下移，到 {d1} 为 {end?.anthropic ? usd2(end.anthropic) : '—'}。</p>
          <p className="ate-note">这是客户实际用量加权的平均价，含客户换用便宜型号、缓存折扣等效应，不是官方标价。逐日线与 Tokenomics 表口径一致（已核对 2026-09-13、10-11 两期到分）；空心点在 2026-10-11 之后补上表里各期的数字。</p>
        </TimeSeriesChart>}

        {show('rampShare') && <TimeSeriesChart title="Anthropic 在两家中的份额" unit="%，7 日合计" series={shares} format={pct0} zero ranges={RANGES_RAMP}>
          <p>{firstSpend?.anthropicSpendShare && lastSpend?.anthropicSpendShare && <>Anthropic 在 OpenAI + Anthropic 两家中的花费份额从 2025 年 1 月底的 {pct0(firstSpend.anthropicSpendShare * 100)} 升到 {d1} 的 {pct0(lastSpend.anthropicSpendShare * 100)}。</>}用量份额（虚线）始终低于花费份额，因为它每百万 Token 更贵。</p>
          <p className="ate-note">只比两家，不含 Google、xAI 等（它们在 Ramp 样本里合计只占几个百分点的支出）。</p>
        </TimeSeriesChart>}
      </div>}

      {show('adoption') && <div className="ate-ts-group">
        <h3>Ramp 企业采用率：付费用 AI 的企业越来越多（月度）</h3>
        <TimeSeriesChart title="为 AI 付费的企业占比" unit="%，Ramp 上的美国企业" series={adoption} format={pct0} zero ranges={RANGES_LONG}>
          <p>{m0?.adoption && mEnd?.adoption && <>为 AI 产品付费的企业占比从 {monthLabel(months[0])} 的 {pct1(m0.adoption)} 升到 {monthLabel(months[months.length - 1])} 的 {pct1(mEnd.adoption)}。</>}{mJan25?.vendors.Anthropic != null && mEnd?.vendors.Anthropic != null && mEnd.vendors.OpenAI != null && <>OpenAI 的采用率 2025 年中以后停在 40% 上下（最新 {pct1(mEnd.vendors.OpenAI)}），Anthropic 从 2025 年 1 月的 {pct1(mJan25.vendors.Anthropic)} 升到 {pct1(mEnd.vendors.Anthropic)}{pass && <>，{monthLabel(pass)}起超过 OpenAI</>}。</>}</p>
          <p className="ate-note">样本是 Ramp 上 8.5 万多家企业的公司卡与账单支付，不是美国企业的随机样本；Ramp 每月会修订旧月份，这里存的是 {RAMP_MONTHLY.meta.retrievedAt} 取到的最新一版。</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="付费企业每名员工每月的 AI 支出" unit="美元" series={intensity} format={usdSmart} log ranges={RANGES_LONG}>
          <p>{m0?.median && mEnd?.median && m0.top1 && mEnd.top1 && <>中位数从 {usd2(m0.median)} 升到 {usd2(mEnd.median)}，支出最高 1% 企业的中位数从 {usdSmart(m0.top1)} 升到 {usdSmart(mEnd.top1)}（{monthLabel(months[0])} 至 {monthLabel(months[months.length - 1])}）。2025 年以前中位数几乎不动，头部企业却涨了几倍：先是少数企业重度使用；2026 年起三条线都明显变陡，普通企业也开始多花钱。</>}</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="AI 占企业非薪酬支出的比例" unit="%" series={aiShare} format={v => `${v.toFixed(1)}%`} zero ranges={RANGES_LONG}>
          <p>{m0?.share && mEnd?.share && <>从 {monthLabel(months[0])} 的 {v2(m0.share)} 升到 {monthLabel(months[months.length - 1])} 的 {v2(mEnd.share)}。</>}单月会跳动，看趋势要看几个月的走向。</p>
        </TimeSeriesChart>
      </div>}

      {show('openrouter') && <div className="ate-ts-group">
        <h3>OpenRouter：开放渠道里，便宜模型拿走了大部分用量（周度）</h3>
        <TimeSeriesChart title="OpenRouter 每周处理的 Token" unit="Token / 周" series={orTotal} format={trillion} log markers={openRouterMarkers()} ranges={RANGES_LONG}>
          <p>每周 Token 从 {orFirst.week} 当周的 {trillion(orFirst.tokens)} 增到 {orLast.week} 当周的 {trillion(orLast.tokens)}{orYearAgo && <>，约为一年前同期（{orYearAgo.week} 当周）的 {times(orLast.tokens / orYearAgo.tokens)} 倍</>}。对数坐标上大体是一条向上的直线，即每半年增长几倍，没有放缓的迹象。</p>
          <p className="ate-note">OpenRouter 是开发者调用多家模型的中转平台，偏向低价和开源模型，不代表全市场，也不含 OpenAI、Anthropic 自家渠道。「换口径」线之前的数来自 2025 年上半年的旧版页面存档，同一周比后来的版本低 2%–15%；「计入 BYOK」线之后总量含用户自带密钥的流量，虚线是不含这部分的数。每周数据由接口取最近一年，更早的来自<a href={OPENROUTER_META.sourceUrl} target="_blank" rel="noopener noreferrer">排行榜页面</a>的网页存档。</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="各开发商占 OpenRouter 每周 Token 的份额" unit="%" series={orShare} format={pct0} zero ranges={RANGES_LONG}>
          <p>份额变化很快：2025 年初 Anthropic 一度占一半以上，2026 年 10 月以来 DeepSeek 升到三成以上{shareOf('deepseek') !== undefined && <>（最新一周 {pct0(shareOf('deepseek')!)}）</>}，腾讯、智谱等也进入前列；{shareOf('openai') !== undefined && shareOf('anthropic') !== undefined && <>OpenAI 与 Anthropic 最新一周各只占 {pct0(shareOf('openai')!)}、{pct0(shareOf('anthropic')!)}</>}。而在 Ramp 企业样本里，这两家合计占九成以上的 Token 支出——低价模型拿走的主要是开发者渠道的量，企业付费仍集中在两家。</p>
          <p className="ate-note">每周只有前 9 名的数，某开发商不在前 9 名的周画成缺口（不是 0）。2025-11-30 之前按周日起算，之后按周一起算。</p>
        </TimeSeriesChart>
      </div>}

      {show('epoch') && <div className="ate-ts-group">
        <h3>同样的能力越来越便宜（Epoch AI）</h3>
        <TimeSeriesChart title="达到固定能力所需的最低价格" unit="美元 / 百万 Token，输入输出 3:1 加权" series={epoch} format={usdSmart} log>
          <p>{gpt4First && gpt4Last && <>在常识问答（MMLU）上达到 GPT-4 首发水平的最便宜模型，价格从 {gpt4First.date.slice(0, 7)} 的 {usdSmart(gpt4First.price)} 降到 {gpt4Last.date.slice(0, 7)} 的 {usdSmart(gpt4Last.price)}（{gpt4Last.model}），约为原来的 1/{Math.round(gpt4First.price / gpt4Last.price)}。</>}每一级台阶是一个更便宜的新模型达到门槛；不同任务降得快慢差很多。</p>
          <p className="ate-note">Epoch AI 的数据只到 2025 年 2 月，之后的价格看本页开头 Ramp 的单价线。来源：<a href={EPOCH_META.sourceUrl} target="_blank" rel="noopener noreferrer">Epoch AI</a>（CC BY）。</p>
        </TimeSeriesChart>
      </div>}

      {show('revenue') && rev.length > 0 && <div className="ate-ts-group">
        <h3>收入：用量增长有没有变成收入</h3>
        <TimeSeriesChart title="OpenAI 与 Anthropic 的年化收入" unit="美元" series={revenue} format={billion} log>
          <p>{ant && ant25 && oai && oai24 && <>Anthropic 的年化收入从 2025 年初约 {billion(ant25.valueB)}美元升到 {ant.date.slice(0, 7)} 的约 {billion(ant.valueB)}美元；OpenAI 从 2024 年底约 {billion(oai24.valueB)}美元升到 {oai.date.slice(0, 7)} 的约 {billion(oai.valueB)}美元（按其净额口径）。</>}Anthropic 一路上升、2026 年 7 月后变缓；OpenAI 2026 年 10 月后的两次披露持平（报道，OpenAI 有异议）。两家口径不同（总额 / 净额）、披露日期也不同，只看各自走势，不比绝对规模。</p>
          <p className="ate-note">年化收入（run-rate）是把近一个月或 28 天的收入外推到一年，不是会计年度收入（Anthropic 2025 年底年化约 90 亿美元，招股书里 2025 全年收入 45.9 亿）。Anthropic 按总额、OpenAI 按净额确认经云平台的销售，直接比较会高估 Anthropic；有媒体按 Anthropic 口径把 OpenAI 9 月底的年化收入换算为近 700 亿，未画入。点之间的连线只为看走向，两点之间没有数据；相隔超过 8 个月的点不连线。</p>
        </TimeSeriesChart>
        <TimeSeriesChart title="季度收入（会计口径）" unit="美元" series={quarterly} format={billion} log>
          <p>{antQ && oaiQ && <>有出处的最近一季（{antQ.date.slice(0, 7)} 止）：Anthropic 约 {billion(antQ.valueB)}美元，OpenAI 约 {billion(oaiQ.valueB)}美元。</>}缺的季度没有可靠来源，留空。</p>
        </TimeSeriesChart>
        <details>
          <summary>收入数字的出处（{rev.length} 条）</summary>
          <ul className="ate-src-list">{[...rev].sort((a, b) => a.company.localeCompare(b.company) || a.metric.localeCompare(b.metric) || a.date.localeCompare(b.date)).map(p => (
            <li key={`${p.company}${p.metric}${p.date}`}>{p.company} · {p.metric} · {p.date}：约 {billion(p.valueB)}美元，{p.outlet}（{p.sourceType}）{p.note && `，${p.note}`} · <a href={p.url} target="_blank" rel="noopener noreferrer">原文</a></li>
          ))}</ul>
        </details>
      </div>}
    </section>
  )
}

function v2(v: number): string { return `${v.toFixed(2)}%` }
