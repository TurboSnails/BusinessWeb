import React from 'react'
import { impliedPriceChange, type Snapshot } from '../data'
import { OPENROUTER, REVENUE } from '../series'
import { annualizedGrowth, capexGuideSum, capexSum, latestOf, monthMove, pointNear, pointsOf, yearMultiple, yoyOf } from '../industry'
import { originShares } from '../openrouter'
import { GrowthLadder, pctSigned, times, yi, type LadderRow } from '../parts'
import { TabLink } from '../nav'
import type { AteTab } from '../tabIds'
import DangerCheck from './DangerCheck'
import PlainFold from '../../../components/PlainFold'
import { TableWrap } from '../../../components/ui'

type Dir = '上升' | '高增长' | '减速' | '持平' | '分化' | '下降' | '上涨'
const DIR_CLASS: Record<Dir, 'up' | 'warn' | 'flat'> = { 上升: 'up', 高增长: 'up', 减速: 'warn', 持平: 'warn', 分化: 'warn', 下降: 'flat', 上涨: 'warn' }

interface Signal { dim: string; tab: AteTab; section?: string; seg?: string; now: string; before: string; dir: Dir }
interface Answer { id: string; q: string; a: string; evidence: React.ReactNode; caveat: React.ReactNode; asOf: string; tab: AteTab; section?: string }

const rev = (company: 'OpenAI' | 'Anthropic', metric = '年化收入') => REVENUE.points
  .filter(p => p.company === company && p.metric === metric)
  .sort((a, b) => a.date.localeCompare(b.date))

/** 一年前（±75 天）最近的一次年化收入披露 */
function yearAgo(list: Array<{ date: string; valueB: number }>, date: string): { date: string; valueB: number } | undefined {
  const target = Date.parse(`${date}T00:00:00Z`) - 365 * 864e5
  let best: { date: string; valueB: number } | undefined, gap = Infinity
  for (const p of list) {
    const d = Math.abs(Date.parse(`${p.date}T00:00:00Z`) - target) / 864e5
    if (d <= 75 && d < gap) { best = p; gap = d }
  }
  return best
}

