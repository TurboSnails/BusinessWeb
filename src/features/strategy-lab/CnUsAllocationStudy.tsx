import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cn-us-allocation.json'
import RecheckNote from './RecheckNote'

/** L-102 人民币投资者在 A 股与美股之间按相对估值 / 12 个月动量倾斜。数字来自 docs/research/cn-us-allocation-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%`
const pp = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(2)}`
const m = data.main
const [w0, w1] = data.window

interface Stat { cagr: number; mdd: number; sharpe: number }
const MAIN_ROWS: Array<{ key: string; label: string; s: Stat }> = [
  { key: 'B', label: '对照：一直各半（每月调回）', s: m.B },
  { key: 'C1', label: 'C1 看相对估值：A 股比平时更便宜时 A 股 70%、美股 30%，否则反过来（防守型）', s: m.C1 },
  { key: 'C2', label: 'C2 看谁更强：过去 12 个月 A 股涨得多就 A 股 70%，否则美股 70%（进攻型）', s: m.C2 },
  { key: 'K', label: `　参照：A 股 ${data.wbar.toFixed(0)}% 一直不动（C1 的平均比例）`, s: m.K },
  { key: 'A', label: '　参照：全部沪深 300', s: m.A },
  { key: 'U', label: '　参照：全部标普 500（换成人民币，扣 QDII 费用）', s: m.U },
]

function GateTable({ cand, title, testId }: { cand: 'C1' | 'C2'; title: string; testId: string }): JSX.Element {
  return (
    <TableWrap label={`${title}逐条门槛`}>
      <table className="cs-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">{title}</th>
            <th scope="col">结果</th>
            <th scope="col">数字</th>
          </tr>
        </thead>
        <tbody>
          {data.gates[cand].rows.map(r => (
            <tr key={r.id}>
              <th scope="row">{r.id} {r.label}</th>
              <td>{r.pass ? '过' : '不过'}</td>
              <td>{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

export default function CnUsAllocationStudy(): JSX.Element {
  const q = data.qdii
  return (
    <article className="ss-section lab-study" id="lab-cn-us-allocation" aria-labelledby="lab-cn-us-allocation-title" data-testid="lab-cn-us-allocation">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict}
      </p>
      <h3 id="lab-cn-us-allocation-title">A 股和美股各拿一半，按谁便宜、谁更强调到七三开，能不能更好？</h3>
      <RecheckNote id="L-102" />

      <div className="ss-cover lab-answer" data-testid="lab-cn-us-allocation-answer">
        <p className="ss-cover__summary">
          <strong>都不比一直各半好，两个写法都不通过。</strong>
          以人民币计、都含股息，{w0} 至 {w1} 一直各半年化 {pct(m.B.cagr)}、最大回撤 {pct(m.B.mdd)}。
          按相对估值调（C1）年化 {pct(m.C1.cagr)}、回撤 {pct(m.C1.mdd)}，只少亏 {(m.C1.mdd - m.B.mdd).toFixed(1)} 个百分点（门槛要 3 个），而且几乎全靠 2007–2008 年那一段；
          按 12 个月谁更强调（C2）年化 {pct(m.C2.cagr)}，多 {(m.C2.cagr - m.B.cagr).toFixed(1)} 个百分点（门槛 1 个），但回撤 {pct(m.C2.mdd)}，反而深了 {(m.B.mdd - m.C2.mdd).toFixed(1)} 个百分点。
          事后看一直全拿美股最好（{pct(m.U.cagr)} / {pct(m.U.mdd)}），全拿沪深 300 只有 {pct(m.A.cagr)}——这是过去 20 年两国的差距，不是规则的功劳。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：国内投资者可以通过 QDII 基金买美股。两国股市月度相关只有 {data.corr.toFixed(2)}，各拿一半本身就能分散风险。
        学术研究发现，国家股指之间有「便宜的后来补涨」（长期反转）和「强的继续强」（3–12 个月动量）两种规律，但发表后都明显变弱，
        AQR 的研究建议只做小幅倾斜。所以这里只在各半的基础上调到七三开，股票总仓位始终 100%、不借钱。
        <strong>怎么测</strong>：A 股用沪深 300 全收益，美股用标普 500 全收益换成人民币；美股每年扣 1% 的基金费用和股息税，A 股扣 0.2%，调仓按成交额扣 0.15%。
        「便宜」是看美股市盈率 ÷ A 股市盈率，和它最近 5 年的中位数比；美股盈利晚 4 个月才用，避免用到当时还没公布的数据。
        规则与门槛在算任何收益之前写定并单独提交。
      </p>

      <h4 className="ss-h3">两个确认候选与对照（{w0} 至 {w1}，{data.months} 个月）</h4>
      <TableWrap label="确认候选与对照对比">
        <table className="cs-table" data-testid="lab-cn-us-allocation-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        C1 有 {data.states.c1Cn70.toFixed(0)}% 的月份偏 A 股，C2 有 {data.states.c2Cn70.toFixed(0)}% 的月份偏 A 股；两者同向的月份只有 {data.states.same.toFixed(0)}%——
        「便宜」和「强」经常给出相反的答案，这和文献一致。
      </p>

      <GateTable cand="C1" title="C1 相对估值（防守型）" testId="lab-cn-us-allocation-gates-c1" />
      <GateTable cand="C2" title="C2 12 个月动量（进攻型）" testId="lab-cn-us-allocation-gates-c2" />

      <h4 className="ss-h3">最近还有效吗</h4>
      <TableWrap label="近期分段年化">
        <table className="cs-table" data-testid="lab-cn-us-allocation-recent">
          <thead>
            <tr>
              <th scope="col">起点（至 2026-10）</th>
              <th scope="col" className="num">各半</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">全 A 股</th>
              <th scope="col" className="num">全美股</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.B)}</td>
                <td className="num">{pct(r.C1)}</td>
                <td className="num">{pct(r.C2)}</td>
                <td className="num">{pct(r.A)}</td>
                <td className="num">{pct(r.U)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        2015 年起两个写法都比各半多 0.6 个百分点左右，但 C2 回撤深了将近 7 个百分点（2015 年股灾前它跟着 A 股牛市偏 A 股）。
        2020、2023 年起 C2 多赚得更多，那几年 A 股落后、动量一直偏美股；样本太短，只报告、不单独判。
      </p>

      <h4 className="ss-h3">逐段看</h4>
      <TableWrap label="分段累计收益">
        <table className="cs-table" data-testid="lab-cn-us-allocation-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">全 A 股</th>
              <th scope="col" className="num">全美股</th>
              <th scope="col" className="num">各半</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}（{s.from} 至 {s.to}）</th>
                <td className="num">{pct1(s.A)}</td>
                <td className="num">{pct1(s.U)}</td>
                <td className="num">{pct1(s.B)}</td>
                <td className="num">{pct1(s.C1)}</td>
                <td className="num">{pct1(s.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>2008 年只躲开了一半</strong>：C1 从 2007 年起偏美股，躲开了 A 股下跌的前半段；可到 2008 年年中 A 股「变便宜了」，规则转回偏 A 股，又吃了后半段。</li>
        <li><strong>2015 年股灾动量吃亏</strong>：A 股前一年涨得多，C2 偏 A 股进入股灾，比各半多亏约 7 个百分点。</li>
        <li><strong>2021–2024 年估值掉进「便宜陷阱」</strong>：A 股一路变便宜、一路跌，C1 大部分月份偏 A 股；C2 则一直偏美股，多赚不少。</li>
      </ul>

      <h4 className="ss-h3">QDII 额度与溢价</h4>
      <p className="ss-p">
        上面按基金净值换仓。实际买美股要通过 QDII，额度紧时场外暂停申购、场内 ETF 溢价。
        把美股换成博时标普 500 ETF 的场内价格重算（{q.window[0]} 至 {q.window[1]}）：C1 比各半 {pp(q.c1dAnn)} 个百分点、回撤浅 {q.c1dMdd.toFixed(2)}；
        C2 {pp(q.c2dAnn)}、回撤深 {Math.abs(q.c2dMdd).toFixed(2)}，结论不变。规则要加美股的那些月末，这只 ETF 平均溢价 C1 {q.premC1.toFixed(1)}%（{q.premC1n} 次）、
        C2 {q.premC2.toFixed(1)}%（{q.premC2n} 次），2025 年以后最高到 7%–10%。本来就不够的优势，实盘还要再打折扣。
      </p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cn-us-allocation-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">比各半多赚</th>
              <th scope="col" className="num">比各半少亏</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.id} {r.label}{r.from !== w0 ? `（${r.from} 起）` : ''}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pp(r.dAnn)}</td>
                <td className="num">{pp(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>回撤最浅的是「估值一年只调一次」，原因只是 2007 年底的读数偏美股、整个 2008 年没有转回 A 股——看过结果才挑得出来，不能采用。</li>
        <li>动量全换多赚 1.8 个百分点，但回撤深 13.6 个百分点，只是在加风险；估值与动量各半，回撤和各半一样、多 0.6，两种信号互相抵消。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>两个都不通过，不建前推，不改任何规则</strong>。同一数据上换窗口、换切点、换倾斜幅度的变体 2027-02-28 前不做确认检验。</li>
        <li>七三开倾斜最多只能改变两国收益差的两成，20 年月度数据分辨不出这么小的作用；两个时机安慰剂检验都不显著。</li>
        <li>估值数据对来源很敏感：A 股市盈率换成中证指数公司官网的数字（2013 年起），两种口径只有 {(100 - data.v1.agree).toFixed(0)}% 的月份方向不同，少亏的幅度却从 {data.v1.lgDMdd.toFixed(1)} 变成 {data.v1.csDMdd.toFixed(1)} 个百分点。
          乐咕 2005–2010 年的市盈率没有官方数据可以核对。</li>
        <li>当前读数（{data.latest.month} 月末，只是事实，不是建议）：A 股市盈率 {data.latest.peCn.toFixed(1)}、美股 {data.latest.peUs.toFixed(1)}，A 股相对没有平时那么便宜，过去 12 个月 A 股落后 {Math.abs(data.latest.momGap).toFixed(1)} 个百分点，两个规则都偏美股。</li>
        <li>各拿一半的分散价值是真实的，但 A 股、美股各占多少，应由自己的风险偏好决定，这两个信号帮不上忙。</li>
      </ul>
      <p className="ss-p">
        第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数官网（沪深 300 全收益与价格、官网滚动市盈率）；乐咕乐股（沪深 300 滚动市盈率）；Yahoo（标普 500 全收益与价格）；席勒公开数据（标普 500 盈利）；
        美联储 FRED（人民币汇率、中国银行间利率）；东方财富（博时标普 500 ETF 场内价格与净值）。
      </p>
    </article>
  )
}
