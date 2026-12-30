import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { OWNER_PLAN, PLAN_WINDOWS } from '../investment-plan/ownerPlan'
import { catalog } from '../short-term-theme/strategyCatalog'

// L-157 总报告第 3 节采用重测裁定，不能与原研究的月末回撤混用。
const choices = [
  {
    label: '长期积累', title: '先用低成本宽基做底仓，按年检查比例',
    logic: '靠一篮子企业的盈利与分红参与增长。把近期要用的钱单独留出，再决定股票比例。每年固定一天比对目标，先用新资金补低配部分。',
    risk: '宽基也可能腰斩。若这样的下跌会迫使你卖出，先降低股票预算。标普 500 只代表美国大盘股。',
    sample: '1987.01–2026.05', result: '标普 500 持有', numbers: '11.42% / −55.3%',
    benchmark: '市场基准', contrast: '不含择时', path: '/invest/etf', link: '比较基金风险',
  },
  {
    label: '担心长熊', title: '优先比较谷底回补与管理期货补位',
    logic: '每月用宏观攻守定美股比例，减仓时把部分闲置资金用于管理期货，满足谷底条件再补股票。与简单降低股票比例一起比较。',
    risk: 'L-078 的主要价值在长熊市少跌。急跌可能来不及，2010 年起未过线，早期管理期货用模拟数据。L-086 仍在前推。',
    sample: '1987.01–2026.05', result: 'L-078 R2', numbers: '12.28% / −32.8%',
    benchmark: '标普 500 持有', contrast: '11.42% / −55.3%', path: '/invest/strategy-health?strategy=refill-l086', link: '核对前推',
  },
  {
    label: '转债增强', title: '可转债双低只作小比例增强',
    logic: '在主动策略中优先研究这一项。每月把转债价格与转股溢价率的百分数相加，选合计最低的 20 只。两套独立实现复现了历史优势，但最大回撤略深于指数。',
    risk: 'L-093 历史只部分成立，2022 年后收益明显走低，未覆盖 2008 年。不能跟踪信用风险、强赎和实际成交就跳过。前推满 36 个月才作首次判定。',
    sample: '2018.01–2026.11', result: 'L-093 双低', numbers: '12.22% / −22.6%',
    benchmark: '中证转债', contrast: '4.78% / −21.9%', path: '/invest/cbond-double-low-guide', link: '查看规则与成本',
  },
  {
    label: '已有港股', title: '在已有港股额度内比较高股息与恒指',
    logic: '比较含息指数后，再核对实际基金的费用、跟踪差距和行业集中度。已有 A 股红利仓时，把两边的风格风险合并计算。',
    risk: '优势主要来自 2021–2023 年，2024 年 9 月以来基本打平。高分红也可能伴随大幅亏损，不据此增加港股总额。',
    sample: '2014.11–2026.11', result: 'L-098 港股高股息', numbers: '10.83% / −41.0%',
    benchmark: '恒指含息', contrast: '2.81% / −49.8%', path: '/invest/verified?tab=hk-dividend', link: '看基金与指数差异',
  },
  {
    label: 'A 股组合', title: '红利低波配四宽基，先跟踪样本外表现',
    logic: '用一半红利低波持有、一半四宽基择时做历史对照。两部分风险不同，分别核对持有和择时的贡献。',
    risk: 'L-152 样本仅约七年，剔除打新影响后年化降至 8.05%。2008 年代理情景回撤约 42%–52%，不能按七年的低回撤安排资金。',
    sample: '2020 年起 · 同分母', result: 'L-152 各半', numbers: '10.88% / −12.2%',
    benchmark: '沪深 300', contrast: '2.29% / −41.6%', path: '/invest/strategy-lab?tab=all#lab-rank-l152', link: '复查假设',
  },
  {
    label: '短线机会', title: '短线暂不选实盘主策略',
    logic: '优先检查原本就要下的订单。先对齐 ETF 报价与净值时间，遇到异常溢价再核对公告。逆回购只研究确定闲置且到期日合适的现金。',
    risk: '春节期指配对只有 11 次，错开成交后收益明显缩水。L-159 至 L-161 的早期打法均未完整通过。模拟观察不等于可成交。',
    sample: '短线分组', result: '已整理', numbers: catalog.length + ' 组',
    benchmark: '模拟观察', contrast: catalog.filter(g => g.level === '观察中').length + ' 组', path: '/invest/short-term-theme#st-ranking', link: '看扣费后结果',
  },
]
const rules = [
  ['定期限', '写下每笔钱最早使用日和必须保留的现金。需要按时支取的部分先匹配到期日。'],
  ['算损失', '单项压力损失约等于仓位占比乘以假设跌幅。例如占 20% 的资产跌 40%，其余不变，组合损失 8%。相同风险的仓位一起算，跳空可能超出假设。'],
  ['讲清回报', '写出收益来自企业盈利、分红、估值变化还是交易对手。若只有估值不断上升才能盈利，重做悲观情景。'],
  ['选对照', '同市场、币种、起止日和分红口径，先比直接持有，再比相同股票暴露。用每日净值看最大回撤，不拿五日均值比年化。'],
  ['核执行', '用当时已公布的信息和下一次可成交价格。扣税费、价差、汇兑与占款，成本翻倍或延后成交就失效的策略只观察。'],
  ['定退出', '入场前写明推翻条件和复查日。触发条件或数据过期就暂停新增，核对原规则和基准。短线失败不临时改成长线。'],
]

