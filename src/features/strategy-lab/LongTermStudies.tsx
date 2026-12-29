import { useState } from 'react'
import { Link } from 'react-router-dom'
import world from '../../../docs/research/long-term-2026-12-29/summary.json'
import currency from '../../../docs/research/long-term-currency-2026-12-29/summary.json'
import transfer from '../../../docs/research/long-term-currency-transfer-2026-12-29/summary.json'
import etf from '../../../docs/research/long-term-currency-etf-2026-12-29/summary.json'
import allocation from '../../../docs/research/long-term-allocation-2026-12-29/summary.json'
import oil from '../../../docs/research/long-term-structure-2026-12-29/summary.json'
import sectors from '../../../docs/research/long-term-diversification-2026-12-29/summary.json'
import domestic from '../../../docs/research/long-term-domestic-2026-12-29/results.json'
import './long-term-studies.css'

type Reading = { cagr: number; mdd: number }
type Rules<T> = { B: T; E1: T; E2?: T; S?: T; M?: T; K?: T }
type Window = Rules<Reading>
type Study = {
  id: string
  path: string
  title: string
  rules: Rules<string>
  description: string
  note: string
  frequency: string
  periods: Record<string, Window>
}

// 延迟换仓时，基准也推迟一个交易日。
function etfPair(sample: typeof etf.main['1996-07:2019-12'], delayed = false): Window {
  return delayed ? { E1: sample.E2, B: sample.B2 } : { E1: sample.E1, B: sample.B }
}