/** 总览：四个问题的答案卡、各维度最新读数、产业链增速阶梯、危险组合核对 */
export default function OverviewTab({ snapshot, history, lead }: { snapshot: Snapshot; history: Snapshot[]; lead: string }): JSX.Element {
  const g12 = yearMultiple('Google', '每月处理 token（全部产品）')!
  const orLast = OPENROUTER.totals[OPENROUTER.totals.length - 1]
  const orYear = OPENROUTER.totals.find(r => r.week >= new Date(Date.parse(`${orLast.week}T00:00:00Z`) - 364 * 864e5).toISOString().slice(0, 10))!
  const orOrigin = originShares().pop()!
  const s0 = history[0], sPrev = history[history.length - 2] ?? history[0]
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  const sd = pointsOf('GPU 租价', 'Silicon Data H100 neocloud SDH100RT'), sd0 = sd[0], sd1 = sd[sd.length - 1]
  const semi = latestOf('GPU 租价', 'SemiAnalysis H100 现货合约综合指数')!
  // 最近一个月：现货合约综合、新兴云、纯现货三家 H100 指数方向一致才写涨或跌，否则写分化
  const rentMoves = ['SemiAnalysis H100 现货合约综合指数', 'Silicon Data H100 neocloud SDH100RT', 'Ornn H100 SXM 现货']
    .flatMap(metric => { const move = monthMove('GPU 租价', metric); return move ? [move.change] : [] })
  const rentDir: Dir = !rentMoves.length || rentMoves.every(c => c > 0) ? '上涨' : rentMoves.every(c => c < 0) ? '下降' : '分化'
  const rentMonth = rentMoves.map(c => pctSigned(c)).join('、')
  const aws = latestOf('AWS', '季度收入')!, gcp = latestOf('Google Cloud', '季度收入')!, oci = latestOf('Oracle OCI', '季度收入')!
  const cw = latestOf('CoreWeave', '季度收入')!, nb = latestOf('Nebius', '季度收入')!, ali = latestOf('阿里云', '季度收入')!
  const awsY = pointNear('AWS', '季度收入', '2025-09-30')!, gcpY = pointNear('Google Cloud', '季度收入', '2025-09-30')!
  const azure = pointsOf('Azure', '同比增速'), az = azure[azure.length - 1], azY = azure[azure.length - 5]
  const snow = latestOf('Snowflake', '产品收入')!, dbx = latestOf('Databricks', '收入年化')!
  const snowList = pointsOf('Snowflake', '产品收入'), snowY = snowList[snowList.length - 5]
  const fw = pointsOf('Fireworks', '收入年化').filter(p => p.sourceType !== '第三方估算'), fwNow = fw[fw.length - 1], fw0 = fw[0]
  const ant = rev('Anthropic'), antNow = ant[ant.length - 1], antYear = yearAgo(ant, antNow.date)
  const antQ = rev('Anthropic', '季度收入').slice(-3)
  const oai = rev('OpenAI'), oaiNow = oai[oai.length - 1], oaiPrev = oai[oai.length - 2], oaiDec = oai.find(p => p.date === '2025-12-31')
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const gm = pointsOf('Snowflake', '产品毛利率'), gmNow = gm[gm.length - 1], gmY = gm[gm.length - 5]
  const qoqA = antQ.length === 3 ? [antQ[1].valueB / antQ[0].valueB - 1, antQ[2].valueB / antQ[1].valueB - 1] : undefined

  const answers: Answer[] = [
    {
      id: 'usage', q: 'Token 使用趋势', tab: 'usage', asOf: `Google ${g12.to.date.slice(0, 7)}；Ramp ${snapshot.weekEnding}`,
      a: '公开窗口仍在高增长，企业样本在减速',
      evidence: <>Google 全部产品每月处理的 Token 一年 {times(g12.multiple)}；OpenRouter 每周 Token 一年 {times(orLast.tokens / orYear.tokens)}。</>,
      caveat: <>Ramp 企业样本的四周用量增速从 {s0.weekEnding} 的 {pctSigned(s0.tokenUsage)} 降到最新的 {pctSigned(snapshot.tokenUsage)}；各窗口口径不同，不能说全市场仍在加速。</>,
    },
    {
      id: 'price', q: 'Token 价格', tab: 'price', asOf: `Ramp ${snapshot.weekEnding}；GPU ${sd1.date.slice(0, 7)}`,
      a: snapshot.tokenSpend < 0 ? '单价跌得比用量涨得快，企业花费最新一期下降' : '单价在跌，花费仍在增长但慢于用量',
      evidence: <>Ramp 同口径单价 {pctSigned(implied, 1)}、估算花费 {pctSigned(snapshot.tokenSpend, 1)}（最新一期对比 4 周前）；Anthropic 称降价使三季度收入少了约 6 亿美元。</>,
      caveat: <>单价下降包含客户换用便宜型号，花费按标价估算；成本端反而在涨：Silicon Data 指数的 H100 每小时租价，{sd0.date.slice(0, 7)} ${sd0.value.toFixed(2)} → {sd1.date.slice(0, 7)} ${sd1.value.toFixed(2)}{rentDir === '分化' && <>；最近一个月三家指数分头走（{rentMonth}）</>}。</>,
    },
    {
      id: 'cloud', q: 'AI 云增速还在不在', tab: 'cloud', asOf: `${aws.period}`,
      a: '还在，而且三大云都在提速',
      evidence: <>同比增速一年前 → 现在：AWS {pctSigned(yoyOf(awsY))} → {pctSigned(yoyOf(aws))}，Azure +{azY?.value}% → +{az.value}%，Google Cloud {pctSigned(yoyOf(gcpY))} → {pctSigned(yoyOf(gcp))}；管理层都说受产能限制。</>,
      caveat: <>这是整个云分部，不是纯 AI 收入；积压订单高度集中在几家仍在亏损的模型公司。</>,
    },
    {
      id: 'labs', q: '前沿实验室增速', tab: 'labs', section: 'ate-labs-growth', asOf: `${oaiNow.date}`,
      a: '分化：Anthropic 仍高增长但在放慢，OpenAI 两个月持平',
      evidence: <>Anthropic 年化 {yi(antNow.valueB)}美元，季度环比 {qoqA ? `${pctSigned(qoqA[0])} → ${pctSigned(qoqA[1])}` : '—'}；OpenAI 年化 {oaiPrev.date.slice(0, 7)} 与 {oaiNow.date.slice(0, 7)} 都约 {yi(oaiNow.valueB)}美元（报道，OpenAI 有异议）。</>,
      caveat: <>披露稀疏、两家收入口径不同（总额 / 净额）；“降价吃掉用量增长”与数据一致，但无法拆出价格、型号组合和订阅各自的影响。</>,
    },
  ]

  const signals: Signal[] = [
    { dim: 'Token 用量（企业样本）', tab: 'usage', now: `Ramp 四周用量 ${pctSigned(snapshot.tokenUsage, 1)}`, before: `上一期 ${pctSigned(sPrev.tokenUsage, 1)}，首期 ${pctSigned(s0.tokenUsage, 1)}`, dir: snapshot.tokenUsage < sPrev.tokenUsage ? '减速' : '上升' },
    { dim: 'OpenRouter 开发者渠道', tab: 'openrouter', now: `每周 ${(orLast.tokens / 1e12).toFixed(0)} 万亿 Token；中国开发商 ${orOrigin.china.toFixed(1)}%`, before: `一年前每周 ${(orYear.tokens / 1e12).toFixed(1)} 万亿`, dir: '高增长' },
    { dim: 'Claude vs OpenAI（企业）', tab: 'rivals', now: `Ramp 花费份额 ${(snapshot.spendShare.anthropic.now * 100).toFixed(1)}% : ${(snapshot.spendShare.openai.now * 100).toFixed(1)}%`, before: `4 周前 ${(snapshot.spendShare.anthropic.prev * 100).toFixed(1)}% : ${(snapshot.spendShare.openai.prev * 100).toFixed(1)}%`, dir: '分化' },
    { dim: 'Token 单价', tab: 'price', now: `同口径 ${pctSigned(implied, 1)}`, before: `花费 ${pctSigned(snapshot.tokenSpend, 1)}、用量 ${pctSigned(snapshot.tokenUsage, 1)}`, dir: '下降' },
    { dim: 'GPU 租价', tab: 'price', section: 'ate-compute', now: `H100 每小时 $${sd1.value.toFixed(2)}（Silicon Data 指数，${sd1.date.slice(0, 7)}）；$${semi.value.toFixed(2)}（SemiAnalysis 指数，${semi.date.slice(0, 7)}）`, before: `Silicon Data ${sd0.date.slice(0, 7)} $${sd0.value.toFixed(2)}；近一个月 SemiAnalysis、Silicon Data、Ornn 分别 ${rentMonth}`, dir: rentDir },
    { dim: '推理平台', tab: 'middle', seg: 'inference', now: `Fireworks 年化 ${yi(fwNow.value)}美元以上（${fwNow.date.slice(0, 7)}）`, before: `${fw0.date.slice(0, 7)} 约 ${yi(fw0.value)}`, dir: '高增长' },
    { dim: '数据平台', tab: 'middle', seg: 'data', now: `Snowflake 产品收入 ${pctSigned(yoyOf(snow))}；毛利率 ${gmNow.value}%`, before: `一年前 ${pctSigned(yoyOf(snowY))}；毛利率 ${gmY.value}%`, dir: '上升' },
    { dim: 'AI 云', tab: 'cloud', now: `AWS ${pctSigned(yoyOf(aws))}、Azure +${az.value}%、Google Cloud ${pctSigned(yoyOf(gcp))}`, before: `一年前 ${pctSigned(yoyOf(awsY))}、+${azY?.value}%、${pctSigned(yoyOf(gcpY))}`, dir: '上升' },
    { dim: '资本开支', tab: 'cloud', section: 'ate-capex', now: `四大云三季度 ${capNow ? yi(capNow) : '—'}美元，同比 ${capNow && capAgo ? pctSigned(capNow / capAgo - 1) : '—'}`, before: `2026 年指引合计约 ${yi(capexGuideSum())}`, dir: '上升' },
    { dim: '前沿实验室', tab: 'labs', now: `Anthropic 年化 ${yi(antNow.valueB)}；OpenAI 约 ${yi(oaiNow.valueB)}`, before: `Anthropic 环比 ${qoqA ? pctSigned(qoqA[1]) : '—'}（上季 ${qoqA ? pctSigned(qoqA[0]) : '—'}）；OpenAI ${oaiPrev.date.slice(0, 7)} 起持平`, dir: '分化' },
  ]

  const fwG = annualizedGrowth(fw0, fwNow)
  const oaiG = oaiDec ? annualizedGrowth({ date: oaiDec.date, value: oaiDec.valueB }, { date: oaiNow.date, value: oaiNow.valueB }) : undefined
  const L1 = 'Token 需求', L2 = '模型与中间层（收入）', L3 = '云与算力'
  const ladder: LadderRow[] = [
    { layer: L1, label: 'Google Token 量', multiple: g12.multiple, basis: '同比', detail: `每月处理量 ${g12.from.date.slice(0, 7)} → ${g12.to.date.slice(0, 7)}`, recent: `${g12.to.date.slice(0, 7)} 后未再公布` },
    { layer: L1, label: 'OpenRouter Token 量', multiple: orLast.tokens / orYear.tokens, basis: '同比', detail: `每周处理量 ${orYear.week} → ${orLast.week}` },
    ...(antYear ? [{ layer: L2, label: 'Anthropic 年化收入', multiple: antNow.valueB / antYear.valueB, basis: '同比' as const, detail: `${antYear.date} → ${antNow.date}`, recent: qoqA ? `近一季环比 ${pctSigned(qoqA[1])}，上季 ${pctSigned(qoqA[0])}` : undefined }] : []),
    ...(oaiG !== undefined && oaiDec ? [{ layer: L2, label: 'OpenAI 年化收入', multiple: 1 + oaiG, basis: '折年' as const, detail: `${oaiDec.date} → ${oaiNow.date}，按 11 个月折算成一年`, recent: `${oaiPrev.date.slice(0, 7)} 起持平` }] : []),
    ...(fwG !== undefined ? [{ layer: L2, label: 'Fireworks 年化收入', multiple: 1 + fwG, basis: '折年' as const, detail: `${fw0.date} → ${fwNow.date}，按时长折算成一年`, recent: `${fwNow.date.slice(0, 7)} 后无新数` }] : []),
    { layer: L2, label: 'Databricks 年化收入', multiple: 1 + (dbx.yoy ?? 0), basis: '下限', detail: `${dbx.date.slice(0, 7)} 公司披露“超过”该增速` },
    { layer: L2, label: 'Snowflake 产品收入', multiple: 1 + (yoyOf(snow) ?? 0), basis: '同比', detail: `${snow.period}`, recent: '连续四季加速' },
    { layer: L3, label: 'Nebius 收入', multiple: 1 + (yoyOf(nb) ?? 0), basis: '同比', detail: `${nb.period}` },
    { layer: L3, label: 'CoreWeave 收入', multiple: 1 + (yoyOf(cw) ?? 0), basis: '同比', detail: `${cw.period}` },
    { layer: L3, label: 'Oracle OCI 收入', multiple: 1 + (yoyOf(oci) ?? 0), basis: '同比', detail: `截至 ${oci.date.slice(0, 7)} 的季度` },
    { layer: L3, label: 'Google Cloud 收入', multiple: 1 + (yoyOf(gcp) ?? 0), basis: '同比', detail: `${gcp.period}` },
    { layer: L3, label: '阿里云收入', multiple: 1 + (yoyOf(ali) ?? 0), basis: '同比', detail: `${ali.period}，人民币` },
    { layer: L3, label: 'Azure 收入', multiple: 1 + az.value / 100, basis: '同比', detail: `${az.period}` },
    { layer: L3, label: 'AWS 收入', multiple: 1 + (yoyOf(aws) ?? 0), basis: '同比', detail: `${aws.period}` },
    ...(capNow && capAgo ? [{ layer: L3, label: '四大云资本开支', multiple: capNow / capAgo, basis: '同比' as const, detail: '2026 年三季度对比 2025 年三季度' }] : []),
  ]

  return (
    <>
      <PlainFold id="ate-ov" className="ate-section" title="四个问题的答案" plain={`用量还在涨；${implied < 0 ? '单价在跌' : '单价没有再跌'}；云公司还在提速；两家头部 AI 公司走势不一样。`}>
        <p className="ate-lead">{lead}</p>
        <div className="ate-answers">
          {answers.map(a => (
            <article className="ate-answer-card" key={a.id} aria-labelledby={`ans-${a.id}`}>
              <h3 id={`ans-${a.id}`}><span>{a.q}</span>{a.a}</h3>
              <p><b>依据</b>{a.evidence}</p>
              <p className="ate-answer-card__caveat"><b>限制</b>{a.caveat}</p>
              <p className="ate-answer-card__foot"><span>截至 {a.asOf}</span><TabLink tab={a.tab} section={a.section}>看详情 →</TabLink></p>
            </article>
          ))}
        </div>
        <p className="ate-note">产业链含义：需求端与云端都很强，最先承压的是要用降价换份额的模型公司；它们的收入能否重新加速，决定云厂商的积压订单能否如期变成收入。中间层（推理平台、数据平台）收入在加速，但 Snowflake 的毛利率已被 AI 工作负载摊薄。据此对芯片、云、模型、应用各层与公司的研究评级见 <TabLink tab="invest">投资建议</TabLink>。</p>
      </PlainFold>

      <PlainFold id="ate-signals" className="ate-section" title="各维度的最新读数" plain={`${signals.length} 项里，${signals.filter(s => s.dir === '上升' || s.dir === '高增长').length} 项在加快或快速增长，其余在放慢、下降或分化。`}>
        <TableWrap label="各维度最新读数" className="ate-table-wrap">
          <table className="ate-signal-table">
            <thead><tr><th>维度</th><th>最新</th><th>对比</th><th>方向</th></tr></thead>
            <tbody>{signals.map(s => (
              <tr key={s.dim}>
                <th scope="row"><TabLink tab={s.tab} section={s.section} seg={s.seg}>{s.dim}</TabLink></th>
                <td>{s.now}</td>
                <td>{s.before}</td>
                <td><span className={`ate-dir ate-dir--${DIR_CLASS[s.dir]}`}>{s.dir}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
        <p className="ate-note">点维度名进入对应页签。“方向”比较的是增速本身：上升 = 增速比之前高，减速 = 仍在增长但增速回落，分化 = 同一层的公司走势相反。</p>
      </PlainFold>

      <PlainFold id="ate-chain" className="ate-section" title="沿着产业链看增速" plain="用量和新公司一年涨好几倍；大云公司涨得慢一些，但盘子大得多。">
        <p>把每一层最新的增速放在一起：Token 量和新兴公司一年几倍到十几倍，越往产业链上游的大型云增速越低、但基数大得多。年度倍数会掩盖近期变化，所以实验室等行尾另写了近期走势；口径不同（同比、按时长折算、披露下限）的行只能看量级，不能排名。</p>
        <GrowthLadder title="各层最新增速" rows={ladder} note={<>同比 = 与一年前同期比；折年 = 两次披露之间的增长按时长折算成一年；下限 = 公司只说“超过”这个数。悬停一行看区间。</>} />
      </PlainFold>

      <DangerCheck snapshot={snapshot} />
    </>
  )
}
