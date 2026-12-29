import { Details } from '../../../components/ui/Details'
import React, { useMemo } from 'react'
import TimeSeriesChart from '../TimeSeriesChart'
import { TabLink } from '../nav'
import { FUNDING, latestOf, pointsOf, revenuePerMillionTokens, type IndustryPoint } from '../industry'
import type { TsSeries } from '../series'
import pricingRaw from '../industry.json'
import { CommentaryList, Kpis, SourceDetails, times, yi } from '../parts'
import { TableWrap } from '../../../components/ui'

interface Price { entity: string; model: string; date: string; inputPerM: number; outputPerM: number | null; url: string; note?: string }
const PRICING = (pricingRaw as unknown as { pricing: Price[] }).pricing
const bn = (v: number) => yi(v)
const usd = (v: number) => `$${v >= 1 ? v.toFixed(2).replace(/\.00$/, '') : v.toFixed(2)}`

const toPoints = (list: IndustryPoint[]) => list.map(p => ({ t: p.date, v: p.value, note: `${p.outlet}（${p.sourceType}）${p.note ? ` · ${p.note.slice(0, 40)}` : ''}` }))
const actual = (e: string, m: string) => pointsOf(e, m).filter(p => p.sourceType !== '第三方估算')
const estimate = (e: string, m: string) => pointsOf(e, m).filter(p => p.sourceType === '第三方估算')

/** 两家都上架、名称可对应的开源模型（Token 价，美元 / 百万 Token） */
const SAME_MODELS: Array<{ label: string; fw: string; bt: string }> = [
  { label: 'DeepSeek V4.1 Flash', fw: 'DeepSeek V4.1 Flash', bt: 'DeepSeek V4.1 Flash 1017' },
  { label: 'Kimi K3.1 Pro', fw: 'Kimi K3.1 Pro', bt: 'Kimi K3.1 Pro' },
  { label: 'Kimi K3', fw: 'Kimi K3', bt: 'Kimi K3' },
  { label: 'GLM 5.3', fw: 'GLM 5.3', bt: 'GLM-5.4 / GLM-5.3' },
  { label: 'GLM 5.3 Flash', fw: 'GLM 5.3 Flash', bt: 'GLM-5.3-Flash' },
  { label: 'gpt-oss-120b', fw: 'gpt-oss-120b', bt: 'GPT OSS 120B' },
]
const priceOf = (entity: string, model: string) => PRICING.find(p => p.entity === entity && p.model === model)

