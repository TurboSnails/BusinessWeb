import React from 'react'
import BarChart from '../BarChart'
import { ANTHROPIC_FINANCIALS, ANTHROPIC_IPO, revenueGrowthH1, type Snapshot } from '../data'
import TimeSeriesSection from '../TimeSeriesSection'
import LabsGrowth from './LabsGrowth'

const num = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 1 })

/** 前沿实验室页签：收入走势、收入集中度、Anthropic 招股书利润 */
export default function LabsTab({ history }: { history: Snapshot[] }): JSX.Element {
  const fin = ANTHROPIC_FINANCIALS
  const yi = (billion: number) => num(billion * 10)
  return (
    <>
      <LabsGrowth />
      <TimeSeriesSection snapshots={history} groups={['revenue']} heading="OpenAI 与 Anthropic：收入走势" intro={false} />
    <section className="ate-section" aria-labelledby="ate-concentration">
      <h2 id="ate-concentration">一、“80% 收入来自 1% 用户”对不对</h2>
      <p>说法来自媒体转述的 Ramp 首席经济学家观点：头部 1% 企业客户贡献约 80% 的 OpenAI / Anthropic 相关支出（Ramp 指数页面没有直接写出这句，属对话所述）。页面上能核对的是：AI 支出最高的 1% 企业，每名员工每月花在 AI 上的中位数约 1.02 万美元（2026 年 10 月，月度走势见上方「付费企业每名员工每月的 AI 支出」图）。这是 Ramp 观察到的样本，不是两家公司经审计的全部收入结构。</p>
      <p>更直接的证据在 Anthropic 的招股书：约五分之一的收入来自两名客户（雅虎财经报道）。截至 2026 年 9 月，过去 12 个月付费超过 100 万美元的客户约 1,900 家。</p>
      <p>收入集中本身不是坏事——大企业年付数千万美元，个人用户月付 20 美元，自然集中。要警惕的是头部客户主要是靠融资买 API 的 AI 初创公司，收入循环依赖，终端付费能否覆盖，才决定可持续性。</p>
    </section>

    <section className="ate-section" aria-labelledby="ate-profit">
      <h2 id="ate-profit">四、利润到底有没有下降</h2>
      <p>Ramp 的数据只到客户付了多少钱，回答不了利润。能核对利润的是 Anthropic 的招股书：2026 年 10 月 26 日公开递交，{ANTHROPIC_IPO.listedOn.slice(5, 7)} 月 {Number(ANTHROPIC_IPO.listedOn.slice(8))} 日在{ANTHROPIC_IPO.exchange}上市（代码 {ANTHROPIC_IPO.ticker}，发行价 {ANTHROPIC_IPO.pricedAt} 美元）。OpenAI 未上市，没有可比数据。</p>
      <BarChart
        title="Anthropic 财务（招股书，媒体报道）"
        unit=" · 亿美元"
        format={v => num(v)}
        bars={[
          { label: '2025 全年收入', value: fin.revenue2025 * 10, tone: 'a' },
          { label: '2025 全年营业亏损', value: fin.operatingLoss2025 * 10, tone: 'b' },
          { label: '2025 全年算力支出', value: fin.computeAndInfra2025 * 10, tone: 'c' },
          { label: '2026 上半年收入', value: fin.revenueH1_2026 * 10, tone: 'a' },
          { label: '2026 上半年营业亏损', value: fin.operatingLossH1_2026 * 10, tone: 'b' },
          { label: '2026 上半年算力', value: fin.computeAndInfraH1_2026 * 10, tone: 'c' },
        ]}
      />
      <ul>
        <li>2025 年收入 {yi(fin.revenue2025)} 亿美元，营业亏损 {yi(fin.operatingLoss2025)} 亿，算力与基础设施支出约 {yi(fin.computeAndInfra2025)} 亿，花在算力上的钱比收入还多。</li>
        <li>2026 年上半年收入 {yi(fin.revenueH1_2026)} 亿美元，约为去年同期（{yi(fin.revenueH1_2025)} 亿）的 {revenueGrowthH1().toFixed(1)} 倍；一季度 {yi(fin.revenueQ1_2026)} 亿、二季度 {yi(fin.revenueQ2_2026)} 亿。</li>
        <li>营业亏损收窄到 {yi(fin.operatingLossH1_2026)} 亿美元：一季度亏损约 17 亿，<b>二季度营业利润 {yi(fin.operatingIncomeQ2_2026)} 亿</b>。</li>
        <li>上半年净亏损 {yi(fin.netLossH1_2026)} 亿美元，其中约 {yi(fin.nonCashFairValueH1_2026)} 亿是可转债等按公允价值重估的非现金损失，不反映经营。</li>
      </ul>
      <p>这说明至少在 Anthropic，到 2026 年二季度为止，用量和收入的增长盖过了降价。但只有一个季度（修订版招股书显示三季度收入约 170 亿美元，Fortune 报道；三季度的利润数字本页尚未核对，收入走势见页首「季度收入」图）；它已锁定的云算力合约规模巨大（媒体报道约 4,300 亿美元），算力支出能否持续低于收入增长，要看后续季度。</p>
      <p className="ate-note">收入口径也不同：对话称路透社报道 OpenAI 对部分云渠道收入按净额确认，Anthropic 按总额确认，直接比较两家收入会失真（对话所述，未找到原文）。</p>
    </section>

    </>
  )
}
