import { Details } from '../../../components/ui/Details'
import React, { useMemo } from 'react'
import TimeSeriesChart from '../TimeSeriesChart'
import { CAPEX_COMPANIES as CAPEX, INDUSTRY_POINTS, capexSum, industrySeries, latestOf, pointNear, pointsOf, yoyOf, type IndustryPoint } from '../industry'
import { CommentaryList, Kpis, SourceDetails, pctSigned, yi } from '../parts'
import { TabLink } from '../nav'
import { TableWrap } from '../../../components/ui'

const pct0 = (v: number) => `${v.toFixed(0)}%`
const bn = (v: number) => `${yi(v)}`

/** 最新一季三大云的收入同比增量（十亿美元）：AWS、Google Cloud 用分部收入，Azure 只有 2026Q3 起的美元收入，用公司披露的上年同期数 */
function increment(e: string, points = INDUSTRY_POINTS): { now: IndustryPoint; delta: number } | undefined {
  const now = latestOf(e, '季度收入', points)
  if (!now) return undefined
  const y = yoyOf(now, points)
  return y === undefined ? undefined : { now, delta: now.value - now.value / (1 + y) }
}

function latestGuide(e: string): IndustryPoint | undefined {
  const list = pointsOf(e, '2026 年资本开支指引', INDUSTRY_POINTS, { guidance: true })
  return list[list.length - 1]
}
function firstGuide(e: string): IndustryPoint | undefined {
  return pointsOf(e, '2026 年资本开支指引', INDUSTRY_POINTS, { guidance: true })[0]
}