export function Decisions() {
  const [chosen, setChosen] = useState(0)
  const c = choices[chosen]
  const recent = PLAN_WINDOWS.at(-1)!
  const [annual, drawdown] = recent.realCost
  return (
    <section aria-label="按目标看建议" className="rf-panel sg-decisions">
      <div className="rf-seg" role="group" aria-label="选择投资目标">
        {choices.map((item, i) => <button type="button" key={item.label} aria-pressed={i === chosen} onClick={() => setChosen(i)}>{item.label}</button>)}
      </div>
      <div className="sg-choice" aria-live="polite">
        <div>
          <h2 className="rf-h2">{c.title}</h2>
          <p>{c.logic}</p><p className="sg-risk"><b>主要风险　</b>{c.risk}</p>
        </div>
        <div className="sg-compare">
          <div className="rf-sub">{c.sample}{chosen !== choices.length - 1 && ' · 年化 / 最大回撤'}</div>
          <div><span>{c.result}</span><strong>{c.numbers}</strong></div>
          <div><span>{c.benchmark}</span><b>{c.contrast}</b></div>
          <Link to={c.path} className="rf-link">{c.link}<ArrowUpRight size={15} /></Link>
        </div>
      </div>
      <details className="rf-row">
        <summary>通用投资逻辑 · 买前和复盘时核对六件事</summary>
        <ol>{rules.map(([title, text]) => <li key={title}><b>{title}</b>　{text}</li>)}</ol>
        <div className="sg-links">
          <Link to="/invest/playbook">九步分析与买入门槛</Link><Link to="/invest/portfolio-risk">检查组合风险</Link>
          <a href="https://www.investor.gov/additional-resources/general-resources/publications-research/info-sheets/beginners-guide-asset">SEC 资产配置指南</a>
          <a href="https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-24">SEC 基金交易成本</a>
          <a href="https://www.szse.cn/lawrules/rule/memberty/t20250327_612574.html">深交所转债适当性</a>
        </div>
      </details>
      <details className="rf-row">
        <summary>作者模拟组合与重测依据 · 为什么不按收益排名选</summary>
        <p>示例仅覆盖按策略管理的资金。{OWNER_PLAN.map(p => p.name + ' ' + p.pct + '%').join('，')}。宏观攻守只决定月调部分的股票比例，不再额外加一份。</p>
        <p>{recent.from}起，按人民币日净值，考虑换仓等实际成本后，示例组合比同市场同比例持有年化{annual > 0 ? '多' : '少'} {Math.abs(annual)} 个百分点，最大回撤{drawdown > 0 ? '深' : '浅'} {Math.abs(drawdown)} 个百分点。未计税和换汇等费用。2008 年代理压力情景仍约跌 37%。</p>
        <p>优先看新样本能否复现、下跌时的损失和实际成交难度。上方中长线历史对比取自 L-157 逐日重测，短线分组来自短线策略页。各策略窗口与基准不同。原始登记另列，避免把早期月末回撤当作逐日回撤。</p>
        <div className="sg-links"><Link to="/invest/my-rules">作者的模拟规则</Link><Link to="/invest/strategy/spec">现行说明书</Link><Link to="/invest/strategy-lab?tab=search&q=%3DL-157">L-157 重测报告</Link></div>
      </details>
    </section>
  )
}