const cn = domestic.windows
const studies: Study[] = [
  {
    id: 'L-388', path: 'long-term-2026-12-29', title: '每年从 14 国股市中选 5 国',
    rules: { E1: '过去三年涨幅最低', E2: '过去三年 β 最低', B: '14 国等权' },
    description: '用截至 11 月的三年美元含息数据选市场，年末等权买入五国。低 β 指历史收益对整体市场波动较不敏感。',
    note: '低 β 组合全期年化略高。2003 年起落后等权，2015 年起回撤也更深。历史国家组合与可交易基金存在差异。',
    frequency: '月末',
    periods: {
      ...world.main,
      '三倍交易成本 · 全期': world.stress['1981-2025'],
    },
  },
  {
    id: 'L-389', path: 'long-term-domestic-2026-12-29', title: '分红变化能否指导股债配置？',
    rules: { E1: '股票选分红增长较快者', E2: '减派部分转国债', B: '股六债四' },
    description: '基准持有沪深 300、中证红利和上证国债各 30%、30%、40%。每半年按两只股票指数过去一年分红点数的同比变化调整。',
    note: '两条规则全期收益都低于股六债四。早期指数分红点数有异常。可切换到指数发布后且已有两年记录的窗口，检查结果是否依赖回溯数据。',
    frequency: '每日收盘',
    periods: {
      '2007 至 2026 年 7 月': cn.full,
      '2007 年至 2017 年 1 月': cn.first,
      '2017 年至 2026 年 7 月': cn.second,
      '指数发布满两年后': cn.postLaunch,
      '2020 年起': cn.recent,
      '双倍费用 · 全期': cn.doubleCost,
      '调仓晚五日 · 全期': cn.late,
    },
  },
  {
    id: 'L-392', path: 'long-term-currency-2026-12-29', title: '实际汇率走弱后，股市表现如何？',
    rules: { E1: '实际汇率最弱五国', E2: '弱汇率加本币股市筛选', B: '14 国等权' },
    description: '每半年按过去一年的实际有效汇率变化排序，预留两个月后买入变化率最低的五国。第二种先选汇率最弱的七国，再买其中本币股市涨幅最高的五国。均按美元计收益。',
    note: '直接按汇率选国，全期年化多 1.27 个百分点，但差值的 95% 区间为 −0.23 至 +2.82 个百分点。2022 至 2025 年直接选国落后 0.13 个百分点，加本币股市筛选则领先 1.37 个百分点，两者回撤都更深。历史汇率可能修订。',
    frequency: '月末',
    periods: {
      ...currency.main,
      '三倍交易成本 · 全期': currency.stress['1981-2025'],
    },
  },
  {
    id: 'L-395', path: 'long-term-currency-transfer-2026-12-29', title: '换到另外七个市场，汇率规则还有效吗？',
    rules: { E1: '实际汇率最弱五地', E2: '本币股市最强五地', B: '七地等权' },
    description: '每半年从奥地利、丹麦、芬兰、中国香港、爱尔兰、新西兰、新加坡选出过去一年实际有效汇率变化率最低的五地。原先先选七地再选股市的规则，在这里相当于只看本币股市涨幅。',
    note: '共同期内按汇率选股市，年化领先 1.00 个百分点，95% 区间为 −0.42 至 +2.45。若从 1991 年起算，领先缩至 0.60 个百分点。2022 年起略落后。两组市场仍受同一时期的全球行情影响。',
    frequency: '月末',
    periods: {
      '1992 年 7 月至 2025 年底': transfer.main['1992-07:2025-12'],
      '1992 年 7 月至 2008 年底': transfer.main['1992-07:2008-12'],
      '2009 至 2025 年': transfer.main['2009-01:2025-12'],
      '2022 至 2025 年': transfer.main['2022-01:2025-12'],
      '三倍交易成本 · 全期': transfer.stress['1992-07:2025-12'],
    },
  },
  {
    id: 'L-399', path: 'long-term-currency-etf-2026-12-29', title: '换成美国挂牌的国家 ETF，还能跑赢等权吗？',
    rules: { E1: '实际汇率最弱五国', B: '同日换仓的全池等权' },
    description: '每半年从 13 至 14 只国家 ETF 中等额买入五只，按美元含息价格计算。期末按 6 月或 12 月最后一个交易日收盘换仓。选择延后时，策略和基准都在下一交易日收盘换仓。',
    note: '期末换仓年化领先 0.14 个百分点，三倍成本后落后 0.17 个百分点。首半年基准因流动性限制空仓，事后剔除该段，优势也消失了。延后换仓领先 0.42 个百分点。两种时点的差值区间均跨零，数据仅覆盖至 2019 年底。',
    frequency: '月末',
    periods: {
      '期末 · 1996 年 7 月至 2019 年底': etfPair(etf.main['1996-07:2019-12']),
      '延后一天 · 全期': etfPair(etf.main['1996-07:2019-12'], true),
      '期末 · 1996 年 7 月至 2012 年 6 月': etfPair(etf.main['1996-07:2012-06']),
      '延后一天 · 1996 年 7 月至 2012 年 6 月': etfPair(etf.main['1996-07:2012-06'], true),
      '期末 · 2012 年 7 月至 2019 年底': etfPair(etf.main['2012-07:2019-12']),
      '延后一天 · 2012 年 7 月至 2019 年底': etfPair(etf.main['2012-07:2019-12'], true),
      '期末 · 三倍成本 · 全期': etfPair(etf.stress['1996-07:2019-12']),
      '延后一天 · 三倍成本 · 全期': etfPair(etf.stress['1996-07:2019-12'], true),
    },
  },
  {
    id: 'L-405', path: 'long-term-allocation-2026-12-29', title: '美股六成、美债四成，国债该选一年还是五年？',
    rules: { E1: '按期限利差选债', E2: '计入滚降后选债', B: '固定五年债', S: '固定一年债' },
    description: '每年 11 月末观察利率，12 月末换仓。五年期收益率高于一年时，利差规则选五年债，否则选一年债。另一条规则还估算利率曲线不变时，五年债变成四年债带来的价格变化。债券价格由收益率曲线估算。',
    note: '63 年中两条规则只有三次选了不同期限。年化分别领先固定五年债 0.13 和 0.10 个百分点，最大回撤均加深 0.64 个百分点。两项年化差的区间都跨零，1994 年起均略落后。',
    frequency: '月末',
    periods: {
      '1963 至 2025 年': allocation.main['1963-01:2025-12'],
      '1963 至 1993 年': allocation.main['1963-01:1993-12'],
      '1994 至 2025 年': allocation.main['1994-01:2025-12'],
      '2019 至 2025 年': allocation.main['2019-01:2025-12'],
      '三倍交易成本 · 全期': allocation.stress['1963-01:2025-12'],
    },
  },
  {
    id: 'L-409', path: 'long-term-diversification-2026-12-29', title: '美股每年选五个行业，能减少一起下跌的风险吗？',
    rules: { E1: '选平均相关性最低的五个', E2: '选差月重合最少的五个', B: '行业全池等权', M: '美股大盘参照' },
    description: '每年查看过去 60 个月，等额买入五个行业。第一条规则看收益的相关性，第二条看各行业最差的 12 个月有多少重合。长样本覆盖 11 个行业，基金样本使用 9 只行业 ETF。大盘参照分别为美国市场与 SPY。',
    note: '低相关组合在长样本中最大回撤浅 3.09 个百分点，年化少 0.36 个百分点。在 ETF 样本中年化领先 0.21 个百分点，去掉 2022 年后落后 0.34 个百分点。2015 年以来，低相关组合的收益和回撤都不及全池等权。',
    frequency: '月末',
    periods: {
      '行业 · 1932 至 2025 年': sectors.main['1932-01:2025-12'],
      '行业 · 1932 至 1978 年': sectors.main['1932-01:1978-12'],
      '行业 · 1979 至 2025 年': sectors.main['1979-01:2025-12'],
      '行业 · 2005 至 2025 年': sectors.main['2005-01:2025-12'],
      '行业 · 三倍成本 · 全期': sectors.stress['1932-01:2025-12'],
      'ETF · 2005 至 2025 年': sectors.etf.main['2005-01:2025-12'],
      'ETF · 2005 至 2014 年': sectors.etf.main['2005-01:2014-12'],
      'ETF · 2015 至 2025 年': sectors.etf.main['2015-01:2025-12'],
      'ETF · 三倍成本 · 全期': sectors.etf.stress['2005-01:2025-12'],
    },
  },
  {
    id: 'L-413', path: 'long-term-structure-2026-12-29', title: '油价突破三年高点后，美股减半能少亏多少？',
    rules: { E1: '突破后美股减半', B: '美股满仓', K: '固定持股 79.83%（事后对照）' },
    description: 'WTI 季均价超过此前 12 季最高值，等满一个月，再将股票仓位降至一半，余款持短债。持续一年，再突破就重新计时，其余时间满仓。每月末调仓，股票单边成本 0.1%。',
    note: '全期最大回撤比满仓浅 15.16 个百分点，年化少 0.53 个百分点。按全期平均仓位做事后对照，择时组合年化多 0.79 个百分点，重抽样的 95% 区间为 −0.12 至 +1.69 个百分点。择时优势仍不确定。',
    frequency: '月末',
    periods: {
      '1951 至 2025 年': oil.main['1951-01:2025-12'],
      '1951 至 1987 年': oil.main['1951-01:1987-12'],
      '1988 至 2025 年': oil.main['1988-01:2025-12'],
      '2004 至 2025 年': oil.main['2004-01:2025-12'],
      '2015 至 2025 年': oil.main['2015-01:2025-12'],
      '双倍成本 · 全期': oil.stress['1951-01:2025-12'],
      '再晚一个月 · 全期': oil.late['1951-01:2025-12'],
    },
  },
]