export default function CloudTab(): JSX.Element {
  const growth = useMemo(() => industrySeries([
    { entity: 'AWS', metric: '季度收入', tone: 1 },
    { entity: 'Google Cloud', metric: '季度收入', tone: 4 },
    { entity: 'Oracle OCI', metric: '季度收入', label: 'Oracle OCI', tone: 8, hidden: true },
    { entity: '阿里云', metric: '季度收入', tone: 6, hidden: true },
  ], { as: 'yoy' }).concat(industrySeries([{ entity: 'Azure', metric: '同比增速', label: 'Azure', tone: 3 }])), [])
  const neo = useMemo(() => industrySeries([
    { entity: 'CoreWeave', metric: '季度收入', tone: 2 },
    { entity: 'Nebius', metric: '季度收入', tone: 7 },
    { entity: 'Oracle OCI', metric: '季度收入', label: 'Oracle OCI', tone: 8 },
  ]), [])
  const backlog = useMemo(() => industrySeries([
    { entity: 'Microsoft', metric: '商业 RPO', label: '微软商业 RPO', tone: 3 },
    { entity: 'Oracle', metric: 'RPO', label: 'Oracle RPO', tone: 8 },
    { entity: 'AWS', metric: '积压订单', label: 'AWS 积压订单', tone: 1 },
    { entity: 'Google Cloud', metric: '积压订单', label: 'Google Cloud 积压订单', tone: 4 },
    { entity: 'CoreWeave', metric: '积压订单', label: 'CoreWeave 积压订单', tone: 2 },
  ], { gapDays: 200 }), [])
  const capex = useMemo(() => industrySeries([
    { entity: 'Amazon', metric: '季度资本开支', tone: 1 },
    { entity: 'Microsoft', metric: '季度资本开支', tone: 3 },
    { entity: 'Alphabet', metric: '季度资本开支', tone: 4 },
    { entity: 'Meta', metric: '季度资本开支', tone: 5 },
    { entity: 'Oracle', metric: '季度资本开支', tone: 8, hidden: true },
    { entity: 'CoreWeave', metric: '季度资本开支', tone: 2, hidden: true },
  ]), [])
  const margin = useMemo(() => industrySeries([{ entity: 'AWS', metric: '营业利润率', label: 'AWS 营业利润率', tone: 1 }]).concat(
    [{ key: 'gcp-margin', label: 'Google Cloud 营业利润率', tone: 4, source: '营业利润 ÷ 收入（可复算）', gapDays: 120,
      points: pointsOf('Google Cloud', '营业利润').flatMap(p => { const r = pointNear('Google Cloud', '季度收入', p.date, 5); return r ? [{ t: p.date, v: p.value / r.value * 100 }] : [] }) }]), [])

  const aws = latestOf('AWS', '季度收入')!, gcp = latestOf('Google Cloud', '季度收入')!, oci = latestOf('Oracle OCI', '季度收入')!
  const cw = latestOf('CoreWeave', '季度收入')!, nb = latestOf('Nebius', '季度收入')!, ali = latestOf('阿里云', '季度收入')!
  const azure = pointsOf('Azure', '同比增速'), az = azure[azure.length - 1], az4 = azure[azure.length - 5]
  const azGuide = pointsOf('Azure', '下季增速指引', INDUSTRY_POINTS, { guidance: true }).pop()
  const awsYearAgo = pointNear('AWS', '季度收入', '2025-09-30')!, gcpYearAgo = pointNear('Google Cloud', '季度收入', '2025-09-30')!
  const backlogNow = { aws: latestOf('AWS', '积压订单')!, gcp: latestOf('Google Cloud', '积压订单')!, ms: latestOf('Microsoft', '商业 RPO')!, orcl: latestOf('Oracle', 'RPO')!, cw: latestOf('CoreWeave', '积压订单')! }
  const qNow = '2026-09-30', qAgo = '2025-09-30'
  const capNow = capexSum(qNow), capAgo = capexSum(qAgo)
  const incAws = increment('AWS'), incGcp = increment('Google Cloud')
  const azRev = latestOf('Azure', '季度收入'), incAz = increment('Azure')
  const guides = CAPEX.map(e => ({ e, first: firstGuide(e), last: latestGuide(e) }))
  const guideSum = guides.reduce((s, g) => s + (g.last?.value ?? 0), 0)

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-cloud">
        <h2 id="ate-cloud">AI 云：增速不但还在，而且在加速</h2>
        <p>回答“AI 云增速是否还在”：<b>还在，三大云最近几个季度都在提速</b>（这是整个云分部的增速，AI 是主要增量但不是全部）。AWS 的同比增速从一年前的 {pctSigned(yoyOf(awsYearAgo))} 升到 {pctSigned(yoyOf(aws))}，Azure 从 {az4 && pct0(az4.value)} 升到 {pct0(az.value)}，Google Cloud 从 {pctSigned(yoyOf(gcpYearAgo))} 升到 {pctSigned(yoyOf(gcp))}（收入一年翻倍）。规模更小的 Oracle OCI、CoreWeave、Nebius 增速更高。云厂商的增长主要受产能限制而不是需求：几家管理层都说新数据中心一交付就被占满。</p>
        <Kpis label="最新一季 AI 云增速" items={[
          { label: 'AWS', value: pctSigned(yoyOf(aws)), sub: `${aws.period} · ${yi(aws.value)}美元` },
          { label: 'Azure', value: `+${pct0(az.value)}`, sub: `${az.period}${azRev ? ` · 美元收入 ${yi(azRev.value)}` : ''}` },
          { label: 'Google Cloud', value: pctSigned(yoyOf(gcp)), sub: `${gcp.period} · ${yi(gcp.value)}美元` },
          { label: 'Oracle OCI', value: pctSigned(yoyOf(oci)), sub: `截至 ${oci.date.slice(0, 7)} · ${yi(oci.value)}美元` },
          { label: 'CoreWeave', value: pctSigned(yoyOf(cw)), sub: `${cw.period} · ${yi(cw.value)}美元` },
          { label: 'Nebius', value: pctSigned(yoyOf(nb)), sub: `${nb.period} · ${yi(nb.value)}美元` },
          { label: '阿里云', value: pctSigned(yoyOf(ali)), sub: `${ali.period} · ${yi(ali.value)}元` },
        ]} />

        <TimeSeriesChart title="云分部收入同比增速" unit="%，按日历季度" series={growth} format={pct0} zero>
          <p>五条线在 2025 年中以后一起往上拐：AWS 从 17% 左右回到接近 40%，Azure 从 30% 出头升到 {pct0(az.value)}{azGuide && <>，下一季指引 {pct0(azGuide.value)}（恒定汇率）</>}；Google Cloud 从 30% 左右一路升到 100% 以上；阿里云从个位数升到 {pctSigned(yoyOf(ali))}。基数越来越大、增速反而越来越高，这在云计算历史上少见，主要来自 AI 训练与推理租用。</p>
          <p className="ate-note">Azure 是“Azure 及其他云服务”的同比增速（公司披露）；其余为分部收入同比，Google Cloud、阿里云部分季度按新闻稿上年同期数计算。阿里云 2026 年 6 月季度起并入平头哥，改称“AI 云与算力服务”，上年基数按重述后的数。Oracle 财年截至 5 月，按季末月份对应日历季度。</p>
        </TimeSeriesChart>

        <TimeSeriesChart title="新兴 AI 云（neocloud）与 Oracle OCI 的季度收入" unit="美元" series={neo} format={bn} log>
          <p>CoreWeave 季度收入从 2025 年一季度约 10 亿美元增到 {cw.period} 的 {yi(cw.value)}美元，同比 {pctSigned(yoyOf(cw))}；Nebius 从约 0.5 亿增到 {yi(nb.value)}美元。它们几乎只做 GPU 租用，增速是 AI 算力需求最直接的读数，但客户高度集中（主要是 OpenAI、微软、Meta 等），一两张合同就能改变走势。</p>
        </TimeSeriesChart>
      </section>

      <section className="ate-section" aria-labelledby="ate-backlog">
        <h2 id="ate-backlog">积压订单：多数还在增加，甲骨文变少了</h2>
        <p>增速能否持续，要看已签未确认的合同（RPO / 积压订单）。各家最新一季：微软商业 RPO {yi(backlogNow.ms.value)}、Oracle RPO {yi(backlogNow.orcl.value)}、AWS 积压 {yi(backlogNow.aws.value)}、Google Cloud 积压 {yi(backlogNow.gcp.value)}、CoreWeave 积压 {yi(backlogNow.cw.value)}美元。各家定义、期限和覆盖范围不同（微软商业 RPO 含非云产品，Google 的积压首次纳入 TPU 硬件），这里不相加。</p>
        <TimeSeriesChart title="积压订单与剩余履约义务" unit="美元，各家最新口径" series={backlog} format={bn} log>
          <p>Oracle 的 RPO 在 2025 年 8 月一个季度从 1,380 亿跳到 4,550 亿美元，微软在 2025 年底从 3,920 亿跳到 6,250 亿（含 OpenAI 新增约 2,500 亿美元的 Azure 承诺），Google Cloud 从 2025 年中的 1,060 亿涨到 {yi(backlogNow.gcp.value)}，AWS 2026 年三个季度翻了一倍多。微软最近两三个季度基本走平，AWS、Google 仍在快速上升。Oracle 最新一季（到 2026 年 11 月）少了 260 亿美元。</p>
          <p className="ate-note">口径不同，不宜直接相加比较：RPO 含尚未开始履约的长期合同（微软加权平均期限约 2.3 年、约 30% 在 12 个月内确认），积压订单的定义各家略有差异。合同高度集中在少数 AI 实验室：微软 2025 年底的 RPO 中约 45% 来自 OpenAI（之后未再披露占比），AWS 2026 年一季度另签 Anthropic 逾 1,000 亿美元的新协议；若这些客户融资或收入不及预期，积压订单会打折。</p>
        </TimeSeriesChart>
      </section>

      <section className="ate-section" aria-labelledby="ate-capex">
        <h2 id="ate-capex">资本开支：投入增速高于云收入增速</h2>
        <p>Amazon、微软、Alphabet、Meta 四家 {qNow.slice(0, 4)} 年三季度合计资本开支约 <b>{capNow && yi(capNow)}美元</b>，一年前同季约 {capAgo && yi(capAgo)}，增长 {capNow && capAgo && pctSigned(capNow / capAgo - 1)}。同一季度三大云收入的同比增量：AWS {incAws && yi(incAws.delta)}、Google Cloud {incGcp && yi(incGcp.delta)}、Azure {incAz && yi(incAz.delta)}美元。两组数字不能相除当回报率：资本开支是全公司口径（Meta 不卖云），新算力要一两年后才变成收入。</p>
        <TimeSeriesChart title="季度资本开支" unit="美元（含融资租赁的口径见出处），可勾选 Oracle、CoreWeave" series={capex} format={bn}>
          <p>Amazon 一个季度从 2025 年三季度的 351 亿美元跳到 773 亿；Alphabet 从 240 亿升到 514 亿；Meta 从 194 亿升到 349 亿。微软 2026 年三季度 452 亿，低于自己 500 亿以上的指引，原因是第三方数据中心交付延迟——花不出去的钱也说明产能紧张。</p>
          <p className="ate-note">Amazon、Alphabet 用现金流量表“购置物业及设备”总额；微软、Meta 含融资租赁。Meta 不卖云，它的资本开支主要服务自家推荐系统与模型训练，放在这里是因为它和云厂商抢同一批 GPU 与电力。</p>
        </TimeSeriesChart>
        <TableWrap label="资本开支指引上调" className="ate-table-wrap">
          <table>
            <caption className="ate-caption">2026 年全年资本开支指引怎么一路上调（十亿美元）</caption>
            <thead><tr><th>公司</th><th>年初首次</th><th>最新</th><th>最新一次给出</th></tr></thead>
            <tbody>{guides.map(g => (
              <tr key={g.e}><th scope="row">{g.e}</th><td>{g.first ? yi(g.first.value) : '—'}</td><td>{g.last ? yi(g.last.value) : '—'}</td><td>{g.last?.date ?? '—'}</td></tr>
            ))}</tbody>
          </table>
        </TableWrap>
        <p>四家最新指引合计约 {yi(guideSum)}美元（区间取中值）。微软下调是会计重分类（融资租赁转为经营租赁），不是少建；Amazon 上调主要因为内存涨价。2027 年四家都只说“继续大幅增加”，都没给数字。</p>
        <div className="ate-callout">
          <h3>怎么读这组数字</h3>
          <ul>
            <li><b>乐观的读法</b>：资本开支领先收入一到两年，积压订单已经覆盖了这些投入；AWS 与 Google Cloud 的营业利润率在投入加速时还在上升（见下图），说明新增算力租得出去、价格也撑得住。</li>
            <li><b>谨慎的读法</b>：资本开支同比增速（{capNow && capAgo && pctSigned(capNow / capAgo - 1)}）高于云收入增速；回本要靠积压订单如期变成收入，而合同集中在几家仍在亏损的模型公司。整体利润率上升也不能单独证明新增 AI 算力已经赚钱，成熟业务和折旧年限都会影响。</li>
            <li>判断点在下游：<TabLink tab="labs" section="ate-labs-growth">前沿实验室</TabLink>的收入能否继续高速增长。</li>
          </ul>
        </div>
        <TimeSeriesChart title="AWS 与 Google Cloud 的营业利润率" unit="%" series={margin} format={pct0} zero>
          <p>AWS 营业利润率在 35%–40% 之间，2026 年回到 39% 左右；Google Cloud 从 2024 年初的约 9% 升到 {pct0(margin[1].points[margin[1].points.length - 1]?.v ?? 0)}。大规模折旧还没有压垮利润率，这是辅助证据之一；新建数据中心的折旧会在 2027 年后集中进入成本，届时要再看。</p>
        </TimeSeriesChart>
      </section>

      <section className="ate-section" aria-labelledby="ate-foundry">
        <h2 id="ate-foundry">钱最后流到哪：台积电说，卡的是设备</h2>
        <p>大云的资本开支，最终会变成台积电的订单。12 月 4 日台积电在亚利桑那动土第五座晶圆厂，魏哲家当着客户的面说：<b>「我已经没有更多晶圆可以分给你们了。」</b>他说缺的不是客户，是机器：ASML、应用材料、泛林的设备交得不够快，想多要产能，先去找他们。</p>
        <ul>
          <li><b>需求比产能大</b>：AMD 苏姿丰当场追着要晶圆，苹果说这里今年给它产了 1 亿颗以上芯片。和下面大云管理层说的「需求超过供给、产能不够」是同一件事的上游一环。</li>
          <li><b>瓶颈往设备商移</b>：谁掌握光刻、刻蚀设备的交期，谁就更有议价力，这对<TabLink tab="invest" section="ate-lay-fab">造芯片和造机器这一层</TabLink>是好事。</li>
          <li><b>数字别看花眼</b>：现场说再投 1000 亿美元，美国总投资约 2650 亿；特朗普喊出更大的数，台积电事后澄清总额不变。</li>
        </ul>
        <details className="ate-sources"><summary>原话与出处</summary>
        <CommentaryList entities={['台积电']} limit={6} />
        </details>
      </section>

      <section className="ate-section" aria-labelledby="ate-cloud-talk">
        <h2 id="ate-cloud-talk">管理层怎么说</h2>
        <p>几家管理层的共同说法：需求超过供给，2026 年产能仍不够；2027 年资本开支继续大幅增加。逐条原话见下。</p>
        <Details foldId="talk" className="ate-sources"><summary>管理层与媒体表述（按日期）</summary>
        <CommentaryList entities={['AWS', 'Amazon', 'Microsoft', 'Google', 'Alphabet', 'Oracle', 'CoreWeave', 'Nebius', 'Meta', 'Alibaba']} limit={12} />
        </Details>
        <SourceDetails entities={['AWS', 'Azure', 'Microsoft', 'Google Cloud', 'Alphabet', 'Amazon', 'Meta', 'Oracle', 'Oracle OCI', 'CoreWeave', 'Nebius', '阿里云']} />
      </section>
    </>
  )
}
