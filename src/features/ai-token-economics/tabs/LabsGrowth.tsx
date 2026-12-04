import React from 'react'
import { REVENUE } from '../series'
import { latestOf, pointsOf, qoq } from '../industry'
import { Kpis, SourceDetails, pctSigned, yi } from '../parts'
import { TabLink } from '../nav'

const DAY = 864e5
const ms = (t: string) => Date.parse(`${t}T00:00:00Z`)

export interface Step { from: string; to: string; v0: number; v1: number; monthly: number }

/** 相邻两次年化收入披露之间的月均增速：(v1 / v0)^(30 / 天数) − 1 */
export function runRateSteps(company: 'OpenAI' | 'Anthropic', since = '2025-12-01', points = REVENUE.points): Step[] {
  const list = points.filter(p => p.company === company && p.metric === '年化收入' && p.date >= since).sort((a, b) => a.date.localeCompare(b.date))
  const out: Step[] = []
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i]
    const days = (ms(b.date) - ms(a.date)) / DAY
    if (days <= 0) continue
    out.push({ from: a.date, to: b.date, v0: a.valueB, v1: b.valueB, monthly: (b.valueB / a.valueB) ** (30 / days) - 1 })
  }
  return out
}

const quarter = (company: 'OpenAI' | 'Anthropic') => REVENUE.points.filter(p => p.company === company && p.metric === '季度收入').sort((a, b) => a.date.localeCompare(b.date))
const OTHER_LABS: Array<{ entity: string; metric: string; label: string }> = [
  { entity: 'xAI', metric: '分部季度收入', label: 'xAI（SpaceX「超级智能」分部，季度）' },
  { entity: 'Moonshot', metric: '年化收入', label: '月之暗面 Kimi（年化）' },
  { entity: 'DeepSeek', metric: '年化收入', label: 'DeepSeek（年化）' },
  { entity: 'Mistral', metric: '年化收入', label: 'Mistral（年化）' },
  { entity: 'MiniMax', metric: '半年收入', label: 'MiniMax（2026 上半年）' },
  { entity: '智谱', metric: '半年收入', label: '智谱（2026 上半年）' },
  { entity: '阿里巴巴', metric: 'AI 相关产品季度收入', label: '阿里巴巴 AI 相关产品（季度）' },
]