function percent(n: number) {
  return (n * 100).toFixed(2).replace('-', '−') + '%'
}

function difference(n: number) {
  if (Math.abs(n) < 0.00005) return '持平'
  return '差 ' + (n > 0 ? '+' : '−') + (Math.abs(n) * 100).toFixed(2)
}

function Comparison({ study }: { study: Study }) {
  const [period, setPeriod] = useState(Object.keys(study.periods)[0])
  const [sort, setSort] = useState('return')
  const rows = study.periods[period]
  const ordered = (['E1', 'E2', 'B', 'S', 'M', 'K'] as const)
    .flatMap(key => {
      const row = rows[key]
      return row ? [{ key, row }] : []
    })
    .sort(({ row: a }, { row: b }) => sort === 'return'
      ? b.cagr - a.cagr : Math.abs(a.mdd) - Math.abs(b.mdd))
  const path = import.meta.env.BASE_URL + 'research/long-term/' + study.path + '/'
  return (
    <section className="lh-study" aria-labelledby={study.id}>
      <header>
        <div><span>{study.id}</span><h3 id={study.id}>{study.title}</h3></div>
        <div className="lh-links">
          <a href={path + 'RESULTS.html'}>回测报告</a>
          <a href={path + 'PLAN.html'}>事前方案</a>
        </div>
      </header>
      <p>{study.description}</p>
      <div className="lh-controls">
        <label>样本与压力测试
          <select value={period} onChange={event => setPeriod(event.target.value)}>
            {Object.keys(study.periods).map(key => <option key={key}>{key}</option>)}
          </select>
        </label>
        <label>组内排序
          <select value={sort} onChange={event => setSort(event.target.value)}>
            <option value="return">年化收益从高到低</option>
            <option value="drawdown">最大回撤从浅到深</option>
          </select>
        </label>
      </div>
      <div aria-live="polite">
        <table aria-label={study.id + ' ' + period}>
          <thead><tr><th scope="col">配置规则</th><th scope="col">年化收益</th><th scope="col">最大回撤</th></tr></thead>
          <tbody>
            {ordered.map(({ key, row }) => {
              const drop = Math.abs(row.mdd)
              const base = key === 'B'
              return (
                <tr key={key} data-base={base}>
                  <th scope="row">{study.rules[key]}{base && <small>基准</small>}</th>
                  <td>{percent(row.cagr)}{!base && <small>{difference(row.cagr - rows.B.cagr)}</small>}</td>
                  <td>{percent(-drop)}{!base && <small>{difference(Math.abs(rows.B.mdd) - drop)}</small>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="lh-key">回撤按{study.frequency}净值计算。差值为相对基准的百分点，正值表示收益更高或回撤更浅。</p>
      <p className="lh-finding">{study.note}</p>
    </section>
  )
}

export default function LongTermStudies() {
  return (
    <div className="lh-studies">
      <div className="lh-header">
        <h2>中长线策略回测</h2>
        <Link to="/invest/short-term-theme#st-ranking">短线策略排名</Link>
      </div>
      <p>按市场和调仓周期分组。以下为既有历史样本的探索结果，尚未通过独立验证。</p>
      {studies.map(study => <Comparison key={study.id} study={study} />)}
    </div>
  )
}
