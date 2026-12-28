import React, { useMemo } from 'react'
import TimeSeriesChart from '../TimeSeriesChart'
import { industrySeries, latestOf, monthMove, pointsOf } from '../industry'
import { SourceDetails, pctSigned } from '../parts'
import { TabLink } from '../nav'

const usd = (v: number) => `$${v.toFixed(2)}`
const month = (date: string) => `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月`

const day = (date: string) => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`
/** 最近一个月，各家指数各走各的：逐家列出来，不取平均 */
const MONTHLY = [
  { name: 'SemiAnalysis（现货和合约一起算）', chip: 'H100', metric: 'SemiAnalysis H100 现货合约综合指数' },
  { name: 'Silicon Data（新兴云）', chip: 'H100', metric: 'Silicon Data H100 neocloud SDH100RT' },
  { name: 'Ornn（只看现货）', chip: 'H100', metric: 'Ornn H100 SXM 现货' },
  { name: 'Silicon Data（新兴云）', chip: 'B200', metric: 'Silicon Data B200 SDB200RT' },
  { name: 'Ornn（只看现货）', chip: 'B200', metric: 'Ornn B200 / 第三方' },
]

/** 价格页签：Token 在降价，GPU 一年涨了不少，最近一个月各家指数分头走 */
export default function ComputePrice(): JSX.Element {
  const gpu = useMemo(() => industrySeries([
    { entity: 'GPU 租价', metric: 'SemiAnalysis H100 现货合约综合指数', label: 'H100 · SemiAnalysis 综合指数', tone: 5 },
    { entity: 'GPU 租价', metric: 'Silicon Data H100 neocloud SDH100RT', label: 'H100 · Silicon Data 新兴云指数', tone: 1 },
    { entity: 'GPU 租价', metric: 'Silicon Data B200 SDB200RT', label: 'B200 · Silicon Data', tone: 3 },
    { entity: 'GPU 租价', metric: 'Ornn H100 SXM 现货', label: 'H100 · Ornn 现货指数', tone: 2 },
    { entity: 'GPU 租价', metric: 'Ornn B200 / 第三方', label: 'B200 · Ornn 现货指数', tone: 6 },
  ], { gapDays: 400 }), [])
  const sd = pointsOf('GPU 租价', 'Silicon Data H100 neocloud SDH100RT'), sd0 = sd[0], sd1 = sd[sd.length - 1]
  const semi = pointsOf('GPU 租价', 'SemiAnalysis H100 现货合约综合指数'), semi0 = semi[0], semi1 = semi[semi.length - 1]
  const low = semi.reduce((a, b) => b.value < a.value ? b : a)
  const moves = MONTHLY.flatMap(m => { const move = monthMove('GPU 租价', m.metric); return move ? [{ ...m, ...move }] : [] })
  const ornnB200 = latestOf('GPU 租价', 'Ornn B200 / 第三方')
  const cut = latestOf('Anthropic', '降价对季度收入的影响')
  return (
    <section className="ate-section" aria-labelledby="ate-compute">
      <h2 id="ate-compute">另一头的价格：Token 在降价，GPU 比一年前贵</h2>
      <p>Token 降价，不是因为算力变便宜了。GPU 租价先跌后涨。SemiAnalysis 指数：{month(semi0.date)} H100 每小时 {usd(semi0.value)}。（另一份数据是 8.75 美元，口径不同，别直接比。）{month(low.date)}最低到 {usd(low.value)}，{month(semi1.date)}是 {usd(semi1.value)}。Silicon Data 指数：{month(sd0.date)} {usd(sd0.value)}，{month(sd1.date)} {usd(sd1.value)}，涨了 {Math.round((sd1.value / sd0.value - 1) * 100)}%。</p>
      {moves.length > 0 && <>
        <p>最近一个月，几家统计不再一起涨。把长期合同也算进去的还在涨，只看现货的在跌：</p>
        <ul>{moves.map(m => <li key={m.metric}>{m.chip} · {m.name}：{day(m.from.date)} {usd(m.from.value)}，{day(m.to.date)} {usd(m.to.value)}，{pctSigned(m.change)}</li>)}</ul>
        <p>现货变便宜，可能是临时找卡比一个月前容易了。但另外两家统计没有跌，H100 也没有回到 2 美元，所以还不能说算力过剩。</p>
      </>}
      <TimeSeriesChart title="GPU 每小时租价" unit="美元 / GPU 小时，第三方指数" series={gpu} format={usd}>
        <p>同一时期，模型公司在降 Token 价：Anthropic 招股书写明降价使 2026 年三季度收入少了约 {cut ? Math.round(-cut.value * 10) : 6} 亿美元；OpenAI 新一代 Sol / Luna 标价约为上一代同档的一半；Ramp 样本里 OpenAI 的实付单价从 3 月高点跌了六成以上。售价降、成本涨，单位毛利只能靠更高效的芯片（B200 每小时更贵，但每 Token 更便宜）、更小的模型和缓存来撑。微软反而说“本季 Token 定价高于预期”：在产能紧张的云上，按 Token 卖的价格并没有像官方标价那样跌。</p>
        <p className="ate-note">GPU 租价指数是第三方根据各家报价编制的，口径不同：SemiAnalysis 是现货与合约综合，Silicon Data 分新兴云与大型云（2026 年 12 月大型云 H100 约 7.14 美元），Ornn 只看现货{ornnB200 && <>（B200 {month(ornnB200.date)}约 {usd(ornnB200.value)}）</>}。日期为指数发布时点。</p>
      </TimeSeriesChart>
      <p>完整的租价趋势在 <TabLink tab="gpu">GPU 租价页签</TabLink>。</p>
      <SourceDetails entities={['GPU 租价']} title="GPU 租价的出处" />
    </section>
  )
}