export default function LabsGrowth(): JSX.Element {
  const ant = runRateSteps('Anthropic'), oai = runRateSteps('OpenAI')
  const antQ = quarter('Anthropic'), oaiQ = quarter('OpenAI')
  const aq = antQ.slice(-3), oq = oaiQ.slice(-2)
  const antLast = ant[ant.length - 1], oaiLast = oai[oai.length - 1]
  const antOp = latestOf('Anthropic', '营业利润'), oaiOp = latestOf('OpenAI', '营业利润')
  const antCompute = latestOf('Anthropic', '算力与基础设施成本'), antCut = latestOf('Anthropic', '降价对季度收入的影响')
  const antCommit = latestOf('Anthropic', '采购与租赁承诺'), oaiCommit = latestOf('OpenAI', '算力承诺')
  const oaiBurn = pointsOf('OpenAI', '2026 年现金消耗预期', undefined, { guidance: true }).pop()
  const adj = pointsOf('Anthropic', '调整后营业利润率')
  return (
    <section className="ate-section" aria-labelledby="ate-labs-growth">
      <h2 id="ate-labs-growth">前沿实验室：增速在分化，最先放慢的是 OpenAI</h2>
      <p>Token 用量涨了，钱有没有跟着涨？在前沿实验室这一层，答案开始分化。Anthropic 收入仍在高速增长，但环比增速从三位数降到 {aq.length === 3 ? pctSigned(qoq(aq[2].valueB, aq[1].valueB)) : '—'}；<b>OpenAI 的年化收入从 2026 年 9 月底到 11 月底停在约 500 亿美元</b>（《华尔街日报》报道，比其内部目标低近 20%，OpenAI 对这一说法有异议）。同期 OpenAI 在 Ramp 样本里的估算单价大幅下降，与“用量增长被降价吃掉”的解释一致，但现有数据拆不开价格、型号组合与订阅各自的影响。</p>
      <Kpis label="前沿实验室关键数字" items={[
        { label: 'Anthropic 年化收入', value: `${yi(antLast.v1)}美元`, sub: `${antLast.to} · 年初约 ${yi(ant[0].v0)}` },
        { label: 'Anthropic 季度收入', value: `${yi(aq[2].valueB)}美元`, sub: `${aq[2].date.slice(0, 7)} 季 · 环比 ${pctSigned(qoq(aq[2].valueB, aq[1].valueB))}（上季 ${pctSigned(qoq(aq[1].valueB, aq[0].valueB))}）` },
        { label: 'OpenAI 年化收入', value: `${yi(oaiLast.v1)}美元`, sub: `${oaiLast.to} · ${oaiLast.from} 为 ${yi(oaiLast.v0)}` },
        { label: 'OpenAI 季度收入', value: `约 ${yi(oq[1].valueB)}美元`, sub: `${oq[1].date.slice(0, 7)} 季 · 环比 ${pctSigned(qoq(oq[1].valueB, oq[0].valueB))}` },
        ...(antOp ? [{ label: 'Anthropic 营业利润', value: `${yi(antOp.value)}美元`, sub: `2026 年三季度（GAAP），调整后营业利润率 ${adj[adj.length - 1]?.value}%（二季度 ${adj[0]?.value}%）` }] : []),
        ...(oaiOp ? [{ label: 'OpenAI 营业利润', value: `${yi(oaiOp.value)}美元`, sub: '2026 年三季度，含股权激励（报道）' }] : []),
      ]} />

      <div className="ate-table-wrap">
        <table>
          <caption className="ate-caption">相邻两次年化收入披露之间折算的月均增速（披露点之间的复合平均，不是逐月观察值；可复算：(后 ÷ 前)^(30 ÷ 天数) − 1）</caption>
          <thead><tr><th>区间</th><th>Anthropic</th><th>区间</th><th>OpenAI</th></tr></thead>
          <tbody>{Array.from({ length: Math.max(ant.length, oai.length) }, (_, i) => (
            <tr key={i}>
              <th scope="row">{ant[i] ? `${ant[i].from.slice(2, 7)} → ${ant[i].to.slice(2, 7)}` : ''}</th>
              <td>{ant[i] ? `${yi(ant[i].v0)} → ${yi(ant[i].v1)}，月均 ${pctSigned(ant[i].monthly)}` : ''}</td>
              <th scope="row">{oai[i] ? `${oai[i].from.slice(2, 7)} → ${oai[i].to.slice(2, 7)}` : ''}</th>
              <td>{oai[i] ? `${yi(oai[i].v0)} → ${yi(oai[i].v1)}，月均 ${pctSigned(oai[i].monthly)}` : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p>按披露点折算，Anthropic 2026 年 1–5 月之间的月均增速在 35%–60%，5 月以后的几段降到 4%–14%；OpenAI 各段大约 8%–13%，10 月以后为零。两家的放缓都与降价同时发生：Anthropic 招股书写明降价使三季度收入少了约 {antCut ? yi(-antCut.value) : '6 亿'}美元；OpenAI 的混合单价按 Ramp 数据从 3 月高点下跌超过六成（《华尔街日报》引 Ramp，读图约数）。</p>

      <div className="ate-callout">
        <h3>利润与算力承诺</h3>
        <ul>
          {antCompute && <li>Anthropic 三季度算力与基础设施成本约 {yi(antCompute.value)}美元，约占收入的 58%；GAAP 营业亏损 {antOp && yi(-antOp.value)}美元（二季度为营业利润 9.7 亿），调整后营业利润率从 19% 降到 15%。招股书不再列毛利润，第三方按“只算服务端算力”得出约 85%，按全部算力约 43%，引用时要看口径。</li>}
          {antCommit && <li>Anthropic 的采购与租赁承诺约 {yi(antCommit.value)}美元，几乎全是算力，约为最新年化收入的 {Math.round(antCommit.value / antLast.v1)} 倍。</li>}
          {oaiCommit && <li>OpenAI 的算力承诺约 {yi(oaiCommit.value)}美元（到本个十年末，《华尔街日报》），约为年化收入的 {Math.round(oaiCommit.value / oaiLast.v1)} 倍；2026 年现金消耗预计约 {oaiBurn && yi(-oaiBurn.value)}美元（原计划约 250 亿），正在进行的融资从 300 亿美元下调到最多 200 亿。</li>}
          <li>承诺金额覆盖多年、含不同可撤销条款，除以年化收入只是规模对照，不是回本或偿债倍数。这些承诺就是云厂商<TabLink tab="cloud" section="ate-backlog">积压订单</TabLink>的另一面：实验室收入增速若明显低于承诺的支付节奏，压力会传到云和 GPU 供应链。</li>
        </ul>
      </div>

      <div className="ate-table-wrap">
        <table>
          <caption className="ate-caption">其他模型公司（有公开出处的最新数字）</caption>
          <thead><tr><th>公司</th><th>数字</th><th>出处</th></tr></thead>
          <tbody>{OTHER_LABS.map(r => {
            const list = pointsOf(r.entity, r.metric)
            if (!list.length) return null
            return <tr key={r.label}><th scope="row">{r.label}</th><td>{list.map(p => `${p.date.slice(0, 7)}：${yi(p.value)}${p.unit === '十亿元' ? '元' : '美元'}`).join('；')}{list[list.length - 1].note && <small className="ate-cell-note">{list[list.length - 1].note!.slice(0, 80)}</small>}</td><td>{list.map(p => <a key={p.date} href={p.url} target="_blank" rel="noopener noreferrer">{p.outlet.slice(0, 18) || '原文'}</a>)}</td></tr>
          })}</tbody>
        </table>
      </div>
      <p className="ate-note">xAI 没有单独的收入，SpaceX 的“超级智能”分部含 Grok、Cursor 与算力出租（报道称 Anthropic 是大客户），不能当作模型收入。DeepSeek 两个报道冲突（4–5 亿与约 10 亿美元）都列出。披露了毛利率的两家中国公司都很低：智谱上半年 26.4%、MiniMax 17.9%。Google 不单独披露 Gemini 收入，它的模型收入体现在 <TabLink tab="cloud">Google Cloud</TabLink>。</p>
      <SourceDetails entities={['Anthropic', 'OpenAI', 'xAI', 'Moonshot', 'DeepSeek', 'Mistral', 'MiniMax', '智谱', '阿里巴巴']} title="实验室数字的出处" />
    </section>
  )
}
