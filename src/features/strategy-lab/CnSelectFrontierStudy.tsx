import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cn-select-frontier.json'
import CbondBsdlForwardRecord from './CbondBsdlForwardRecord'

/** L-137 前沿复查：转债模型定价偏离（C1）与商品期货截面 carry（C2）。数字来自 docs/research/cn-select-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const num = (v: number): string => Math.abs(v).toFixed(2)
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const cb = (key: string) => data.cb.rows.find(r => r.key === key)!
const fu = (key: string) => data.fut.rows.find(r => r.key === key)!
const C1 = cb('C1')
const DL = cb('DL')
const HC = cb('H')
const C2 = fu('C2')
const B = fu('B')
const H3 = fu('H')
const leg = data.fut.leg
const x4 = data.explore.find(e => e.key === 'X4')!

export default function CnSelectFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-cn-select-frontier" aria-labelledby="lab-cn-select-frontier-title" data-testid="lab-cn-select-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改任何规则
      </p>
      <h3 id="lab-cn-select-frontier-title">前沿论文复查：转债按「模型价」挑、商品期货按「贴水」多空，能不能更好？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-cn-select-frontier-answer">
        <p className="ss-cover__summary">
          <strong>转债那条更差，商品那条差一点点。</strong>按期权模型算出「市价比理论价便宜最多」的 20 只转债（C1），2018–2026 年化 {pct(C1.cagr)}，
          比转债指数的 {pct(HC.cagr)} 多赚，但最大回撤 {pct(C1.mdd)}，比指数（{pct(HC.mdd)}）深 {num(C1.mdd - HC.mdd)} 个百分点，
          收益和回撤都不如已在前推的双低（{pct(DL.cagr)} / {pct(DL.mdd)}），判「{data.verdict.C1}」。
          把「70% 沪深 300 + 30% 国债」里的国债换成商品期货「贴水的做多、升水的做空」（C2），{data.fut.window.start.slice(0, 7)} 起年化 {pct(C2.cagr)}、回撤 {pct(C2.mdd)}，
          对照 {pct(B.cagr)} / {pct(B.mdd)}：多赚、回撤差不多、夏普更高，2015 年起和随机打乱都站得住；只有成本翻倍后只多赚 {data.fut.r5CagrDiff.toFixed(3)} 个百分点，
          差一点够不到 1 个百分点的线，判「{data.verdict.C2}」。两个都是进攻型，都不改任何规则。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么做这个</strong>：本轮把「研究中」A 股选股、可转债、商品与黄金这一族的 8 项研究逐项重新查了前沿论文和开源项目，挑出两条文献最扎实、
        和旧写法真正不同、又能用现有数据测的改法。转债：国内期刊研究（郑振龙等，2025）发现用期权模型算出的「便宜程度」能预测下个月收益、2018 年后更强；
        双低只是「便宜」的粗略代替。商品：三篇国内论文都发现「远月比近月便宜（贴水）的品种」之后更赚，这和之前测过的「南华指数 12 个月趋势」是两回事。
        两个写法和门槛在算任何收益前就提交冻结。
      </p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <TableWrap label="逐项前沿检索">
        <table className="cs-table" data-testid="lab-cn-select-frontier-frontier">
          <thead>
            <tr>
              <th scope="col">研究</th>
              <th scope="col">本轮</th>
              <th scope="col">一句话</th>
            </tr>
          </thead>
          <tbody>
            {data.frontier.map(f => (
              <tr key={f.id}>
                <th scope="row"><a href={`#${f.id}`}>{f.title}</a></th>
                <td>{f.tested ? '回测' : '只检索'}</td>
                <td>{f.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">C1 转债：按模型价挑（{data.cb.window.start} 至 {data.cb.window.end}）</h4>
      <TableWrap label="转债主要数字">
        <table className="cs-table" data-testid="lab-cn-select-frontier-cb">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2020 年起年化</th>
              <th scope="col" className="num">2023 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {data.cb.rows.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.kind}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.from2020)}</td>
                <td className="num">{pct(r.from2023)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-select-frontier-cb-why">
        挑出来的券平均价格 {data.cb.c1.avgPrice.toFixed(1)} 元、转股溢价率 {data.cb.c1.avgPremium.toFixed(1)}%，市价平均比模型价低 {num(data.cb.c1.avgDev)}%；
        和双低名单平均只重合 {data.cb.c1.overlapWithDL.toFixed(0)}%。模型认为便宜的，多是正股波动大、期权看起来值钱的券——它们在 2020 年底低价券踩踏时
        跌得更深（段内最大回撤 {pct(data.cb.crash2021.C1.mdd)}，双低 {pct(data.cb.crash2021.DL.mdd)}、指数 {pct(data.cb.crash2021.H.mdd)}），
        2022–2024 年又跌了一轮。也就是说，换成模型价并没有修好双低卡住的那一段，反而更差。每月重新排一次，单边年换手约 {data.cb.c1.turnover.toFixed(0)}%。
      </p>

      <h4 className="ss-h3" id="lab-cn-select-frontier-rerun-title">C1 转股价修正后重算（2026-12-06，CLARIFY-3）</h4>
      <p className="ss-p">
        建 L-139 前推时发现：判断「转股价哪天变了」用的东财转股价字段一直只填了三到六成、2025 年 11 月起几乎全空，没有这个值的券被当成「波动率算不出」排除在外。
        改用正股收盘价还原转股价后，资格池平均从 {data.rerunCp.avgPoolOld.toFixed(0)} 只变成 {data.rerunCp.avgPoolNew.toFixed(0)} 只。规则、门槛、安慰剂种子一律不改，只按原规则重算（数据修正，不占检验名额）。
      </p>
      <TableWrap label="C1 修正前后">
        <table className="cs-table" data-testid="lab-cn-select-frontier-rerun">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2020 年起年化</th>
              <th scope="col" className="num">2023 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {([['C1 修正后', data.rerunCp.c1New], ['C1 原数字', data.rerunCp.c1Old], ['L-093 双低（参照）', data.rerunCp.dl], ['持有中证转债', data.rerunCp.h]] as const).map(([label, r]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.from2020)}</td>
                <td className="num">{pct(r.from2023)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-select-frontier-rerun-why">
        修正后多赚得更多（年化 {pct(data.rerunCp.c1New.cagr)}，原来 {pct(data.rerunCp.c1Old.cagr)}），但回撤也更深（{pct(data.rerunCp.c1New.mdd)}），比指数深 {num(data.rerunCp.c1New.mdd - data.rerunCp.h.mdd)} 个百分点，
        仍然卡在同一组门槛：{data.rerunCp.failedNew.join('、')} 没过，门槛读数仍是「{data.rerunCp.verdictNew}」（本份超出当月 A 股名额，只按探索）。和双低比，年化高、回撤深、夏普差不多，仍不如双低稳。
        核对：同一改法下探索格 X4 为 {pct(data.rerunCp.x4.cagr)} / {pct(data.rerunCp.x4.mdd)}，与 L-139 用 JS 独立算出的数字一致；第二实现 {data.rerunCp.replicationRows} 个关键数字最大差 {data.rerunCp.replicationMaxAbsDiff.toExponential(1)}。
      </p>

      <h4 className="ss-h3">C2 商品期货：贴水做多、升水做空（{data.fut.window.start} 至 {data.fut.window.end}）</h4>
      <TableWrap label="商品主要数字">
        <table className="cs-table" data-testid="lab-cn-select-frontier-fut">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2015 年起年化</th>
              <th scope="col" className="num">2020 年起年化</th>
              <th scope="col" className="num">2023 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {data.fut.rows.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.kind}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.from2015)}</td>
                <td className="num">{pct(r.from2020)}</td>
                <td className="num">{pct(r.from2023)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-select-frontier-leg">
        做法：每月倒数第二个交易日，在上期所、郑商所、上期能源、广期所的品种里（每月 {data.fut.nVarieties.min}–{data.fut.nVarieties.max} 个，中位 {data.fut.nVarieties.median} 个；
        大商所官网拒绝程序访问、取不到），比较近月和远月价格，最贴水的三分之一做多、最升水的三分之一做空，最后一个交易日收盘成交，多空各占这部分资金的一半名义，
        保证金之外的钱拿 Shibor，计成本、不借钱。这条腿单独年化 {pct(leg.cagr)}、波动 {pct(leg.vol)}、最大回撤 {pct(leg.mdd)}，同期国债 {pct(data.fut.bond.cagr)}；
        前半段 {pct(leg.firstHalf)}、后半段 {pct(leg.secondHalf)}，2023 年起 {pct(leg.from2023)}，在变弱但仍为正。它和沪深 300 几乎不相关（月相关 {data.fut.legCorr.toFixed(2)}），
        沪深 300 最差的 12 个月里它平均 {pct(data.fut.worst.leg)}、国债 {pct(data.fut.worst.bond)}。注意：这段时间沪深 300 全收益只有 {pct(H3.cagr)} / 年，C2、股债、股票加现金三种组合的回撤都在 {pct(C2.mdd)} 到 {pct(fu('K').mdd)} 之间，C2 的好处主要是多赚，不是少跌。
      </p>

      <h4 className="ss-h3" id="lab-cn-select-frontier-dce-title">C2 补大商所品种（2026-12-06 探索，CLARIFY-4）</h4>
      <p className="ss-p">
        大商所官网拒绝程序访问，只能用新浪的逐合约日线补：新浪只有约 2018 年中以后上市的合约，也没有结算价，所以只从 {data.exploreDce.win.start} 起加入铁矿石、豆粕、焦炭、塑料等大商所品种，贴水用收盘价算。
        每月可选品种中位数从 {data.exploreDce.nMedian.orig.toFixed(0)} 个变成 {data.exploreDce.nMedian.withDce.toFixed(0)} 个。规则、门槛、种子都不改。
      </p>
      <TableWrap label="C2 补大商所前后">
        <table className="cs-table" data-testid="lab-cn-select-frontier-dce">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2015 年起年化</th>
              <th scope="col" className="num">2023 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {([['C2 补大商所', data.exploreDce.full.C2], ['C2 原数字', data.exploreDce.orig.C2], ['70/30 股债（对照）', data.exploreDce.full.B]] as const).map(([label, r]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.from2015)}</td>
                <td className="num">{pct(r.from2023)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-select-frontier-dce-why">
        补上以后，原来唯一没过的「成本翻倍」从多赚 {data.exploreDce.r5Old.toFixed(3)} 个百分点变成 {data.exploreDce.r5New.toFixed(3)}（门槛 1），九条门槛读数全过。
        但这只是<strong>探索，不能采用</strong>：跨过门槛只多了零点零几个百分点，数据只覆盖 {data.exploreDce.win.start} 以后、贴水口径和其他交易所不同，而且是看过「只差一点」之后才补的数据。
        {data.exploreDce.win.start} 起同窗口，补大商所 {pct(data.exploreDce.win.withDce.C2.cagr)} / {pct(data.exploreDce.win.withDce.C2.mdd)}，原 C2 {pct(data.exploreDce.win.orig.C2.cagr)} / {pct(data.exploreDce.win.orig.C2.mdd)}，70/30 股债 {pct(data.exploreDce.win.withDce.B.cagr)} / {pct(data.exploreDce.win.withDce.B.mdd)}；
        2023 年起期货腿年化反而从 {pct(data.exploreDce.legFrom2023.orig)} 降到 {pct(data.exploreDce.legFrom2023.withDce)}，近两年优势几乎没了。C2 的等级不变（部分成立（历史））。正式重测要等大商所官网 2010 年起含结算价的年度历史行情。
        第二实现 {data.exploreDce.replicationRows} 个关键数字最大差 {data.exploreDce.replicationMaxAbsDiff.toExponential(1)}。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-cn-select-frontier-gates">
          <thead>
            <tr>
              <th scope="col">C1 转债模型价（进攻型，对中证转债）</th>
              <th scope="col">C2 商品 carry 腿（进攻型，对 70/30 股债）</th>
            </tr>
          </thead>
          <tbody>
            {data.cb.gates.map((a, i) => {
              const b = data.fut.gates[i]
              return (
                <tr key={a.id}>
                  <td>{a.id} {a.label}：{a.pass ? '过' : '不过'}，{a.text}</td>
                  <td>{b.id} {b.label}：{b.pass ? '过' : '不过'}，{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        差值都是候选减对照（百分点；回撤差为负表示更深）。转债数据 2018 年才开始，「近期」段用 2020 年起代替 2015 年起。
        安慰剂：转债每月从同一批合格券里随机抽 20 只、商品每月把贴水程度在品种间随机打乱，各 1,000 次。
      </p>

      <h4 className="ss-h3">探索网格（探索，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cn-select-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">对照</th>
              <th scope="col" className="num">年化差</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">夏普差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.key}>
                <th scope="row">{e.label}</th>
                <td>{e.ref}</td>
                <td className="num">{pts(e.cagrDiff)}</td>
                <td className="num">{pts(e.mddDiff)}</td>
                <td className="num">{pts(e.sharpeDiff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-select-frontier-x">
        看着最好的是「模型价排名和双低排名取平均」（年化多 {pts(x4.cagrDiff)}、回撤差 {pts(x4.mddDiff)}），但它是看过 C1 与双低结果之后才有意义的组合，事后挑出，不能采用；
        要用只能另立预注册、靠以后的数据。模型价五分组「最便宜减最贵」每月平均 {pct(data.cb.x5.lsMonthly)}（t {data.cb.x5.lsT.toFixed(2)}），比论文报告的 2018 年后约 1.7% 弱得多，
        而且只做多拿不到做空那一半。商品里动量、动量 + 贴水、基差动量、波动管理都不如单纯的贴水；只做多版本多赚但回撤更深。
        黄金 10 个月均线开关（金价在均线上才放 15% 黄金，否则放国债）年化 {pct(data.gold.X11.cagr)}、回撤 {pct(data.gold.X11.mdd)}，和一直放黄金（{pct(data.gold.L103C1.cagr)} / {pct(data.gold.L103C1.mdd)}）差不多，
        {data.goldOnShare.toFixed(0)}% 的月份持有黄金。
      </p>

      <h4 className="ss-h3">保留意见</h4>
      <ul className="ss-list">
        <li>C2 的商品截面缺大商所（铁矿石、豆粕、焦炭、塑料等），2010–2012 年只有 10–15 个品种；结论只代表能取到的四个交易所。</li>
        <li>C2 每月只用月末两天的行情，持有期间不看盘、不止损；持有合约到下月末没有行情的 {data.fut.missingHold} 次按 0 收益计。</li>
        <li>C1 的模型是最简单的 BS：不含强赎、下修、回售条款，债底统一按 Shibor + 2% 贴现。论文里更细的模型可能不同，但论文没有交易成本、也假设能做空转债。</li>
        <li>两个都是在已用过的股票、国债、转债数据上做的历史检验；即使全过，也只是「历史上没被否定」，不是样本外确认。转债双低的前推记录（2026-11-30 起）不受影响。</li>
      </ul>
      <p className="ss-p">第二实现（独立重写模型价、条款解析与商品多空）{data.replication.rows} 个关键数字最大差 {data.replication.maxAbsDiff.toExponential(1)}。</p>

      <h4 className="ss-h3" id="lab-cbond-bsdl-forward-title">X4「模型价 + 双低」前推记录（L-139，2026-12-31 起）</h4>
      <p className="ss-p" data-testid="lab-cn-select-frontier-forward">
        按你的决定，把 X4 放到以后的新数据上记录：每月最后一个交易日收盘后，用东方财富数据中心的转债价格、溢价率与发行条款，加上正股收盘和 Shibor 算出 BS 模型价，
        把「比模型价便宜多少」和「双低」两个排名取平均，挑最低的 20 只，名单必须在下一个交易日收盘成交前写下，过了时限记漏记、不事后补；之后每天记账，对照中证转债，另报同期的双低前推。
        有一处必须换的口径：上面 X4 判断「转股价哪天变了」用的是数据中心的转股价字段，它 2025 年 11 月起几乎全空，原实现因此把没有这个字段的券排除在外；前推改用正股收盘还原转股价。
        换了以后用同样的规则回放 2018–2026，名单约三分之一不同，年化 20.11%、最大回撤 −26.40%（X4 原样 15.90% / −22.97%）——所以要比的是这个口径，不是 15.90%。
        判定照上面的进攻型门槛：年化至少多 2 个百分点、回撤不深 3 个百分点以上、夏普不低于指数，满 3 年判一次（约 2030-01），没定论的满 5 年再判。
        回放从每个月末起算满 3 年，71 次里 35 次三条都过、36 次卡在回撤比指数深，没有一次跑输指数；考虑到这是事后挑出的组合，最可能的结局是「多赚了、但回撤不达标」。不改任何仓位规则。
      </p>
      <CbondBsdlForwardRecord />
    </article>
  )
}
