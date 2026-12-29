import { Details } from '../../../components/ui/Details'
import React, { useMemo } from 'react'
import TimeSeriesChart from '../TimeSeriesChart'
import { FUNDING, INDUSTRY_POINTS, industrySeries, latestOf, pointsOf, yoyOf } from '../industry'
import { CommentaryList, Kpis, SourceDetails, pctSigned, yi } from '../parts'
import { TableWrap } from '../../../components/ui'

const pct0 = (v: number) => `${v.toFixed(0)}%`
const pct1 = (v: number) => `${v.toFixed(1)}%`
const bn = (v: number) => yi(v)

export default function DataPlatformTab(): JSX.Element {
  const growth = useMemo(() => industrySeries([
    { entity: 'Snowflake', metric: '产品收入', label: 'Snowflake 产品收入（季度同比）', tone: 4 },
    { entity: 'Databricks', metric: '收入年化', label: 'Databricks 年化收入（披露的同比）', tone: 1 },
  ], { as: 'yoy', gapDays: 400 }), [])
  const margin = useMemo(() => industrySeries([
    { entity: 'Snowflake', metric: '产品毛利率', label: '产品毛利率（非 GAAP）', tone: 4 },
    { entity: 'Snowflake', metric: '净收入留存率', label: '净收入留存率', tone: 2 },
  ]), [])
  const scale = useMemo(() => industrySeries([
    { entity: 'Databricks', metric: '收入年化', label: 'Databricks 年化收入', tone: 1 },
    { entity: 'Databricks', metric: 'AI 产品年化', label: 'Databricks AI 产品年化', tone: 1, dashed: true },
  ], { gapDays: 800 }).concat([{
    key: 'snow-annual', label: 'Snowflake 产品收入 × 4', tone: 4, source: '季度产品收入 × 4（可复算）', gapDays: 120,
    points: pointsOf('Snowflake', '产品收入').map(p => ({ t: p.date, v: p.value * 4, note: `${p.period} 季度 ${yi(p.value)}美元 × 4` })),
  }]), [])

  const snow = latestOf('Snowflake', '产品收入')!
  const snowList = pointsOf('Snowflake', '产品收入')
  const snowLow = snowList.reduce((a, b) => ((yoyOf(b) ?? 1) < (yoyOf(a) ?? 1) ? b : a))
  const nrrList = pointsOf('Snowflake', '净收入留存率')
  const nrr = latestOf('Snowflake', '净收入留存率')!
  const nrrLow = nrrList.reduce((a, b) => b.value < a.value ? b : a)
  const gm = pointsOf('Snowflake', '产品毛利率'), gmNow = gm[gm.length - 1], gmYear = gm[gm.length - 5]
  const guides = pointsOf('Snowflake', 'FY27 产品收入指引', INDUSTRY_POINTS, { guidance: true })
  const g0 = guides[0], gLast = guides[guides.length - 1]
  const rpo = latestOf('Snowflake', 'RPO')!
  const dbx = latestOf('Databricks', '收入年化')!, dbxAi = latestOf('Databricks', 'AI 产品年化')!
  const dbxPoints = pointsOf('Databricks', '收入年化')
  const dbxFirst = dbxPoints[0]
  const dbxYoyFirst = dbxPoints.find(p => p.date >= '2025-01-01' && p.yoy !== undefined) ?? dbxFirst
  const dbxAiTotal = dbxPoints.find(p => p.date === dbxAi.date)
  const dbxAiShare = dbxAiTotal && dbxAiTotal.value > 0 ? dbxAi.value / dbxAiTotal.value * 100 : undefined
  const snowAnnual = snow.value * 4
  const scaleGap = Math.abs(dbx.value - snowAnnual) / Math.min(dbx.value, snowAnnual) * 100
  const scaleLeader = dbx.value >= snowAnnual ? 'Databricks' : 'Snowflake'
  const dbxVal = FUNDING.filter(f => f.entity === 'Databricks').sort((a, b) => a.date.localeCompare(b.date))
  const dbxValLast = dbxVal[dbxVal.length - 1]
  const dbxMillion = latestOf('Databricks', '年付超百万美元客户')!
  const snowMillion = latestOf('Snowflake', '年付超百万美元客户')!

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-data">
        <h2 id="ate-data">数据平台：AI 工作负载开始拉动企业数据消费</h2>
        <p>模型要用企业自己的数据才能落地，所以 Token 需求会沿着“检索、清洗、调模型、存结果”流进数据平台。Databricks 和 Snowflake 是检验这条传导是否发生的两个窗口：两家都按用量收费，AI 带来的消费会直接体现在收入增速上。结论是<b>已经发生</b>：Snowflake 产品收入增速连续四个季度回升，Databricks 披露的同比增速下限从 {pct0((dbxYoyFirst.yoy ?? 0) * 100)} 上移到 {pct0((dbx.yoy ?? 0) * 100)}。Snowflake 同时披露 AI 工作负载的贡献利润率较低，产品毛利率有所下降。</p>
        <Kpis label="数据平台关键数字" items={[
          { label: 'Snowflake 产品收入', value: pctSigned(yoyOf(snow)), sub: `${snow.period}（截至 ${snow.date}）· ${yi(snow.value)}美元` },
          { label: 'Snowflake 净收入留存', value: pct0(nrr.value), sub: '老客户一年后多花的比例' },
          { label: 'Snowflake 产品毛利率', value: pct1(gmNow.value), sub: `一年前 ${pct1(gmYear.value)}` },
          { label: 'Databricks 年化收入', value: `${yi(dbx.value)}美元`, sub: `${dbx.date.slice(0, 7)} · 同比 ${pctSigned(dbx.yoy)} 以上` },
          { label: 'Databricks AI 产品', value: `${yi(dbxAi.value)}美元`, sub: `${dbxAi.date.slice(0, 7)} 年化` },
          { label: 'Databricks 估值', value: `${yi(dbxValLast.postMoneyB ?? 0)}美元`, sub: `${dbxValLast.date.slice(0, 7)} · ${dbxValLast.round}` },
        ]} />

        <TimeSeriesChart title="收入增速：Snowflake 回升，Databricks 披露下限上移" unit="同比，%" series={growth} format={pct0} zero>
          <p>Snowflake 产品收入同比在 {snowLow.period} 降到 {pctSigned(yoyOf(snowLow))} 的低点，之后波动回升，最近四个季度连续加速，到 {snow.period} 的 {pctSigned(yoyOf(snow))}。老客户扩张（净收入留存率回升）是原因之一：净收入留存率从 {nrrLow.date.slice(0, 7)} 的 {pct0(nrrLow.value)} 回到 {pct0(nrr.value)}。Databricks 披露的增速下限从 {dbxYoyFirst.date.slice(0, 7)} 的 {pct0((dbxYoyFirst.yoy ?? 0) * 100)} 上移到 {dbx.date.slice(0, 7)} 的 {pct0((dbx.yoy ?? 0) * 100)}。</p>
          <p className="ate-note">Databricks 未上市，年化收入与增速来自融资公告和管理层访谈，是“超过 X”的下限；各次披露不是连续序列，点与点之间相隔几个月。Snowflake 财年截至 1 月，按季末日画在日历时间上。</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="规模：Databricks 与 Snowflake 已接近" unit="美元" series={scale} format={bn} log>
          <p>Databricks 年化收入从 {dbxFirst.date.slice(0, 7)} 的 {yi(dbxFirst.value)}美元增到 {dbx.date.slice(0, 7)} 的 {yi(dbx.value)}美元；Snowflake 最新一季产品收入乘 4 约 {yi(snowAnnual)}美元。按这两个最新点比较，{scaleLeader} 较高 {pct1(scaleGap)}，但两者时点不同，只能说明规模接近，不能据此判断同期谁更大。Databricks 的 AI 产品年化 {yi(dbxAi.value)}美元（{dbxAi.date.slice(0, 7)}）{dbxAiShare !== undefined && dbxAiTotal && <>，按同日总年化收入 {yi(dbxAiTotal.value)}美元计算，占比约 {pct0(dbxAiShare)}</>}；之后公司没再公布 AI 产品合计，只单独公布数据仓库（年化 15 亿美元）与 Lakebase（年化 1 亿美元）等子项。</p>
          <p className="ate-note">Snowflake 乘 4 只是为了在同一刻度上比较规模，不是公司口径的年化收入；Databricks 估值 {dbxVal.map(v => `${v.date.slice(0, 7)} ${yi(v.postMoneyB ?? 0)}`).join(' → ')} 美元。</p>
        </TimeSeriesChart>
      </section>

      <section className="ate-section" aria-labelledby="ate-data-margin">
        <h2 id="ate-data-margin">AI 带来的消费，毛利更薄</h2>
        <TimeSeriesChart title="Snowflake：留存率回升，毛利率下滑" unit="%" series={margin} format={pct1}>
          <p>非 GAAP 产品毛利率过去两年稳定在 76% 左右，{gmNow.date.slice(0, 7)} 一季降到 {pct1(gmNow.value)}；公司把全年指引从 76% 下调到 73.5%，财务长直接说 AI 工作负载的贡献利润率更低。Snowflake 在平台里替客户调用 Anthropic、OpenAI 的模型，需要向模型公司支付 Token 成本；这与毛利率下滑一致，但公开披露不足以量化成本转嫁比例。</p>
          <p>对 Snowflake 可以作出一个限定推断：AI 相关收入里可能包含较多过手的模型调用成本，所以收入增长不一定同步转化为毛利。这个推断只针对 Snowflake，不能推广到所有数据平台或推理平台。</p>
        </TimeSeriesChart>
        <Details foldId="guidance" className="ate-sources">
          <summary>Snowflake 2027 财年产品收入指引上调记录（{guides.length} 个时点）</summary>
          <TableWrap label="数据平台收入指引" className="ate-table-wrap">
            <table>
              <caption className="ate-caption">Snowflake 2027 财年产品收入指引一路上调（十亿美元）</caption>
              <thead><tr><th>给出时点</th><th>全年指引</th></tr></thead>
              <tbody>{guides.map(g => <tr key={g.date}><th scope="row">{g.date}（{g.note?.split('；')[0]}）</th><td>{yi(g.value)}美元</td></tr>)}</tbody>
            </table>
          </TableWrap>
          {g0 && gLast && <p>年初指引 {yi(g0.value)}美元，三次上调到 {yi(gLast.value)}美元，累计多出约 {yi(gLast.value - g0.value)}；剩余履约义务 {yi(rpo.value)}美元，同比 {pctSigned(rpo.yoy)}（一季度为 +38%，增速放缓的原因公司没有解释）。</p>}
        </Details>
      </section>

      <section className="ate-section" aria-labelledby="ate-data-ai">
        <h2 id="ate-data-ai">AI 采用与补充指标</h2>
        <p>Snowflake 的 AI 功能使用账户继续增加，Databricks 也披露了 Lakebase 与数据仓库等产品的年化收入；这些指标的定义并不完全一致，明细保留原始口径。</p>
        <Details foldId="adoption" className="ate-sources">
          <summary>AI 收入与采用、模型合作及大客户明细</summary>
          <TableWrap label="AI 采用补充指标" className="ate-table-wrap">
            <table>
              <thead><tr><th>指标</th><th>Snowflake</th><th>Databricks</th></tr></thead>
              <tbody>
                <tr><th scope="row">AI 收入</th><td>2025 年 12 月 AI 收入年化达 1 亿美元（提前一个季度），之后不再公布金额</td><td>AI 产品年化 10 亿（2025-09）→ {yi(dbxAi.value)}美元（{dbxAi.date.slice(0, 7)}）</td></tr>
                <tr><th scope="row">AI 采用</th><td>使用 AI 功能的账户 9,100（2026-01）→ 13,600（2026-04）；CoWork 账户 8,500，本季新增 2,700 多；32% 的用户在用 Cortex Code</td><td>Lakebase（面向 AI 应用的数据库）年化 1 亿美元；数据仓库年化 15 亿、同比翻倍以上</td></tr>
                <tr><th scope="row">大客户</th><td>年付超百万美元客户 {snowMillion.value} 家（{snowMillion.period}）</td><td>年付超百万美元客户 {dbxMillion.value} 家以上（{dbxMillion.date.slice(0, 7)}）</td></tr>
                <tr><th scope="row">模型合作</th><td>Anthropic 2 亿美元（2025-12）、OpenAI 2 亿美元（2026-02），均为多年期</td><td>OpenAI 保底至少 1 亿美元、Anthropic 五年期约 1 亿美元（媒体报道），Google Gemini 未披露金额</td></tr>
              </tbody>
            </table>
          </TableWrap>
          <p className="ate-note">Snowflake 的 AI 账户数在不同季度换过叫法（Snowflake Intelligence 改名 CoWork 等），不是同一口径的连续序列。Databricks 的毛利率与自由现金流金额从未公布。</p>
        </Details>
        <CommentaryList entities={['Snowflake', 'Databricks']} limit={9} />
        <SourceDetails entities={['Snowflake', 'Databricks']} />
      </section>
    </>
  )
}
