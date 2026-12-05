import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/late-cycle-frontier.json'

/** L-130 前沿复查轮（美股牛市后期 / 过热 / 预测变量族）。数字来自 docs/research/late-cycle-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`

const IND_CN: Record<string, string> = {
  Coal: '煤炭', Hlth: '医疗服务', Gold: '金矿', Softw: '软件', Cnstr: '建筑', Oil: '石油', Smoke: '烟草', Soda: '软饮',
  Hardw: '电脑硬件', Chips: '芯片', Guns: '军工', Mines: '矿业', Agric: '农业', FabPr: '金属制品', Ships: '船舶',
  Autos: '汽车', Toys: '玩具', Steel: '钢铁',
}
const cn = (k: string): string => IND_CN[k] ?? k
const { C1, C2, B, H } = data

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 信贷过热「R 区」时降一档', s: C1.main, share: C1.avgShare },
  { key: 'C2', label: 'C2 行业泡沫换成现金 24 个月', s: C2.main, share: C2.avgShare },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B, share: data.bAvgShare },
  { key: 'H', label: '持有标普（大盘含息）', s: H, share: 100 },
]

export default function LateCycleFrontierStudy(): JSX.Element {
  const e9 = data.explore.find(r => r.id === 'E9')!
  return (
    <article className="ss-section lab-study" id="lab-late-cycle-frontier" aria-labelledby="lab-late-cycle-frontier-title" data-testid="lab-late-cycle-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {C1.verdict}、C2 {C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-late-cycle-frontier-title">牛市后期前沿复查：信贷过热「R 区」与行业泡沫退出</h3>

      <div className="ss-cover lab-answer" data-testid="lab-late-cycle-frontier-answer">
        <p className="ss-cover__summary">
          <strong>没有找到能确认的更好写法。</strong>按最新文献试了两种防守写法：信贷和资产价格同时过热（R 区）时降一档，和某个行业两年翻倍且还在加速时把它换成现金。
          {data.window.start} 至 {data.window.end}，C1 年化 {pct(C1.main.cagr)}、回撤 {pct(C1.main.mdd)}；C2 年化 {pct(C2.main.cagr)}、回撤 {pct(C2.main.mdd)}；
          现行 {pct(B.cagr)} / {pct(B.mdd)}。两个都没能把最深回撤浅 3 个百分点（现行最深的两次是 1987 年 10 月和 2020 年 3 月的全市场急跌），判「不通过」。
          C2 有一条线索：2000–2002 年那段损失从 {pct(data.crisis[5].B)} 减到 {pct(data.crisis[5].C2)}，夏普 {C2.main.sharpe.toFixed(2)} 对 {B.sharpe.toFixed(2)}；
          但好处几乎全来自 2000 年科技泡沫，2015 年起年化 {pct(C2.segments.s2015.cagr)}，不比现行 {pct(data.segmentsHB.s2015.B.cagr)} 好。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：先逐项检索「后期」页签 9 项研究的前沿论文与开源项目，挑两个和旧写法真正不同、文献最扎实的写成预注册（计算前提交）。
        R 区来自 Greenwood、Hanson、Shleifer、Sørensen（2022）：过去三年企业债务 / GDP 增幅大且股价大涨，或住户债务 / GDP 增幅大且房价大涨，
        之后三年发生金融危机的概率约四成。行业泡沫来自 Greenwood、Shleifer、You（2019）：行业两年涨一倍以上（也比大盘多涨一倍）、五年涨五成以上，且涨幅集中在最近一年。
        对照是现行综合策略，门槛按「防守型」：回撤明显更浅、年化差不多。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-late-cycle-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票比例</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.share.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-late-cycle-frontier-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 R 区降一档</th>
              <th scope="col">C2 行业泡沫换现金</th>
            </tr>
          </thead>
          <tbody>
            {C1.gates.map((g, i) => (
              <tr key={g.id}>
                <th scope="row">{g.label}</th>
                <td>{g.pass ? '过' : '不过'}：{g.text}</td>
                <td>{C2.gates[i].pass ? '过' : '不过'}：{C2.gates[i].text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：C2 挑的时点有信息——把排除名单随机挪到别的月份 621 次，危机里的合并损失比实际更好的极少（p {C2.placeboP.toFixed(4)}）；C1 没有（p {C1.placeboP.toFixed(2)}）。
        但 C1 在 1987 年 10 月股灾前一个月刚好跳出 R 区，住户 R 区又覆盖了 2003–2007 年的牛市，降档的代价大于帮助。
      </p>

      <h4 className="ss-h3">大跌段里少亏多少</h4>
      <TableWrap label="危机段段内收益">
        <table className="cs-table" data-testid="lab-late-cycle-frontier-crisis">
          <thead>
            <tr>
              <th scope="col">大盘跌 15% 以上的段</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.seg}>
                <th scope="row">{c.seg}</th>
                <td className="num">{pct(c.H)}</td>
                <td className="num">{pct(c.B)}</td>
                <td className="num">{pct(c.C1)}</td>
                <td className="num">{pct(c.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>1973 年以来行业泡沫触发 {data.gsyEvents.length} 次，包括 1980 年能源、1999 年 12 月{cn('Chips')} / {cn('Hardw')} / {cn('Softw')}、2020 年{cn('Autos')}、2022 年{cn('Steel')}与{cn('Coal')}。最近几次之后都没有像 2000 年那样崩。</li>
        <li>R 区只出现过 {data.rzSpells.length} 段，其中 2020 年底那两段是疫情时 GDP 骤降把债务 / GDP 推高的假读数。</li>
      </ul>

      <h4 className="ss-h3">现在亮不亮</h4>
      <p className="ss-p" data-testid="lab-late-cycle-frontier-now">
        {data.now.m} 的读数：{data.now.rz ? '在' : '不在'} R 区——企业、住户债务 / GDP 三年分别 {pts(data.now.credB)}、{pts(data.now.credH)} 个百分点，实际房价三年 {pct(data.now.hp3)}，
        只有三年实际股价 {pct(data.now.eq3)} 偏高。行业泡沫名单（{data.now.gsyMonth}）正在排除：{data.now.gsyExcluded.map(cn).join('、')}——
        {cn('Hardw')}是 2026 年 5 月触发的 AI 硬件大涨，费城半导体指数同月也触发。按文献，这类大涨之后崩盘的可能更大，但平均收益并不更低。
      </p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说</h4>
      <TableWrap label="逐项前沿检索">
        <table className="cs-table" data-testid="lab-late-cycle-frontier-frontier">
          <thead>
            <tr>
              <th scope="col">研究</th>
              <th scope="col">新文献 / 开源项目的说法</th>
              <th scope="col">本轮怎么测</th>
            </tr>
          </thead>
          <tbody>
            {data.frontier.map(f => (
              <tr key={f.id}>
                <th scope="row">{f.title}</th>
                <td>{f.text}</td>
                <td>{f.tested}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索网格（探索，不能采用）</h4>
      <TableWrap label="探索写法">
        <table className="cs-table" data-testid="lab-late-cycle-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">对现行：年化 / 回撤</th>
              <th scope="col" className="num">2015 年起年化差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.id}>
                <th scope="row">{e.id} {e.label}</th>
                <td className="num">{pct(e.cagr)}</td>
                <td className="num">{pct(e.mdd)}</td>
                <td className="num">{pts(e.dCagr)} / {pts(e.dMdd)}</td>
                <td className="num">{pts(e.d2015Cagr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-late-cycle-frontier-e9">最有意思的一格：「不在 R 区且趋势向上就满仓」年化 {pct(e9.cagr)}，略超持有标普 {pct(H.cagr)}，但回撤 {pct(e9.mdd)}，主要是多持股票，不是 R 区的功劳。</li>
        <li>纳指 1976 年以来只触发 1 次（{data.e3.nasdaq.events.join('、')}），之后跌了近七成；「触发后转现金」年化 {pct(data.e3.nasdaq.strat.cagr)} 对一直持有 {pct(data.e3.nasdaq.hold.cagr)}，全靠这一次。</li>
        <li>复杂模型（Kelly 等 2024）单独择时 2015 年起夏普 {data.e6.timingSharpe2015.toFixed(2)}，预测和过去 12 个月涨跌相关 {data.e6.corrWithMom12.toFixed(2)}，像批评者说的那样带着动量。</li>
        <li>在 R 区的月份之后 12 个月平均超额 {pct(data.e7.rz.avgEx12)}，不在时 {pct(data.e7.notRz.avgEx12)}：方向对，但很弱。</li>
      </ul>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>信贷与 GDP 用的是修订后的数据，阈值来自含美国在内的 42 国面板；行业泡沫的「加速」阈值来自包含 2000 年的论文样本，C2 在 2000 年的好处属于样本内。</li>
        <li>美股 1973–2026 年数据已被反复使用，即使通过也只能算「历史未证伪」；本月美股确认名额已用完，本份按登记簿规则 7 只作超预算探索、不判等级（门槛读数照列，安慰剂按 0.10/18 从严）。</li>
        <li>第二实现独立重算 {data.replication.n} 个数字，最大差 {data.replication.maxDiff.toExponential(1)}。没有读锁箱，没有加杠杆。</li>
      </ul>
    </article>
  )
}
