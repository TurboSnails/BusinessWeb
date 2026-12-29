import { Details } from '../../../components/ui/Details'
import React, { useMemo } from 'react'
import TimeSeriesChart from '../TimeSeriesChart'
import { OPENROUTER } from '../series'
import { INDUSTRY_POINTS, annualizedGrowth, latestOf, pointsOf, toTrillionPerMonth, tokenVolumeSeries, yearMultiple } from '../industry'
import { TabLink } from '../nav'
import type { Snapshot } from '../data'
import { Kpis, SourceDetails, pctSigned, times } from '../parts'
import { TableWrap } from '../../../components/ui'

/** 万亿 / 月 → 读数 */
const tpm = (v: number) => v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} 千万亿` : v >= 10 ? `${v.toFixed(0)} 万亿` : `${v.toFixed(1)} 万亿`

const USER_ROWS: Array<{ entity: string; metric: string; label: string }> = [
  { entity: 'ChatGPT', metric: '周活', label: 'ChatGPT 周活' },
  { entity: 'Gemini', metric: '应用月活', label: 'Gemini 应用月活' },
  { entity: 'Meta AI', metric: '月活', label: 'Meta AI 月活' },
  { entity: '千问', metric: '月活', label: '千问消费端月活' },
  { entity: 'Grok', metric: '月活', label: '使用 Grok 功能的月活' },
  { entity: 'ChatGPT', metric: '付费订阅', label: 'ChatGPT 付费订阅（含企业席位）' },
  { entity: 'Microsoft', metric: 'M365 Copilot 付费席位', label: 'Microsoft 365 Copilot 付费席位' },
  { entity: 'Microsoft', metric: 'GitHub Copilot 用户', label: 'GitHub Copilot 用户' },
  { entity: 'Codex', metric: '周活', label: 'OpenAI Codex 周活' },
  { entity: 'Microsoft', metric: 'Foundry 客户', label: 'Microsoft Foundry 客户' },
]

export default function UsageTab({ history }: { history: Snapshot[] }): JSX.Element {
  const r0 = history[0], r1 = history[history.length - 1]
  const volume = useMemo(() => tokenVolumeSeries(OPENROUTER.totals), [])
  const g = pointsOf('Google', '每月处理 token（全部产品）')
  const gm12 = yearMultiple('Google', '每月处理 token（全部产品）')!, gNow = gm12.to, gYear = gm12.from, g0 = g[0]
  const api = pointsOf('Google', 'API 每分钟处理 token'), apiNow = api[api.length - 1], apiPrev = api[api.length - 2], api0 = api[0]
  const db = pointsOf('豆包', '日均 token'), dbNow = db[db.length - 1], db0 = db[0]
  const fw = pointsOf('Fireworks', '日处理 token'), fwNow = fw[fw.length - 1], fw0 = fw[0]
  const orLast = OPENROUTER.totals[OPENROUTER.totals.length - 1]
  const orYear = OPENROUTER.totals.find(r => r.week >= new Date(Date.parse(`${orLast.week}T00:00:00Z`) - 364 * 864e5).toISOString().slice(0, 10))
  const gpt = latestOf('ChatGPT', '周活')!, gem = latestOf('Gemini', '应用月活')!
  const win = (label: string, list: Array<{ date: string; value: number }>) => {
    const a = list[0], b = list[list.length - 1]
    return { label, from: a.date.slice(0, 7), to: b.date.slice(0, 7), multiple: b.value / a.value, annual: annualizedGrowth(a, b) }
  }
  const windows = [
    win('Google 全部产品（月）', g),
    win('Google API（每分钟）', api),
    win('字节豆包（日）', db),
    win('Fireworks（日）', fw),
    win('OpenRouter（周）', OPENROUTER.totals.filter((_, i, arr) => i === 0 || i === arr.length - 1).map(r => ({ date: r.week, value: r.tokens }))),
  ]

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-usage">
        <h2 id="ate-usage">Token 用量：每个能看到的窗口都在以每年数倍的速度涨</h2>
        <p>没有一个数能代表全市场的 Token 用量，只能从几个窗口拼：Google 自己的全部产品、Google 云上的 API、字节的豆包、OpenAI 的 API、独立推理平台 Fireworks、开发者中转平台 OpenRouter，以及 Ramp 上美国企业的付费记录。它们口径不同、不能相加。<b>大平台一年 5–7 倍、开源模型渠道一年几十倍{r1.tokenUsage < r0.tokenUsage ? '，但企业样本在减速' : ''}</b>：Ramp 四周用量增速从 {pctSigned(r0.tokenUsage)}（{r0.weekEnding}）变为 {pctSigned(r1.tokenUsage, 1)}（{r1.weekEnding}）。每个窗口最后一次披露的日期不同，不能把早先的高增长当作现在仍在加速。</p>
        <Kpis label="Token 用量关键数字" items={[
          { label: 'Google 全部产品', value: `${tpm(gNow.value)} / 月`, sub: `${gNow.date.slice(0, 7)} · 一年前 ${tpm(gYear.value)}（${times(gNow.value / gYear.value)}）` },
          { label: 'Google API', value: `${apiNow.value} 十亿 / 分钟`, sub: `${apiNow.date.slice(0, 7)} · 上季 ${apiPrev.value}（环比 +${Math.round((apiNow.value / apiPrev.value - 1) * 100)}%）` },
          { label: '字节豆包', value: `${dbNow.value} 万亿 / 天`, sub: `${dbNow.date.slice(0, 7)} · ${db0.date.slice(0, 7)} 为 ${db0.value} 万亿` },
          { label: 'Fireworks', value: `${fwNow.value} 万亿 / 天`, sub: `${fwNow.date.slice(0, 7)} · ${fw0.date.slice(0, 7)} 为 ${fw0.value} 万亿` },
          { label: 'OpenRouter', value: `${(orLast.tokens / 1e12).toFixed(0)} 万亿 / 周`, sub: orYear ? `${orLast.week} 当周 · 一年前 ${(orYear.tokens / 1e12).toFixed(1)} 万亿` : orLast.week },
          { label: 'ChatGPT 周活', value: `${(gpt.value / 100).toFixed(0)} 亿`, sub: gpt.date },
          { label: 'Gemini 月活', value: `${(gem.value / 100).toFixed(0)} 亿`, sub: gem.date },
        ]} />

        <TimeSeriesChart title="各方披露的 Token 处理量" unit="统一折算为每月（万亿 Token）" series={volume} format={tpm} log>
          <p>Google 全部产品每月处理的 Token 从 {g0.date.slice(0, 7)} 的 {tpm(g0.value)} 增到 {gYear.date.slice(0, 7)} 的 {tpm(gYear.value)}，再到 {gNow.date.slice(0, 7)} 的 {tpm(gNow.value)}，两年涨了三百多倍（中间 {g[2]?.date.slice(0, 7)} 电话会披露过 {g[2] && tpm(g[2].value)}）；它在 2026 年 5 月之后没再公布月量，但 Google 云 API 的每分钟处理量从 {api0.date.slice(0, 7)} 的 {api0.value} 十亿升到 {apiNow.date.slice(0, 7)} 的 {apiNow.value} 十亿，一个季度涨了 {Math.round((apiNow.value / apiPrev.value - 1) * 100)}%，没有放缓。豆包日均 Token 从 {db0.date.slice(0, 7)} 的 {db0.value} 万亿涨到 {dbNow.date.slice(0, 7)} 的 {dbNow.value} 万亿（9 个月 {times(dbNow.value / db0.value)}），按月折算已超过 Google 全部产品 2026 年 5 月的量。Fireworks 一家推理平台 2026 年 7 月的量（折合 {tpm(toTrillionPerMonth(fwNow.value, fwNow.unit) ?? 0)} / 月）与 OpenRouter 最近一周的折算月量（{tpm(orLast.tokens / 1e12 * 30 / 7)}）相当；OpenRouter 一年涨了{orYear ? ` ${times(orLast.tokens / orYear.tokens)}` : '几十倍'}，是所有窗口里最快的，主要是低价开源模型与智能体调用。</p>
          <p className="ate-note">折算：每天 × 30、每分钟 × 43,200；OpenRouter 用每周总量 × 30 ÷ 7。Google“全部产品”含搜索 AI 摘要、Gemini 应用、Workspace 与 API，API 只是其中一部分；豆包含字节内部产品调用；Fireworks 是某一天的处理量（公司口径）；OpenAI 只有 2026 年 3 月一次“每分钟 150 亿 Token”的 API 数字。各家 Token 的定义（是否含输入、缓存、推理中间步骤）也不一样，只能比方向，不能比份额。</p>
        </TimeSeriesChart>
        <TableWrap label="Token 用量窗口" className="ate-table-wrap">
          <table>
            <caption className="ate-caption">各窗口的增长（区间终点即最后一次披露；按时长折算成一年，只能看量级）</caption>
            <thead><tr><th>窗口</th><th>区间</th><th>倍数</th><th>折算年增速</th></tr></thead>
            <tbody>{windows.map(w => (
              <tr key={w.label}><th scope="row">{w.label}</th><td>{w.from} → {w.to}</td><td>{times(w.multiple)}</td><td>{w.annual !== undefined ? `+${Math.round(w.annual * 100)}%` : '—'}</td></tr>
            ))}</tbody>
          </table>
        </TableWrap>
      </section>

      <section className="ate-section" aria-labelledby="ate-users">
        <h2 id="ate-users">用户：基数已经很大，Token 增长不能只用用户数解释</h2>
        <Details foldId="users" className="ate-sources">
          <summary>各产品的用户、席位与客户数（周活、月活、席位、客户分开看）</summary>
        <TableWrap label="付费用户数据" className="ate-table-wrap">
          <table>
            <thead><tr><th>指标</th><th>最新</th><th>更早</th><th>出处</th></tr></thead>
            <tbody>{USER_ROWS.map(r => {
              const list = pointsOf(r.entity, r.metric, INDUSTRY_POINTS)
              if (!list.length) return null
              const now = list[list.length - 1], first = list.length > 1 ? list[0] : undefined
              const fmt = (v: number, unit: string) => unit.startsWith('百万') ? (v >= 100 ? `${(v / 100).toFixed(v % 100 ? 1 : 0)} 亿` : `${v} 百万`) : `${v.toLocaleString('zh-CN')} ${unit}`
              return <tr key={r.label}><th scope="row">{r.label}</th><td>{fmt(now.value, now.unit)}（{now.date.slice(0, 7)}）</td><td>{first ? `${fmt(first.value, first.unit)}（${first.date.slice(0, 7)}）` : '—'}</td><td><a href={now.url} target="_blank" rel="noopener noreferrer">{now.outlet.slice(0, 24) || '原文'}</a></td></tr>
            })}</tbody>
          </table>
        </TableWrap>
        </Details>
        <p>ChatGPT 周活约 {(gpt.value / 100).toFixed(0)} 亿、Gemini 月活约 {(gem.value / 100).toFixed(0)} 亿，Meta AI 2025 年就超过 10 亿月活。用户数仍在增长，但远慢于 Token 量；人均用量、推理模型和智能体各贡献多少，目前没有同口径数据可以拆。还要注意变现方式不同：消费端大多免费或包月，Google 搜索摘要与豆包含内部调用，OpenRouter 有用户自带密钥的流量，这些 Token 都不直接变成模型公司的按量收入。</p>
        <p className="ate-note">微软 2026 年 10 月起不再更新 Copilot 席位总数，也不再公布季度 Token 总量（最后一次是 2025 财年 Foundry 处理 500 万亿 Token），改为公布 Foundry 客户数（超过 12 万家）与“Foundry 收入同比三倍以上”。Codex 周活、ChatGPT 付费订阅为二手报道。</p>
      </section>

      <div className="ate-callout">
        <h3>两个连续样本另外成页</h3>
        <ul>
          <li><TabLink tab="openrouter">OpenRouter 开发者渠道</TabLink>：每周 Token、各开发商份额、中国与美国模型怎么分，2024 年起逐周。</li>
          <li><TabLink tab="rivals">Claude 与 OpenAI 对比</TabLink>：Ramp 企业样本的逐日用量、花费与份额，月度企业采用率，以及两家的产品与收入结构；Ramp 各期的用量、花费与单价走势在 <TabLink tab="price">价格与成本</TabLink>。</li>
        </ul>
      </div>
      <SourceDetails entities={['Google', '豆包', 'OpenAI', 'Microsoft', 'ChatGPT', 'Gemini', 'Meta AI', '千问', 'Grok', 'Codex']} />
    </>
  )
}