export default function InferenceTab(): JSX.Element {
  const arr = useMemo<TsSeries[]>(() => [
    { key: 'fw', label: 'Fireworks', tone: 6, source: '见各点出处', gapDays: 400, points: toPoints(actual('Fireworks', '收入年化')) },
    { key: 'bt', label: 'Baseten（第三方估算）', tone: 2, dashed: true, source: 'Sacra 估算', gapDays: 400, points: toPoints(estimate('Baseten', '收入年化')) },
    { key: 'together', label: 'Together AI（估算）', tone: 5, dotsOnly: true, source: 'Sacra 估算', points: toPoints(pointsOf('Together AI', '收入年化')) },
    { key: 'modal', label: 'Modal', tone: 7, dotsOnly: true, source: '公司公告', points: toPoints(pointsOf('Modal', '收入年化')) },
  ], [])
  const valuation = useMemo<TsSeries[]>(() => ['Fireworks', 'Baseten', 'Together AI', 'Modal'].map((e, i) => ({
    key: e, label: e, tone: [6, 2, 5, 7][i], source: '融资公告与报道', gapDays: 800,
    points: FUNDING.filter(f => f.entity === e && f.postMoneyB !== undefined && !f.round.includes('传闻')).map(f => ({ t: f.date, v: f.postMoneyB!, note: `${f.round}，融资 ${f.amountB ? yi(f.amountB) : '—'}美元${f.lead ? `，${f.lead.slice(0, 30)}` : ''}` })),
  })), [])

  const fwArr = actual('Fireworks', '收入年化'), fwNow = fwArr[fwArr.length - 1]
  const fwC = fwArr.find(p => p.date.startsWith('2025-10'))
  const fwTok = pointsOf('Fireworks', '日处理 token'), tokNow = fwTok[fwTok.length - 1], tok0 = fwTok[0]
  const rpm0 = fwC ? revenuePerMillionTokens(fwC.value, tok0.value) : undefined
  const rpm1 = revenuePerMillionTokens(fwNow.value, tokNow.value)
  const fwRounds = FUNDING.filter(f => f.entity === 'Fireworks' && f.postMoneyB)
  const btRounds = FUNDING.filter(f => f.entity === 'Baseten' && f.postMoneyB && !f.round.includes('传闻'))
  const fwLast = fwRounds[fwRounds.length - 1], btLast = btRounds[btRounds.length - 1], btFirst = btRounds[0]
  const btYear = btRounds.find(f => Date.parse(`${f.date}T00:00:00Z`) >= Date.parse(`${btLast.date}T00:00:00Z`) - 365 * 864e5)!
  const btGrowth = latestOf('Baseten', '收入同比倍数')
  const silicon = pointsOf('GPU 租价', 'Silicon Data H100 neocloud SDH100RT')
  const modelRows = SAME_MODELS.map(m => ({ ...m, fw: priceOf('Fireworks', m.fw), bt: priceOf('Baseten', m.bt) }))
  const comparableModels = modelRows.filter(m => m.fw && m.bt)
  const samePriceCount = comparableModels.filter(m => m.fw!.inputPerM === m.bt!.inputPerM && m.fw!.outputPerM === m.bt!.outputPerM).length

  return (
    <>
      <section className="ate-section" aria-labelledby="ate-inf">
        <h2 id="ate-inf">推理平台：所观察的开源推理渠道增长很快</h2>
        <p>Fireworks 和 Baseten 不训练大模型，而是把 DeepSeek、Kimi、Qwen、GLM 等开源模型（以及客户自己微调的版本）跑在租来的 GPU 上，按 Token 或按 GPU 时长收费。它们站在“便宜 Token”这一侧：OpenAI、Anthropic 降价拿走的是企业主力用量，开源模型拿走的是对成本敏感的大批量调用。这些公司的公开披露显示，所观察渠道的收入和估值增长很快，但不能据此代表整个开源模型市场。</p>
        <Kpis label="推理平台关键数字" items={[
          { label: 'Fireworks 年化收入', value: `${yi(fwNow.value)}美元以上`, sub: `${fwNow.date} · 2025-10 为 ${fwC ? yi(fwC.value) : '—'}` },
          { label: 'Fireworks 日处理量', value: `${tokNow.value} 万亿 Token`, sub: `${tokNow.date} · ${tok0.date.slice(0, 7)} 为 ${tok0.value} 万亿` },
          { label: 'Fireworks 估值', value: `${yi(fwLast.postMoneyB!)}美元`, sub: `${fwLast.date} ${fwLast.round}` },
          { label: 'Baseten 收入增速', value: btGrowth ? `${btGrowth.value} 倍` : '—', sub: `同比（${btGrowth?.date.slice(0, 7)} 公告）；之后半年 ARR 再涨 3 倍` },
          { label: 'Baseten 估值', value: `${yi(btLast.postMoneyB!)}美元`, sub: `${btLast.date} ${btLast.round} · ${btYear.date.slice(0, 7)} 为 ${yi(btYear.postMoneyB!)}` },
        ]} />

        <TimeSeriesChart title="年化收入" unit="美元；虚线与空点为第三方估算" series={arr} format={bn} log>
          <p>Fireworks 年化收入在 2025 年 3 月前后约 1 亿美元（投资方 Bessemer 的说法），2025 年 10 月超过 {fwC && yi(fwC.value)}，2026 年 5 月超过 8 亿，7 月超过 {yi(fwNow.value)}美元，16 个月约 10 倍。Baseten 没有公布美元收入，只说 2026 年 6 月时收入同比 20 倍、推理量同比 40 倍，12 月又说年化收入比 6 月高 3 倍、净美元留存率超过 400%（老客户一年后花的钱是原来的 4 倍多）。图中 Baseten 的两点是 Sacra 的估算，只作量级参考。</p>
          <p className="ate-note">“超过 X”按 X 画，是下限。Modal 的年化收入中约 3 亿美元来自代码沙箱，不全是推理；Together AI 的 11.5 亿美元是年化订单（bookings），不是收入，图上用的是 Sacra 估算。</p>
        </TimeSeriesChart>

        <div className="ate-callout">
          <h3>收入强度的数量级：每百万 Token 对应几美分</h3>
          <p>Fireworks 的两个粗算时点：{fwC ? fwC.date.slice(0, 7) : '—'} 约 <b>{rpm0 !== undefined ? usd(rpm0) : '—'}</b>，{fwNow.date.slice(0, 7)} 约 <b>{usd(rpm1)}</b> 每百万 Token。同期披露的日处理量从 {tok0.value} 万亿增至 {tokNow.value} 万亿，约为原来的 {times(tokNow.value / tok0.value)}。</p>
          <p className="ate-note">这里的数值是年化总收入（含非 Token 收入）÷（某一天的处理量 × 365），只是收入强度的粗略示意，不是售价；日处理量还是峰值口径，因此只看数量级，不据此比较模型售价或推算收入降幅。</p>
        </div>
      </section>

      <section className="ate-section" aria-labelledby="ate-inf-price">
        <h2 id="ate-inf-price">同模型公开标价接近，竞争转向分档、速度与定制</h2>
        <TableWrap label="推理平台标价对比" className="ate-table-wrap">
          <table>
            <caption className="ate-caption">同一开源模型在两家的标价（美元 / 百万 Token，输入 / 输出，2026-12-05 查看官方价格页）</caption>
            <thead><tr><th>模型</th><th>Fireworks</th><th>Baseten</th></tr></thead>
            <tbody>{modelRows.map(m => {
              const cell = (p?: Price) => p ? `${usd(p.inputPerM)} / ${p.outputPerM != null ? usd(p.outputPerM) : '—'}` : '—'
              return <tr key={m.label}><th scope="row">{m.label}</th><td>{cell(m.fw)}</td><td>{cell(m.bt)}</td></tr>
            })}</tbody>
          </table>
        </TableWrap>
        <p>{comparableModels.length} 个可对应模型中，{samePriceCount} 个两家的输入、输出标价完全相同，其余模型的标价见表。竞争更多转向分档、速度与定制：Fireworks 2026 年 11 月把高速档（Ultra-fast）降价一半、新增约半价的弹性档（Flex，允许排队）。管理层的说法是需求超过供给：Fireworks 首席执行官 2026 年 4 月说“从半导体到电网整个系统都饱和了”，Baseten 首席执行官说集群利用率在 90% 中段，新签高端 GPU 要承诺 3–5 年、预付 20%–30%。</p>
        <p>GPU 租价走势见<TabLink tab="price" section="ate-compute">价格与成本</TabLink>：Silicon Data 的 H100 租赁指数从 {silicon[0]?.date.slice(0, 7)} 的 {usd(silicon[0]?.value ?? 0)} 升到 {silicon[silicon.length - 1]?.date.slice(0, 7)} 的 {usd(silicon[silicon.length - 1]?.value ?? 0)} 每小时，成本上涨会压缩毛利，但两家都没公布毛利率，Sacra 估计 Fireworks 约 50%。</p>
      </section>

      <section className="ate-section" aria-labelledby="ate-inf-val">
        <h2 id="ate-inf-val">融资与估值</h2>
        <TimeSeriesChart title="投后估值" unit="美元" series={valuation} format={bn} log>
          <p>Baseten 从 {btFirst.date.slice(0, 7)} 到 {btLast.date.slice(0, 7)} 融了 {btRounds.length} 轮，估值从 {yi(btFirst.postMoneyB!)}美元涨到 {yi(btLast.postMoneyB!)}美元，其中最近一年从 {yi(btYear.postMoneyB!)} 涨了 {Math.round(btLast.postMoneyB! / btYear.postMoneyB!)} 倍；Fireworks 从 2025 年 10 月的 40 亿涨到 2026 年 7 月的 {yi(fwLast.postMoneyB!)}。按年化收入算，Fireworks 估值约为收入的 {Math.round(fwLast.postMoneyB! / fwNow.value)} 倍。</p>
          <p className="ate-note">Baseten 2026 年 6 月与 12 月两轮都有两档定价（110 / 130 亿、260 / 300 亿美元），这里取公司公告的较高一档。</p>
        </TimeSeriesChart>
        <div className="ate-callout">
          <h3>风险在哪里</h3>
          <ul>
            <li><b>客户集中</b>：Fireworks 2025 年约一半收入来自 Cursor（公司称现在更分散）；两家的头部客户多是 Cursor、Notion、Abridge、OpenEvidence 这类同样靠融资扩张的 AI 应用。</li>
            <li><b>算力成本</b>：GPU 靠向 20 多家云厂商租用，租价上涨直接吃毛利；Baseten 已开始考虑自购数据中心容量。</li>
            <li><b>同质化</b>：同一个开源模型在各家价格几乎一样，差别在速度、稳定性和定制能力；两家都说 95% 左右的 Token 来自客户定制过的模型，这是它们想建立的护城河。</li>
          </ul>
        </div>
        <Details foldId="peers" className="ate-sources">
          <summary>可比公司最新公开数字</summary>
          <TableWrap label="可比公司估值" className="ate-table-wrap">
            <table>
              <caption className="ate-caption">可比公司（最新公开数字）</caption>
              <thead><tr><th>公司</th><th>规模</th><th>估值 / 事件</th></tr></thead>
              <tbody>
                <tr><th scope="row">Together AI</th><td>年化订单 11.5 亿美元（2026-07，订单口径）</td><td>2026-07 C 轮 8 亿美元，估值 83 亿</td></tr>
                <tr><th scope="row">Modal</th><td>年化收入超过 10 亿美元（2026-10），其中沙箱约 3 亿</td><td>2026-10 D 轮，估值 157.5 亿</td></tr>
                <tr><th scope="row">OpenRouter</th><td>每月处理约 100 万亿 Token（2026-05）</td><td>2026-05 B 轮，估值 13 亿</td></tr>
                <tr><th scope="row">Cerebras</th><td>2025 年收入约 5.1 亿美元（含芯片销售）</td><td>2026-05 上市，募资约 55.5 亿</td></tr>
                <tr><th scope="row">Groq</th><td>年收入约 1 亿美元（2025 年底，报道）</td><td>2025-12 与英伟达达成约 200 亿美元的授权与资产交易</td></tr>
              </tbody>
            </table>
          </TableWrap>
        </Details>
        <CommentaryList entities={['Fireworks', 'Baseten']} limit={10} />
        <SourceDetails entities={['Fireworks', 'Baseten', 'Together AI', 'Modal', 'OpenRouter', 'Cerebras', 'Groq']} />
      </section>
    </>
  )
}

