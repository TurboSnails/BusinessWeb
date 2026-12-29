import { Details } from '../../../components/ui/Details'
import React, { useMemo } from 'react'
import TimeSeriesChart, { RANGES_LONG } from '../TimeSeriesChart'
import { OPENROUTER, OPENROUTER_META, openRouterMarkers, openRouterShareSeries, openRouterTotalSeries } from '../series'
import { authorLabel, authorMultiple, authorTokenSeries, byokShare, leaderRuns, originShareSeries, originShares } from '../openrouter'
import { Kpis, times } from '../parts'
import { TabLink } from '../nav'
import { TableWrap } from '../../../components/ui'

const trillion = (v: number) => (v >= 1e12 ? `${(v / 1e12).toFixed(v >= 1e14 ? 0 : v >= 1e13 ? 1 : 2)} 万亿` : `${(v / 1e8).toFixed(0)} 亿`)
const pct1 = (v: number) => `${v.toFixed(1)}%`
const DAY = 864e5

export default function OpenRouterTab(): JSX.Element {
  const totalS = useMemo(() => openRouterTotalSeries(), [])
  const shareS = useMemo(() => openRouterShareSeries(), [])
  const originS = useMemo(() => originShareSeries(), [])
  const absS = useMemo(() => authorTokenSeries([
    { key: 'anthropic', tone: 1 }, { key: 'openai', tone: 2 }, { key: 'google', tone: 3 },
    { key: 'deepseek', tone: 4 }, { key: 'tencent', tone: 8, hidden: true }, { key: 'x-ai', tone: 5, hidden: true },
  ]), [])
  const runs = useMemo(() => leaderRuns(), [])

  const T = OPENROUTER.totals, last = T[T.length - 1]
  const ago = (days: number) => T.find(r => r.week >= new Date(Date.parse(`${last.week}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10))
  const year = ago(364), half = ago(182)
  const origins = originShares(), oNow = origins[origins.length - 1]
  const oYear = origins.find(r => r.week >= (year?.week ?? ''))
  const lastAuthors = OPENROUTER.authors[OPENROUTER.authors.length - 1]
  const lastTotal = Object.values(lastAuthors.tokens).reduce((a, b) => a + b, 0)
  const authorShare = (key: string) => (lastAuthors.tokens[key] ?? 0) / lastTotal * 100
  const top = Object.entries(lastAuthors.tokens).filter(([k]) => k !== 'others').sort((a, b) => b[1] - a[1])
  const byok = byokShare()
  const antX = year ? authorMultiple('anthropic', year.week, lastAuthors.week) : undefined
  const oaiX = year ? authorMultiple('openai', year.week, lastAuthors.week) : undefined
  const recent = runs.filter(r => r.to >= '2025-01-01' && r.weeks >= 2)
  const blips = runs.filter(r => r.to >= '2025-01-01' && r.weeks < 2).length

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-or">
        <h2 id="ate-or">OpenRouter：开发者渠道里，中国开发商拿走了大部分用量</h2>
        <p>OpenRouter 是开发者用一个接口调用几百个模型的中转平台，按 Token 计费、公开每周排行。它看到的是对价格最敏感、换模型最快的那部分需求：独立开发者、智能体框架、编程工具的长尾用户。这里的格局和企业付费（Ramp 样本里 OpenAI + Anthropic 占九成以上支出，见<TabLink tab="rivals">Claude 与 OpenAI</TabLink>）几乎相反，所以单独成页。</p>
        <Kpis label="OpenRouter 关键数字" items={[
          { label: '每周 Token', value: trillion(last.tokens), sub: `${last.week} 当周` },
          { label: '一年增长', value: year ? times(last.tokens / year.tokens) : '—', sub: year ? `一年前 ${trillion(year.tokens)}（${year.week}）` : '' },
          { label: '半年增长', value: half ? times(last.tokens / half.tokens) : '—', sub: half ? `半年前 ${trillion(half.tokens)}` : '' },
          { label: '第一名', value: authorLabel(top[0][0]), sub: `份额 ${pct1(authorShare(top[0][0]))}` },
          { label: '中国开发商合计', value: pct1(oNow.china), sub: oYear ? `一年前 ${pct1(oYear.china)}` : '' },
          { label: '美国四家合计', value: pct1(oNow.usClosed), sub: oYear ? `一年前 ${pct1(oYear.usClosed)}` : '' },
        ]} />

        <div className="ate-callout">
          <h3>怎么读这个渠道</h3>
          <ul>
            <li><b>与价格敏感一致的线索</b>：价格明显更低的模型上线后，份额可以很快上升；领先者在小米、腾讯、DeepSeek 之间轮换，忠诚度很低。</li>
            <li><b>不代表收入</b>：Token 多不等于钱多。DeepSeek 最新一周占 {pct1(authorShare('deepseek'))}，Anthropic 占 {pct1(authorShare('anthropic'))}；“DeepSeek 在这里的收入可能不如 Anthropic”只是未经价格加权验证的推测。OpenRouter 自己 2026 年 5 月估值 13 亿美元，每月约 100 万亿 Token。</li>
            <li><b>和企业付费的分野</b>：企业付费（Ramp）仍集中在 OpenAI、Anthropic；开发者渠道的低价模型，与推理平台（Fireworks、Baseten）的开源模型需求是同一股力量。</li>
          </ul>
        </div>

        <TimeSeriesChart title="每周处理的 Token" unit="Token / 周" series={totalS} format={trillion} log markers={openRouterMarkers()} ranges={RANGES_LONG}>
          <p>{year && <>最新一周 {trillion(last.tokens)}，是一年前的 {times(last.tokens / year.tokens)}；</>}2026 年 3 月和 7–9 月是两段陡升，正好是小米、腾讯、DeepSeek 的新模型先后冲上第一名的时候（见下方轮换表）。对数坐标上没有变平的迹象。{byok && <>{byok.week} 当周约 {pct1(byok.share * 100)} 的量来自用户自带密钥（BYOK，用户付钱给模型公司，OpenRouter 只做转发）。</>}</p>
          <p className="ate-note">「换口径」线之前来自 2025 年上半年的旧版页面存档，比后来的版本低 2%–15%；「计入 BYOK」之后总量含自带密钥流量，虚线为不含的量。来源：<a href={OPENROUTER_META.sourceUrl} target="_blank" rel="noopener noreferrer">OpenRouter 排行榜</a>及网页存档。</p>
        </TimeSeriesChart>
      </section>

      <section className="ate-section" aria-labelledby="ate-or-origin">
        <h2 id="ate-or-origin">谁在拿份额：美国四家、中国开发商与欧美其他开发商</h2>
        <TimeSeriesChart title="按开发商来源分组的份额" unit="%，每周前 9 名按来源加总" series={originS} format={pct1} zero ranges={RANGES_LONG}>
          <p>2025 年上半年美国四家（Anthropic、OpenAI、Google、xAI，含其开放模型）合计占主要份额；{oYear && <>一年前（{oYear.week}）为 {pct1(oYear.usClosed)}，</>}最新一周为 {pct1(oNow.usClosed)}。中国开发商从零星上榜升到 {pct1(oNow.china)}。欧美其他开发商（Llama、Mistral 等）早期仍有可见份额，最新一周为 {pct1(oNow.openWest)}。</p>
          <p className="ate-note">每周只有前 9 名开发商的数，没进前 9 的都在「其他」里，所以各组是下限。分组按开发商归属划分，不按单个模型是否开放权重拆分（Google 的 Gemma 等开放模型也计入 Google）。</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="各开发商的份额" unit="%" series={shareS} format={pct1} zero ranges={RANGES_LONG}>
          <p>第一名换得很快，下表是每段的领先者。DeepSeek 最新一周占 {pct1(authorShare('deepseek'))}，靠的是 V4.1 Flash：在 Fireworks、Baseten 上每百万 Token 输入 0.30、输出 1.20 美元，约为 Claude Sonnet 5（2 / 10 美元）的七分之一到八分之一。</p>
          <p className="ate-note">不在当周前 9 名的画成缺口（不是 0）。2025-11-30 之前按周日起算，之后按周一起算。</p>
        </TimeSeriesChart>

        <Details foldId="leaders" className="ate-sources">
          <summary>每周第一名的轮换（{recent.length} 段）</summary>
          <TableWrap label="每周第一名轮换" className="ate-table-wrap">
            <table>
              <caption className="ate-caption">每周第一名的轮换（2025 年起，只列连续领先两周以上的，另有 {blips} 次只领先一周；不含「其他」）</caption>
              <thead><tr><th>开发商</th><th>领先区间</th><th>周数</th><th>最高份额</th></tr></thead>
              <tbody>{recent.map(r => (
                <tr key={`${r.key}${r.from}`}><th scope="row">{authorLabel(r.key)}</th><td>{r.from} 至 {r.to}</td><td>{r.weeks}</td><td>{pct1(r.peakShare)}</td></tr>
              ))}</tbody>
            </table>
          </TableWrap>
        </Details>
      </section>

      <section className="ate-section" aria-labelledby="ate-or-abs">
        <h2 id="ate-or-abs">份额下降不等于用量下降</h2>
        <TimeSeriesChart title="主要开发商每周 Token 量" unit="Token / 周" series={absS} format={trillion} log ranges={RANGES_LONG}>
          <p>Anthropic 和 OpenAI 的份额被挤到个位数，但绝对量仍在涨：{year && <>和一年前（{year.week}）比，Anthropic 每周 Token {antX ? `为当时的 ${times(antX)}` : '不可比（当时不在前 9）'}，OpenAI {oaiX ? `为 ${times(oaiX)}` : '不可比'}；</>}最新一周两家分别约 {trillion(lastAuthors.tokens.anthropic ?? 0)}、{trillion(lastAuthors.tokens.openai ?? 0)}。增量的大头被更便宜的模型拿走，这两家实验室在这个渠道里是“相对变小、绝对变大”。</p>
          <p className="ate-note">缺口表示那一周不在前 9 名。</p>
        </TimeSeriesChart>
        <details className="ate-sources">
          <summary>数据来源（{1 + OPENROUTER_META.api.length + OPENROUTER_META.archives.length} 条）</summary>
          <ul className="ate-src-list">
            <li>排行榜页面：<a href={OPENROUTER_META.sourceUrl} target="_blank" rel="noopener noreferrer">{OPENROUTER_META.sourceUrl}</a>（{OPENROUTER_META.retrievedAt} 取，每周一、四自动更新）</li>
            {OPENROUTER_META.api.map(u => <li key={u}>排行榜接口：<a href={u} target="_blank" rel="noopener noreferrer">{u.replace('https://openrouter.ai', '')}</a></li>)}
            {OPENROUTER_META.archives.map(u => <li key={u}>网页存档：<a href={u} target="_blank" rel="noopener noreferrer">{u.slice(28, 36)}</a></li>)}
          </ul>
        </details>
      </section>
    </>
  )
}
