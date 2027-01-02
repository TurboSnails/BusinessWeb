import { useState } from 'react'
import { observationStatus } from './observations'
import { allowSimulation, reviewMessage, type ForwardMap } from './forwardEvidence'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { PortfolioEvidence } from './PortfolioEvidence'
import { catalog } from '../short-term-theme/strategyCatalog'
import { reportBase } from '../research-registry/candidateReviews'
import type { RegistryRow } from '../research-registry/model'
import { decisionEvidence, recheckDirectory } from './decisionEvidence'
import { decisionSources, evidenceIssues, requiredKeys } from './evidence'

const recheckReports = reportBase + recheckDirectory

// L-157 总报告第 3 节采用重测裁定，不能与原研究的月末回撤混用。
const choices = [
  {
    sources: decisionSources.baseline, evidence: decisionEvidence.baseline, status: '历史基准',
    label: '长期积累', title: '先按用钱期限划分资金，再比较宽基',
    logic: '先留出近期要用的钱。对长期资金，可以按年核对目标比例，优先用新增资金补低配部分。年度复核是管理安排，这组数据只展示持续持有的历史。',
    risk: '标普 500 只覆盖美国大盘股。历史最大回撤超过一半，具体基金还会受到费用和跟踪误差影响。',
    sample: '1987.01–2026.05 · 美元含息', result: '标普 500 持有', numbers: '11.42% / −55.3%',
    benchmark: '市场基准', contrast: '不含择时', path: '/invest/etf', link: '比较基金风险',
    report: { label: 'L-157 美股复核原文', href: recheckReports + 'us/RESULTS.md' },
  },
  {
    sources: decisionSources.bear, evidence: decisionEvidence.bear, status: '历史比较 · 仅模拟', forwardKey: 'refill' as const,
    label: '担心长熊', title: '谷底回补与管理期货要分开验证',
    logic: '原规则在减仓后用部分现金配置管理期货，满足条件再补股票。L-086 的管理期货部分满 36 个月判定，回补部分要等满 3 段。任一段结束时，相对不回补的财富比低于 0.95，回补即判失败。',
    risk: '早期管理期货用模拟数据，续持条件在看过 2002 年行情后追加。2010 年起，R2 年化落后标普 2.23 个百分点。下列固定仓位按全期回撤事后匹配，不能事先选出。',
    sample: '1987.01–2026.05 · 美元', result: 'L-078 R2', numbers: '12.28% / −32.8%',
    comparison: { label: '53% 标普，其余国库券', numbers: '7.79% / −32.8%' },
    benchmark: '标普 500 持有', contrast: '11.42% / −55.3%', path: '/invest/strategy-health?strategy=refill-l086', link: '核对前推',
    report: { label: 'L-157 美股复核原文', href: recheckReports + 'us/RESULTS.md' },
  },
  {
    sources: decisionSources.bonds, evidence: decisionEvidence.bonds, status: '历史部分成立 · 只观察', forwardKey: 'cbond' as const,
    label: '转债增强', title: '双低轮动的历史结果与前推判定',
    logic: '原规则按价格加转股溢价率的百分数排序，月末选最低 20 只，次日收盘等权。前推满 36 个月首判，不确定才延至 60 个月。漏记超过六分之一时只描述。',
    risk: '原检验前半段回撤比指数深 8.42 个百分点。2022 年后收益走低，样本未覆盖 2008 年。还要核对信用、强赎和实际成交成本。',
    sample: '2018.01–2026.11 · 人民币', result: 'L-093 双低', numbers: '12.22% / −22.6%',
    benchmark: '中证转债', contrast: '4.78% / −21.9%', path: '/invest/cbond-double-low-guide', link: '查看规则与成本',
    report: { label: 'L-157 更正后汇总', href: recheckReports + 'RESULTS.md' },
  },
  {
    sources: decisionSources.hk, evidence: decisionEvidence.hk, status: '历史未证伪 · 仅作对照',
    label: '已有港股', title: '在已有港股额度内比较高股息与恒指',
    logic: '比较含息指数后，再核对实际基金的费用、跟踪差距和行业集中度。已有 A 股红利仓时，把两边的风格风险合并计算。',
    risk: '2016 年 11 月前含发布前回填。2017 年和 2021–2023 年对指数超额贡献很大。L-157 复核的四只境内跟踪 ETF 自 2024 年 9 月以来，对人民币计恒指全收益的年化基本打平。',
    sample: '2014.11–2026.11 · 港元 · 指数每年扣 0.60%', result: 'L-098 港股高股息指数', numbers: '10.83% / −41.0%',
    benchmark: '恒指含息', contrast: '2.81% / −49.8%', path: '/invest/verified?tab=hk-dividend', link: '看基金与指数差异',
    report: { label: 'L-157 港股复核原文', href: recheckReports + 'alt/RESULTS.md' },
  },
  {
    sources: decisionSources.cn, evidence: decisionEvidence.cn, status: '探索 · 只观察',
    label: 'A 股组合', title: '红利低波配四宽基，尚未登记专属前推',
    logic: '红利低波持有和四宽基择时各半。L-152 原登记为「探索，不判定」。L-157 重测以中证红利指数为分母，站点采用的红利 ETF 分母在冻结后才追加。',
    risk: '研究主版本在 9 项策略合并做 Holm 校正后，p 值为 0.181。将红利基金换成扣费指数后，历史年化降至 8.05%。约七年的基金样本没有覆盖 2008 年，含这次危机的代理组合回撤约 42%–52%。',
    sample: '2020 年起 · 每年恢复各半，空仓按年化 1.5% 计息',
    result: '研究主版本（000300 ÷ 000922）', numbers: '9.02% / −12.12%',
    comparison: { label: '站点口径（510300 ÷ 510880）', numbers: '10.88% / −12.21%' },
    benchmark: '沪深 300 全收益', contrast: '2.29% / −41.6%', path: '/invest/strategy-lab?tab=all#lab-rank-l152', link: '复查假设',
    report: { label: 'L-157 A 股复核原文', href: recheckReports + 'cn/RESULTS.md' },
  },
  {
    sources: decisionSources.short, evidence: decisionEvidence.short, status: '模拟观察',
    label: '短线机会', title: '只核对执行条件，暂不选实盘主策略',
    logic: '先对齐 ETF 报价、净值和公告时间，跳过溢价交易的效果随产品变化。逆回购只研究确定闲置且到期日合适的现金。',
    risk: '春节期指配对只有 11 次，错开成交后模拟收益明显缩水。两边能否按假设同时成交仍待验证。',
    sample: '短线分组', result: '已整理', numbers: catalog.length + ' 组',
    benchmark: '模拟观察', contrast: '', path: '/invest/short-term-theme#st-ranking', link: '看扣费后结果',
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

export function Decisions({ rows, registryIssue, forward = {} }: { rows: RegistryRow[]; registryIssue?: string; forward?: ForwardMap }) {
  const [chosen, setChosen] = useState(0)
  const c = choices[chosen]
  const short = c.sources === decisionSources.short ? observationStatus(rows, registryIssue) : null
  const related = short && Array.from(short.blocked).find(([id]) => decisionSources.short.some(source => source === id))
  const problem = registryIssue || (related && related[1]) || evidenceIssues(rows, c.sources).join('，')
  const keys = c.sources.flatMap(requiredKeys)
  const review = c.forwardKey && forward[c.forwardKey]
  const paused = problem || (c.forwardKey && !allowSimulation(review))
  return (
    <section aria-label="按目标看建议" className="rf-panel sg-decisions">
      <div className="rf-seg" role="group" aria-label="选择投资目标">
        {choices.map((item, i) => <button type="button" key={item.label} aria-pressed={i === chosen} onClick={() => setChosen(i)}>{item.label}</button>)}
      </div>
      <div className="sg-choice" aria-live="polite">
        <div>
          <div className="rf-sub">{paused ? '仅展示历史资料' : c.status}</div>
          <h2 className="rf-h2">{paused ? c.label + ' · 暂停建议' : c.title}</h2>
          {c.forwardKey && !problem && <p><b>前推核对　</b>{reviewMessage(review)}
            {c.forwardKey === 'cbond' && <>　<Link className="rf-link" to="/invest/strategy-health?strategy=cbond-l093">查看前推</Link></>}
          </p>}
          <p>{problem ? problem + '。请先核对登记和原报告。' : c.logic}</p>
          <p className="sg-risk"><b>主要风险　</b>{c.risk}</p>
          <div className="sg-links" aria-label="关联登记" role="group">
            {keys.map(key => <Link key={key} className="rf-link" to={'/invest/strategy-lab?tab=search&q=' + encodeURIComponent('=' + key)}>
              {key === 'L-093' ? 'L-093 历史' : key === 'L-093#2' ? 'L-093 前推' : key}
            </Link>)}
          </div>
        </div>
        <div className="sg-compare">
          <div className="rf-sub">{c.sample}{chosen !== choices.length - 1 && ' · 年化 / 最大回撤'}</div>
          <div><span>{c.result}</span><strong>{c.numbers}</strong></div>
          {c.comparison && <div><span>{c.comparison.label}</span><b>{c.comparison.numbers}</b></div>}
          <div><span>{c.benchmark}</span><b>{short ? short.active + ' 组' + (short.blocked.size ? '，' + short.blocked.size + ' 组待核查' : '') : c.contrast}</b></div>
          <div className="sg-links">
            <Link to={c.path} className="rf-link">{c.link}<ArrowUpRight size={15} /></Link>
            {c.report && <a href={c.report.href} className="rf-link">{c.report.label}<ArrowUpRight size={15} /></a>}
          </div>
        </div>
      </div>
      {!problem && <details className="rf-row" key={c.label}>
        <summary>复算与执行</summary>
        <ul>
          <li><b>复算范围　</b>{c.evidence.reproduction}</li>
          <li><b>成本与成交　</b>{c.evidence.trading}</li>
          <li><b>组合贡献　</b>{c.evidence.contribution}</li>
          <li><b>待验证　</b>{c.evidence.nextCheck}</li>
        </ul>
        <div className="sg-links" role="group" aria-label="复算与执行报告">
          {c.evidence.reports.map(({ label, path }) => <a href={reportBase + path} key={path}>{label}</a>)}
        </div>
      </details>}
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
      <PortfolioEvidence rows={rows} registryIssue={registryIssue} />
    </section>
  )
}
