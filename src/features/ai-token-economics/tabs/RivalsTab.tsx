import React from 'react'
import TimeSeriesSection from '../TimeSeriesSection'
import { OPENROUTER, RAMP_MONTHLY, REVENUE, anthropicPassesOpenAI, monthlyAt } from '../series'
import { TabLink } from '../nav'
import { latestOf, pointsOf } from '../industry'
import type { Snapshot } from '../data'
import { Kpis, SourceDetails, pctSigned, yi } from '../parts'

const pct0 = (v: number) => `${v.toFixed(0)}%`
const pct1 = (v: number) => `${v.toFixed(1)}%`
const trillion = (v: number) => (v >= 1e12 ? `${(v / 1e12).toFixed(v >= 1e13 ? 1 : 2)} 万亿` : `${(v / 1e8).toFixed(0)} 亿`)
const usd = (v: number) => `$${v.toFixed(2)}`
const monthLabel = (m: string) => `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月`

const latestRev = (c: 'OpenAI' | 'Anthropic', metric = '年化收入') => REVENUE.points.filter(p => p.company === c && p.metric === metric).sort((a, b) => a.date.localeCompare(b.date)).pop()

/** Claude（Anthropic）与 OpenAI 两家闭源实验室的正面对比：企业付费、开发者渠道、消费端、编程产品、收入结构 */
export default function RivalsTab({ snapshot, history }: { snapshot: Snapshot; history: Snapshot[] }): JSX.Element {
  const months = RAMP_MONTHLY.months, mEnd = monthlyAt(months[months.length - 1])
  const pass = anthropicPassesOpenAI()
  const ant = latestRev('Anthropic')!, oai = latestRev('OpenAI')!
  const antQ = latestRev('Anthropic', '季度收入')!, oaiQ = latestRev('OpenAI', '季度收入')!
  const s = snapshot
  const orLast = OPENROUTER.authors[OPENROUTER.authors.length - 1]
  const orTotal = Object.values(orLast.tokens).reduce((a, b) => a + b, 0)
  const gpt = latestOf('ChatGPT', '周活'), gptPaid = latestOf('ChatGPT', '付费订阅'), ads = latestOf('ChatGPT', '广告年化收入')
  const codex = pointsOf('Codex', '周活'), cc = latestOf('Claude Code', '年化收入')
  const big = pointsOf('Anthropic', '年消费超 10 万美元客户'), payg = latestOf('Anthropic', '按量付费收入占比')
  const gem = latestOf('Gemini', '应用月活')

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-rivals">
        <h2 id="ate-rivals">Claude 与 OpenAI：企业样本偏向 Claude，消费端是 ChatGPT</h2>
        <p>两家都是闭源前沿实验室，但收入来自不同的地方。Anthropic 约八成收入按 Token 计费，主要卖给企业和开发者，编程（Claude Code）是最大的单一场景；OpenAI 的大头是 ChatGPT 订阅，消费者用户超过十亿，Codex 是它追赶编程市场的产品。把能对齐的数据放在一起，看 Token 需求在两家之间怎么分。</p>
        <Kpis label="两家对比关键数字" items={[
          { label: 'Ramp 企业支出份额', value: `${pct0(s.spendShare.anthropic.now * 100)} : ${pct0(s.spendShare.openai.now * 100)}`, sub: `Anthropic : OpenAI，${s.weekEnding} 当周` },
          { label: 'Ramp 企业采用率', value: mEnd ? `${pct1(mEnd.vendors.Anthropic ?? 0)} : ${pct1(mEnd.vendors.OpenAI ?? 0)}` : '—', sub: `Anthropic : OpenAI，${monthLabel(months[months.length - 1])}` },
          { label: 'Ramp 估算单价', value: `${usd(s.price.anthropic.now)} : ${usd(s.price.openai.now)}`, sub: `每百万 Token；4 周变化 ${pctSigned(s.price.anthropic.change)} : ${pctSigned(s.price.openai.change)}` },
          { label: '年化收入', value: `${yi(ant.valueB)} : ${yi(oai.valueB)}`, sub: `美元；${ant.date.slice(0, 7)} : ${oai.date.slice(0, 7)}，口径不同（见下）` },
          { label: 'OpenRouter 份额', value: `${pct0((orLast.tokens.anthropic ?? 0) / orTotal * 100)} : ${pct0((orLast.tokens.openai ?? 0) / orTotal * 100)}`, sub: `${orLast.week} 当周，开发者渠道` },
        ]} />

        <div className="ate-table-wrap">
          <table>
            <thead><tr><th>维度</th><th>Anthropic（Claude）</th><th>OpenAI（ChatGPT / Codex）</th></tr></thead>
            <tbody>
              <tr><th scope="row">收入结构</th><td>{payg ? `按量付费约占 ${payg.value}%（2026 年前九个月），订阅约两成` : '—'}</td><td>以 ChatGPT 订阅为主；广告业务年化约 {ads ? yi(ads.value) : '—'}美元（2026-12）</td></tr>
              <tr><th scope="row">最近一季收入</th><td>约 {yi(antQ.valueB)}美元（{antQ.date.slice(0, 7)} 季，招股书）</td><td>约 {yi(oaiQ.valueB)}美元（{oaiQ.date.slice(0, 7)} 季，报道）</td></tr>
              <tr><th scope="row">年化收入走势</th><td>{yi(ant.valueB)}美元（{ant.date}），2026 年下半年增速回落</td><td>{yi(oai.valueB)}美元（{oai.date}），9 月底以来持平</td></tr>
              <tr><th scope="row">消费端</th><td>不单独披露用户数</td><td>ChatGPT 周活约 {gpt ? (gpt.value / 100).toFixed(0) : '—'} 亿（{gpt?.date.slice(0, 7)}）；付费订阅超过 {gptPaid ? (gptPaid.value / 100).toFixed(0) : '—'} 亿（含企业席位，报道）</td></tr>
              <tr><th scope="row">编程产品</th><td>Claude Code 年化收入超过 {cc ? yi(cc.value) : '—'}美元（{cc?.date.slice(0, 7)}，之后无官方新数）</td><td>Codex 周活 {codex.map(c => `${c.value} 百万（${c.date.slice(0, 7)}）`).join(' → ')}</td></tr>
              <tr><th scope="row">大客户</th><td>{big.length === 2 ? `年消费超 10 万美元的客户约 ${big[1].value.toLocaleString('zh-CN')} 家，一年前约 ${big[0].value.toLocaleString('zh-CN')} 家` : '—'}</td><td>未披露可比数字</td></tr>
              <tr><th scope="row">企业采用（Ramp）</th><td>{pass ? `${monthLabel(pass)}起采用率超过 OpenAI` : ''}；支出份额 {pct0(s.spendShare.anthropic.now * 100)}</td><td>采用率 2025 年中以后停在四成上下；支出份额 {pct0(s.spendShare.openai.now * 100)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="ate-note">收入口径不同：Anthropic 按总额确认经 AWS、Google 云市场的销售，OpenAI 只确认分到的净额，直接比较会高估 Anthropic。Google（Gemini 应用月活约 {gem ? (gem.value / 100).toFixed(0) : '—'} 亿）是第三个对手，但不单独披露模型收入，Ramp 支出份额不到 2%。</p>
      </section>

      <TimeSeriesSection snapshots={history} groups={['rampVolume', 'rampShare', 'adoption']} heading="企业付费：Ramp 样本里两家怎么分" intro={false} />

      <section className="ate-section" aria-labelledby="ate-rivals-dev">
        <h2 id="ate-rivals-dev">开发者渠道与收入走势</h2>
        <p>开发者渠道（OpenRouter）里两家的绝对量都在涨，最新一周 Anthropic 约 {trillion(orLast.tokens.anthropic ?? 0)}、OpenAI 约 {trillion(orLast.tokens.openai ?? 0)}，但份额都被低价开源模型压到个位数，走势见 <TabLink tab="openrouter" section="ate-or-abs">OpenRouter 页签</TabLink>。两家的年化与季度收入走势、利润和算力承诺见 <TabLink tab="labs" section="ate-labs-growth">前沿实验室</TabLink>；两家的年化收入披露日期不同、收入口径不同（总额 / 净额），这里不比绝对规模。</p>
        <p>两家都在降价：Ramp 最新一期 OpenAI 估算单价 4 周 {pctSigned(s.price.openai.change)}，Anthropic {pctSigned(s.price.anthropic.change)}。OpenAI 降得更快，可能包含客户换用便宜型号。</p>
        <SourceDetails entities={['ChatGPT', 'Codex', 'Claude Code', 'Anthropic', 'Gemini']} title="产品与客户数字的出处" />
      </section>
    </>
  )
}
