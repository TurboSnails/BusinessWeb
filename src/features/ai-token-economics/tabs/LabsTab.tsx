import React from 'react'
import { ANTHROPIC_FINANCIALS, ANTHROPIC_IPO, revenueGrowthH1, type Snapshot } from '../data'
import { latestOf } from '../industry'
import { REVENUE } from '../series'
import TimeSeriesSection from '../TimeSeriesSection'
import { TabLink } from '../nav'
import { yi } from '../parts'
import LabsGrowth from './LabsGrowth'
import { TableWrap } from '../../../components/ui'

/** 前沿实验室页签：增速分化、收入走势、收入集中度、Anthropic 利润 */
export default function LabsTab({ history }: { history: Snapshot[] }): JSX.Element {
  const fin = ANTHROPIC_FINANCIALS
  const q3 = REVENUE.points.find(p => p.company === 'Anthropic' && p.metric === '季度收入' && p.date === '2026-09-30')
  const op3 = latestOf('Anthropic', '营业利润'), compute3 = latestOf('Anthropic', '算力与基础设施成本'), commit = latestOf('Anthropic', '采购与租赁承诺')
  const cell = (v: number | undefined) => v === undefined ? '—' : `${yi(v)}`
  const rows: Array<{ label: string; y25: number | undefined; h1: number | undefined; q3: number | undefined }> = [
    { label: '收入', y25: fin.revenue2025, h1: fin.revenueH1_2026, q3: q3?.valueB },
    { label: '营业利润（GAAP）', y25: -fin.operatingLoss2025, h1: -fin.operatingLossH1_2026, q3: op3?.value },
    { label: '算力与基础设施', y25: fin.computeAndInfra2025, h1: fin.computeAndInfraH1_2026, q3: compute3?.value },
  ]
  return (
    <>
      <LabsGrowth />
      <TimeSeriesSection snapshots={history} groups={['revenue']} heading="OpenAI 与 Anthropic：收入走势" intro={false} />

      <section className="ate-section" aria-labelledby="ate-profit">
        <h2 id="ate-profit">Anthropic 的利润：二季度转正，三季度又亏</h2>
        <p>Ramp 的数据只到客户付了多少钱，回答不了利润。能核对利润的只有 Anthropic 的招股书：2026 年 10 月 26 日公开递交，{ANTHROPIC_IPO.listedOn.slice(5, 7)} 月 {Number(ANTHROPIC_IPO.listedOn.slice(8))} 日在{ANTHROPIC_IPO.exchange}上市（代码 {ANTHROPIC_IPO.ticker}，发行价 {ANTHROPIC_IPO.pricedAt} 美元）。OpenAI 未上市，只有媒体报道的数字。</p>
        <TableWrap label="Anthropic 财务摘要" className="ate-table-wrap">
          <table>
            <caption className="ate-caption">Anthropic 财务（美元，招股书经媒体报道）</caption>
            <thead><tr><th>项目</th><th>2025 全年</th><th>2026 上半年</th><th>2026 三季度</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.label}><th scope="row">{r.label}</th><td>{cell(r.y25)}</td><td>{cell(r.h1)}</td><td>{cell(r.q3)}</td></tr>)}</tbody>
          </table>
        </TableWrap>
        <ul>
          <li>2025 年花在算力上的钱比收入还多，营业亏损 {yi(fin.operatingLoss2025)} 美元。</li>
          <li>2026 年上半年收入约为去年同期的 {revenueGrowthH1().toFixed(1)} 倍；一季度营业亏损约 17 亿，<b>二季度营业利润 {yi(fin.operatingIncomeQ2_2026)} 美元</b>。</li>
          <li>三季度收入继续增长，但 GAAP 营业利润转为 {op3 ? yi(op3.value) : '—'} 美元（含约 20 亿美元员工捐赠匹配等非现金费用），调整后营业利润率从 19% 降到 15%；算力与基础设施约占收入的 58%。</li>
          <li>净利润的大幅亏损（上半年净亏损 {yi(fin.netLossH1_2026)} 美元）主要是可转债等按公允价值重估的非现金损失（约 {yi(fin.nonCashFairValueH1_2026)}），不反映经营。</li>
        </ul>
        <p>所以“用量和收入的增长盖过了降价”只在二季度成立了一次，三季度利润率又回落，同时招股书写明降价使三季度收入少了约 6 亿美元。它的采购与租赁承诺约 {commit ? yi(commit.value) : '—'}美元（几乎全是算力，期限多年，不是年度支出），算力支出能否持续低于收入增长，要看上市后的季报。</p>
        <p className="ate-note">收入口径：据路透社等媒体报道，OpenAI 对经云平台的销售按净额确认、Anthropic 按总额确认，直接比较两家收入会高估 Anthropic。</p>
      </section>

      <section className="ate-section" aria-labelledby="ate-concentration">
        <h2 id="ate-concentration">收入集中度：头部客户有多重要</h2>
        <p>Anthropic 招股书显示，约五分之一的收入来自两名客户（雅虎财经报道）；截至 2026 年 9 月，过去 12 个月付费超过 100 万美元的客户约 1,900 家。常被引用的“头部 1% 企业贡献约 80% 的 OpenAI / Anthropic 支出”来自媒体转述的 Ramp 首席经济学家说法，Ramp 页面没有直接写出，待核；页面能核对的是 AI 支出最高的 1% 企业每名员工每月花约 1.02 万美元（走势见 <TabLink tab="rivals" >Claude 与 OpenAI 页签</TabLink>的月度图）。</p>
        <p>收入集中本身不是坏事：大企业年付数千万美元，个人用户月付 20 美元，自然集中。要警惕的是头部客户若主要是靠融资买 API 的 AI 初创公司，收入就依赖它们能否继续融资，终端付费能否覆盖才决定可持续性。</p>
      </section>
    </>
  )
}
