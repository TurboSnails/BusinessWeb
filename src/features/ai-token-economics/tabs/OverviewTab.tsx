import React from 'react'
import { impliedPriceChange, type Snapshot } from '../data'
import { OPENROUTER, REVENUE } from '../series'
import { FUNDING, annualizedGrowth, capexGuideSum, capexSum, latestOf, pointsOf, yearMultiple, yoyOf } from '../industry'
import { originShares } from '../openrouter'
import { GrowthLadder, pctSigned, times, yi, type LadderRow } from '../parts'
import type { AteTab } from '../tabIds'

type Dir = '加速' | '强劲' | '持平' | '放缓' | '分化' | '下降' | '上涨'
const DIR_CLASS: Record<Dir, 'up' | 'warn' | 'flat'> = { 加速: 'up', 强劲: 'up', 持平: 'flat', 下降: 'flat', 放缓: 'warn', 分化: 'warn', 上涨: 'warn' }
interface Signal { dim: string; tab: AteTab; reading: string; dir: Dir; verdict: string }

const rev = (company: 'OpenAI' | 'Anthropic', date?: string) => REVENUE.points
  .filter(p => p.company === company && p.metric === '年化收入' && (!date || p.date === date))
  .sort((a, b) => a.date.localeCompare(b.date))

/** 总览：七个维度的信号表、产业链增速阶梯、结论与下一步要看的读数 */
export default function OverviewTab({ snapshot, onNavigate }: { snapshot: Snapshot; onNavigate: (tab: AteTab) => void }): JSX.Element {
  const gm12 = yearMultiple('Google', '每月处理 token（全部产品）')!, gNow = gm12.to, gYear = gm12.from
  const orLast = OPENROUTER.totals[OPENROUTER.totals.length - 1]
  const orYear = OPENROUTER.totals.find(r => r.week >= new Date(Date.parse(`${orLast.week}T00:00:00Z`) - 364 * 864e5).toISOString().slice(0, 10))!
  const orOrigin = originShares().pop()!
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  const sd = pointsOf('GPU 租价', 'Silicon Data H100 neocloud SDH100RT')
  const aws = latestOf('AWS', '季度收入')!, gcp = latestOf('Google Cloud', '季度收入')!, oci = latestOf('Oracle OCI', '季度收入')!
  const cw = latestOf('CoreWeave', '季度收入')!, nb = latestOf('Nebius', '季度收入')!, ali = latestOf('阿里云', '季度收入')!
  const az = pointsOf('Azure', '同比增速').pop()!
  const snow = latestOf('Snowflake', '产品收入')!, dbx = latestOf('Databricks', '收入年化')!
  const fw = pointsOf('Fireworks', '收入年化').filter(p => p.sourceType !== '第三方估算'), fwNow = fw[fw.length - 1], fw0 = fw[0]
  const bt = FUNDING.filter(f => f.entity === 'Baseten' && f.postMoneyB && !f.round.includes('传闻'))
  const btLast = bt[bt.length - 1], btYear = bt.find(f => Date.parse(`${f.date}T00:00:00Z`) >= Date.parse(`${btLast.date}T00:00:00Z`) - 365 * 864e5)!
  const ant = rev('Anthropic'), antNow = ant[ant.length - 1], antYear = pointNearRev(ant, antNow.date)
  const oai = rev('OpenAI'), oaiNow = oai[oai.length - 1], oaiPrev = oai[oai.length - 2], oaiDec = rev('OpenAI', '2025-12-31')[0]
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const backlog = ['AWS|积压订单', 'Google Cloud|积压订单', 'Microsoft|商业 RPO', 'Oracle|RPO', 'CoreWeave|积压订单'].reduce((s, k) => { const [e, m] = k.split('|'); return s + (latestOf(e, m)?.value ?? 0) }, 0)
  const gm = pointsOf('Snowflake', '产品毛利率'), gmNow = gm[gm.length - 1], gmYear = gm[gm.length - 5]

  const signals: Signal[] = [
    { dim: 'Token 用量', tab: 'usage', dir: '强劲', reading: `Google 全部产品每月 ${(gNow.value / 1000).toFixed(1)} 千万亿 Token，一年 ${times(gNow.value / gYear.value)}；OpenRouter 一年 ${times(orLast.tokens / orYear.tokens)}`, verdict: '各窗口都在以每年数倍的速度涨，没有放缓迹象' },
    { dim: 'OpenRouter', tab: 'openrouter', dir: '强劲', reading: `每周 ${(orLast.tokens / 1e12).toFixed(0)} 万亿 Token；中国开发商合计 ${orOrigin.china.toFixed(0)}%，美国闭源四家 ${orOrigin.usClosed.toFixed(0)}%`, verdict: '开发者渠道转向低价开源模型，闭源份额降到个位数但绝对量仍涨' },
    { dim: 'Claude vs OpenAI', tab: 'rivals', dir: '分化', reading: `Ramp 企业支出份额 ${(snapshot.spendShare.anthropic.now * 100).toFixed(0)}% : ${(snapshot.spendShare.openai.now * 100).toFixed(0)}%；实付单价 4 周 ${pctSigned(snapshot.price.anthropic.change)} : ${pctSigned(snapshot.price.openai.change)}`, verdict: '企业与开发者偏向 Claude，OpenAI 降价更猛、收入停滞' },
    { dim: 'Token 价格', tab: 'price', dir: '下降', reading: `Ramp 同口径单价 ${pctSigned(implied, 1)}（${snapshot.weekEnding} 当周对比 4 周前）；Anthropic 降价使三季度收入少约 6 亿美元`, verdict: '实付单价快速下降，降价集中在 2026 年下半年' },
    { dim: '算力价格', tab: 'price', dir: '上涨', reading: `H100 新兴云租价 ${sd[0]?.date.slice(0, 7)} $${sd[0]?.value.toFixed(2)} → ${sd[sd.length - 1]?.date.slice(0, 7)} $${sd[sd.length - 1]?.value.toFixed(2)}`, verdict: 'GPU 供不应求，成本端没有跟着降' },
    { dim: '推理平台', tab: 'inference', dir: '加速', reading: `Fireworks 年化收入 ${yi(fw0.value)} → ${yi(fwNow.value)}美元（${fw0.date.slice(0, 7)} → ${fwNow.date.slice(0, 7)}）；Baseten 估值 ${btYear.date.slice(0, 7)} ${yi(btYear.postMoneyB!)} → ${btLast.date.slice(0, 7)} ${yi(btLast.postMoneyB!)}美元`, verdict: '开源模型 Token 增长最快，平台间暂无价格战' },
    { dim: '数据平台', tab: 'data', dir: '加速', reading: `Snowflake 产品收入 ${pctSigned(yoyOf(snow))}（连续四季加速）；Databricks 年化 ${yi(dbx.value)}美元、同比 ${pctSigned(dbx.yoy)} 以上`, verdict: `AI 拉动消费，但 Snowflake 毛利率从 ${gmYear.value}% 降到 ${gmNow.value}%` },
    { dim: 'AI 云', tab: 'cloud', dir: '加速', reading: `AWS ${pctSigned(yoyOf(aws))}、Azure +${az.value}%、Google Cloud ${pctSigned(yoyOf(gcp))}；积压订单合计约 ${yi(backlog)}美元`, verdict: '增速在加速，受产能而不是需求限制' },
    { dim: '资本开支', tab: 'cloud', dir: '加速', reading: `四大云三季度 ${capNow ? yi(capNow) : '—'}美元，同比 ${capNow && capAgo ? pctSigned(capNow / capAgo - 1) : '—'}；2026 年指引合计约 ${yi(capexGuideSum())}`, verdict: '投入增速高于云收入增速，回本依赖积压订单兑现' },
    { dim: '前沿实验室', tab: 'labs', dir: '分化', reading: `Anthropic 年化 ${yi(antNow.valueB)}美元（一年 ${antYear ? times(antNow.valueB / antYear.valueB) : '—'}，近期放缓）；OpenAI ${oaiPrev.date.slice(0, 7)} → ${oaiNow.date.slice(0, 7)} 停在约 ${yi(oaiNow.valueB)}`, verdict: '用量增长被降价吃掉的迹象最先出现在 OpenAI' },
  ]

  const growth = (a?: { date: string; value: number }, b?: { date: string; value: number }) => a && b ? annualizedGrowth(a, b) : undefined
  const fwG = growth(fw0, fwNow), oaiG = growth(oaiDec && { date: oaiDec.date, value: oaiDec.valueB }, { date: oaiNow.date, value: oaiNow.valueB })
  const ladder: LadderRow[] = [
    { label: 'Google Token 量', multiple: gNow.value / gYear.value, tone: 'a', detail: `每月处理量 ${gYear.date.slice(0, 7)} → ${gNow.date.slice(0, 7)}` },
    { label: 'OpenRouter Token 量', multiple: orLast.tokens / orYear.tokens, tone: 'a', detail: `每周处理量 ${orYear.week} → ${orLast.week}` },
    ...(antYear ? [{ label: 'Anthropic 年化收入', multiple: antNow.valueB / antYear.valueB, tone: 'b' as const, detail: `${antYear.date} → ${antNow.date}` }] : []),
    ...(oaiG !== undefined ? [{ label: 'OpenAI 年化收入', multiple: 1 + oaiG, tone: 'b' as const, detail: `${oaiDec.date} → ${oaiNow.date}，按 11 个月折算成一年；最近两个月持平` }] : []),
    ...(fwG !== undefined ? [{ label: 'Fireworks 年化收入', multiple: 1 + fwG, tone: 'b' as const, detail: `${fw0.date} → ${fwNow.date}，按时长折算成一年` }] : []),
    { label: 'Databricks 年化收入', multiple: 1 + (dbx.yoy ?? 0), tone: 'b', detail: `${dbx.date.slice(0, 7)} 公司披露的同比（下限）` },
    { label: 'Snowflake 产品收入', multiple: 1 + (yoyOf(snow) ?? 0), tone: 'b', detail: `${snow.period}，同比` },
    { label: 'Nebius 收入', multiple: 1 + (yoyOf(nb) ?? 0), tone: 'c', detail: `${nb.period}，同比` },
    { label: 'CoreWeave 收入', multiple: 1 + (yoyOf(cw) ?? 0), tone: 'c', detail: `${cw.period}，同比` },
    { label: 'Oracle OCI 收入', multiple: 1 + (yoyOf(oci) ?? 0), tone: 'c', detail: `截至 ${oci.date.slice(0, 7)} 的季度，同比` },
    { label: 'Google Cloud 收入', multiple: 1 + (yoyOf(gcp) ?? 0), tone: 'c', detail: `${gcp.period}，同比` },
    { label: '阿里云收入', multiple: 1 + (yoyOf(ali) ?? 0), tone: 'c', detail: `${ali.period}，同比（人民币）` },
    { label: 'Azure 收入', multiple: 1 + az.value / 100, tone: 'c', detail: `${az.period}，同比` },
    { label: 'AWS 收入', multiple: 1 + (yoyOf(aws) ?? 0), tone: 'c', detail: `${aws.period}，同比` },
    ...(capNow && capAgo ? [{ label: '四大云资本开支', multiple: capNow / capAgo, tone: 'c' as const, detail: '2026 年三季度对比 2025 年三季度（Amazon、微软、Alphabet、Meta 合计）' }] : []),
  ]

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-ov">
        <h2 id="ate-ov">结论</h2>
        <div className="ate-callout ate-answer">
          <ol>
            <li><b>Token 使用趋势：还在加速。</b>Google 全部产品的月处理量一年 {times(gNow.value / gYear.value)}，豆包 9 个月 6 倍，开源模型渠道（OpenRouter、Fireworks）一年数倍到几十倍；消费端用户数接近饱和，增长来自每人用得更多和智能体调用。</li>
            <li><b>价格：Token 越来越便宜，算力越来越贵。</b>企业实付单价在 2026 年下半年明显下降，开源模型每百万 Token 只收几美分；GPU 租价却从 2025 年底起上涨约四成。售价与成本的剪刀差压在模型公司和推理平台身上。</li>
            <li><b>AI 云增速：还在，而且在加速。</b>AWS、Azure、Google Cloud 的增速连续几个季度上升，Oracle、CoreWeave、Nebius 翻倍以上；积压订单合计约 {yi(backlog)}美元，四大云资本开支同比 {capNow && capAgo ? pctSigned(capNow / capAgo - 1) : '—'}。云厂商目前受产能而不是需求限制。</li>
            <li><b>前沿实验室增速：开始分化。</b>Anthropic 年化收入一年{antYear ? ` ${times(antNow.valueB / antYear.valueB)}` : '十几倍'}，但季度环比从约 145% 降到 47%；OpenAI 年化收入 9–11 月停在约 500 亿美元。实验室是唯一出现“用量涨、收入不涨”的一层，而它们的算力承诺是年化收入的十几倍。</li>
            <li><b>中间层：收入加速，利润变薄。</b>Databricks、Snowflake、Fireworks、Baseten 都在提速，但 Token 成本多是转付给模型公司或 GPU 供应商，Snowflake 毛利率已被 AI 摊薄。</li>
          </ol>
          <p className="ate-note">一句话：需求端和云端都很强，最先承压的是夹在中间、要用降价换份额的模型公司；它们的收入能否重新加速，决定云厂商积压订单能否兑现。各项依据见下方表格与各页签。</p>
        </div>
      </section>

      <section className="ate-section" aria-labelledby="ate-signals">
        <h2 id="ate-signals">十个维度的信号</h2>
        <div className="ate-table-wrap">
          <table className="ate-signal-table">
            <thead><tr><th>维度</th><th>最新读数</th><th>方向</th><th>判断</th></tr></thead>
            <tbody>{signals.map(s => (
              <tr key={s.dim}>
                <th scope="row"><button type="button" className="ate-linkbtn" onClick={() => onNavigate(s.tab)}>{s.dim}</button></th>
                <td>{s.reading}</td>
                <td><span className={`ate-dir ate-dir--${DIR_CLASS[s.dir]}`}>{s.dir}</span></td>
                <td>{s.verdict}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="ate-note">点维度名进入对应页签看图和出处。“方向”是相对前几个季度的变化：加速 = 增速在上升，分化 = 同层公司走势相反。</p>
      </section>

      <section className="ate-section" aria-labelledby="ate-chain">
        <h2 id="ate-chain">沿着产业链看增速</h2>
        <p>把每一层最新的同比增速放在一起（对数刻度，1 倍 = 没增长）：Token 量与新兴公司的收入一年几倍到十几倍，越往下游的大型云平台增速越低，但基数大得多。真正需要盯住的是中间这一格：模型公司的收入增速如果掉到云厂商资本开支增速以下，整条链的回报就开始承压。</p>
        <GrowthLadder title="各层最新的同比增速" unit=" · 从上到下：Token 需求 → 模型与中间层 → 云与算力" rows={ladder} />
        <ol className="ate-flow" aria-label="钱沿产业链的流向">
          <li><b>用户与企业</b><span>ChatGPT 周活约 12 亿；美国约半数企业为 AI 付费（Ramp）</span></li>
          <li><b>应用</b><span>Cursor、Notion、Harvey 等，多数也靠融资扩张，是推理平台与模型公司的大客户</span></li>
          <li><b>模型</b><span>闭源：Anthropic 年化 {yi(antNow.valueB)}、OpenAI 约 {yi(oaiNow.valueB)}美元；开源经推理平台：Fireworks 年化 {yi(fwNow.value)}美元以上</span></li>
          <li><b>数据平台</b><span>Databricks 年化 {yi(dbx.value)}、Snowflake 产品收入季度 {yi(snow.value)}美元，替客户调用模型</span></li>
          <li><b>云与算力</b><span>三大云季度收入合计约 {yi(aws.value + gcp.value + 33.165)}美元；积压订单约 {yi(backlog)}；四大云季度资本开支 {capNow && yi(capNow)}美元</span></li>
        </ol>
      </section>

      <section className="ate-section" aria-labelledby="ate-views">
        <h2 id="ate-views">两种读法</h2>
        <div className="ate-two">
          <div className="ate-box">
            <h3>偏乐观</h3>
            <ul>
              <li>Token 用量每年数倍，价格弹性足够：Anthropic 在降价的同时收入一年涨了十倍以上。</li>
              <li>云厂商利润率在投入加速时仍在上升（AWS 约 39%、Google Cloud 约 36%），说明新算力租得出去。</li>
              <li>需求在扩散：Snowflake、Databricks 这类企业数据平台开始被 AI 带动，客户不再只是 AI 初创公司。</li>
            </ul>
          </div>
          <div className="ate-box">
            <h3>偏谨慎</h3>
            <ul>
              <li>OpenAI 年化收入两个月不涨，Anthropic 环比增速快速回落，同时两家都在降价。</li>
              <li>云厂商积压订单高度集中在几家仍在亏损的实验室；实验室的算力承诺是年化收入的十几倍。</li>
              <li>GPU 涨价、Token 降价，中间层（推理平台、数据平台）的毛利被挤压；Fireworks、Baseten 的估值已是收入的十几到几十倍。</li>
            </ul>
          </div>
        </div>
      </section>
    </>
  )
}

/** 一年前（±75 天）最近的一次年化收入披露 */
function pointNearRev(list: Array<{ date: string; valueB: number }>, date: string): { date: string; valueB: number } | undefined {
  const target = Date.parse(`${date}T00:00:00Z`) - 365 * 864e5
  let best: { date: string; valueB: number } | undefined, gap = Infinity
  for (const p of list) {
    const d = Math.abs(Date.parse(`${p.date}T00:00:00Z`) - target) / 864e5
    if (d <= 75 && d < gap) { best = p; gap = d }
  }
  return best
}

